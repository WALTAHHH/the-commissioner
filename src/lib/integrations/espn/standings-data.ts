import { db } from '@/src/lib/db'
import { getProviderConnection } from '../connections'
import { parseESPNStandings, type ESPNStandingsView } from './standings'

export type ESPNStandingsData = {
  view: ESPNStandingsView
  externalLeagueId: string
  lastSyncedAt: Date | null
}

/**
 * ESPN standings for the league dashboard, from the last successful sync.
 *
 * Reads stored data only: no ESPN call and no cookie column (the connection
 * view reduces cookies to a boolean). Null when there is no active ESPN
 * connection, no successful sync, or nothing in the snapshot to show. The
 * caller has already passed `loadLeagueContext`. Never throws.
 */
export async function getESPNStandingsData(leagueId: string): Promise<ESPNStandingsData | null> {
  try {
    const connection = await getProviderConnection(leagueId, 'espn')
    if (!connection || connection.status !== 'active') return null

    const { data: log, error } = await db
      .from('integration_sync_log')
      .select('id, raw_snapshot')
      .eq('connection_id', connection.id)
      .eq('status', 'success')
      .order('synced_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) {
      console.error('getESPNStandingsData sync-log query failed:', error)
      return null
    }
    if (!log) return null

    const view = parseESPNStandings(log.raw_snapshot)
    if (!view) return null
    return {
      view,
      externalLeagueId: connection.externalLeagueId,
      lastSyncedAt: connection.lastSyncedAt,
    }
  } catch (err) {
    console.error('getESPNStandingsData unexpected error:', err)
    return null
  }
}
