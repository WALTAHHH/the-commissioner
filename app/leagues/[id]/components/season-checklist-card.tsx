import Link from 'next/link'
import { CheckCircle2, Circle, ListChecks } from 'lucide-react'
import type { SeasonChecklist } from '@/src/lib/season-checklist'

/**
 * Commissioner-only card on the league home page. Each item ticks itself from
 * league data; when all are done the card shrinks to one line.
 */
export default function SeasonChecklistCard({ checklist }: { checklist: SeasonChecklist }) {
  const { seasonYear, items, doneCount, allDone } = checklist

  if (allDone) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-6 py-4">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
        <p className="text-sm text-foreground">
          {seasonYear} season setup is done: all {items.length} checklist items are complete.
        </p>
      </div>
    )
  }

  return (
    <section
      aria-labelledby="season-checklist-title"
      className="rounded-2xl border border-border bg-card p-6 sm:p-8"
    >
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="season-checklist-title"
          className="flex items-center gap-2 text-xl font-semibold text-foreground"
        >
          <ListChecks className="h-5 w-5" />
          {seasonYear} season checklist
        </h2>
        <p className="text-sm text-muted-foreground">
          {doneCount} of {items.length} done
        </p>
      </div>
      <div
        className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={doneCount}
        aria-label="Checklist progress"
      >
        <div
          className="h-full rounded-full bg-success"
          style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }}
        />
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Only you see this. Items tick themselves as you set things up.
      </p>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-3 py-3">
            {item.done ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-label="Done" />
            ) : (
              <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-label="To do" />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={
                  item.done
                    ? 'text-sm font-medium text-muted-foreground'
                    : 'text-sm font-medium text-foreground'
                }
              >
                {item.label}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
            </div>
            <Link
              href={item.href}
              className={
                item.done
                  ? 'shrink-0 text-sm text-muted-foreground hover:text-primary hover:underline'
                  : 'shrink-0 text-sm font-medium text-primary hover:text-primary/80'
              }
            >
              {item.action}
              {item.done ? '' : ' →'}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
