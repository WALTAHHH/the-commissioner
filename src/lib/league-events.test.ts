/**
 * Checks for league key dates helpers (no test runner, repo convention).
 *
 *   npx tsx src/lib/league-events.test.ts
 */
import assert from 'node:assert/strict'
import {
  isIsoDate,
  relativeLabel,
  splitEvents,
  validateEventInput,
  isMissingTable,
  keyDatesToday,
  toEventView,
  type LeagueEventView,
} from './league-events'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const ev = (id: string, date: string, title = id): LeagueEventView => ({
  id,
  title,
  kind: 'other',
  date,
  notes: null,
})

console.log('league-events')

check('real dates pass, impossible ones fail', () => {
  assert.equal(isIsoDate('2027-08-28'), true)
  assert.equal(isIsoDate('2028-02-29'), true)
  assert.equal(isIsoDate('2027-02-29'), false)
  assert.equal(isIsoDate('2027-13-01'), false)
  assert.equal(isIsoDate('08/28/2027'), false)
  assert.equal(isIsoDate(''), false)
})

check('a blank name falls back to the kind label', () => {
  const r = validateEventInput({ title: '  ', kind: 'draft', date: '2027-08-28', notes: '' })
  assert.deepEqual(r, { ok: true, value: { title: 'Draft', kind: 'draft', date: '2027-08-28', notes: null } })
})

check('Other needs a name', () => {
  const r = validateEventInput({ title: '', kind: 'other', date: '2027-08-28', notes: '' })
  assert.equal(r.ok, false)
})

check('an unknown kind or bad date is refused', () => {
  assert.equal(validateEventInput({ title: 'x', kind: 'party', date: '2027-08-28', notes: '' }).ok, false)
  assert.equal(validateEventInput({ title: 'x', kind: 'draft', date: '2027-02-30', notes: '' }).ok, false)
})

check('over-long name or notes are refused', () => {
  assert.equal(validateEventInput({ title: 'a'.repeat(121), kind: 'draft', date: '2027-08-28', notes: '' }).ok, false)
  assert.equal(validateEventInput({ title: 'a', kind: 'draft', date: '2027-08-28', notes: 'n'.repeat(501) }).ok, false)
  assert.equal(validateEventInput({ title: 'a'.repeat(120), kind: 'draft', date: '2027-08-28', notes: 'n'.repeat(500) }).ok, true)
})

check('names and notes are trimmed', () => {
  const r = validateEventInput({ title: ' Draft night ', kind: 'draft', date: '2027-08-28', notes: ' 7 PM ' })
  assert.ok(r.ok)
  if (r.ok) {
    assert.equal(r.value.title, 'Draft night')
    assert.equal(r.value.notes, '7 PM')
  }
})

check('today counts as upcoming; upcoming soonest first, past latest first', () => {
  const { upcoming, past } = splitEvents(
    [ev('c', '2027-09-10'), ev('a', '2027-08-01'), ev('t', '2027-08-28'), ev('b', '2027-07-01'), ev('d', '2027-08-29')],
    '2027-08-28',
  )
  assert.deepEqual(upcoming.map((e) => e.id), ['t', 'd', 'c'])
  assert.deepEqual(past.map((e) => e.id), ['a', 'b'])
})

check('same-day events sort by title', () => {
  const { upcoming } = splitEvents([ev('2', '2027-09-01', 'Zed'), ev('1', '2027-09-01', 'Alpha')], '2027-08-01')
  assert.deepEqual(upcoming.map((e) => e.title), ['Alpha', 'Zed'])
})

check('relative labels', () => {
  const t = '2027-08-28'
  assert.equal(relativeLabel(t, '2027-08-28'), 'Today')
  assert.equal(relativeLabel(t, '2027-08-29'), 'Tomorrow')
  assert.equal(relativeLabel(t, '2027-08-27'), 'Yesterday')
  assert.equal(relativeLabel(t, '2027-08-25'), '3 days ago')
  assert.equal(relativeLabel(t, '2027-09-02'), 'In 5 days')
  assert.equal(relativeLabel(t, '2027-09-18'), 'In 3 weeks')
  assert.equal(relativeLabel(t, '2027-12-28'), 'In 4 months')
})

check('labels hold across a daylight-saving change', () => {
  assert.equal(relativeLabel('2027-11-06', '2027-11-08'), 'In 2 days')
  assert.equal(relativeLabel('2027-03-13', '2027-03-15'), 'In 2 days')
})

check('today is the Pacific date, so an evening event is still today in the US', () => {
  // 03:30 UTC on Aug 29 is 11:30 PM Eastern and 8:30 PM Pacific on Aug 28.
  assert.equal(keyDatesToday(new Date('2027-08-29T03:30:00Z')), '2027-08-28')
  assert.equal(keyDatesToday(new Date('2027-08-29T07:30:00Z')), '2027-08-29')
})

check('a missing table is recognised; other errors are not', () => {
  assert.equal(isMissingTable({ code: 'PGRST205' }), true)
  assert.equal(isMissingTable({ code: '42P01' }), true)
  assert.equal(isMissingTable({ code: '23505' }), false)
  assert.equal(isMissingTable(null), false)
})

check('an unknown stored kind shows as Other', () => {
  const v = toEventView({
    id: 'x', league_id: 'l', title: 'T', kind: 'weird', event_date: '2027-08-28',
    notes: null, created_by: 'u', created_at: '', deleted_at: null,
  })
  assert.equal(v.kind, 'other')
})

console.log(`league-events: ${passed} checks passed`)
