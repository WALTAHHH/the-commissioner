/**
 * Checks for the dues-reminder limits (no test runner, repo convention).
 *
 *   npx tsx src/lib/reminder-limits.test.ts
 */
import assert from 'node:assert/strict'
import { readReminderReservation } from './reminder-limits'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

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
check('reservation: missing function (PGRST202 or 42883) sends nothing', () => {
  for (const code of ['PGRST202', '42883']) {
    assert.deepEqual(readReminderReservation({ data: null, error: { code } }), { kind: 'error' })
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
