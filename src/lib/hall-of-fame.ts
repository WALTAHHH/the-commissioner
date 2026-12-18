/**
 * Public hall of fame (migration 0022).
 *
 * The public page is the only page in the app that anyone can open without
 * signing in, so it shows the least it can: the league name, each season's
 * champion and runner-up, and award names with their winners, all by TEAM
 * NAME as recorded. No member names, emails, notes, recaps, money or member
 * ids leave the server; an owner name the ESPN import appends in brackets is
 * dropped. A commissioner can still type anything into a team name. `buildHallOfFame` is the single place that decides what shows,
 * and `hall-of-fame.test.ts` checks it.
 */

import { randomBytes } from 'node:crypto'
import { db } from '@/src/lib/db'

export type HofRecordInput = {
  season_year: number
  champion_member_id: string | null
  champion_team_name: string | null
  runner_up_member_id: string | null
}
export type HofAwardInput = {
  season_year: number
  member_id: string | null
  award_name: string
}

export type HallOfFameSeason = {
  year: number
  champion: string | null
  runnerUp: string | null
  awards: { name: string; winner: string | null }[]
}

export type HallOfFame = {
  leagueName: string
  seasons: HallOfFameSeason[]
  /** Teams with at least one title, most titles first. */
  titleLeaders: { team: string; titles: number; years: number[] }[]
}

const UNNAMED = 'Unnamed team'

/**
 * The ESPN history import records a champion as "Team Name (Owner Name)"
 * (`championTeamLabel` in integrations/espn/history.ts). The owner is a
 * person, so the public page drops a trailing parenthetical.
 */
export function stripOwnerSuffix(label: string): string {
  return label.replace(/\s*\([^()]*\)\s*$/, '').trim()
}

/** Folds history rows into the public view. `teamNames` maps league_members.id to team_name. */
export function buildHallOfFame(
  leagueName: string,
  records: HofRecordInput[],
  awards: HofAwardInput[],
  teamNames: Record<string, string | null>,
): HallOfFame {
  const team = (memberId: string | null): string | null => {
    if (!memberId) return null
    return teamNames[memberId]?.trim() || UNNAMED
  }

  const byYear = new Map<number, HallOfFameSeason>()
  const season = (year: number) => {
    let s = byYear.get(year)
    if (!s) {
      s = { year, champion: null, runnerUp: null, awards: [] }
      byYear.set(year, s)
    }
    return s
  }
  for (const r of records) {
    const s = season(r.season_year)
    // A linked member is named by their team; a free-text champion (old or
    // imported seasons with no member) by the recorded label, owner dropped.
    s.champion = r.champion_member_id
      ? team(r.champion_member_id)
      : stripOwnerSuffix(r.champion_team_name ?? '') || null
    s.runnerUp = team(r.runner_up_member_id)
  }
  for (const a of awards) {
    const name = a.award_name.trim()
    if (!name) continue
    season(a.season_year).awards.push({ name, winner: team(a.member_id) })
  }
  const seasons = [...byYear.values()]
    .filter((s) => s.champion || s.runnerUp || s.awards.length > 0)
    .sort((a, b) => b.year - a.year)
  for (const s of seasons) s.awards.sort((a, b) => a.name.localeCompare(b.name))

  const titles = new Map<string, number[]>()
  for (const s of seasons) {
    if (!s.champion) continue
    titles.set(s.champion, [...(titles.get(s.champion) ?? []), s.year])
  }
  const titleLeaders = [...titles.entries()]
    .map(([teamName, years]) => ({ team: teamName, titles: years.length, years: years.sort((a, b) => a - b) }))
    .sort((a, b) => b.titles - a.titles || a.team.localeCompare(b.team))

  return { leagueName, seasons, titleLeaders }
}

/** 24 url-safe characters, 144 bits: not guessable, not enumerable. */
export function newHallOfFameToken(): string {
  return randomBytes(18).toString('base64url')
}

const TOKEN = /^[A-Za-z0-9_-]{24}$/
export function isHallOfFameToken(value: string): boolean {
  return TOKEN.test(value)
}

/** Postgres "column does not exist" codes: 0022 not applied yet. */
const MISSING_COLUMN = new Set(['42703', 'PGRST204'])
export function isMissingColumn(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && MISSING_COLUMN.has(code)
}

/**
 * The public view for a share token, or null for a bad, unknown or
 * switched-off token. Never throws; any read error is null (page 404s).
 */
export async function loadPublicHallOfFame(token: string): Promise<HallOfFame | null> {
  if (!isHallOfFameToken(token)) return null
  const league = await db
    .from('leagues')
    .select('id, name')
    .eq('hall_of_fame_token', token)
    .maybeSingle()
  if (league.error || !league.data) return null
  const { id, name } = league.data as { id: string; name: string }

  const [records, awards, members] = await Promise.all([
    db.from('season_records').select('season_year, champion_member_id, champion_team_name, runner_up_member_id').eq('league_id', id),
    db.from('league_awards').select('season_year, member_id, award_name').eq('league_id', id),
    db.from('league_members').select('id, team_name').eq('league_id', id),
  ])
  if (records.error || awards.error || members.error) {
    console.error('loadPublicHallOfFame:', records.error ?? awards.error ?? members.error)
    return null
  }
  const teamNames: Record<string, string | null> = {}
  for (const m of (members.data ?? []) as { id: string; team_name: string | null }[]) {
    teamNames[m.id] = m.team_name
  }
  return buildHallOfFame(
    name,
    (records.data ?? []) as HofRecordInput[],
    (awards.data ?? []) as HofAwardInput[],
    teamNames,
  )
}

export type HallOfFameSharing =
  | { status: 'off' }
  | { status: 'on'; token: string }
  | { status: 'missing' }
  | { status: 'error' }

/** Sharing state for the commissioner's card. Callers gate on isCommissioner. */
export async function loadHallOfFameSharing(leagueId: string): Promise<HallOfFameSharing> {
  const { data, error } = await db
    .from('leagues')
    .select('hall_of_fame_token')
    .eq('id', leagueId)
    .maybeSingle()
  if (error) {
    if (isMissingColumn(error)) return { status: 'missing' }
    console.error('loadHallOfFameSharing:', error)
    return { status: 'error' }
  }
  const token = (data as { hall_of_fame_token: string | null } | null)?.hall_of_fame_token
  return token ? { status: 'on', token } : { status: 'off' }
}
