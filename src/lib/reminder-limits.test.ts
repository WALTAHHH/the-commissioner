/**
 * Checks for the dues-reminder limits (no test runner, repo convention).
 *
 *   npx tsx src/lib/reminder-limits.test.ts
 */
import assert from 'node:assert/strict'
import { REMINDER_LEAGUE_DAILY_CAP, readReminderReservation, reminderGate } from './reminder-limits'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'

check('no recent reminders: allowed', () => {
  assert.deepEqual(reminderGate(A, []), { ok: true })
})
check('same obligation reminded in the window: cooldown', () => {
  assert.deepEqual(reminderGate(A, [{ obligationId: A }]), { ok: false, reason: 'cooldown' })
})
check('another obligation reminded: allowed', () => {
  assert.deepEqual(reminderGate(A, [{ obligationId: B }]), { ok: true })
})
check('league at the cap: league_cap', () => {
  const recent = Array.from({ length: REMINDER_LEAGUE_DAILY_CAP }, () => ({ obligationId: B }))
  assert.deepEqual(reminderGate(A, recent), { ok: false, reason: 'league_cap' })
})
check('one under the cap: allowed', () => {
  const recent = Array.from({ length: REMINDER_LEAGUE_DAILY_CAP - 1 }, () => ({ obligationId: B }))
  assert.deepEqual(reminderGate(A, recent), { ok: true })
})
check('malformed metadata counts toward the cap but not the cooldown', () => {
  assert.deepEqual(reminderGate(A, [null, 'x', 42, {}]), { ok: true })
  const recent = Array.from({ length: REMINDER_LEAGUE_DAILY_CAP }, () => null)
  assert.deepEqual(reminderGate(A, recent), { ok: false, reason: 'league_cap' })
})

const EVENT = '33333333-3333-3333-3333-333333333333'
check('reservation: reserved row with an event id', () => {
  assert.deepEqual(
    readReminderReservation({ data: [{ status: 'reserved', event_id: EVENT }], error: null }),
    { kind: 'reserved', eventId: EVENT },
  )
})
check('reservation: reserved without an event id is an error (send nothing)', () => {
  assert.deepEqual(
    readReminderReservation({ data: [{ status: 'reserved', event_id: null }], error: null }),
    { kind: 'error' },
  )
})
check('reservation: cooldown and league_cap are limits', () => {
  for (const status of ['cooldown', 'league_cap'] as const) {
    assert.deepEqual(
      readReminderReservation({ data: [{ status, event_id: null }], error: null }),
      { kind: 'limited', reason: status },
    )
  }
})
check('reservation: missing function (PGRST202 or 42883) falls back', () => {
  for (const code of ['PGRST202', '42883']) {
    assert.deepEqual(readReminderReservation({ data: null, error: { code } }), { kind: 'missing' })
  }
})
check('reservation: any other error, empty or unknown answer sends nothing', () => {
  assert.deepEqual(readReminderReservation({ data: null, error: { code: '57014' } }), { kind: 'error' })
  assert.deepEqual(readReminderReservation({ data: [], error: null }), { kind: 'error' })
  assert.deepEqual(readReminderReservation({ data: null, error: null }), { kind: 'error' })
  assert.deepEqual(
    readReminderReservation({ data: [{ status: 'surprise', event_id: EVENT }], error: null }),
    { kind: 'error' },
  )
})

console.log(`reminder-limits: ${passed} checks passed`)
