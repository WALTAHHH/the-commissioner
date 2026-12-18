/**
 * How often a commissioner can send dues reminders. Counted from
 * `dues_reminder_sent` activity events in the last REMINDER_COOLDOWN_HOURS.
 *
 * - One reminder per obligation per window.
 * - At most REMINDER_LEAGUE_DAILY_CAP reminders per league per window.
 */
export const REMINDER_COOLDOWN_HOURS = 24
export const REMINDER_LEAGUE_DAILY_CAP = 25

export type ReminderGate =
  | { ok: true }
  | { ok: false; reason: 'cooldown' | 'league_cap' }

/**
 * @param obligationId the obligation about to be reminded
 * @param recentMetadata metadata of this league's reminder events inside the
 *   window (any shape; only `obligationId` is read)
 */
export function reminderGate(
  obligationId: string,
  recentMetadata: readonly unknown[],
): ReminderGate {
  const recentForObligation = recentMetadata.some(
    (m) =>
      !!m &&
      typeof m === 'object' &&
      (m as { obligationId?: unknown }).obligationId === obligationId,
  )
  if (recentForObligation) return { ok: false, reason: 'cooldown' }
  if (recentMetadata.length >= REMINDER_LEAGUE_DAILY_CAP) {
    return { ok: false, reason: 'league_cap' }
  }
  return { ok: true }
}

/** What `reserve_dues_reminder` (drizzle/0019) answered, read for the caller. */
export type ReminderReservation =
  /** A `dues_reminder_sent` event was written; delete it if the send fails. */
  | { kind: 'reserved'; eventId: string }
  | { kind: 'limited'; reason: 'cooldown' | 'league_cap' }
  /** The function is not in the database yet: use the read-then-write check. */
  | { kind: 'missing' }
  | { kind: 'error' }

/** PostgREST (PGRST202) and Postgres (42883) codes for a function that does not exist. */
const MISSING_FUNCTION_CODES = new Set(['PGRST202', '42883'])

/**
 * @param result the `{ data, error }` of `db.rpc('reserve_dues_reminder', …)`.
 *   Anything unexpected reads as 'error', so the caller sends nothing.
 */
export function readReminderReservation(result: {
  data: unknown
  error: { code?: string } | null
}): ReminderReservation {
  if (result.error) {
    return MISSING_FUNCTION_CODES.has(result.error.code ?? '')
      ? { kind: 'missing' }
      : { kind: 'error' }
  }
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
