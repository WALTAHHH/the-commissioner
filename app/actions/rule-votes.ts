'use server'

/**
 * Rule change votes (drizzle/0020).
 *
 * startRuleVote: the commissioner puts a proposed new title and body for one
 * rule to a binding Yes/No poll. Closing that poll (closePoll in
 * governance.ts) applies the change when "Yes" passes.
 *
 * applyPassedRuleChange: a retry for the commissioner, for a vote that passed
 * but whose change was not applied when the poll closed (for example a
 * network failure on that call).
 *
 * Both use the existing commissioner-only actions in the Phase 1 permission
 * table (decision 008): 'createPoll' and 'closePoll'. No new permission.
 */

import { db } from '@/src/lib/db'
import { createClient } from '@/src/utils/supabase/server'
import { authorize } from '@/src/lib/auth/authorize'
import { recordActivity } from '@/src/lib/activity'
import { computeOutcome, loadPollDetail } from '@/src/lib/governance'
import {
  applyRuleChangeInDatabase,
  isMissingSchema,
  RULE_VOTES_NOT_READY,
  loadRuleChangeForPoll,
  rejectRuleChange,
  ruleChangeDecisionText,
  ruleChangePasses,
} from '@/src/lib/rule-votes'
import { POLL_THRESHOLDS } from '@/src/db/schema/governance'
import type { PollThreshold } from '@/src/db/schema/governance'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const MAX_TITLE = 200
const MAX_BODY = 20000
const MAX_REASON = 2000

async function requireUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
}

export interface StartRuleVoteInput {
  proposedTitle: string
  proposedBody: string
  reason?: string
  threshold: PollThreshold
  customThreshold?: number
  votingWindowHours: number
}

export interface StartRuleVoteResult {
  pollId?: string
  error?: string
}

export async function startRuleVote(
  ruleId: string,
  input: StartRuleVoteInput,
): Promise<StartRuleVoteResult> {
  const user = await requireUser()
  if (!user) return { error: 'You must be signed in.' }
  if (typeof ruleId !== 'string' || !UUID_REGEX.test(ruleId)) {
    return { error: 'Invalid rule ID.' }
  }

  const proposedTitle = typeof input?.proposedTitle === 'string' ? input.proposedTitle.trim() : ''
  const proposedBody = typeof input?.proposedBody === 'string' ? input.proposedBody.trim() : ''
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : ''
  if (!proposedTitle || proposedTitle.length > MAX_TITLE) {
    return { error: `Title must be between 1 and ${MAX_TITLE} characters.` }
  }
  if (!proposedBody) return { error: 'The proposed rule text cannot be empty.' }
  if (proposedBody.length > MAX_BODY) {
    return { error: `The proposed rule text must be at most ${MAX_BODY} characters.` }
  }
  if (reason.length > MAX_REASON) {
    return { error: `The reason must be at most ${MAX_REASON} characters.` }
  }
  if (!POLL_THRESHOLDS.includes(input.threshold)) return { error: 'Invalid threshold.' }
  let customThreshold: number | null = null
  if (input.threshold === 'custom') {
    const n = input.customThreshold
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 1000) {
      return { error: 'A custom threshold requires an integer between 1 and 1000 votes.' }
    }
    customThreshold = n
  }
  const hours = input.votingWindowHours
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
    return { error: 'Voting window must be between 1 and 720 hours.' }
  }

  const { data: ruleData, error: ruleError } = await db
    .from('rules')
    .select('id, league_id, title, body, deleted_at')
    .eq('id', ruleId)
    .maybeSingle()
  const rule = ruleData as unknown as
    | { id: string; league_id: string; title: string; body: string; deleted_at: string | null }
    | null
  if (ruleError || !rule || rule.deleted_at) return { error: 'Rule not found.' }

  const isAuthorized = await authorize({
    userId: user.id,
    leagueId: rule.league_id,
    action: 'createPoll',
  })
  if (!isAuthorized) {
    return { error: 'Only the commissioner can start a vote on a rule.' }
  }

  if (proposedTitle === rule.title.trim() && proposedBody === rule.body.trim()) {
    return { error: 'The proposal is the same as the current rule. Change the text first.' }
  }

  const pollTitle = `Change the rule: ${rule.title.trim()}`.slice(0, MAX_TITLE)
  const pollDescription =
    reason ||
    'Vote Yes to replace the current rule with the proposed text, or No to keep it as it is.'

  const { data, error } = await db.rpc('create_rule_change_poll', {
    p_league_id: rule.league_id,
    p_rule_id: rule.id,
    p_actor_id: user.id,
    p_poll_title: pollTitle,
    p_poll_description: pollDescription,
    p_threshold: input.threshold,
    p_custom_threshold: customThreshold,
    p_window_hours: hours,
    p_proposed_title: proposedTitle,
    p_proposed_body: proposedBody,
  })
  if (error) {
    if (isMissingSchema(error)) return { error: RULE_VOTES_NOT_READY }
    console.error('create_rule_change_poll error:', error)
    return { error: 'Failed to start the vote.' }
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { status?: string; poll_id?: string | null }
    | null
  if (row?.status === 'vote_open') {
    return {
      error:
        'This rule already has a vote in progress, or a passed change waiting to be applied. Finish that one first.',
    }
  }
  if (row?.status === 'rule_not_found') return { error: 'Rule not found.' }
  if (row?.status !== 'created' || !row.poll_id) {
    console.error('create_rule_change_poll unexpected result:', data)
    return { error: 'Failed to start the vote.' }
  }

  await recordActivity(
    rule.league_id,
    user.id,
    'poll_created',
    `Vote started to change the rule “${rule.title.trim()}”`,
    { pollId: row.poll_id, ruleId: rule.id, type: 'binding', threshold: input.threshold },
  )

  return { pollId: row.poll_id }
}

