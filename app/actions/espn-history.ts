'use server'

/**
 * Commissioner action: import past ESPN seasons into league history.
 * Gate is the same as adding a season record by hand (authorize
 * 'createSeasonRecord', commissioner only under decision 008).
 */
import { revalidatePath } from 'next/cache'
import { createClient } from '@/src/utils/supabase/server'
import { authorize } from '@/src/lib/auth/authorize'
import { isUuid } from '@/src/lib/invitations'
import { recordActivity } from '@/src/lib/activity'
import {
  importESPNHistory,
  type ESPNHistoryImportResult,
} from '@/src/lib/integrations/espn/history-import'

export async function importESPNHistoryAction(leagueId: string): Promise<ESPNHistoryImportResult> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'You must be signed in.' }
  if (!isUuid(leagueId)) return { ok: false, error: 'Invalid league ID.' }

  const allowed = await authorize({ userId: user.id, leagueId, action: 'importIntegrationHistory' })
  if (!allowed) return { ok: false, error: 'Only the commissioner can import history.' }

  const result = await importESPNHistory(leagueId, user.id)
  // A failed run can still have saved some seasons; log and show those too.
  const imported = result.imported ?? []
  if (imported.length > 0) {
    await recordActivity(
      leagueId,
      user.id,
      'season_record_created',
      `Imported ${imported.length} ${imported.length === 1 ? 'season' : 'seasons'} from ESPN`,
      { seasonYears: imported, provider: 'espn' },
    )
    revalidatePath(`/leagues/${leagueId}/history`)
  }
  return result
}
