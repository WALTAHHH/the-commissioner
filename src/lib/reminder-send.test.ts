/**
 * Checks for sendDueReminders (app/actions/finances.ts) and its limits under
 * concurrent calls. No test runner, repo convention. Run with:
 *
 *   npx tsx src/lib/reminder-send.test.ts
 *
 * The real action runs against the in-memory fake client
 * (src/lib/testing/fake-supabase.ts), with email and the signed-in user
 * faked. `reserve_dues_reminder` is modelled on drizzle/0019: the fake runs
 * each rpc call to completion before the next, as the function's per-league
 * lock does. The SQL itself was checked against a real Postgres separately
 * (see the PR that added drizzle/0019). Exits 1 if any check fails.
 */
import assert from 'node:assert/strict'
import { FakeSupabase, fakeId, type Row } from './testing/fake-supabase'
import { REMINDER_LEAGUE_DAILY_CAP } from './reminder-limits'

// --- Module fakes (before the action is loaded) ------------------------------

let currentUser: { id: string; email: string } | null = null
let fake: FakeSupabase
const sentTo: string[] = []
let failNextSend = false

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
stubModule('./email', {
  sendEmail: async ({ to }: { to: string }) => {
    // Yield first, so concurrent calls interleave the way real sends do.
    await new Promise((resolve) => setTimeout(resolve, 1))
    if (failNextSend) {
      failNextSend = false
      throw new Error('send failed')
    }
    sentTo.push(to)
    return { id: fakeId() }
  },
})
stubModule('next/headers', {
  headers: async () => new Map<string, string>(),
  cookies: async () => ({ getAll: () => [], set: () => undefined }),
})

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { sendDueReminders } = require('../../app/actions/finances') as typeof import('../../app/actions/finances')

// --- Fixture -----------------------------------------------------------------

/** JS model of public.reserve_dues_reminder (drizzle/0019). */
function reserveDuesReminder(args: Record<string, unknown>, db: FakeSupabase) {
  const since = new Date(Date.now() - (args.p_window_hours as number) * 3600 * 1000).toISOString()
  const recent = db.tables.activity_events.filter(
    (e) =>
      e.league_id === args.p_league_id &&
      e.event_type === 'dues_reminder_sent' &&
      (e.created_at as string) >= since,
  )
  const row = (status: string, eventId: unknown = null) => ({
    data: [{ status, event_id: eventId }],
    error: null,
  })
  if (recent.some((e) => (e.metadata as Row | null)?.obligationId === args.p_obligation_id)) {
    return row('cooldown')
  }
  if (recent.length >= (args.p_league_cap as number)) return row('league_cap')
  const event = db.seed('activity_events', {
    league_id: args.p_league_id,
    actor_id: args.p_actor_id,
    event_type: 'dues_reminder_sent',
    description: 'Sent a dues reminder',
    metadata: { obligationId: args.p_obligation_id },
  })
  return row('reserved', event.id)
}

function setup(options: { obligations?: number; rpc?: 'present' | 'missing' | 'broken' } = {}) {
  fake = new FakeSupabase({
    leagues: { columns: ['id', 'name', 'commissioner_id', 'created_at'] },
    league_members: {
      columns: [
        'id', 'league_id', 'user_id', 'role', 'team_name', 'status', 'joined_at',
        'is_placeholder', 'placeholder_name', 'placeholder_email',
      ],
    },
    financial_obligations: {
      columns: [
        'id', 'league_id', 'member_id', 'category_id', 'amount', 'description', 'due_date',
        'payment_instructions', 'created_by', 'created_at', 'updated_at', 'deleted_at',
      ],
    },
    financial_payments: {
      columns: ['id', 'obligation_id', 'amount', 'recorded_by', 'recorded_at', 'notes', 'status'],
    },
    activity_events: {
      columns: ['id', 'league_id', 'actor_id', 'event_type', 'description', 'metadata', 'created_at'],
    },
  })
  const rpc = options.rpc ?? 'present'
  if (rpc === 'present') fake.rpcs.reserve_dues_reminder = reserveDuesReminder
  if (rpc === 'broken') {
    fake.rpcs.reserve_dues_reminder = () => ({
      data: null,
      error: { code: '57014', message: 'canceling statement due to statement timeout' },
    })
  }
  sentTo.length = 0
  failNextSend = false

  const commissioner = { id: fakeId(), email: 'boss@example.com' }
  currentUser = commissioner
  const league = fake.seed('leagues', { name: 'Test League', commissioner_id: commissioner.id })
  const obligations: Row[] = []
  for (let i = 0; i < (options.obligations ?? 1); i++) {
    const member = fake.seed('league_members', {
      league_id: league.id,
      user_id: null,
      role: 'member',
      team_name: null,
      status: 'active',
      joined_at: new Date().toISOString(),
      is_placeholder: true,
      placeholder_name: `Member ${i}`,
      placeholder_email: `member${i}@example.com`,
    })
    obligations.push(
      fake.seed('financial_obligations', {
        league_id: league.id,
        member_id: member.id,
        category_id: null,
        amount: '50.00',
        description: 'Dues',
        due_date: null,
        payment_instructions: null,
        created_by: commissioner.id,
        updated_at: new Date().toISOString(),
        deleted_at: null,
      }),
    )
  }
  return { league, obligations, commissioner }
}

