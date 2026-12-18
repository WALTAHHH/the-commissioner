import { createClient } from '@/src/utils/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, Wallet } from 'lucide-react'
import { cn } from 'cn'
import { loadLeagueContext } from '@/src/lib/dashboard'
import { loadFinancesOverview, loadMemberOptions } from '@/src/lib/finances'
import {
  summarizeDues,
  todayIso,
  type DuesMemberRow,
  type DuesMemberStatus,
} from '@/src/lib/dues-status'
import { formatMoney } from '@/src/lib/display'
import { isUuid } from '@/src/lib/invitations'
import FinancesNav from '../finances-nav'

export const dynamic = 'force-dynamic'

const STATUS_STYLES: Record<DuesMemberStatus, { label: string; className: string }> = {
  disputed: {
    label: 'Disputed',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
  overdue: {
    label: 'Overdue',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
  },
  owes: {
    label: 'Owes',
    className: 'border-warning/30 bg-warning/10 text-warning',
  },
  paid: {
    label: 'Paid up',
    className: 'border-success/30 bg-success/10 text-success',
  },
  none: {
    label: 'Nothing due',
    className: 'border-border bg-muted text-muted-foreground',
  },
}

/**
 * Dues status: one row per member, who has paid and who still owes.
 *
 * Commissioner only. It shows nothing the commissioner cannot already see on
 * the finances overview (which loads every obligation for them); it folds the
 * same data into one line per member. A member who opens the URL is sent to
 * the overview, which shows them their own obligations.
 *
 * `?category=<id>` narrows the count to one category, e.g. "League dues", so
 * side bets do not hide whether the buy-in is in.
 */
export default async function LeagueDuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const ctx = await loadLeagueContext(id, user.id)
  if (!ctx) notFound()
  if (!ctx.isCommissioner) redirect(`/leagues/${id}/finances`)

  const [overview, members] = await Promise.all([
    loadFinancesOverview(id),
    loadMemberOptions(id),
  ])

  // Only categories that have obligations are worth a filter chip.
  const usedCategoryIds = new Set(
    overview.obligations.map((o) => o.categoryId).filter(Boolean),
  )
  const categories = overview.categories
    .filter((c) => usedCategoryIds.has(c.id))
    .sort((a, b) => a.name.localeCompare(b.name))

  const sp = await searchParams
  const requested = typeof sp.category === 'string' ? sp.category : null
  const categoryId =
    requested && categories.some((c) => c.id === requested) ? requested : null

  const today = todayIso()
  const summary = summarizeDues(overview.obligations, members, today, categoryId)
  const chase = summary.counts.overdue + summary.counts.owes + summary.counts.disputed

  const base = `/leagues/${id}/finances/dues`
  const chips = [
    { key: 'all', label: 'All obligations', href: base, active: categoryId === null },
    ...categories.map((c) => ({
      key: c.id,
      label: c.name,
      href: `${base}?category=${c.id}`,
      active: c.id === categoryId,
    })),
  ]

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Dues
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {ctx.name} · who has paid and who still owes
          </p>
        </div>
        <Link
          href={`/leagues/${id}/finances/new`}
          className="inline-flex w-full items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:w-auto"
        >
          <Wallet className="mr-2 h-4 w-4" />
          New obligation
        </Link>
      </div>

      <FinancesNav leagueId={id} active="dues" showDues />

      {categories.length > 0 && (
        <nav aria-label="Filter by category" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.href}
              scroll={false}
              aria-current={chip.active ? 'page' : undefined}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                chip.active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {chip.label}
            </Link>
          ))}
        </nav>
      )}

      {/* Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Paid up</p>
          <p className="mt-1 text-2xl font-bold text-foreground sm:text-3xl">
            {summary.counts.paid}
            <span className="text-base font-medium text-muted-foreground">
              {' '}of {summary.charged}
            </span>
          </p>
          <ProgressBar paid={summary.counts.paid} total={summary.charged} />
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Collected</p>
          <p className="mt-1 text-2xl font-bold text-foreground sm:text-3xl">
            {formatMoney(summary.totals.paid)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            of {formatMoney(summary.totals.owed)} charged
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-muted-foreground">Still owed</p>
          <p className="mt-1 text-2xl font-bold text-foreground sm:text-3xl">
            {formatMoney(summary.totals.outstanding)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {chase === 0
              ? 'Nobody to chase'
              : `${chase} member${chase === 1 ? '' : 's'} to chase`}
            {summary.counts.overdue > 0 && ` · ${summary.counts.overdue} overdue`}
          </p>
        </div>
      </div>

      {summary.rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            No members yet. Invite your league, then add their dues as obligations.
          </p>
        </div>
      ) : summary.charged === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Nothing has been charged yet. Add league dues as an obligation and
            each member&apos;s status shows here.
          </p>
          <Link
            href={`/leagues/${id}/finances/new`}
            className="mt-4 inline-flex items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Add league dues
          </Link>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="hidden grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] gap-4 border-b border-border px-5 py-3 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:grid">
            <span>Member</span>
            <span className="text-right">Charged</span>
            <span className="text-right">Paid</span>
            <span className="text-right">Owes</span>
          </div>
          <ul>
            {summary.rows.map((row) => (
              <DuesRow key={row.memberId} row={row} leagueId={id} today={today} />
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Record payments and send reminders from the{' '}
        <Link href={`/leagues/${id}/finances`} className="underline hover:text-foreground">
          overview
        </Link>
        . Overdue means a due date has passed with money still owed.
      </p>
    </div>
  )
}

function DuesRow({
  row,
  leagueId,
  today,
}: {
  row: DuesMemberRow
  leagueId: string
  today: string
}) {
  const style = STATUS_STYLES[row.status]
  return (
    <li className="border-b border-border/60 px-5 py-4 last:border-b-0">
      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_7rem_7rem] sm:items-center sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/leagues/${leagueId}/members/${row.memberId}`}
              className="truncate font-semibold text-foreground hover:underline"
            >
              {row.memberName}
            </Link>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.className}`}
            >
              {row.status === 'paid' && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
              {(row.status === 'overdue' || row.status === 'disputed') && (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              )}
              {style.label}
            </span>
          </div>
          {row.openItems.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              {row.openItems
                .map(
                  (item) =>
                    `${item.description} ${formatMoney(item.outstanding)}${
                      item.dueDate
                        ? item.dueDate < today
                          ? ` (was due ${formatDueDate(item.dueDate)})`
                          : ` (due ${formatDueDate(item.dueDate)})`
                        : ''
                    }`,
                )
                .join(' · ')}
            </p>
          )}
        </div>

        {/* Phone: one compact line. Desktop: three aligned columns. */}
        <p className="text-xs text-muted-foreground sm:hidden">
          {row.status === 'none'
            ? 'Nothing charged'
            : `Paid ${formatMoney(row.paid)} of ${formatMoney(row.owed)}`}
          {row.outstanding > 0 && (
            <span className="font-semibold text-foreground">
              {' '}· owes {formatMoney(row.outstanding)}
            </span>
          )}
        </p>
        <span className="hidden text-right text-sm text-muted-foreground sm:block">
          {row.status === 'none' ? '—' : formatMoney(row.owed)}
        </span>
        <span className="hidden text-right text-sm text-muted-foreground sm:block">
          {row.status === 'none' ? '—' : formatMoney(row.paid)}
        </span>
        <span
          className={cn(
            'hidden text-right text-sm sm:block',
            row.outstanding > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground',
          )}
        >
          {row.status === 'none' ? '—' : formatMoney(row.outstanding)}
        </span>
      </div>
    </li>
  )
}

function ProgressBar({ paid, total }: { paid: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((paid / total) * 100)
  return (
    <div
      className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Members paid up"
    >
      <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
    </div>
  )
}

/** 'YYYY-MM-DD' without the UTC-shift trap of new Date('YYYY-MM-DD'). */
function formatDueDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
