import { Trash2 } from 'lucide-react'
import { formatDate } from '@/src/lib/display'
import { EVENT_KIND_LABELS, relativeLabel, type LeagueEventView } from '@/src/lib/league-events'
import { deleteLeagueEvent } from '@/app/actions/events'

/** Key dates as a list. Remove buttons only when the page says the viewer is the commissioner. */
export default function EventList({
  events,
  today,
  canRemove,
  muted = false,
}: {
  events: LeagueEventView[]
  today: string
  canRemove: boolean
  muted?: boolean
}) {
  return (
    <ul className="divide-y divide-border">
      {events.map((event) => (
        <li key={event.id} className="flex items-start gap-4 py-3">
          <div
            className={
              muted
                ? 'w-14 shrink-0 rounded-lg border border-border py-1 text-center text-muted-foreground'
                : 'w-14 shrink-0 rounded-lg border border-primary/30 bg-primary/10 py-1 text-center text-primary'
            }
          >
            <p className="text-[11px] font-medium uppercase tracking-wide">
              {new Date(`${event.date}T00:00:00Z`).toLocaleDateString('en-US', {
                month: 'short',
                timeZone: 'UTC',
              })}
            </p>
            <p className="text-xl font-bold leading-tight">{Number(event.date.slice(8, 10))}</p>
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">{event.title}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {event.title === EVENT_KIND_LABELS[event.kind] ? '' : `${EVENT_KIND_LABELS[event.kind]} · `}{formatDate(new Date(`${event.date}T00:00:00Z`))} ·{' '}
              {relativeLabel(today, event.date)}
            </p>
            {event.notes && (
              <p className="mt-1 whitespace-pre-line break-words text-sm text-muted-foreground">
                {event.notes}
              </p>
            )}
          </div>
          {canRemove && (
            <form action={deleteLeagueEvent}>
              <input type="hidden" name="eventId" value={event.id} />
              <button
                type="submit"
                className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Remove ${event.title}`}
                title="Remove"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </form>
          )}
        </li>
      ))}
    </ul>
  )
}
