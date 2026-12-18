import type { ESPNMatchup } from './types'

/**
 * Which matchup period counts as "this week" for a sync.
 *
 * ESPN keys games by matchup period, while the league reports a scoring
 * period (an NFL week). They match in the regular season, but a two-week
 * playoff round covers two scoring periods with one matchup period, and
 * after that the numbers drift apart. Filtering games by the scoring period
 * then finds nothing.
 *
 * Order of trust:
 *  1. `status.currentMatchupPeriod` from the league payload, when ESPN sends
 *     it and some game carries that period.
 *  2. The latest matchup period at or before the scoring period.
 *  3. null when there are no games to choose from.
 */
export function pickCurrentMatchupPeriod(
  rawStatus: unknown,
  scoringPeriodId: number,
  matchups: readonly ESPNMatchup[],
): number | null {
  const periods = new Set(matchups.map((m) => m.matchupPeriodId))
  if (periods.size === 0) return null

  const status =
    rawStatus && typeof rawStatus === 'object' && !Array.isArray(rawStatus)
      ? (rawStatus as Record<string, unknown>)
      : null
  const reported = status?.currentMatchupPeriod
  if (typeof reported === 'number' && periods.has(reported)) return reported

  let best: number | null = null
  for (const period of periods) {
    if (period <= scoringPeriodId && (best === null || period > best)) best = period
  }
  return best
}
