/**
 * Checks for redeeming an invite link that is linked to a placeholder member
 * slot (redeemInvitation in app/actions/invitations.ts). No test runner, repo
 * convention. Run with:
 *
 *   npx tsx src/lib/invitation-redeem.test.ts
 *
 * The real action runs against an in-memory fake of the service-role client
 * (src/lib/testing/fake-supabase.ts). The signed-in user comes from a fake of
 * src/utils/supabase/server.ts. `accept_invitation` is modelled on its SQL in
 * drizzle/0017; when it is absent the action takes its fallback path.
 *
 * Covers both paths a placeholder-linked redeem can take:
 *   - the database function joins the user, then the slot merges into the new
 *     membership (what production runs);
 *   - the fallback path claims the slot in place (same row, same id).
 * Plus: a slot reserved for another email stays pending, a second redeem is a
 * no-op, and an expired link changes nothing. Exits 1 if any check fails.
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId, type Row } from './testing/fake-supabase'

// --- Module fakes (must be in place before the action is loaded) ------------

type FakeUser = { id: string; email: string; user_metadata: Record<string, unknown> }
let currentUser: FakeUser | null = null
let fake: FakeSupabase = newDatabase()

const dbProxy = new Proxy({} as Record<string | symbol, unknown>, {
  get(_t, property) {
    const value = Reflect.get(fake, property)
    return typeof value === 'function' ? value.bind(fake) : value
  },
})

function stubModule(request: string, exports: Record<string, unknown>) {
  const path = require.resolve(request)
  require.cache[path] = {
    id: path,
    filename: path,
    loaded: true,
    exports,
  } as unknown as NodeJS.Module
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
const { redeemInvitation } = require('../../app/actions/invitations') as typeof import('../../app/actions/invitations')

// --- Schema (columns the app reads and writes) -------------------------------

function newDatabase(): FakeSupabase {
  const db = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_members: {
      columns: [
        'id', 'league_id', 'user_id', 'role', 'team_name', 'status', 'joined_at',
        'is_placeholder', 'placeholder_name', 'placeholder_email', 'placeholder_notes', 'claimed_at',
      ],
      unique: [['league_id', 'user_id']],
    },
    invitations: {
      columns: [
        'id', 'league_id', 'token', 'created_by', 'expires_at', 'max_uses', 'use_count',
        'revoked_at', 'created_at', 'placeholder_member_id',
      ],
      unique: [['token']],
    },
    activity_events: {
      columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'],
    },
    financial_obligations: { columns: ['id', 'league_id', 'member_id', 'amount', 'deleted_at'] },
    poll_votes: { columns: ['id', 'poll_id', 'member_id'], unique: [['poll_id', 'member_id']] },
    member_permission_overrides: { columns: ['id', 'member_id'] },
    member_roles: { columns: ['id', 'member_id'] },
    disputes: { columns: ['id', 'raised_by'] },
    announcement_reads: { columns: ['id', 'announcement_id', 'member_id'] },
    season_records: { columns: ['id', 'champion_member_id', 'runner_up_member_id'] },
    league_awards: { columns: ['id', 'member_id'] },
  })
  db.rpcs.accept_invitation = acceptInvitation
  return db
}

/** JS model of public.accept_invitation (drizzle/0017). */
function acceptInvitation(args: Record<string, unknown>, db: FakeSupabase) {
  const invalid = { data: [{ status: 'invalid', league_id: null, league_name: null }], error: null }
  const inv = db.tables.invitations.find((r) => r.token === args.p_token)
  if (!inv) return invalid
  if (inv.revoked_at || new Date(inv.expires_at as string) <= new Date()) return invalid
  if (inv.max_uses != null && (inv.use_count as number) >= (inv.max_uses as number)) return invalid
  const league = db.tables.leagues.find((r) => r.id === inv.league_id)
  if (!league) return invalid
  const ok = (status: string) => ({
    data: [{ status, league_id: league.id, league_name: league.name }],
    error: null,
  })
  const member = db.tables.league_members.find(
    (r) => r.league_id === inv.league_id && r.user_id === args.p_user_id,
  )
  if (member?.status === 'active') return ok('already_member')
  if (member) member.status = 'active'
  else db.seed('league_members', memberDefaults({ league_id: inv.league_id, user_id: args.p_user_id }))
  inv.use_count = (inv.use_count as number) + 1
  return ok('joined')
}

function memberDefaults(row: Row): Row {
  return {
    role: 'member',
    team_name: null,
    status: 'active',
    joined_at: new Date().toISOString(),
    is_placeholder: false,
    placeholder_name: null,
    placeholder_email: null,
    placeholder_notes: null,
    claimed_at: null,
    ...row,
  }
}

// --- Fixture -----------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000

function setup(options: { slotEmail?: string | null; expired?: boolean; withRpc?: boolean } = {}) {
  fake = newDatabase()
  if (options.withRpc === false) delete fake.rpcs.accept_invitation

  const commissioner = fakeId()
  const league = fake.seed('leagues', { name: 'Test League', commissioner_id: commissioner })
  fake.seed('league_members', memberDefaults({ league_id: league.id, user_id: commissioner, role: 'commissioner' }))
  const slot = fake.seed(
    'league_members',
    memberDefaults({
      league_id: league.id,
      user_id: null,
      is_placeholder: true,
      placeholder_name: 'Reserved Rick',
      placeholder_email: options.slotEmail ?? null,
      team_name: 'Rick Rolls',
    }),
  )
  const obligation = fake.seed('financial_obligations', {
    league_id: league.id,
    member_id: slot.id,
    amount: '50.00',
    deleted_at: null,
  })
  const vote = fake.seed('poll_votes', { poll_id: fakeId(), member_id: slot.id })
  const invitation = fake.seed('invitations', {
    league_id: league.id,
    token: fakeId(),
    created_by: commissioner,
    expires_at: new Date(Date.now() + (options.expired ? -DAY : 7 * DAY)).toISOString(),
    max_uses: 1,
    use_count: 0,
    revoked_at: null,
    placeholder_member_id: slot.id,
  })
  currentUser = { id: fakeId(), email: 'rick@example.com', user_metadata: { full_name: 'Rick' } }
  return { league, slot, obligation, vote, invitation, user: currentUser }
}

