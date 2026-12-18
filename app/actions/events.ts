'use server'

/**
 * League key dates (calendar). Members read them through the calendar page,
 * which gates on `loadLeagueContext`; these actions are the only writes.
 *
 * Hard rules enforced here:
 *  - Only the league's commissioner (leagues.commissioner_id, the same check
 *    announcements use) may add or remove a date.
 *  - Removing re-reads the event's league_id from the database, never from
 *    the client, and is a soft delete (`deleted_at`).
 */

import { revalidatePath } from 'next/cache'
import { db } from '@/src/lib/db'
import { createClient } from '@/src/utils/supabase/server'
import { recordActivity } from '@/src/lib/activity'
import { isUuid } from '@/src/lib/invitations'
import { isMissingTable, validateEventInput } from '@/src/lib/league-events'

export type EventActionState = {
  error: string | null
  ok: boolean
  /** What was submitted, so the form can keep it after an error. */
  values?: { kind: string; date: string; title: string; notes: string }
}

async function requireUserId(): Promise<string | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user?.id ?? null
}

async function isCommissionerOf(userId: string, leagueId: string): Promise<boolean> {
  const { data, error } = await db
    .from('leagues')
    .select('commissioner_id')
    .eq('id', leagueId)
    .maybeSingle()
  if (error || !data) return false
  return (data as unknown as { commissioner_id: string }).commissioner_id === userId
}

const MISSING_MESSAGE =
  'Key dates need a database update before they can be saved. Ask the site owner to apply it.'

export async function createLeagueEvent(
  _prev: EventActionState,
  formData: FormData,
): Promise<EventActionState> {
  const leagueId = String(formData.get('leagueId') ?? '')
  if (!isUuid(leagueId)) return { error: 'League not found.', ok: false }

  const userId = await requireUserId()
  if (!userId) return { error: 'Sign in to add a date.', ok: false }
  if (!(await isCommissionerOf(userId, leagueId))) {
    return { error: 'Only the commissioner can add key dates.', ok: false }
  }

  const values = {
    title: String(formData.get('title') ?? ''),
    kind: String(formData.get('kind') ?? ''),
    date: String(formData.get('date') ?? ''),
    notes: String(formData.get('notes') ?? ''),
  }
  const parsed = validateEventInput(values)
  if (!parsed.ok) return { error: parsed.error, ok: false, values }

  const { title, kind, date, notes } = parsed.value
  const { error } = await db.from('league_events').insert({
    league_id: leagueId,
    title,
    kind,
    event_date: date,
    notes,
    created_by: userId,
  })
  if (error) {
    if (isMissingTable(error)) return { error: MISSING_MESSAGE, ok: false, values }
    console.error('createLeagueEvent:', error)
    return { error: 'Could not save the date. Try again.', ok: false, values }
  }

  await recordActivity(leagueId, userId, 'key_date_added', `Added a key date: ${title} (${date})`)
  revalidatePath(`/leagues/${leagueId}/calendar`)
  revalidatePath(`/leagues/${leagueId}`)
  return { error: null, ok: true }
}

export async function deleteLeagueEvent(formData: FormData): Promise<void> {
  const eventId = String(formData.get('eventId') ?? '')
  if (!isUuid(eventId)) return

  const userId = await requireUserId()
  if (!userId) return

  const { data, error } = await db
    .from('league_events')
    .select('id, league_id, title')
    .eq('id', eventId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error || !data) return
  const row = data as unknown as { id: string; league_id: string; title: string }
  if (!(await isCommissionerOf(userId, row.league_id))) return

  const { error: updateError } = await db
    .from('league_events')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('league_id', row.league_id)
  if (updateError) {
    console.error('deleteLeagueEvent:', updateError)
    return
  }

  await recordActivity(row.league_id, userId, 'key_date_removed', `Removed a key date: ${row.title}`)
  revalidatePath(`/leagues/${row.league_id}/calendar`)
  revalidatePath(`/leagues/${row.league_id}`)
}
