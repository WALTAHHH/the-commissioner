/**
 * Checks for rule change votes (drizzle/0020): startRuleVote and
 * applyPassedRuleChange (app/actions/rule-votes.ts) and the rule step inside
 * closePoll (app/actions/governance.ts). No test runner, repo convention.
 * Run with:
 *
 *   npx tsx src/lib/rule-votes.test.ts
 *
 * The real actions run against the in-memory fake client
 * (src/lib/testing/fake-supabase.ts) with the signed-in user faked. The two
 * database functions are modelled in JS on drizzle/0020; the SQL itself was
 * run against a real Postgres 16 separately (see the PR). Exits 1 if any
 * check fails.
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId, type Row } from './testing/fake-supabase'

// --- Module fakes (before the actions are loaded) ----------------------------

let currentUser: { id: string; email: string } | null = null
let fake: FakeSupabase

const dbProxy = new Proxy({} as Record<string | symbol, unknown>, {
  get(_t, property) {
    const value = Reflect.get(fake, property)
    return typeof value === 'function' ? value.bind(fake) : value
  },
})

function stubModule(request: string, exports: Record<string, unknown>) {
  const path = require.resolve(request)
  require.cache[path] = { id: path, filename: path, loaded: true, exports } as unknown as NodeJS.Module
}

stubModule('./db', { db: dbProxy, getSupabaseAdmin: () => dbProxy })
stubModule('../utils/supabase/server', {
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: currentUser }, error: null }) },
  }),
})
stubModule('next/headers', {
  headers: async () => new Map<string, string>(),
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
})

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startRuleVote, applyPassedRuleChange } = require('../../app/actions/rule-votes') as typeof import('../../app/actions/rule-votes')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { closePoll } = require('../../app/actions/governance') as typeof import('../../app/actions/governance')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ruleChangePasses, ruleChangeDecisionText, RULE_VOTES_NOT_READY } = require('./rule-votes') as typeof import('./rule-votes')

// --- JS models of the 0020 functions -----------------------------------------

function createRuleChangePoll(args: Record<string, unknown>, db: FakeSupabase) {
  const out = (status: string, pollId: unknown = null) => ({
    data: [{ status, poll_id: pollId }],
    error: null,
  })
  const rule = db.tables.rules.find(
    (r) => r.id === args.p_rule_id && r.league_id === args.p_league_id && r.deleted_at == null,
  )
  if (!rule) return out('rule_not_found')
  const openVote = db.tables.rule_change_proposals.some(
    (p) => p.rule_id === args.p_rule_id && p.status === 'pending',
  )
  if (openVote) return out('vote_open')
  const poll = db.seed('polls', {
    league_id: args.p_league_id,
    created_by: args.p_actor_id,
    title: args.p_poll_title,
    description: args.p_poll_description,
    type: 'binding',
    status: 'open',
    threshold: args.p_threshold,
    custom_threshold: args.p_custom_threshold,
    voting_window_hours: args.p_window_hours,
    closes_at: new Date(Date.now() + (args.p_window_hours as number) * 3600 * 1000).toISOString(),
    closed_at: null,
  })
  const yes = db.seed('poll_options', { poll_id: poll.id, text: 'Yes, change the rule', display_order: 0 })
  db.seed('poll_options', { poll_id: poll.id, text: 'No, keep it as it is', display_order: 1 })
  db.seed('rule_change_proposals', {
    league_id: args.p_league_id,
    rule_id: rule.id,
    poll_id: poll.id,
    yes_option_id: yes.id,
    previous_title: rule.title,
    previous_body: rule.body,
    proposed_title: args.p_proposed_title,
    proposed_body: args.p_proposed_body,
    status: 'pending',
    decision_id: null,
    created_by: args.p_actor_id,
    resolved_at: null,
  })
  return out('created', poll.id)
}

let applyCalls = 0
let failApply = false

function applyRuleChange(args: Record<string, unknown>, db: FakeSupabase) {
  applyCalls += 1
  if (failApply) {
    return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
  }
  const out = (status: string, decisionId: unknown = null) => ({
    data: [{ status, decision_id: decisionId }],
    error: null,
  })
  const proposal = db.tables.rule_change_proposals.find(
    (p) => p.poll_id === args.p_poll_id && p.status === 'pending',
  )
  if (!proposal) return out('not_pending')
  const rule = db.tables.rules.find((r) => r.id === proposal.rule_id && r.deleted_at == null)
  if (!rule) {
    proposal.status = 'rejected'
    return out('rule_deleted')
  }
  rule.title = proposal.proposed_title
  rule.body = proposal.proposed_body
  db.seed('rule_versions', { rule_id: rule.id, body: proposal.proposed_body, changed_by: args.p_actor_id })
  const decision = db.seed('decisions', {
    league_id: proposal.league_id,
    poll_id: args.p_poll_id,
    title: args.p_decision_title,
    description: args.p_decision_description,
    outcome: 'passed',
    recorded_by: args.p_actor_id,
  })
  proposal.status = 'applied'
  proposal.decision_id = decision.id
  proposal.resolved_at = new Date().toISOString()
  return out('applied', decision.id)
}

// --- Fixture -----------------------------------------------------------------

type Fixture = {
  league: Row
  rule: Row
  commissioner: { id: string; email: string }
  members: Array<{ user: { id: string; email: string }; member: Row }>
}

function setup(options: { migration?: boolean } = {}): Fixture {
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_members: { columns: ['id', 'league_id', 'user_id', 'role', 'status', 'joined_at'] },
    rules: {
      columns: [
        'id', 'league_id', 'category_id', 'title', 'body', 'is_published', 'created_by',
        'created_at', 'updated_at', 'deleted_at',
      ],
    },
    rule_versions: { columns: ['id', 'rule_id', 'body', 'changed_by', 'changed_at'] },
    polls: {
      columns: [
        'id', 'league_id', 'created_by', 'title', 'description', 'type', 'status', 'threshold',
        'custom_threshold', 'voting_window_hours', 'created_at', 'closes_at', 'closed_at',
      ],
    },
    poll_options: { columns: ['id', 'poll_id', 'text', 'display_order'] },
    poll_votes: { columns: ['id', 'poll_id', 'option_id', 'member_id', 'cast_at'], unique: [['poll_id', 'member_id']] },
    decisions: {
      columns: ['id', 'league_id', 'poll_id', 'title', 'description', 'outcome', 'recorded_by', 'recorded_at'],
    },
    rule_change_proposals: {
      columns: [
        'id', 'league_id', 'rule_id', 'poll_id', 'yes_option_id', 'previous_title', 'previous_body',
        'proposed_title', 'proposed_body', 'status', 'decision_id', 'created_by', 'created_at',
        'resolved_at',
      ],
    },
    activity_events: {
      columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'],
    },
  })
  applyCalls = 0
  failApply = false
  if (options.migration !== false) {
    fake.rpcs.create_rule_change_poll = createRuleChangePoll
    fake.rpcs.apply_rule_change = applyRuleChange
  } else {
    fake.missingTables.add('rule_change_proposals')
  }

  const commissioner = { id: fakeId(), email: 'boss@example.com' }
  const league = fake.seed('leagues', { name: 'Test League', commissioner_id: commissioner.id })
  fake.seed('league_members', {
    league_id: league.id, user_id: commissioner.id, role: 'commissioner', status: 'active',
  })
  const members = [0, 1, 2, 3].map(() => {
    const user = { id: fakeId(), email: 'm@example.com' }
    const member = fake.seed('league_members', {
      league_id: league.id, user_id: user.id, role: 'member', status: 'active',
    })
    return { user, member }
  })
  const rule = fake.seed('rules', {
    league_id: league.id,
    category_id: null,
    title: 'Trade deadline',
    body: 'Trades close after week 10.',
    is_published: false,
    created_by: commissioner.id,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  })
  currentUser = commissioner
  return { league, rule, commissioner, members }
}

const proposal = {
  proposedTitle: 'Trade deadline',
  proposedBody: 'Trades close after week 12.',
  reason: 'Two owners asked for more time.',
  threshold: 'majority' as const,
  votingWindowHours: 72,
}

/** Casts one vote per listed member: 'yes' or 'no'. */
function vote(f: Fixture, pollId: string, ballots: Array<'yes' | 'no'>) {
  const options = fake.tables.poll_options.filter((o) => o.poll_id === pollId)
  const yes = options.find((o) => o.display_order === 0)!
  const no = options.find((o) => o.display_order === 1)!
  ballots.forEach((b, i) => {
    fake.seed('poll_votes', {
      poll_id: pollId,
      option_id: b === 'yes' ? yes.id : no.id,
      member_id: f.members[i].member.id,
    })
  })
}