const membersOf = (userId: string) => fake.tables.league_members.filter((r) => r.user_id === userId)
const rowById = (id: unknown) => fake.tables.league_members.find((r) => r.id === id)
const events = (type: string) => fake.tables.activity_events.filter((e) => e.event_type === type)

// --- Checks ------------------------------------------------------------------

let failures = 0
let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL  ${name}`)
    console.error(err)
  }
}

async function main() {
  await check('database path: joins and merges the slot into the new membership', async () => {
    const f = setup()
    const result = await redeemInvitation(f.invitation.token as string)
    assert.ok('ok' in result && result.ok, `expected ok, got ${JSON.stringify(result)}`)
    assert.equal(result.leagueId, f.league.id)
    assert.match(result.note ?? '', /Reserved Rick now belongs to your membership/)

    const mine = membersOf(f.user.id)
    assert.equal(mine.length, 1, 'exactly one membership row for the user')
    const member = mine[0]
    assert.equal(rowById(f.slot.id), undefined, 'slot row deleted')
    assert.equal(f.obligation.member_id, member.id, 'obligation moved to the member')
    assert.equal(f.vote.member_id, member.id, 'poll vote moved to the member')
    assert.equal(member.team_name, 'Rick Rolls', 'team name inherited from the slot')
    assert.equal(f.invitation.placeholder_member_id, null, 'invite unlinked from the slot')
    assert.equal(f.invitation.use_count, 1, 'one use burned')
    assert.equal(events('member_joined').length, 1)
    assert.equal(events('member_placeholder_merged').length, 1)
  })

  await check('database path: redeeming again is a no-op', async () => {
    const f = setup()
    f.invitation.max_uses = null
    await redeemInvitation(f.invitation.token as string)
    const again = await redeemInvitation(f.invitation.token as string)
    assert.ok('ok' in again && again.ok && again.alreadyMember, JSON.stringify(again))
    assert.equal(membersOf(f.user.id).length, 1)
    assert.equal(f.invitation.use_count, 1, 'no second use burned')
    assert.equal(events('member_joined').length, 1)
  })

  await check('fallback path: claims the slot in place (same row id)', async () => {
    const f = setup({ withRpc: false })
    // PostgREST reports an absent function as PGRST202; the action's fallback
    // switch is 42883, so model that code here.
    fake.rpcs.accept_invitation = () => ({
      data: null,
      error: { code: '42883', message: 'function public.accept_invitation does not exist' },
    })
    const result = await redeemInvitation(f.invitation.token as string)
    assert.ok('ok' in result && result.ok, `expected ok, got ${JSON.stringify(result)}`)
    assert.match(result.note ?? '', /reserved for Reserved Rick is now your membership/)

    const mine = membersOf(f.user.id)
    assert.equal(mine.length, 1)
    assert.equal(mine[0].id, f.slot.id, 'the slot row became the membership')
    assert.equal(mine[0].is_placeholder, false)
    assert.ok(mine[0].claimed_at, 'claimed_at stamped')
    assert.equal(f.obligation.member_id, f.slot.id, 'obligation stays on the same row')
    assert.equal(f.invitation.use_count, 1, 'one use burned')
    assert.equal(events('member_joined').length, 1)
  })

  await check('slot reserved for another email stays pending', async () => {
    const f = setup({ slotEmail: 'someone-else@example.com' })
    const result = await redeemInvitation(f.invitation.token as string)
    assert.ok('ok' in result && result.ok, JSON.stringify(result))
    assert.match(result.note ?? '', /stays pending/)
    const slot = rowById(f.slot.id)
    assert.ok(slot, 'slot still exists')
    assert.equal(slot.is_placeholder, true)
    assert.equal(slot.user_id, null)
    assert.equal(f.obligation.member_id, f.slot.id, 'obligation not moved')
    assert.equal(f.invitation.placeholder_member_id, f.slot.id, 'invite still linked')
    assert.equal(membersOf(f.user.id).length, 1, 'user still joined')
  })

  await check('expired linked invite changes nothing', async () => {
    const f = setup({ expired: true })
    const result = await redeemInvitation(f.invitation.token as string)
    assert.ok('error' in result && result.error, JSON.stringify(result))
    assert.equal(membersOf(f.user.id).length, 0)
    assert.equal(rowById(f.slot.id)?.is_placeholder, true)
    assert.equal(f.invitation.use_count, 0)
  })

  await check('signed-out user is refused before any write', async () => {
    const f = setup()
    currentUser = null
    const writesBefore = fake.log.filter((l) => l.op !== 'select').length
    const result = await redeemInvitation(f.invitation.token as string)
    assert.ok('error' in result && /signed in/.test(result.error ?? ''), JSON.stringify(result))
    assert.equal(fake.log.filter((l) => l.op !== 'select').length, writesBefore)
    assert.equal(rowById(f.slot.id)?.is_placeholder, true)
  })

  if (failures > 0) {
    console.error(`invitation-redeem: ${failures} of ${passed + failures} checks failed`)
    process.exit(1)
  }
  console.log(`invitation-redeem: ${passed} checks passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
