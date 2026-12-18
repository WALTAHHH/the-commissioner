/**
 * Checks for the key-date actions (app/actions/events.ts): only the league's
 * commissioner may add or remove a date. No test runner, repo convention:
 *
 *   npx tsx src/lib/league-events-actions.test.ts
 *
 * The real actions run against the in-memory fake client
 * (src/lib/testing/fake-supabase.ts) with the signed-in user faked.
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
const { createLeagueEvent, deleteLeagueEvent } = require('../../app/actions/events') as typeof import('../../app/actions/events')

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`  ok  ${name}`)
}

function setup() {
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_events: {
      columns: ['id', 'league_id', 'title', 'kind', 'event_date', 'notes', 'created_by', 'created_at', 'deleted_at'],
    },
    activity_events: {
      columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'],
    },
    league_members: { columns: ['id', 'league_id', 'user_id', 'role', 'status'] },
  })
  const commissioner = { id: fakeId() }
  const member = { id: fakeId() }
  const league = fake.seed('leagues', { name: 'L', commissioner_id: commissioner.id })
  const other = fake.seed('leagues', { name: 'Other', commissioner_id: member.id })
  return { commissioner, member, league, other }
}

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

const initial = { error: null, ok: false }

async function main() {
  console.log('league-events-actions')

  await check('the commissioner adds a date and it is logged', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'draft', date: '2027-08-28', title: '', notes: '' }))
    assert.deepEqual(r, { error: null, ok: true })
    assert.equal(fake.tables.league_events.length, 1)
    assert.equal(fake.tables.league_events[0].title, 'Draft')
    assert.equal(fake.tables.league_events[0].created_by, commissioner.id)
    assert.equal(fake.tables.activity_events[0].event_type, 'key_date_added')
  })

  await check('a member who is not the commissioner cannot add a date', async () => {
    const { member, league } = setup()
    currentUser = member
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'draft', date: '2027-08-28', title: '', notes: '' }))
    assert.equal(r.ok, false)
    assert.match(r.error ?? '', /Only the commissioner or a co-commissioner/)
    assert.equal(fake.tables.league_events.length, 0)
  })

  await check('a signed-out caller cannot add a date', async () => {
    const { league } = setup()
    currentUser = null
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'draft', date: '2027-08-28', title: '', notes: '' }))
    assert.equal(r.ok, false)
    assert.equal(fake.tables.league_events.length, 0)
  })

  await check('bad input is refused before any write', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'draft', date: '2027-02-30', title: '', notes: '' }))
    assert.equal(r.ok, false)
    assert.equal(fake.tables.league_events.length, 0)
  })

  await check('a missing table gives the database-update message', async () => {
    const { commissioner, league } = setup()
    fake.missingTables.add('league_events')
    currentUser = commissioner
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'draft', date: '2027-08-28', title: '', notes: '' }))
    assert.equal(r.ok, false)
    assert.match(r.error ?? '', /database update/)
  })

  await check('the commissioner removes a date (soft delete)', async () => {
    const { commissioner, league } = setup()
    const ev = fake.seed('league_events', { league_id: league.id, title: 'Draft', kind: 'draft', event_date: '2027-08-28', notes: null, created_by: commissioner.id, deleted_at: null })
    currentUser = commissioner
    await deleteLeagueEvent(form({ eventId: ev.id as string }))
    assert.ok(fake.tables.league_events[0].deleted_at)
    assert.equal(fake.tables.activity_events[0].event_type, 'key_date_removed')
  })

  await check('a member of the same league cannot remove the date', async () => {
    const { commissioner, league } = setup()
    const ev: Row = fake.seed('league_events', { league_id: league.id, title: 'Draft', kind: 'draft', event_date: '2027-08-28', notes: null, created_by: commissioner.id, deleted_at: null })
    currentUser = { id: fakeId() }
    await deleteLeagueEvent(form({ eventId: ev.id as string }))
    assert.equal(fake.tables.league_events[0].deleted_at, null)
  })

  await check('an error hands back what was typed', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const r = await createLeagueEvent(initial, form({ leagueId: league.id as string, kind: 'other', date: '2027-08-28', title: '', notes: 'bring snacks' }))
    assert.equal(r.ok, false)
    assert.deepEqual(r.values, { kind: 'other', date: '2027-08-28', title: '', notes: 'bring snacks' })
  })

  await check('a co-commissioner can add a date; a treasurer cannot', async () => {
    const { league } = setup()
    const co = { id: fakeId() }
    const treasurer = { id: fakeId() }
    fake.seed('league_members', { league_id: league.id, user_id: co.id, role: 'co_commissioner', status: 'active' })
    fake.seed('league_members', { league_id: league.id, user_id: treasurer.id, role: 'treasurer', status: 'active' })
    const fields = { leagueId: league.id as string, kind: 'draft', date: '2027-08-28', title: '', notes: '' }
    currentUser = co
    assert.equal((await createLeagueEvent(initial, form(fields))).ok, true)
    currentUser = treasurer
    assert.equal((await createLeagueEvent(initial, form(fields))).ok, false)
    assert.equal(fake.tables.league_events.length, 1)
  })

  await check("another league's commissioner cannot remove the date", async () => {
    const { commissioner, member, league } = setup()
    // `member` is the commissioner of `other`, not of `league`.
    const ev: Row = fake.seed('league_events', { league_id: league.id, title: 'Draft', kind: 'draft', event_date: '2027-08-28', notes: null, created_by: commissioner.id, deleted_at: null })
    currentUser = member
    await deleteLeagueEvent(form({ eventId: ev.id as string }))
    assert.equal(fake.tables.league_events[0].deleted_at, null)
    assert.equal(fake.tables.activity_events.length, 0)
  })

  console.log(`league-events-actions: ${passed} checks passed`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