// --- Checks ------------------------------------------------------------------

let passed = 0
let failed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn()
    passed += 1
    console.log(`  ok  ${name}`)
  } catch (err) {
    failed += 1
    console.error(`  FAIL ${name}`)
    console.error(err)
  }
}

async function main() {
  console.log('rule change votes')

  // Pure rules.
  await check('passes only for binding + threshold met + Yes winning', () => {
    const base = { type: 'binding', thresholdMet: true, winningOptionId: 'y', yesOptionId: 'y' }
    assert.equal(ruleChangePasses(base), true)
    assert.equal(ruleChangePasses({ ...base, type: 'informal' }), false)
    assert.equal(ruleChangePasses({ ...base, thresholdMet: false }), false)
    assert.equal(ruleChangePasses({ ...base, winningOptionId: 'n' }), false)
    assert.equal(ruleChangePasses({ ...base, winningOptionId: null }), false)
  })

  await check('decision text names the old title and the vote count', () => {
    const text = ruleChangeDecisionText({
      previousTitle: 'Trade deadline', proposedTitle: 'Trade cutoff', yesVotes: 3, totalVotes: 4,
    })
    assert.match(text.title, /Trade cutoff/)
    assert.match(text.description, /“Trade deadline” \(now “Trade cutoff”\)/)
    assert.match(text.description, /3 of 4 votes/)
  })

  // startRuleVote.
  await check('commissioner starts a binding Yes/No vote from a rule', async () => {
    const f = setup()
    const result = await startRuleVote(f.rule.id as string, proposal)
    assert.equal(result.error, undefined)
    assert.ok(result.pollId)
    const poll = fake.tables.polls.find((p) => p.id === result.pollId)!
    assert.equal(poll.type, 'binding')
    assert.equal(poll.description, proposal.reason)
    assert.equal(fake.tables.poll_options.filter((o) => o.poll_id === poll.id).length, 2)
    const p = fake.tables.rule_change_proposals[0]
    assert.equal(p.previous_body, 'Trades close after week 10.')
    assert.equal(p.proposed_body, 'Trades close after week 12.')
    assert.ok(fake.tables.activity_events.some((e) => e.event_type === 'poll_created'))
  })

  await check('a member cannot start a rule vote', async () => {
    const f = setup()
    currentUser = f.members[0].user
    const result = await startRuleVote(f.rule.id as string, proposal)
    assert.match(result.error ?? '', /Only the commissioner/)
    assert.equal(fake.tables.polls.length, 0)
  })

  await check('a second vote on the same rule is refused while one is open', async () => {
    const f = setup()
    await startRuleVote(f.rule.id as string, proposal)
    const second = await startRuleVote(f.rule.id as string, { ...proposal, proposedBody: 'Week 11.' })
    assert.match(second.error ?? '', /already has a vote in progress/)
    assert.equal(fake.tables.polls.length, 1)
  })

  await check('an unchanged proposal is refused', async () => {
    const f = setup()
    const result = await startRuleVote(f.rule.id as string, {
      ...proposal, proposedBody: 'Trades close after week 10.',
    })
    assert.match(result.error ?? '', /same as the current rule/)
  })

  await check('before migration 0020, starting a vote says the database needs an update', async () => {
    const f = setup({ migration: false })
    const result = await startRuleVote(f.rule.id as string, proposal)
    assert.equal(result.error, RULE_VOTES_NOT_READY)
  })

  // closePoll.
  await check('closing a passed vote changes the rule, adds a version and records one decision', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes', 'yes', 'no'])
    const result = await closePoll(pollId!)
    assert.equal(result.error, undefined)
    assert.ok(result.decisionId)
    assert.equal(f.rule.body, 'Trades close after week 12.')
    assert.equal(fake.tables.rule_versions.length, 1)
    assert.equal(fake.tables.decisions.length, 1)
    assert.match(fake.tables.decisions[0].description as string, /3 of 4 votes/)
    assert.equal(fake.tables.rule_change_proposals[0].status, 'applied')
    assert.ok(fake.tables.activity_events.some((e) => e.event_type === 'rule_updated'))
  })

  await check('closing a failed vote keeps the rule and marks the proposal rejected', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'no', 'no'])
    await closePoll(pollId!)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(applyCalls, 0)
    assert.equal(fake.tables.rule_change_proposals[0].status, 'rejected')
    // A winning "No" on a binding poll is recorded like any poll result.
    assert.equal(fake.tables.decisions.length, 1)
    assert.match(fake.tables.decisions[0].description as string, /No, keep it/)
  })

  await check('a tie does not change the rule', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes', 'no', 'no'])
    await closePoll(pollId!)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(fake.tables.rule_change_proposals[0].status, 'rejected')
    assert.equal(fake.tables.decisions.length, 0)
  })

  await check('supermajority: 2 of 3 Yes is not enough', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, { ...proposal, threshold: 'supermajority' })
    vote(f, pollId!, ['yes', 'yes', 'no'])
    await closePoll(pollId!)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(fake.tables.rule_change_proposals[0].status, 'rejected')
  })

  await check('a plain poll still closes as before, with no rule step', async () => {
    const f = setup()
    const poll = fake.seed('polls', {
      league_id: f.league.id, created_by: f.commissioner.id, title: 'Pizza?', description: null,
      type: 'binding', status: 'open', threshold: 'majority', custom_threshold: null,
      voting_window_hours: 72, closes_at: null, closed_at: null,
    })
    const a = fake.seed('poll_options', { poll_id: poll.id, text: 'Yes', display_order: 0 })
    fake.seed('poll_options', { poll_id: poll.id, text: 'No', display_order: 1 })
    fake.seed('poll_votes', { poll_id: poll.id, option_id: a.id, member_id: f.members[0].member.id })
    const result = await closePoll(poll.id as string)
    assert.ok(result.decisionId)
    assert.equal(applyCalls, 0)
    assert.match(fake.tables.decisions[0].title as string, /Poll result: Pizza\?/)
  })

  await check('before migration 0020, a plain poll closes as before', async () => {
    const f = setup({ migration: false })
    const poll = fake.seed('polls', {
      league_id: f.league.id, created_by: f.commissioner.id, title: 'Pizza?', description: null,
      type: 'binding', status: 'open', threshold: 'majority', custom_threshold: null,
      voting_window_hours: 72, closes_at: null, closed_at: null,
    })
    const a = fake.seed('poll_options', { poll_id: poll.id, text: 'Yes', display_order: 0 })
    fake.seed('poll_votes', { poll_id: poll.id, option_id: a.id, member_id: f.members[0].member.id })
    const result = await closePoll(poll.id as string)
    assert.equal(result.error, undefined)
    assert.ok(result.decisionId)
  })

  // applyPassedRuleChange (retry).
  await check('if applying fails at close, the commissioner can retry once', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes', 'no'])
    failApply = true
    await closePoll(pollId!)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(fake.tables.rule_change_proposals[0].status, 'pending')
    assert.equal(fake.tables.decisions.length, 0, 'no stray generic decision when the apply step fails')

    failApply = false
    const retry = await applyPassedRuleChange(pollId!)
    assert.equal(retry.error, undefined)
    assert.ok(retry.decisionId)
    assert.equal(f.rule.body, 'Trades close after week 12.')
    assert.equal(fake.tables.decisions.length, 1)

    const again = await applyPassedRuleChange(pollId!)
    assert.match(again.error ?? '', /already resolved/)
    assert.equal(fake.tables.rule_versions.length, 1)
  })

  await check('retry refuses a vote that did not pass', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['no', 'no', 'yes'])
    // Simulate a close whose reject step was lost: proposal still pending.
    const poll = fake.tables.polls.find((p) => p.id === pollId)!
    poll.status = 'closed'
    const retry = await applyPassedRuleChange(pollId!)
    assert.match(retry.error ?? '', /did not pass/)
    assert.equal(f.rule.body, 'Trades close after week 10.')
  })

  await check('retry is commissioner only', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes', 'yes'])
    fake.tables.polls.find((p) => p.id === pollId)!.status = 'closed'
    currentUser = f.members[0].user
    const retry = await applyPassedRuleChange(pollId!)
    assert.match(retry.error ?? '', /Only the commissioner/)
    assert.equal(applyCalls, 0)
  })

  await check('a passed change waiting to be applied blocks a new vote on the rule', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes'])
    failApply = true
    await closePoll(pollId!)
    failApply = false
    const second = await startRuleVote(f.rule.id as string, { ...proposal, proposedBody: 'Week 11.' })
    assert.match(second.error ?? '', /waiting to be applied/)
    assert.equal(fake.tables.polls.length, 1)
  })

  await check('a failed vote left pending is rejected by the retry, which unblocks the rule', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['no', 'no'])
    fake.tables.polls.find((p) => p.id === pollId)!.status = 'closed'
    await applyPassedRuleChange(pollId!)
    assert.equal(fake.tables.rule_change_proposals[0].status, 'rejected')
    const next = await startRuleVote(f.rule.id as string, proposal)
    assert.ok(next.pollId)
  })

  await check('a creator who is no longer commissioner can close the poll but not change the rule', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes', 'yes'])
    // Demote: someone else becomes commissioner, the creator is a plain member.
    f.league.commissioner_id = f.members[3].user.id
    fake.tables.league_members.find((m) => m.user_id === f.commissioner.id)!.role = 'member'
    const result = await closePoll(pollId!)
    assert.equal(result.error, undefined)
    assert.equal(applyCalls, 0)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(fake.tables.rule_change_proposals[0].status, 'pending')
    assert.equal(fake.tables.decisions.length, 0)
    // The new commissioner can apply it.
    currentUser = f.members[3].user
    const retry = await applyPassedRuleChange(pollId!)
    assert.ok(retry.decisionId)
    assert.equal(f.rule.body, 'Trades close after week 12.')
  })

  await check('if the proposal read fails, the poll is not closed', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes'])
    const realFrom = fake.from.bind(fake)
    ;(fake as unknown as { from: unknown }).from = (table: string) =>
      table === 'rule_change_proposals'
        ? {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: { code: '57014', message: 'timeout' } }),
              }),
            }),
          }
        : realFrom(table)
    const result = await closePoll(pollId!)
    ;(fake as unknown as { from: unknown }).from = realFrom
    assert.match(result.error ?? '', /Failed to close poll/)
    assert.equal(fake.tables.polls.find((p) => p.id === pollId)!.status, 'open')
    assert.equal(fake.tables.decisions.length, 0)
  })

  await check('a rule deleted during the vote is not changed', async () => {
    const f = setup()
    const { pollId } = await startRuleVote(f.rule.id as string, proposal)
    vote(f, pollId!, ['yes', 'yes'])
    f.rule.deleted_at = new Date().toISOString()
    await closePoll(pollId!)
    assert.equal(f.rule.body, 'Trades close after week 10.')
    assert.equal(fake.tables.rule_change_proposals[0].status, 'rejected')
    assert.equal(fake.tables.decisions.length, 0)
  })

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
