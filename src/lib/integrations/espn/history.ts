/**
 * Final results of a past ESPN season, turned into a season record.
 *
 * Pure: no network, no database. Input is one season's league payload
 * (view mTeam), as `ESPNAdapter.getSeasonTeams` returns it.
 *
 * ESPN marks a finished season's final places on each team:
 * `rankCalculatedFinal` in current seasons, `rankFinal` in older ones. Both
 * are 0 until the playoffs finish, so a season with no first place is treated
 * as not finished and is not imported.
 */

export type ESPNFinalPlace = {
  rank: number
  teamName: string
  ownerName: string | null
  wins: number
  losses: number
  ties: number
}

export type ESPNSeasonFinal = {
  seasonYear: number
  champion: ESPNFinalPlace
  runnerUp: ESPNFinalPlace | null
  /** Every team with a final place, best first. */
  places: ESPNFinalPlace[]
}

/** Matches MAX_NOTES in app/actions/history.ts. */
export const SEASON_NOTES_MAX = 1000
/** Matches MAX_TEAM_NAME in app/actions/history.ts. */
export const TEAM_NAME_MAX = 200

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function teamNameOf(team: Record<string, unknown>): string {
  const name = nonEmpty(team.name)
  if (name) return name
  const legacy = [nonEmpty(team.location), nonEmpty(team.nickname)].filter(Boolean).join(' ')
  if (legacy) return legacy
  return nonEmpty(team.abbrev) ?? `Team ${String(team.id ?? '?')}`
}

function displayNameOf(member: Record<string, unknown>): string | null {
  const display = nonEmpty(member.displayName)
  if (display) return display
  const full = [nonEmpty(member.firstName), nonEmpty(member.lastName)].filter(Boolean).join(' ')
  return full || null
}

/** Seasons to import: ESPN's list plus the bound season, newest first, deduped. */
export function seasonsToImport(previous: readonly number[], current: number | null, cap = 30): number[] {
  const years = new Set<number>()
  for (const year of [...previous, ...(current ? [current] : [])]) {
    if (Number.isInteger(year) && year >= 2000 && year <= 2100) years.add(year)
  }
  return [...years].sort((a, b) => b - a).slice(0, cap)
}

export function parseESPNSeasonFinal(payload: unknown, seasonYear: number): ESPNSeasonFinal | null {
  const root = asRecord(payload)
  if (!root) return null

  const memberNames = new Map<string, string>()
  for (const entry of asArray(root.members)) {
    const member = asRecord(entry)
    const id = nonEmpty(member?.id)
    const name = member ? displayNameOf(member) : null
    if (id && name) memberNames.set(id.toUpperCase(), name)
  }

  const places: ESPNFinalPlace[] = []
  for (const entry of asArray(root.teams)) {
    const team = asRecord(entry)
    if (!team) continue
    const rank = positiveInt(team.rankCalculatedFinal) ?? positiveInt(team.rankFinal)
    if (rank === null) continue
    const ownerId = nonEmpty(team.primaryOwner) ?? nonEmpty(asArray(team.owners)[0])
    const overall = asRecord(asRecord(team.record)?.overall)
    places.push({
      rank,
      teamName: teamNameOf(team),
      ownerName: ownerId ? memberNames.get(ownerId.toUpperCase()) ?? null : null,
      wins: count(overall?.wins),
      losses: count(overall?.losses),
      ties: count(overall?.ties),
    })
  }
  places.sort((a, b) => a.rank - b.rank)

  const champions = places.filter((p) => p.rank === 1)
  // No first place, or a shared one: not something we can record as fact.
  if (champions.length !== 1) return null
  const runnersUp = places.filter((p) => p.rank === 2)

  return {
    seasonYear,
    champion: champions[0],
    runnerUp: runnersUp.length === 1 ? runnersUp[0] : null,
    places,
  }
}

function placeLine(place: ESPNFinalPlace): string {
  const record = `${place.wins}-${place.losses}${place.ties ? `-${place.ties}` : ''}`
  const owner = place.ownerName ? ` (${place.ownerName})` : ''
  return `${place.rank}. ${place.teamName}${owner}, ${record}`
}

/** Champion team name as stored: with the owner when ESPN names one. */
export function championTeamLabel(final: ESPNSeasonFinal): string {
  const { teamName, ownerName } = final.champion
  const label = ownerName ? `${teamName} (${ownerName})` : teamName
  return label.slice(0, TEAM_NAME_MAX)
}

/**
 * Notes for the imported record: runner-up, then the final order, one line
 * per team. Lines that do not fit in SEASON_NOTES_MAX are dropped whole.
 */
export function seasonRecordNotes(final: ESPNSeasonFinal): string {
  const lines = ['Imported from ESPN.']
  if (final.runnerUp) lines.push(`Runner-up: ${final.runnerUp.teamName}${final.runnerUp.ownerName ? ` (${final.runnerUp.ownerName})` : ''}.`)
  lines.push('', 'Final standings:')
  let text = lines.join('\n')
  for (const place of final.places) {
    const next = `${text}\n${placeLine(place)}`
    if (next.length > SEASON_NOTES_MAX) break
    text = next
  }
  return text.slice(0, SEASON_NOTES_MAX)
}
