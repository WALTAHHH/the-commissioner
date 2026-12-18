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
