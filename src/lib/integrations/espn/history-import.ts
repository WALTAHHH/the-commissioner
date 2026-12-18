/**
 * Import past ESPN seasons into league history (`season_records`).
 *
 * For each season ESPN lists for the connected league, read the final places
 * and add a season record: champion team, runner-up and final standings in
 * the notes. Seasons that already have a record are left alone, so nothing a
 * commissioner wrote is overwritten, and running the import twice adds
 * nothing the second time.
 *
 * The caller has already checked that the user is the league's commissioner.
 * Cookies are read and used here only; nothing returned carries them.
 */
import { db } from '@/src/lib/db'
import { decryptCookieColumns } from './cookie-crypto'
import { upgradeStoredCookies } from './cookie-store'
import { ESPNAdapter, ESPNAuthRequiredError } from './adapter'
import { resolveCookies, describeESPNError } from './snapshot'
import {
  championTeamLabel,
  parseESPNSeasonFinal,
  seasonRecordNotes,
  seasonsToImport,
} from './history'

export type ESPNHistorySkip = { seasonYear: number; reason: 'exists' | 'unfinished' | 'unavailable' }

export type ESPNHistoryImportResult =
  | { ok: true; imported: number[]; skipped: ESPNHistorySkip[] }
  | { ok: false; error: string; imported?: number[] }

export async function importESPNHistory(
  leagueId: string,
  userId: string,
): Promise<ESPNHistoryImportResult> {
  const { data: row, error: connError } = await db
    .from('integration_connections')
    .select('id, status, external_league_id, season_year, espn_s2, swid')
    .eq('league_id', leagueId)
    .eq('provider', 'espn')
    .maybeSingle()

  if (connError) {
    console.error('importESPNHistory connection lookup failed:', connError.code)
    return { ok: false, error: 'Could not load the ESPN connection. Try again.' }
  }
  if (!row || row.status !== 'active') {
    return { ok: false, error: 'Connect ESPN for this league first.' }
  }

  const espnLeagueId = Number(String(row.external_league_id).trim())
  if (!Number.isInteger(espnLeagueId) || espnLeagueId <= 0) {
    return { ok: false, error: 'The stored ESPN league ID is not valid. Reconnect ESPN.' }
  }
  const boundSeason =
    typeof row.season_year === 'number' && row.season_year > 0 ? row.season_year : new Date().getFullYear()

  const cookies = resolveCookies(decryptCookieColumns(row)).cookies
  await upgradeStoredCookies(row.id as string, row)
  const adapter = new ESPNAdapter(cookies ? { ...cookies } : {})

  let years: number[]
  try {
    years = seasonsToImport(await adapter.getPreviousSeasons(espnLeagueId, boundSeason), boundSeason)
  } catch (err) {
    if (err instanceof ESPNAuthRequiredError) {
      return { ok: false, error: 'ESPN rejected your cookies (they may have expired). Update them on the ESPN page.' }
    }
    return { ok: false, error: describeESPNError(err, Boolean(cookies)) }
  }

  const { data: existingRows, error: existingError } = await db
    .from('season_records')
    .select('season_year')
    .eq('league_id', leagueId)
  if (existingError) {
    console.error('importESPNHistory season lookup failed:', existingError.code)
    return { ok: false, error: 'Could not read league history. Try again.' }
  }
  const existing = new Set(
    ((existingRows ?? []) as { season_year: number }[]).map((r) => r.season_year),
  )

  const imported: number[] = []
  const skipped: ESPNHistorySkip[] = []

  // One season at a time: ESPN rate-limits bursts, and leagues rarely have
  // more than a dozen seasons.
  for (const seasonYear of years) {
    if (existing.has(seasonYear)) {
      skipped.push({ seasonYear, reason: 'exists' })
      continue
    }

    let final
    try {
      final = parseESPNSeasonFinal(await adapter.getSeasonTeams(espnLeagueId, seasonYear), seasonYear)
    } catch (err) {
      if (err instanceof ESPNAuthRequiredError) {
        return {
          ok: false,
          error: 'ESPN rejected your cookies (they may have expired). Update them on the ESPN page.',
          imported,
        }
      }
      console.error(`importESPNHistory season ${seasonYear} failed:`, err instanceof Error ? err.name : 'unknown')
      skipped.push({ seasonYear, reason: 'unavailable' })
      continue
    }
    if (!final) {
      skipped.push({ seasonYear, reason: 'unfinished' })
      continue
    }

    const { error: insertError } = await db.from('season_records').insert({
      league_id: leagueId,
      season_year: seasonYear,
      champion_member_id: null,
      champion_team_name: championTeamLabel(final),
      runner_up_member_id: null,
      notes: seasonRecordNotes(final),
      created_by: userId,
    })
    if (insertError) {
      // 23505: someone added this season while the import ran. Theirs stands.
      if ((insertError as { code?: string }).code === '23505') {
        skipped.push({ seasonYear, reason: 'exists' })
        continue
      }
      console.error('importESPNHistory insert failed:', insertError.code)
      return { ok: false, error: `Saving season ${seasonYear} failed. Seasons already imported were kept.`, imported }
    }
    imported.push(seasonYear)
  }

  return { ok: true, imported, skipped }
}
