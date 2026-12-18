/**
 * Rule change votes (drizzle/0020).
 *
 * A commissioner starts a binding Yes/No poll from a rule with a proposed new
 * title and body. When the poll is closed and "Yes" meets the poll's
 * threshold, `apply_rule_change` updates the rule, appends a rule version,
 * records the decision and marks the proposal applied, in one transaction.
 *
 * Server-only. Reads and the two database functions go through the
 * service-role client; callers check permissions first (app/actions).
 *
 * Until 0020 is applied the table and functions do not exist. Every read here
 * then returns "no proposal", so polls and rules behave exactly as before.
 */

import { db } from '@/src/lib/db'
import type { RuleChangeProposalRow } from '@/src/db/rows'

/** Shown when 0020 has not been applied yet. */
export const RULE_VOTES_NOT_READY =
  'Rule votes need a database update before they work. Ask the site owner to apply migration 0020.'

export type RuleChangeStatus = 'pending' | 'applied' | 'rejected'

export type RuleChangeView = {
  id: string
  ruleId: string
  pollId: string
  yesOptionId: string
  previousTitle: string
  previousBody: string
  proposedTitle: string
  proposedBody: string
  status: RuleChangeStatus
  decisionId: string | null
  resolvedAt: string | null
}

const PROPOSAL_COLUMNS =
  'id, league_id, rule_id, poll_id, yes_option_id, previous_title, previous_body, proposed_title, proposed_body, status, decision_id, created_by, created_at, resolved_at'

/**
 * PostgREST and Postgres codes for "this table or function does not exist":
 * the state of a database where 0020 has not been applied yet.
 */
const MISSING_CODES = new Set(['42P01', 'PGRST205', '42883', 'PGRST202'])

export function isMissingSchema(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && MISSING_CODES.has(code)
}

function normalizeStatus(value: string): RuleChangeStatus {
  return value === 'applied' || value === 'rejected' ? value : 'pending'
}

function toView(row: RuleChangeProposalRow): RuleChangeView {
  return {
    id: row.id,
    ruleId: row.rule_id,
    pollId: row.poll_id,
    yesOptionId: row.yes_option_id,
    previousTitle: row.previous_title,
    previousBody: row.previous_body,
    proposedTitle: row.proposed_title,
    proposedBody: row.proposed_body,
    status: normalizeStatus(row.status),
    decisionId: row.decision_id,
    resolvedAt: row.resolved_at,
  }
}

/**
 * Whether a closed poll changes its rule: binding, threshold met, and the
 * winning option is the proposal's "Yes". A tie has no winner, so it fails.
 */
export function ruleChangePasses({
  type,
  thresholdMet,
  winningOptionId,
  yesOptionId,
}: {
  type: string
  thresholdMet: boolean
  winningOptionId: string | null
  yesOptionId: string
}): boolean {
  return type === 'binding' && thresholdMet && winningOptionId !== null && winningOptionId === yesOptionId
}

/** Text of the decision recorded when a rule change passes. */
export function ruleChangeDecisionText({
  previousTitle,
  proposedTitle,
  yesVotes,
  totalVotes,
}: {
  previousTitle: string
  proposedTitle: string
  yesVotes: number
  totalVotes: number
}): { title: string; description: string } {
  const renamed = previousTitle.trim() !== proposedTitle.trim()
  return {
    title: `Rule changed by vote: ${proposedTitle.trim().slice(0, 160)}`,
    description:
      `The league voted to change the rule “${previousTitle.trim()}”` +
      (renamed ? ` (now “${proposedTitle.trim()}”)` : '') +
      `. Yes won with ${yesVotes} of ${totalVotes} votes. The rulebook now shows the new text.`,
  }
}

/**
 * The proposal behind a poll. `failed` is true when the read itself failed
 * (anything but "0020 not applied"), so a caller that writes can stop rather
 * than treat a rule vote as an ordinary poll.
 */
export async function readRuleChangeForPoll(
  leagueId: string,
  pollId: string,
): Promise<{ proposal: RuleChangeView | null; failed: boolean }> {
  const { data, error } = await db
    .from('rule_change_proposals')
    .select(PROPOSAL_COLUMNS)
    .eq('poll_id', pollId)
    .maybeSingle()

  if (error) {
    if (isMissingSchema(error)) return { proposal: null, failed: false }
    console.error('readRuleChangeForPoll error:', error)
    return { proposal: null, failed: true }
  }
  const row = data as unknown as RuleChangeProposalRow | null
  if (!row || row.league_id !== leagueId) return { proposal: null, failed: false }
  return { proposal: toView(row), failed: false }
}

