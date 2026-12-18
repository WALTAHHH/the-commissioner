/**
 * Checks for hall of fame sharing (app/actions/hall-of-fame.ts) and the
 * public loader, against the in-memory fake database. No test runner:
 *
 *   npx tsx src/lib/hall-of-fame-actions.test.ts
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId } from './testing/fake-supabase'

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
const { setHallOfFameSharing } = require('../../app/actions/hall-of-fame') as typeof import('../../app/actions/hall-of-fame')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { loadPublicHallOfFame, loadHallOfFameSharing } = require('./hall-of-fame') as typeof import('./hall-of-fame')

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`  ok  ${name}`)
}

function setup() {
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at', 'hall_of_fame_token'] },
    league_members: { columns: ['id', 'league_id', 'user_id', 'role', 'team_name', 'placeholder_name', 'placeholder_email', 'status'] },
    season_records: { columns: ['id', 'league_id', 'season_year', 'champion_member_id', 'champion_team_name', 'runner_up_member_id', 'notes', 'created_by', 'created_at'] },
    league_awards: { columns: ['id', 'league_id', 'season_year', 'member_id', 'award_name', 'description', 'created_by', 'created_at'] },
    activity_events: { columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'] },
  })
  const commissioner = { id: fakeId() }
  const league = fake.seed('leagues', { name: 'Dynasty Bros', commissioner_id: commissioner.id, hall_of_fame_token: null })
  const champ = fake.seed('league_members', { league_id: league.id, user_id: null, role: 'member', team_name: 'Gronk Shots', placeholder_name: 'Jane Private', placeholder_email: 'jane@example.com', status: 'active' })
  fake.seed('season_records', { league_id: league.id, season_year: 2025, champion_member_id: champ.id, champion_team_name: 'Gronk Shots (Jane Private)', runner_up_member_id: null, notes: 'paid $600 via Venmo', created_by: commissioner.id })
  fake.seed('league_awards', { league_id: league.id, season_year: 2025, member_id: champ.id, award_name: 'MVP', description: 'private joke', created_by: commissioner.id })
  return { commissioner, league: league as { id: string } }
}

async function main() {
  console.log('hall-of-fame-actions')

  await check('the commissioner turns sharing on and gets a working link', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const r = await setHallOfFameSharing(league.id, true)
    assert.equal(r.error, null)
    assert.ok(r.token)
    const hof = await loadPublicHallOfFame(r.token!)
    assert.ok(hof)
    assert.equal(hof!.leagueName, 'Dynasty Bros')
    assert.equal(hof!.seasons[0].champion, 'Gronk Shots')
    assert.equal(fake.tables.activity_events.length, 1)
  })

  await check('the public view leaks no names, emails, notes or descriptions', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const r = await setHallOfFameSharing(league.id, true)
    const json = JSON.stringify(await loadPublicHallOfFame(r.token!))
    for (const secret of ['Jane', 'jane@example.com', 'Venmo', '600', 'private joke', commissioner.id, league.id]) {
      assert.ok(!json.includes(secret), `leaked ${secret}`)
    }
  })

  await check('turning sharing off kills the old link; on again makes a new one', async () => {
    const { commissioner, league } = setup()
    currentUser = commissioner
    const first = await setHallOfFameSharing(league.id, true)
    const off = await setHallOfFameSharing(league.id, false)
    assert.equal(off.token, null)
    assert.equal(await loadPublicHallOfFame(first.token!), null)
    assert.deepEqual(await loadHallOfFameSharing(league.id), { status: 'off' })
    const second = await setHallOfFameSharing(league.id, true)
    assert.notEqual(second.token, first.token)
    assert.ok(await loadPublicHallOfFame(second.token!))
  })

  await check('someone who is not the commissioner cannot turn sharing on', async () => {
    const { league } = setup()
    currentUser = { id: fakeId() }
    const r = await setHallOfFameSharing(league.id, true)
    assert.match(r.error ?? '', /Only the commissioner/)
    assert.equal(fake.tables.leagues[0].hall_of_fame_token, null)
  })

  await check('an active member with the commissioner role can share, as the History page shows them the card', async () => {
    const { league } = setup()
    const coOwner = { id: fakeId() }
    fake.seed('league_members', { league_id: league.id, user_id: coOwner.id, role: 'commissioner', team_name: 'X', placeholder_name: null, placeholder_email: null, status: 'active' })
    currentUser = coOwner
    const r = await setHallOfFameSharing(league.id, true)
    assert.equal(r.error, null)
  })

  await check('a signed-out caller cannot change sharing', async () => {
    const { league } = setup()
    currentUser = null
    const r = await setHallOfFameSharing(league.id, true)
    assert.ok(r.error)
    assert.equal(fake.tables.leagues[0].hall_of_fame_token, null)
  })

  await check('a made-up or malformed token finds nothing', async () => {
    setup()
    assert.equal(await loadPublicHallOfFame('A'.repeat(24)), null)
    assert.equal(await loadPublicHallOfFame('nope'), null)
  })

  console.log(`hall-of-fame-actions: ${passed} checks passed`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
