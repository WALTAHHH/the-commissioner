/**
 * Rewrites a connection's legacy bare ESPN cookie values encrypted, once a
 * key is set. Called by readers that already hold the row, so old rows are
 * upgraded the next time the league is synced or viewed. Best effort: a
 * failure is logged (without values) and the read carries on.
 */
import { db } from '@/src/lib/db'
import {
  cookieKey,
  cookiesNeedUpgrade,
  encryptCookie,
  isEncryptedCookie,
} from './cookie-crypto'

export async function upgradeStoredCookies(
  connectionId: string,
  row: { espn_s2?: unknown; swid?: unknown },
): Promise<void> {
  const key = cookieKey()
  if (!cookiesNeedUpgrade(row, key)) return
  try {
    // Only bare columns are rewritten. An encrypted column is left exactly as
    // stored, even one this key cannot read.
    const next: { espn_s2?: string | null; swid?: string | null } = {}
    for (const column of ['espn_s2', 'swid'] as const) {
      const value = row[column]
      if (typeof value === 'string' && value !== '' && !isEncryptedCookie(value)) {
        next[column] = encryptCookie(value, column, key)
      }
    }
    let query = db.from('integration_connections').update(next).eq('id', connectionId)
    // Only replace the values that were read, never a newer save.
    query = typeof row.espn_s2 === 'string' ? query.eq('espn_s2', row.espn_s2) : query.is('espn_s2', null)
    query = typeof row.swid === 'string' ? query.eq('swid', row.swid) : query.is('swid', null)
    const { error } = await query
    if (error) console.error('ESPN cookie upgrade failed:', error.code)
  } catch {
    console.error('ESPN cookie upgrade failed.')
  }
}