export interface ApplyPassedRuleChangeResult {
  decisionId?: string
  error?: string
}

export async function applyPassedRuleChange(
  pollId: string,
): Promise<ApplyPassedRuleChangeResult> {
  const user = await requireUser()
  if (!user) return { error: 'You must be signed in.' }
  if (typeof pollId !== 'string' || !UUID_REGEX.test(pollId)) {
    return { error: 'Invalid poll ID.' }
  }

  const { data: pollData, error: pollError } = await db
    .from('polls')
    .select('id, league_id')
    .eq('id', pollId)
    .maybeSingle()
  const pollRow = pollData as unknown as { id: string; league_id: string } | null
  if (pollError || !pollRow) return { error: 'Poll not found.' }

  const isAuthorized = await authorize({
    userId: user.id,
    leagueId: pollRow.league_id,
    action: 'closePoll',
    resourceId: pollId,
  })
  if (!isAuthorized) return { error: 'Only the commissioner or a co-commissioner can apply a rule change.' }

  const [poll, proposal] = await Promise.all([
    loadPollDetail(pollRow.league_id, pollId, null),
    loadRuleChangeForPoll(pollRow.league_id, pollId),
  ])
  if (!poll || !proposal) return { error: 'This poll is not a rule change vote.' }
  if (poll.status !== 'closed') return { error: 'Close the poll first.' }
  if (proposal.status !== 'pending') return { error: 'This rule change was already resolved.' }

  const outcome = computeOutcome(poll)
  const passes = ruleChangePasses({
    type: poll.type,
    thresholdMet: outcome.thresholdMet,
    winningOptionId: outcome.winningOption?.id ?? null,
    yesOptionId: proposal.yesOptionId,
  })
  if (!passes) {
    // A lost reject at close would otherwise block new votes on this rule.
    await rejectRuleChange(pollId)
    return { error: 'The vote did not pass, so the rule stays as it is.' }
  }

  const text = ruleChangeDecisionText({
    previousTitle: proposal.previousTitle,
    proposedTitle: proposal.proposedTitle,
    yesVotes: outcome.leadingVoteCount,
    totalVotes: outcome.totalVotes,
  })
  const applied = await applyRuleChangeInDatabase({
    pollId,
    actorId: user.id,
    decisionTitle: text.title,
    decisionDescription: text.description,
  })
  switch (applied.status) {
    case 'applied':
      await recordActivity(
        pollRow.league_id,
        user.id,
        'rule_updated',
        `Rule changed by league vote: “${proposal.proposedTitle}”`,
        { ruleId: proposal.ruleId, pollId, bodyChanged: true },
      )
      return { decisionId: applied.decisionId }
    case 'not_pending':
      return { error: 'This rule change was already resolved.' }
    case 'rule_deleted':
      return { error: 'The rule was deleted while the vote ran, so there is nothing to change.' }
    case 'missing_schema':
      return { error: RULE_VOTES_NOT_READY }
    default:
      return { error: 'Failed to apply the rule change. Try again.' }
  }
}
