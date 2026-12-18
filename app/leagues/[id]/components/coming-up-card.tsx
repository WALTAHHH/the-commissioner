import Link from 'next/link'
import { CalendarDays } from 'lucide-react'
import { formatDate } from '@/src/lib/display'
import { EVENT_KIND_LABELS, relativeLabel, type LeagueEventView } from '@/src/lib/league-events'

/** Next few key dates on the league home page, for every member. */
export default function ComingUpCard({
  leagueId,
  events,
  today,
}: {
  leagueId: string
  events: LeagueEventView[]
  today: string
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="flex items-center gap-2 text-xl font-semibold text-foreground">
          <CalendarDays className="h-5 w-5" />
          Coming up
        </h2>
        <Link
          href={`/leagues/${leagueId}/calendar`}
          className="text-sm font-medium text-primary hover:text-primary/80"
        >
          All dates →
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {events.map((event) => (
          <li key={event.id} className="rounded-xl border border-border bg-background p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-primary">
              {relativeLabel(today, event.date)}
            </p>
            <p className="mt-1 font-medium text-foreground">{event.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {event.title === EVENT_KIND_LABELS[event.kind] ? '' : `${EVENT_KIND_LABELS[event.kind]} · `}{formatDate(new Date(`${event.date}T00:00:00Z`))}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
