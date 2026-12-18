/**
 * Checks for setMemberRole (app/actions/members.ts): only the league's
 * commissioner may give a member a helper role. No test runner:
 *
 *   npx tsx src/lib/member-roles-actions.test.ts
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId, type Row } from './testing/fake-supabase'

let currentUser: { id: string } | null = null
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
stubModule('next/cache', { revalidatePath: () => undefined })
stubModule('next/headers', {
  headers: async () => new Map<string, string>(),
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
})

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { setMemberRole } = require('../../app/actions/members') as typeof import('../../app/actions/members')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { capabilities } = require('./auth/authorize') as typeof import('./auth/authorize')

let passed = 0
async function check(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`  ok  ${name}`)
}

function setup() {
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_members: { columns: ['id', 'league_id', 'user_id', 'role', 'status', 'team_name'] },
    activity_events: { columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'] },
  })
  const commissioner = { id: fakeId() }
  const league = fake.seed('leagues', { name: 'L', commissioner_id: commissioner.id })
  const other = fake.seed('leagues', { name: 'Other', commissioner_id: fakeId() })
  const own = fake.seed('league_members', { league_id: league.id, user_id: commissioner.id, role: 'commissioner', status: 'active' })
  const pat = { id: fakeId() }
  const patRow = fake.seed('league_members', { league_id: league.id, user_id: pat.id, role: 'member', status: 'active' })
  const co = { id: fakeId() }
  fake.seed('league_members', { league_id: league.id, user_id: co.id, role: 'co_commissioner', status: 'active' })
  const outsider = fake.seed('league_members', { league_id: other.id, user_id: fakeId(), role: 'member', status: 'active' })
  return { commissioner, league, own, pat, patRow, co, outsider }
}

const form = (f: Record<string, unknown>) => {
  const d = new FormData()
  for (const [k, v] of Object.entries(f)) d.set(k, String(v))
  return d
}

async function main() {
  console.log('member-roles-actions')

  await check('the commissioner makes a member treasurer, and it is logged', async () => {
    const t = setup()
    currentUser = t.commissioner
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.patRow.id, role: 'treasurer' }))
    assert.deepEqual(r, { role: 'treasurer' })
    assert.equal((fake.tables.league_members.find((m) => m.id === t.patRow.id) as Row).role, 'treasurer')
    assert.equal(fake.tables.activity_events[0].event_type, 'member_role_changed')
  })

  await check('a co-commissioner cannot change roles', async () => {
    const t = setup()
    currentUser = t.co
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.patRow.id, role: 'co_commissioner' }))
    assert.match(r.error ?? '', /Only the commissioner/)
    assert.equal((fake.tables.league_members.find((m) => m.id === t.patRow.id) as Row).role, 'member')
  })

  await check('a member cannot promote themselves', async () => {
    const t = setup()
    currentUser = t.pat
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.patRow.id, role: 'co_commissioner' }))
    assert.ok(r.error)
    assert.equal((fake.tables.league_members.find((m) => m.id === t.patRow.id) as Row).role, 'member')
  })

  await check('nobody can be made commissioner here', async () => {
    const t = setup()
    currentUser = t.commissioner
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.patRow.id, role: 'commissioner' }))
    assert.ok(r.error)
    assert.equal((fake.tables.league_members.find((m) => m.id === t.patRow.id) as Row).role, 'member')
  })

  await check("the commissioner's own row cannot be changed", async () => {
    const t = setup()
    currentUser = t.commissioner
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.own.id, role: 'member' }))
    assert.ok(r.error)
    assert.equal((fake.tables.league_members.find((m) => m.id === t.own.id) as Row).role, 'commissioner')
  })

  await check("a member of another league cannot be changed through this league's id", async () => {
    const t = setup()
    currentUser = t.commissioner
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.outsider.id, role: 'treasurer' }))
    assert.match(r.error ?? '', /not found/)
    assert.equal((fake.tables.league_members.find((m) => m.id === t.outsider.id) as Row).role, 'member')
  })

  await check('a removed member cannot be given a role', async () => {
    const t = setup()
    ;(fake.tables.league_members.find((m) => m.id === t.patRow.id) as Row).status = 'removed'
    currentUser = t.commissioner
    const r = await setMemberRole(form({ leagueId: t.league.id, memberId: t.patRow.id, role: 'treasurer' }))
    assert.ok(r.error)
  })

  await check('page capabilities follow the role table', () => {
    assert.deepEqual(capabilities({ isCommissioner: true, activeRole: 'commissioner' }), { canManageMoney: true, canManageLeague: true })
    assert.deepEqual(capabilities({ isCommissioner: false, activeRole: 'co_commissioner' }), { canManageMoney: true, canManageLeague: true })
    assert.deepEqual(capabilities({ isCommissioner: false, activeRole: 'treasurer' }), { canManageMoney: true, canManageLeague: false })
    assert.deepEqual(capabilities({ isCommissioner: false, activeRole: 'member' }), { canManageMoney: false, canManageLeague: false })
    assert.deepEqual(capabilities({ isCommissioner: false, activeRole: null }), { canManageMoney: false, canManageLeague: false })
  })

  console.log(`member-roles-actions: ${passed} checks passed`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
