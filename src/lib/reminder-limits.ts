/**
 * How often a commissioner can send dues reminders. Counted from
 * `dues_reminder_sent` activity events in the last REMINDER_COOLDOWN_HOURS,
 * by the database function `reserve_dues_reminder` (drizzle/0019).
 *
 * - One reminder per obligation per window.
 * - At most REMINDER_LEAGUE_DAILY_CAP reminders per league per window.
 */
export const REMINDER_COOLDOWN_HOURS = 24
export const REMINDER_LEAGUE_DAILY_CAP = 25

/** What `reserve_dues_reminder` (drizzle/0019) answered, read for the caller. */
export type ReminderReservation =
  /** A `dues_reminder_sent` event was written; delete it if the send fails. */
  | { kind: 'reserved'; eventId: string }
  | { kind: 'limited'; reason: 'cooldown' | 'league_cap' }
  /** Any failure, the function missing included: send nothing. */
  | { kind: 'error' }

/**
 * @param result the `{ data, error }` of `db.rpc('reserve_dues_reminder', …)`.
 *   Anything unexpected reads as 'error', so the caller sends nothing.
 */
export function readReminderReservation(result: {
  data: unknown
  error: { code?: string } | null
}): ReminderReservation {
  if (result.error) return { kind: 'error' }
  const row = Array.isArray(result.data) ? result.data[0] : result.data
  if (!row || typeof row !== 'object') return { kind: 'error' }
  const { status, event_id: eventId } = row as { status?: unknown; event_id?: unknown }
  if (status === 'reserved' && typeof eventId === 'string' && eventId) {
    return { kind: 'reserved', eventId }
  }
  if (status === 'cooldown' || status === 'league_cap') {
    return { kind: 'limited', reason: status }
  }
  return { kind: 'error' }
}
