import { createClient } from '@/src/utils/supabase/server'
import { notFound, redirect } from 'next/navigation'
import { CalendarDays } from 'lucide-react'
import { loadLeagueContext } from '@/src/lib/dashboard'
import { isUuid } from '@/src/lib/invitations'
import { todayIso } from '@/src/lib/dues-status'
import { loadLeagueEvents, splitEvents } from '@/src/lib/league-events'
import EventList from './event-list'
import AddEventForm from './add-event-form'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  return { title: 'Key dates — The Commissioner' }
}

/**
 * League calendar: every key date, upcoming first. Any member reads it
 * (`loadLeagueContext` gate); only the commissioner sees the add form and
 * remove buttons, and the actions re-check that on the server.
 */
export default async function CalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const ctx = await loadLeagueContext(id, user.id)
  if (!ctx) notFound()

  const result = await loadLeagueEvents(id)
  const today = todayIso()
  const { upcoming, past } =
    result.status === 'ok' ? splitEvents(result.events, today) : { upcoming: [], past: [] }

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Key dates
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The draft, trade deadline, playoffs and anything else {ctx.name} should not miss.
        </p>
      </div>

      {result.status === 'missing' && (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Key dates need a database update before they can be used.
        </p>
      )}
      {result.status === 'error' && (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Key dates could not be loaded. Try again in a moment.
        </p>
      )}

      {result.status === 'ok' && (
        <>
          <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
            <h2 className="mb-4 flex items-center gap-2 text-xl font-semibold text-foreground">
              <CalendarDays className="h-5 w-5" />
              Coming up
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {ctx.isCommissioner
                  ? 'No dates yet. Add the draft first: it is the one everyone asks about.'
                  : 'No dates yet. The commissioner will add them here.'}
              </p>
            ) : (
              <EventList
                events={upcoming}
                today={today}
                canRemove={ctx.isCommissioner}
              />
            )}
          </section>

          {ctx.isCommissioner && (
            <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <h2 className="mb-4 text-xl font-semibold text-foreground">Add a date</h2>
              <AddEventForm leagueId={id} />
            </section>
          )}

          {past.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <h2 className="mb-4 text-xl font-semibold text-foreground">Past</h2>
              <EventList events={past} today={today} canRemove={ctx.isCommissioner} muted />
            </section>
          )}
        </>
      )}
    </div>
  )
}