/** The proposal behind a poll, or null (none, other league, no 0020, or a failed read). */
export async function loadRuleChangeForPoll(
  leagueId: string,
  pollId: string,
): Promise<RuleChangeView | null> {
  return (await readRuleChangeForPoll(leagueId, pollId)).proposal
}

export type PendingRuleVote = {
  pollId: string
  /** false: the poll is closed but its passed change is not applied yet. */
  pollOpen: boolean
}

/**
 * Rules with a pending proposal, as rule id -> its poll. Used by the rules
 * page to show "Vote open" (or "Change waiting") and to hide "Start a vote":
 * the database refuses a second proposal while one is pending.
 */
export async function loadOpenRuleVotes(leagueId: string): Promise<Map<string, PendingRuleVote>> {
  const result = new Map<string, PendingRuleVote>()
  const { data, error } = await db
    .from('rule_change_proposals')
    .select('rule_id, poll_id')
    .eq('league_id', leagueId)
    .eq('status', 'pending')

  if (error) {
    if (!isMissingSchema(error)) console.error('loadOpenRuleVotes error:', error)
    return result
  }
  const pending = (data ?? []) as unknown as Array<{ rule_id: string; poll_id: string }>
  if (pending.length === 0) return result

  const { data: pollData, error: pollError } = await db
    .from('polls')
    .select('id, status')
    .in('id', pending.map((p) => p.poll_id))

  if (pollError) console.error('loadOpenRuleVotes polls error:', pollError)
  const statusById = new Map(
    ((pollData ?? []) as unknown as Array<{ id: string; status: string }>).map((p) => [p.id, p.status]),
  )
  for (const p of pending) {
    result.set(p.rule_id, { pollId: p.poll_id, pollOpen: statusById.get(p.poll_id) === 'open' })
  }
  return result
}

export type ApplyRuleChangeOutcome =
  | { status: 'applied'; decisionId: string }
  | { status: 'not_pending' | 'rule_deleted' | 'missing_schema' | 'error' }

/** Calls `apply_rule_change`. The caller has checked the vote passed. */
export async function applyRuleChangeInDatabase({
  pollId,
  actorId,
  decisionTitle,
  decisionDescription,
}: {
  pollId: string
  actorId: string
  decisionTitle: string
  decisionDescription: string
}): Promise<ApplyRuleChangeOutcome> {
  const { data, error } = await db.rpc('apply_rule_change', {
    p_poll_id: pollId,
    p_actor_id: actorId,
    p_decision_title: decisionTitle,
    p_decision_description: decisionDescription,
  })
  if (error) {
    if (isMissingSchema(error)) return { status: 'missing_schema' }
    console.error('apply_rule_change error:', error)
    return { status: 'error' }
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { status?: string; decision_id?: string | null }
    | null
  if (row?.status === 'applied' && row.decision_id) {
    return { status: 'applied', decisionId: row.decision_id }
  }
  if (row?.status === 'not_pending' || row?.status === 'rule_deleted') {
    return { status: row.status }
  }
  console.error('apply_rule_change unexpected result:', data)
  return { status: 'error' }
}

/** Marks a pending proposal rejected (the vote did not pass). Single row. */
export async function rejectRuleChange(pollId: string): Promise<void> {
  const { error } = await db
    .from('rule_change_proposals')
    .update({ status: 'rejected', resolved_at: new Date().toISOString() })
    .eq('poll_id', pollId)
    .eq('status', 'pending')
  if (error && !isMissingSchema(error)) {
    console.error('rejectRuleChange error:', error)
  }
}

/**
 * The latest applied vote per rule, as rule id -> { pollId, resolvedAt }.
 * Lets the rulebook say "Changed by league vote" next to a rule.
 */
export async function loadAppliedRuleVotes(
  leagueId: string,
): Promise<Map<string, { pollId: string; resolvedAt: string }>> {
  const result = new Map<string, { pollId: string; resolvedAt: string }>()
  const { data, error } = await db
    .from('rule_change_proposals')
    .select('rule_id, poll_id, resolved_at')
    .eq('league_id', leagueId)
    .eq('status', 'applied')
    .order('resolved_at', { ascending: true })

  if (error) {
    if (!isMissingSchema(error)) console.error('loadAppliedRuleVotes error:', error)
    return result
  }
  for (const row of (data ?? []) as unknown as Array<{
    rule_id: string
    poll_id: string
    resolved_at: string | null
  }>) {
    if (row.resolved_at) result.set(row.rule_id, { pollId: row.poll_id, resolvedAt: row.resolved_at })
  }
  return result
}