const reminderEvents = () =>
  fake.tables.activity_events.filter((e) => e.event_type === 'dues_reminder_sent')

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
  await check('sends one reminder and records one event', async () => {
    const { league, obligations } = setup()
    const result = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.deepEqual(result, { sent: 1, skipped: 0, failed: 0 })
    assert.deepEqual(sentTo, ['member0@example.com'])
    assert.equal(reminderEvents().length, 1)
  })

  await check('same obligation again in the window: cooldown, no email', async () => {
    const { league, obligations } = setup()
    await sendDueReminders(league.id as string, obligations[0].id as string)
    const again = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.equal(again.limited, 'cooldown')
    assert.equal(sentTo.length, 1)
    assert.equal(reminderEvents().length, 1)
  })

  await check(`concurrent calls for ${REMINDER_LEAGUE_DAILY_CAP + 5} obligations send exactly ${REMINDER_LEAGUE_DAILY_CAP}`, async () => {
    const { league, obligations } = setup({ obligations: REMINDER_LEAGUE_DAILY_CAP + 5 })
    const results = await Promise.all(
      obligations.map((o) => sendDueReminders(league.id as string, o.id as string)),
    )
    assert.equal(sentTo.length, REMINDER_LEAGUE_DAILY_CAP)
    assert.equal(reminderEvents().length, REMINDER_LEAGUE_DAILY_CAP)
    assert.equal(results.filter((r) => r.limited === 'league_cap').length, 5)
  })

  await check('concurrent calls for one obligation send exactly one', async () => {
    const { league, obligations } = setup()
    const results = await Promise.all(
      Array.from({ length: 10 }, () => sendDueReminders(league.id as string, obligations[0].id as string)),
    )
    assert.equal(sentTo.length, 1)
    assert.equal(results.filter((r) => r.limited === 'cooldown').length, 9)
  })

  await check('failed send gives the slot back', async () => {
    const { league, obligations } = setup()
    failNextSend = true
    const first = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.deepEqual(first, { sent: 0, skipped: 0, failed: 1 })
    assert.equal(reminderEvents().length, 0, 'reservation deleted')
    const retry = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.equal(retry.sent, 1)
    assert.equal(reminderEvents().length, 1)
  })

  await check('member with no email: skipped, no slot used', async () => {
    const { league, obligations } = setup()
    fake.tables.league_members[0].placeholder_email = null
    const result = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.deepEqual(result, { sent: 0, skipped: 1, failed: 0 })
    assert.equal(reminderEvents().length, 0)
  })

  await check('database error on the reservation: nothing sent', async () => {
    const { league, obligations } = setup({ rpc: 'broken' })
    const result = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.ok(result.error, JSON.stringify(result))
    assert.equal(sentTo.length, 0)
    assert.equal(reminderEvents().length, 0)
  })

  await check('function not in the database yet: older check still limits', async () => {
    const { league, obligations } = setup({ rpc: 'missing' })
    const first = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.equal(first.sent, 1)
    assert.equal(reminderEvents().length, 1)
    const again = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.equal(again.limited, 'cooldown')
    assert.equal(sentTo.length, 1)
  })

  await check('not the commissioner: refused, nothing sent', async () => {
    const { league, obligations } = setup()
    currentUser = { id: fakeId(), email: 'member@example.com' }
    const result = await sendDueReminders(league.id as string, obligations[0].id as string)
    assert.match(result.error ?? '', /not authorized/)
    assert.equal(sentTo.length, 0)
    assert.equal(reminderEvents().length, 0)
  })

  if (failures > 0) {
    console.error(`reminder-send: ${failures} of ${passed + failures} checks failed`)
    process.exit(1)
  }
  console.log(`reminder-send: ${passed} checks passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
