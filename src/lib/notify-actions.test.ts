/**
 * Checks for the member email actions (app/actions/notify.ts). No test
 * runner, repo convention:
 *
 *   npx tsx src/lib/notify-actions.test.ts
 *
 * The real actions run against the in-memory fake client
 * (src/lib/testing/fake-supabase.ts) with the signed-in user, the auth admin
 * lookup and the email transport faked. Nothing is really sent.
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId, type Row } from './testing/fake-supabase'

let currentUser: { id: string } | null = null
let fake: FakeSupabase
let emails: Record<string, string> = {}
let sent: { to: string; subject: string; html: string }[][] = []
let sendMode: 'ok' | 'fail' | 'partial' = 'ok'

const authStub = {
  admin: {
    getUserById: async (id: string) =>
      emails[id]
        ? { data: { user: { id, email: emails[id], user_metadata: { full_name: 'Sam Member' } } }, error: null }
        : { data: { user: null }, error: { message: 'not found' } },
  },
}

const dbProxy = new Proxy({} as Record<string | symbol, unknown>, {
  get(_t, property) {
    if (property === 'auth') return authStub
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
  headers: async () => new Map<string, string>([['origin', 'https://app.test']]),
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
})
stubModule('./email', {
  sendEmail: async () => ({ id: 'x' }),
  sendEmailBatch: async (messages: { to: string; subject: string; html: string }[]) => {
    if (sendMode === 'fail') throw new Error('refused')
    sent.push(messages)
    return sendMode === 'partial' ? { accepted: 1, incomplete: true } : { accepted: messages.length }
  },
})

// eslint-disable-next-line @typescript-eslint/no-require-imports
const notify = require('../../app/actions/notify') as typeof import('../../app/actions/notify')

let passed = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`  ok  ${name}`)
}

function setup(opts: { withColumns?: boolean } = {}) {
  const withColumns = opts.withColumns ?? true
  emails = {}
  sent = []
  sendMode = 'ok'
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_members: {
      columns: [
        'id', 'league_id', 'user_id', 'role', 'status', 'is_placeholder', 'placeholder_name', 'placeholder_email',
        ...(withColumns ? ['email_updates'] : []),
      ],
    },
    announcements: {
      columns: ['id', 'league_id', 'title', 'body', 'deleted_at', 'created_at', ...(withColumns ? ['emailed_at'] : [])],
    },
    polls: {
      columns: ['id', 'league_id', 'title', 'description', 'status', 'closes_at', 'created_at', ...(withColumns ? ['emailed_at'] : [])],
    },
    activity_events: {
      columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'],
    },
  })
  const commissioner = { id: fakeId() }
  const co = { id: fakeId() }
  const treasurer = { id: fakeId() }
  const member = { id: fakeId() }
  const quiet = { id: fakeId() }
  const league = fake.seed('leagues', { name: 'Dynasty', commissioner_id: commissioner.id })
  const other = fake.seed('leagues', { name: 'Other', commissioner_id: member.id })
  const base = { league_id: league.id, status: 'active', is_placeholder: false, placeholder_name: null, placeholder_email: null }
  const extra = (on: boolean) => (withColumns ? { email_updates: on } : {})
  fake.seed('league_members', { ...base, ...extra(true), user_id: commissioner.id, role: 'commissioner' })
  fake.seed('league_members', { ...base, ...extra(true), user_id: co.id, role: 'co_commissioner' })
  fake.seed('league_members', { ...base, ...extra(true), user_id: treasurer.id, role: 'treasurer' })
  fake.seed('league_members', { ...base, ...extra(true), user_id: member.id, role: 'member' })
  fake.seed('league_members', { ...base, ...extra(false), user_id: quiet.id, role: 'member' })
  fake.seed('league_members', { ...base, ...extra(true), user_id: fakeId(), role: 'member', status: 'removed' })
  for (const u of [commissioner, co, treasurer, member, quiet]) emails[u.id] = `${u.id}@x.test`
  const announcement = fake.seed('announcements', {
    league_id: league.id, title: 'Draft night', body: 'Be there', deleted_at: null, ...(withColumns ? { emailed_at: null } : {}),
  })
  const poll = fake.seed('polls', {
    league_id: league.id, title: 'Keepers?', description: null, status: 'open', closes_at: null,
    ...(withColumns ? { emailed_at: null } : {}),
  })
  return { commissioner, co, treasurer, member, quiet, league, other, announcement, poll }
}

function recipients(): string[] {
  return sent.flat().map((m) => m.to).sort()
}

async function main() {
  console.log('notify-actions')

  await check('the commissioner emails an announcement to every active member but themselves', async () => {
    const s = setup()
    currentUser = s.commissioner
    const result = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.equal(result.error, undefined)
    assert.equal(result.sent, 3)
    assert.deepEqual(recipients(), [s.co, s.treasurer, s.member].map((u) => `${u.id}@x.test`).sort())
    assert.ok(fake.tables.announcements[0].emailed_at, 'emailed_at is set')
    assert.ok(sent[0][0].html.includes('https://app.test/leagues/'), 'the email links back to the league')
    assert.equal(
      fake.tables.activity_events.filter((e: Row) => e.event_type === 'announcement_emailed').length,
      1,
    )
  })

  await check('the same announcement cannot be emailed twice', async () => {
    const s = setup()
    currentUser = s.commissioner
    await notify.emailAnnouncementToMembers(s.announcement.id as string)
    const again = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.match(again.error ?? '', /already emailed/)
    assert.equal(sent.length, 1)
  })

  await check('a co-commissioner may email; a treasurer, a member and a stranger may not', async () => {
    const s = setup()
    currentUser = s.treasurer
    assert.ok((await notify.emailAnnouncementToMembers(s.announcement.id as string)).error)
    currentUser = s.member
    assert.ok((await notify.emailAnnouncementToMembers(s.announcement.id as string)).error)
    currentUser = { id: fakeId() }
    assert.ok((await notify.emailAnnouncementToMembers(s.announcement.id as string)).error)
    assert.equal(sent.length, 0)
    assert.equal(fake.tables.announcements[0].emailed_at, null)
    currentUser = s.co
    const ok = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.equal(ok.sent, 3)
  })

  await check('the commissioner of another league cannot email this one', async () => {
    const s = setup()
    currentUser = s.member // commissioner of `other`, plain member here
    const r = await notify.emailPollToMembers(s.poll.id as string)
    assert.ok(r.error)
    assert.equal(sent.length, 0)
  })

  await check('signed-out callers and bad ids are refused', async () => {
    const s = setup()
    currentUser = null
    assert.ok((await notify.emailAnnouncementToMembers(s.announcement.id as string)).error)
    currentUser = s.commissioner
    assert.ok((await notify.emailAnnouncementToMembers('nope')).error)
    assert.equal(sent.length, 0)
  })

  await check('a refused send releases the claim so it can be retried', async () => {
    const s = setup()
    currentUser = s.commissioner
    sendMode = 'fail'
    const r = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.match(r.error ?? '', /Nothing was sent/)
    assert.equal(fake.tables.announcements[0].emailed_at, null)
    sendMode = 'ok'
    assert.equal((await notify.emailAnnouncementToMembers(s.announcement.id as string)).sent, 3)
  })

  await check('a part-sent batch keeps the claim, so nobody is emailed twice', async () => {
    const s = setup()
    currentUser = s.commissioner
    sendMode = 'partial'
    const r = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.equal(r.incomplete, true)
    assert.ok(fake.tables.announcements[0].emailed_at)
    sendMode = 'ok'
    assert.match((await notify.emailAnnouncementToMembers(s.announcement.id as string)).error ?? '', /already/)
  })

  await check('an open poll is emailed once; a closed poll is refused', async () => {
    const s = setup()
    currentUser = s.commissioner
    const r = await notify.emailPollToMembers(s.poll.id as string)
    assert.equal(r.sent, 3)
    assert.ok(sent[0][0].subject.startsWith('New vote: Keepers?'))
    const timed = fake.seed('polls', {
      league_id: s.league.id, title: 'Timed', description: null, status: 'open', closes_at: '2026-12-24T00:00:00Z', emailed_at: null,
    })
    await notify.emailPollToMembers(timed.id as string)
    assert.ok(sent[1][0].html.includes('Wed, Dec 23, 4:00 PM PT'), 'closing time shown in US Pacific')
    assert.match((await notify.emailPollToMembers(s.poll.id as string)).error ?? '', /already/)
    const closed = fake.seed('polls', {
      league_id: s.league.id, title: 'Old', description: null, status: 'closed', closes_at: null, emailed_at: null,
    })
    assert.match((await notify.emailPollToMembers(closed.id as string)).error ?? '', /closed/)
    const lapsed = fake.seed('polls', {
      league_id: s.league.id, title: 'Lapsed', description: null, status: 'open', closes_at: '2020-01-01T00:00:00Z', emailed_at: null,
    })
    assert.match((await notify.emailPollToMembers(lapsed.id as string)).error ?? '', /closed/)
  })

  await check('before the database update, sending says so and nothing goes out', async () => {
    const s = setup({ withColumns: false })
    currentUser = s.commissioner
    const r = await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.match(r.error ?? '', /database update/)
    assert.equal(sent.length, 0)
  })

  await check('a member switches their own emails off and back on, and only their own', async () => {
    const s = setup()
    currentUser = s.member
    assert.equal((await notify.setMyEmailUpdates(s.league.id as string, false)).error, undefined)
    const rows = fake.tables.league_members
    assert.equal(rows.find((r: Row) => r.user_id === s.member.id)!.email_updates, false)
    assert.equal(rows.filter((r: Row) => r.email_updates === false).length, 2, 'only the caller and the quiet member are off')
    currentUser = s.commissioner
    await notify.emailAnnouncementToMembers(s.announcement.id as string)
    assert.deepEqual(recipients(), [s.co, s.treasurer].map((u) => `${u.id}@x.test`).sort())
    currentUser = s.member
    await notify.setMyEmailUpdates(s.league.id as string, true)
    assert.equal(rows.find((r: Row) => r.user_id === s.member.id)!.email_updates, true)
  })

  await check('a non-member cannot set email preferences in a league', async () => {
    const s = setup()
    currentUser = { id: fakeId() }
    assert.ok((await notify.setMyEmailUpdates(s.league.id as string, false)).error)
    currentUser = null
    assert.ok((await notify.setMyEmailUpdates(s.league.id as string, false)).error)
    assert.equal(fake.tables.league_members.filter((r: Row) => r.email_updates === false).length, 1)
  })

  console.log(`notify-actions: ${passed} checks passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
