/**
 * League key dates: the draft, the trade deadline, playoffs and so on
 * (migration 0021).
 *
 * The pure helpers (validation, sorting, "in 3 days" labels) are checked by
 * `league-events.test.ts`. The loader reads with the service-role client, so
 * callers must gate on league membership first (`loadLeagueContext`).
 */

import { db } from '@/src/lib/db'
import type { LeagueEventRow } from '@/src/db/rows'

export const EVENT_KINDS = [
  'draft',
  'trade_deadline',
  'playoffs',
  'dues',
  'meeting',
  'other',
] as const
export type EventKind = (typeof EVENT_KINDS)[number]

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  draft: 'Draft',
  trade_deadline: 'Trade deadline',
  playoffs: 'Playoffs',
  dues: 'Dues deadline',
  meeting: 'League meeting',
  other: 'Other',
}

export const TITLE_MAX = 120
export const NOTES_MAX = 500

export type LeagueEventView = {
  id: string
  title: string
  kind: EventKind
  /** 'YYYY-MM-DD'. */
  date: string
  notes: string | null
}

export type LeagueEventInput = {
  title: string
  kind: string
  date: string
  notes: string
}

export type ValidEventInput = {
  title: string
  kind: EventKind
  date: string
  notes: string | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isEventKind(value: string): value is EventKind {
  return (EVENT_KINDS as readonly string[]).includes(value)
}

/** A real calendar date in 'YYYY-MM-DD' form (rejects 2027-02-30). */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/** Validates form input. Returns the cleaned input, or an error to show. */
export function validateEventInput(
  input: LeagueEventInput,
): { ok: true; value: ValidEventInput } | { ok: false; error: string } {
  const kind = input.kind.trim()
  if (!isEventKind(kind)) return { ok: false, error: 'Pick what kind of date this is.' }
  const date = input.date.trim()
  if (!isIsoDate(date)) return { ok: false, error: 'Enter a valid date.' }
  const title = input.title.trim() || EVENT_KIND_LABELS[kind]
  if (kind === 'other' && !input.title.trim()) {
    return { ok: false, error: 'Give the date a name.' }
  }
  if (title.length > TITLE_MAX) {
    return { ok: false, error: `Keep the name under ${TITLE_MAX} characters.` }
  }
  const notes = input.notes.trim()
  if (notes.length > NOTES_MAX) {
    return { ok: false, error: `Keep the notes under ${NOTES_MAX} characters.` }
  }
  return { ok: true, value: { title, kind, date, notes: notes || null } }
}

/**
 * Today's date for key dates, 'YYYY-MM-DD'. Leagues have no time zone yet,
 * so this uses US Pacific, the latest mainland US zone: an event stays
 * "Today" until midnight Pacific instead of turning into "Yesterday" at
 * 7 or 8 PM Eastern, as the UTC date would on draft night.
 */
export const KEY_DATES_TIME_ZONE = 'America/Los_Angeles'
export function keyDatesToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: KEY_DATES_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** Whole days from `today` to `date`, both 'YYYY-MM-DD'. Negative when past. */
export function daysBetween(today: string, date: string): number {
  const a = Date.parse(`${today}T00:00:00Z`)
  const b = Date.parse(`${date}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000)
}

/** "Today", "Tomorrow", "In 5 days", "In 3 weeks", "2 days ago". */
export function relativeLabel(today: string, date: string): string {
  const days = daysBetween(today, date)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < 0) return `${-days} days ago`
  if (days < 14) return `In ${days} days`
  if (days < 60) return `In ${Math.round(days / 7)} weeks`
  return `In ${Math.round(days / 30)} months`
}

/**
 * Upcoming (today or later, soonest first) and past (latest first) events.
 * Events on the same date keep title order.
 */
export function splitEvents(
  events: LeagueEventView[],
  today: string,
): { upcoming: LeagueEventView[]; past: LeagueEventView[] } {
  const byDate = (a: LeagueEventView, b: LeagueEventView) =>
    a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1
  const upcoming = events.filter((e) => e.date >= today).sort(byDate)
  const past = events
    .filter((e) => e.date < today)
    .sort((a, b) => -byDate(a, b))
  return { upcoming, past }
}

export function toEventView(row: LeagueEventRow): LeagueEventView {
  return {
    id: row.id,
    title: row.title,
    kind: isEventKind(row.kind) ? row.kind : 'other',
    date: row.event_date,
    notes: row.notes,
  }
}

/** PostgREST and Postgres codes for "table does not exist" (0021 not applied). */
const MISSING_CODES = new Set(['42P01', 'PGRST205'])

export function isMissingTable(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && MISSING_CODES.has(code)
}

export type LeagueEventsResult =
  | { status: 'ok'; events: LeagueEventView[] }
  | { status: 'missing' }
  | { status: 'error' }

/** Live (not deleted) events for one league. */
export async function loadLeagueEvents(leagueId: string): Promise<LeagueEventsResult> {
  const { data, error } = await db
    .from('league_events')
    .select('id, league_id, title, kind, event_date, notes, created_by, created_at, deleted_at')
    .eq('league_id', leagueId)
    .is('deleted_at', null)
    .order('event_date', { ascending: true })
  if (error) {
    if (isMissingTable(error)) return { status: 'missing' }
    console.error('loadLeagueEvents:', error)
    return { status: 'error' }
  }
  return {
    status: 'ok',
    events: ((data ?? []) as unknown as LeagueEventRow[]).map(toEventView),
  }
}
