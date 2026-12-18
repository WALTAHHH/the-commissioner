/**
 * Standings and the current week's games, read from a stored ESPN sync
 * snapshot (`integration_sync_log.raw_snapshot`, written by `syncESPNLeague`).
 *
 * Pure and defensive: no network, no database, no cookies. A malformed or
 * partial snapshot yields null (nothing to show) rather than an exception, so
 * the dashboard card can never take the page down.
 *
 * Where the data lives in the snapshot (`{ league, members, matchups, ... }`):
 *  - `league.raw.teams[]` (views mTeam + mSettings): team id, name, abbrev,
 *    owners, `record.overall` { wins, losses, ties, pointsFor, pointsAgainst },
 *    and `playoffSeed`, ESPN's own current ranking.
 *  - `members[]`: normalized owner rows (id, displayName, teamId).
 *  - `matchups[]`: the games of `league.scoringPeriodId` only (sync filters
 *    them). Late in the season ESPN's matchup period can trail the scoring
 *    period (two-week playoff rounds), in which case the list is empty and the
 *    card shows standings alone.
 */

export type ESPNStandingRow = {
  teamId: number
  teamName: string
  ownerName: string | null
  wins: number
  losses: number
  ties: number
  pointsFor: number | null
  pointsAgainst: number | null
  /** 1-based position in the table. */
  rank: number
}

export type ESPNWeekGame = {
  homeTeamName: string
  awayTeamName: string | null
  homeScore: number | null
  awayScore: number | null
  winner: 'HOME' | 'AWAY' | 'TIE' | null
}

export type ESPNStandingsView = {
  leagueName: string
  seasonYear: number | null
  week: number | null
  standings: ESPNStandingRow[]
  games: ESPNWeekGame[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** ESPN dropped `location` + `nickname` for `name` around 2020; read both. */
function teamNameOf(team: Record<string, unknown>, teamId: number): string {
  const name = nonEmpty(team.name)
  if (name) return name
  const legacy = [nonEmpty(team.location), nonEmpty(team.nickname)].filter(Boolean).join(' ')
  if (legacy) return legacy
  return nonEmpty(team.abbrev) ?? `Team ${teamId}`
}

/**
 * Order used when ESPN gives no seed for every team: win percentage (a tie
 * counts half), then points for. Teams that have not played sort last.
 */
function compareByRecord(a: ESPNStandingRow, b: ESPNStandingRow): number {
  const pct = (r: ESPNStandingRow) => {
    const games = r.wins + r.losses + r.ties
    return games === 0 ? -1 : (r.wins + r.ties / 2) / games
  }
  const diff = pct(b) - pct(a)
  if (diff !== 0) return diff
  return (b.pointsFor ?? 0) - (a.pointsFor ?? 0)
}

export function parseESPNStandings(snapshot: unknown): ESPNStandingsView | null {
  try {
    const root = asRecord(snapshot)
    const league = asRecord(root?.league)
    if (!league) return null
    const payload = asRecord(league.raw) ?? league

    // Owner names from the normalized member rows: first owner listed per team.
    const ownerByTeam = new Map<number, string>()
    for (const entry of asArray(root?.members)) {
      const member = asRecord(entry)
      const teamId = finiteNumber(member?.teamId)
      const name = nonEmpty(member?.displayName)
      if (teamId !== null && name && !ownerByTeam.has(teamId)) ownerByTeam.set(teamId, name)
    }

    const rows: (ESPNStandingRow & { seed: number | null })[] = []
    const nameById = new Map<number, string>()
    for (const entry of asArray(payload.teams)) {
      const team = asRecord(entry)
      const teamId = finiteNumber(team?.id)
      if (!team || teamId === null) continue
      const overall = asRecord(asRecord(team.record)?.overall)
      const teamName = teamNameOf(team, teamId)
      nameById.set(teamId, teamName)
      const seed = finiteNumber(team.playoffSeed)
      rows.push({
        teamId,
        teamName,
        ownerName: ownerByTeam.get(teamId) ?? null,
        wins: finiteNumber(overall?.wins) ?? 0,
        losses: finiteNumber(overall?.losses) ?? 0,
        ties: finiteNumber(overall?.ties) ?? 0,
        pointsFor: finiteNumber(overall?.pointsFor) ?? finiteNumber(team.points),
        pointsAgainst: finiteNumber(overall?.pointsAgainst),
        rank: 0,
        seed: seed !== null && seed > 0 ? seed : null,
      })
    }
    if (rows.length === 0) return null

    // ESPN's playoff seed is its own standings order (it applies the league's
    // tiebreakers). Use it only when every team has a distinct one.
    const seeds = new Set(rows.map((r) => r.seed))
    const useSeeds = !seeds.has(null) && seeds.size === rows.length
    rows.sort(useSeeds ? (a, b) => (a.seed as number) - (b.seed as number) : compareByRecord)
    const standings: ESPNStandingRow[] = rows.map(({ seed: _seed, ...row }, index) => ({
      ...row,
      rank: index + 1,
    }))

    const games: ESPNWeekGame[] = []
    for (const entry of asArray(root?.matchups)) {
      const game = asRecord(entry)
      const homeId = finiteNumber(game?.homeTeamId)
      const awayId = finiteNumber(game?.awayTeamId)
      if (!game || homeId === null) continue
      const winner = game.winner
      games.push({
        homeTeamName: nameById.get(homeId) ?? `Team ${homeId}`,
        // A bye has no away side.
        awayTeamName: awayId === null ? null : nameById.get(awayId) ?? `Team ${awayId}`,
        homeScore: finiteNumber(game.homeScore),
        awayScore: finiteNumber(game.awayScore),
        winner: winner === 'HOME' || winner === 'AWAY' || winner === 'TIE' ? winner : null,
      })
    }

    const settings = asRecord(payload.settings)
    const week = finiteNumber(league.scoringPeriodId) ?? finiteNumber(payload.scoringPeriodId)
    return {
      leagueName: nonEmpty(league.name) ?? nonEmpty(settings?.name) ?? 'ESPN league',
      seasonYear: finiteNumber(league.seasonYear) ?? finiteNumber(payload.seasonId),
      week: week !== null && week > 0 ? week : null,
      standings,
      games,
    }
  } catch (err) {
    console.error('parseESPNStandings failed:', err)
    return null
  }
}
