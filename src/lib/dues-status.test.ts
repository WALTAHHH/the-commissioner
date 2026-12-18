/**
 * Checks for the per-member dues summary (no test runner, repo convention).
 *
 *   npx tsx src/lib/dues-status.test.ts
 */
import assert from 'node:assert/strict'
import { summarizeDues, todayIso, type DuesObligationInput } from './dues-status'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const TODAY = '2026-12-18'
const DUES = 'cat-dues'
const BETS = 'cat-bets'

function ob(p: Partial<DuesObligationInput> & { memberId: string }): DuesObligationInput {
  return {
    id: `${p.memberId}-${Math.random()}`,
    memberName: p.memberId,
    categoryId: DUES,
    description: 'League dues',
    amount: 100,
    paidAmount: 0,
    dueDate: null,
    status: 'pending',
    ...p,
  }
}

const members = [
  { memberId: 'ann', displayName: 'Ann' },
  { memberId: 'bob', displayName: 'Bob' },
  { memberId: 'cat', displayName: 'Cat' },
]

check('member with nothing charged shows as none', () => {
  const s = summarizeDues([], members, TODAY)
  assert.equal(s.rows.length, 3)
  assert.ok(s.rows.every((r) => r.status === 'none'))
  assert.equal(s.charged, 0)
})

check('fully received is paid', () => {
  const s = summarizeDues([ob({ memberId: 'ann', paidAmount: 100, status: 'received' })], members, TODAY)
  const ann = s.rows.find((r) => r.memberId === 'ann')!
  assert.equal(ann.status, 'paid')
  assert.equal(ann.outstanding, 0)
  assert.equal(ann.openItems.length, 0)
})

check('partly paid with no due date owes the rest', () => {
  const s = summarizeDues([ob({ memberId: 'ann', paidAmount: 40, status: 'partial' })], members, TODAY)
  const ann = s.rows.find((r) => r.memberId === 'ann')!
  assert.equal(ann.status, 'owes')
  assert.equal(ann.outstanding, 60)
})

check('due yesterday and unpaid is overdue; due today is not', () => {
  const s = summarizeDues(
    [
      ob({ memberId: 'ann', dueDate: '2026-12-17' }),
      ob({ memberId: 'bob', dueDate: TODAY }),
    ],
    members,
    TODAY,
  )
  assert.equal(s.rows.find((r) => r.memberId === 'ann')!.status, 'overdue')
  assert.equal(s.rows.find((r) => r.memberId === 'bob')!.status, 'owes')
})

check('a past due date on a paid obligation is not overdue', () => {
  const s = summarizeDues(
    [ob({ memberId: 'ann', dueDate: '2026-01-01', paidAmount: 100, status: 'received' })],
    members,
    TODAY,
  )
  assert.equal(s.rows.find((r) => r.memberId === 'ann')!.status, 'paid')
})

check('disputed wins over overdue', () => {
  const s = summarizeDues(
    [
      ob({ memberId: 'ann', dueDate: '2026-12-01' }),
      ob({ memberId: 'ann', status: 'disputed' }),
    ],
    members,
    TODAY,
  )
  assert.equal(s.rows.find((r) => r.memberId === 'ann')!.status, 'disputed')
})

check('category filter counts only that category', () => {
  const obs = [
    ob({ memberId: 'ann', categoryId: BETS, amount: 20 }),
    ob({ memberId: 'ann', categoryId: DUES, paidAmount: 100, status: 'received' }),
  ]
  assert.equal(summarizeDues(obs, members, TODAY).rows.find((r) => r.memberId === 'ann')!.status, 'owes')
  const dues = summarizeDues(obs, members, TODAY, DUES)
  assert.equal(dues.rows.find((r) => r.memberId === 'ann')!.status, 'paid')
  const bets = summarizeDues(obs, members, TODAY, BETS)
  assert.equal(bets.rows.find((r) => r.memberId === 'bob')!.status, 'none')
})

check('a former member who still owes is listed', () => {
  const s = summarizeDues([ob({ memberId: 'gone', memberName: 'Gone Guy' })], members, TODAY)
  const gone = s.rows.find((r) => r.memberId === 'gone')
  assert.ok(gone)
  assert.equal(gone!.memberName, 'Gone Guy')
  assert.equal(gone!.status, 'owes')
})

check('rows sort disputed, overdue, owes, paid, none; then by amount', () => {
  const s = summarizeDues(
    [
      ob({ memberId: 'ann', paidAmount: 100, status: 'received' }),
      ob({ memberId: 'bob', amount: 30 }),
      ob({ memberId: 'cat', amount: 80 }),
      ob({ memberId: 'dan', memberName: 'Dan', dueDate: '2026-12-01' }),
      ob({ memberId: 'eve', memberName: 'Eve', status: 'disputed' }),
    ],
    [...members, { memberId: 'zed', displayName: 'Zed' }],
    TODAY,
  )
  assert.deepEqual(
    s.rows.map((r) => r.memberId),
    ['eve', 'dan', 'cat', 'bob', 'ann', 'zed'],
  )
})

check('totals and counts add up in cents', () => {
  const s = summarizeDues(
    [
      ob({ memberId: 'ann', amount: 0.1, paidAmount: 0.1, status: 'received' }),
      ob({ memberId: 'ann', amount: 0.2 }),
      ob({ memberId: 'bob', amount: 33.33, paidAmount: 11.11, status: 'partial' }),
    ],
    members,
    TODAY,
  )
  assert.deepEqual(s.totals, { owed: 33.63, paid: 11.21, outstanding: 22.42 })
  assert.deepEqual(s.counts, { paid: 0, owes: 2, overdue: 0, disputed: 0, none: 1 })
  assert.equal(s.charged, 2)
})

check('overpayment does not make outstanding negative', () => {
  const s = summarizeDues([ob({ memberId: 'ann', paidAmount: 150, status: 'received' })], members, TODAY)
  const ann = s.rows.find((r) => r.memberId === 'ann')!
  assert.equal(ann.paid, 100)
  assert.equal(ann.outstanding, 0)
})

check('nextDue is the earliest open due date', () => {
  const s = summarizeDues(
    [
      ob({ memberId: 'ann', dueDate: '2027-02-01' }),
      ob({ memberId: 'ann', dueDate: '2027-01-15' }),
      ob({ memberId: 'ann', dueDate: '2027-01-01', paidAmount: 100, status: 'received' }),
    ],
    members,
    TODAY,
  )
  assert.equal(s.rows.find((r) => r.memberId === 'ann')!.nextDue, '2027-01-15')
})

check('todayIso is the UTC date', () => {
  assert.equal(todayIso(new Date('2026-12-18T23:30:00Z')), '2026-12-18')
})

console.log(`dues-status: ${passed} checks passed`)
