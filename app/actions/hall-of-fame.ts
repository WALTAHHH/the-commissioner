'use server'

/**
 * Public hall of fame sharing. Only the league's commissioner (authorize():
 * no helper role may) may turn the public link on or off. Turning it on
 * always makes a new token, so a link that was shared and then switched off
 * never comes back.
 */

import { revalidatePath } from 'next/cache'
import { db } from '@/src/lib/db'
import { authorize } from '@/src/lib/auth/authorize'
import { createClient } from '@/src/utils/supabase/server'
import { recordActivity } from '@/src/lib/activity'
import { isUuid } from '@/src/lib/invitations'
import { isMissingColumn, newHallOfFameToken } from '@/src/lib/hall-of-fame'

export type HallOfFameActionResult = { error: string | null; token: string | null }

export async function setHallOfFameSharing(
  leagueId: string,
  enabled: boolean,
): Promise<HallOfFameActionResult> {
  if (!isUuid(leagueId)) return { error: 'League not found.', token: null }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Sign in first.', token: null }

  // Same rule as the History page's card (ctx.isCommissioner): the league's
  // commissioner_id, or an active membership with role commissioner.
  if (!(await authorize({ userId: user.id, leagueId, action: 'shareHallOfFame' }))) {
    return { error: 'Only the commissioner can share the hall of fame.', token: null }
  }

  const token = enabled ? newHallOfFameToken() : null
  const { error: updateError } = await db
    .from('leagues')
    .update({ hall_of_fame_token: token })
    .eq('id', leagueId)
  if (updateError) {
    if (isMissingColumn(updateError)) {
      return { error: 'Sharing needs a database update first.', token: null }
    }
    console.error('setHallOfFameSharing:', updateError)
    return { error: 'Could not change sharing. Try again.', token: null }
  }

  await recordActivity(
    leagueId,
    user.id,
    'league_settings_changed',
    enabled ? 'Turned on the public hall of fame link' : 'Turned off the public hall of fame link',
  )
  revalidatePath(`/leagues/${leagueId}/history`)
  return { error: null, token }
}
