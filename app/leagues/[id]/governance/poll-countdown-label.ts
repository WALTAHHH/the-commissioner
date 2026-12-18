/**
 * Countdown labels for polls, shared by the server pages (first render) and
 * the PollCountdown client component (ticking). Kept out of the 'use client'
 * module: a server component cannot call a function exported from one, and
 * doing so crashed every page that shows an open poll.
 */

/** '3d 4h left' / '18h 5m left' / '42m left' / 'Voting closed'. */
export function describeRemaining(msLeft: number): string {
  if (!Number.isFinite(msLeft) || msLeft <= 0) return 'Voting closed'
  const totalMinutes = Math.floor(msLeft / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60
  if (days > 0) return `${days}d ${hours}h left`
  if (hours > 0) return `${hours}h ${minutes}m left`
  if (minutes > 0) return `${minutes}m left`
  return 'Less than a minute left'
}

/**
 * Server-side twin of `describeRemaining`, computed against the request clock
 * so the markup this component replaces on hydration is identical.
 */
export function initialCountdownLabel(closesAt: string, now: Date = new Date()): string {
  const target = new Date(closesAt).getTime()
  if (!Number.isFinite(target)) return 'No end date'
  return describeRemaining(target - now.getTime())
}
