/**
 * Daily sync of every active Sleeper and ESPN connection (schedule in
 * vercel.json). Runs the same sync the commissioner's "Sync now" runs, so the
 * dashboard standings stay current without anyone pressing the button.
 *
 * Auth: Vercel Cron's bearer token, checked against CRON_SECRET. Without
 * that variable the route refuses every call.
 */
import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/src/lib/db'
import { isCronAuthorized } from '@/src/lib/cron-auth'
import { syncESPNLeague } from '@/src/lib/integrations/espn/sync'
import { syncSleeperLeague } from '@/src/lib/integrations/sleeper/sync'

export const dynamic = 'force-dynamic'
// 60s fits every Vercel plan, with or without Fluid compute.
export const maxDuration = 60

/** Most connections one run will sync, least recently synced first. */
const MAX_CONNECTIONS = 50
/** Stop starting new syncs after this, leaving room under maxDuration. */
const TIME_BUDGET_MS = 45_000

export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data, error } = await db
    .from('integration_connections')
    .select('id, provider')
    .eq('status', 'active')
    .in('provider', ['espn', 'sleeper'])
    .order('last_synced_at', { ascending: true, nullsFirst: true })
    .limit(MAX_CONNECTIONS)

  if (error) {
    console.error('cron sync-integrations: connection query failed:', error.code)
    return NextResponse.json({ error: 'Query failed' }, { status: 500 })
  }

  const started = Date.now()
  let synced = 0
  let failed = 0
  let deferred = 0
  for (const row of (data ?? []) as { id: string; provider: string }[]) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      deferred++
      continue
    }
    try {
      // Each sync writes its own sync-log row (success or error) and, on an
      // ESPN cookie rejection, marks the connection auth_required.
      if (row.provider === 'espn') await syncESPNLeague(row.id)
      else await syncSleeperLeague(row.id)
      synced++
    } catch (err) {
      failed++
      console.error(
        `cron sync-integrations: ${row.provider} sync failed:`,
        err instanceof Error ? err.name : 'unknown',
      )
    }
  }

  return NextResponse.json({ synced, failed, deferred })
}
