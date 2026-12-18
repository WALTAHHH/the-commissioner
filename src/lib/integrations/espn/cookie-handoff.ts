/**
 * Carries a private ESPN league's cookies from the import step to the review
 * step of `/leagues/new` without putting them in the URL.
 *
 * A URL ends up in browser history, the Referer header and server request
 * logs, so the cookies stay in the tab's sessionStorage instead. They are
 * stored with the league ID they were verified against, read once, and
 * removed on read. sessionStorage is per tab and is cleared when the tab
 * closes.
 *
 * Browser-only at runtime; the storage is a parameter so the logic can be
 * tested without a DOM.
 */

export const ESPN_COOKIE_HANDOFF_KEY = 'commissioner.espnCookieHandoff'

export type ESPNCookies = { espnS2: string; swid: string }

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    // Storage can be blocked (privacy settings); the import still works for
    // public leagues, and private ones can connect from the integrations hub.
    return null
  }
}

/** Save cookies verified for `leagueId`. Clears any earlier handoff. */
export function saveESPNCookies(
  leagueId: string,
  cookies: ESPNCookies,
  storage: Storage | null = browserStorage(),
): void {
  if (!storage) return
  try {
    storage.setItem(ESPN_COOKIE_HANDOFF_KEY, JSON.stringify({ leagueId, ...cookies }))
  } catch {
    // Quota or blocked storage: drop the handoff rather than fail the import.
  }
}

/** Remove any stored handoff. */
export function clearESPNCookies(storage: Storage | null = browserStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(ESPN_COOKIE_HANDOFF_KEY)
  } catch {
    // Nothing to do.
  }
}

/**
 * Return the cookies saved for `leagueId` and remove them. Returns undefined
 * when nothing is stored, the stored value is malformed, or it belongs to a
 * different league (it is removed in every case).
 */
export function takeESPNCookies(
  leagueId: string,
  storage: Storage | null = browserStorage(),
): ESPNCookies | undefined {
  if (!storage) return undefined
  let raw: string | null = null
  try {
    raw = storage.getItem(ESPN_COOKIE_HANDOFF_KEY)
  } catch {
    return undefined
  }
  clearESPNCookies(storage)
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return undefined
    const { leagueId: storedId, espnS2, swid } = parsed as Record<string, unknown>
    if (storedId !== leagueId) return undefined
    if (typeof espnS2 !== 'string' || typeof swid !== 'string') return undefined
    if (!espnS2.trim() || !swid.trim()) return undefined
    return { espnS2: espnS2.trim(), swid: swid.trim() }
  } catch {
    return undefined
  }
}
