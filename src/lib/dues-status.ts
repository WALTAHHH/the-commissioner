/**
 * Per-member dues status for the commissioner's "who has paid" view.
 *
 * Pure: takes the obligations the finances overview already loads plus the
 * league's member list, and folds them into one row per member. No database
 * access here, so the logic is checked by `dues-status.test.ts`.
 *
 * Money is summed in integer cents, the same discipline as `finances.ts`.
 */

import type { DisplayObligationStatus } from '@/src/lib/finances'

/** The fields of `FinancesObligationView` this summary reads. */
export type DuesObligationInput = {
  id: string
  memberId: string
  memberName: string
  categoryId: string | null
  description: string
  amount: number
  paidAmount: number
  dueDate: string | null
  status: DisplayObligationStatus
}

export type DuesMemberInput = { memberId: string; displayName: string }

/**
 * - `paid`: everything charged is received.
 * - `owes`: money outstanding, nothing overdue or disputed.
 * - `overdue`: money outstanding on an obligation whose due date has passed.
 * - `disputed`: at least one obligation's latest payment is disputed.
 * - `none`: nothing charged to this member (in the selected category).
 */
export type DuesMemberStatus = 'paid' | 'owes' | 'overdue' | 'disputed' | 'none'

export type DuesMemberRow = {
  memberId: string
  memberName: string
  status: DuesMemberStatus
  owed: number
  paid: number
  outstanding: number
  /** Earliest due date among obligations still unpaid, 'YYYY-MM-DD'. */
  nextDue: string | null
  /** Obligations still unpaid, for the row's detail line. */
  openItems: { id: string; description: string; outstanding: number; dueDate: string | null }[]
}

export type DuesSummary = {
  rows: DuesMemberRow[]
  counts: Record<DuesMemberStatus, number>
  /** Members with something charged. */
  charged: number
  totals: { owed: number; paid: number; outstanding: number }
}

const cents = (dollars: number) => Math.round(dollars * 100)

/** Sort order: the people the commissioner needs to chase come first. */
const STATUS_ORDER: Record<DuesMemberStatus, number> = {
  disputed: 0,
  overdue: 1,
  owes: 2,
  paid: 3,
  none: 4,
}

/**
 * @param today 'YYYY-MM-DD' in the league's frame; an obligation due today
 *   is not yet overdue.
 * @param categoryId only count obligations in this category; null counts all.
 */
export function summarizeDues(
  obligations: DuesObligationInput[],
  members: DuesMemberInput[],
  today: string,
  categoryId: string | null = null,
): DuesSummary {
  type Acc = {
    name: string
    owed: number
    paid: number
    disputed: boolean
    overdue: boolean
    nextDue: string | null
    openItems: DuesMemberRow['openItems']
  }
  const byMember = new Map<string, Acc>()
  const blank = (name: string): Acc => ({
    name,
    owed: 0,
    paid: 0,
    disputed: false,
    overdue: false,
    nextDue: null,
    openItems: [],
  })

  for (const m of members) byMember.set(m.memberId, blank(m.displayName))

  for (const o of obligations) {
    if (categoryId !== null && o.categoryId !== categoryId) continue
    // A member who left still owes: keep them even if not in `members`.
    let acc = byMember.get(o.memberId)
    if (!acc) {
      acc = blank(o.memberName)
      byMember.set(o.memberId, acc)
    }
    const owedC = cents(o.amount)
    const paidC = Math.min(cents(o.paidAmount), owedC)
    acc.owed += owedC
    acc.paid += paidC
    if (o.status === 'disputed') acc.disputed = true
    const openC = owedC - paidC
    if (openC > 0) {
      acc.openItems.push({
        id: o.id,
        description: o.description,
        outstanding: openC / 100,
        dueDate: o.dueDate,
      })
      if (o.dueDate) {
        if (o.dueDate < today) acc.overdue = true
        if (acc.nextDue === null || o.dueDate < acc.nextDue) acc.nextDue = o.dueDate
      }
    }
  }

  const rows: DuesMemberRow[] = []
  for (const [memberId, a] of byMember) {
    const outstandingC = a.owed - a.paid
    let status: DuesMemberStatus
    if (a.owed === 0) status = 'none'
    else if (a.disputed) status = 'disputed'
    else if (outstandingC <= 0) status = 'paid'
    else if (a.overdue) status = 'overdue'
    else status = 'owes'
    rows.push({
      memberId,
      memberName: a.name,
      status,
      owed: a.owed / 100,
      paid: a.paid / 100,
      outstanding: outstandingC / 100,
      nextDue: a.nextDue,
      openItems: a.openItems,
    })
  }

  rows.sort(
    (x, y) =>
      STATUS_ORDER[x.status] - STATUS_ORDER[y.status] ||
      y.outstanding - x.outstanding ||
      x.memberName.localeCompare(y.memberName),
  )

  const counts: Record<DuesMemberStatus, number> = {
    paid: 0,
    owes: 0,
    overdue: 0,
    disputed: 0,
    none: 0,
  }
  let owed = 0
  let paid = 0
  for (const r of rows) {
    counts[r.status]++
    owed += cents(r.owed)
    paid += cents(r.paid)
  }

  return {
    rows,
    counts,
    charged: rows.length - counts.none,
    totals: { owed: owed / 100, paid: paid / 100, outstanding: (owed - paid) / 100 },
  }
}

/** Today's date as 'YYYY-MM-DD' in UTC, matching how due dates are shown. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}
