/**
 * Encryption at rest for the ESPN cookie columns
 * (`integration_connections.espn_s2`, `integration_connections.swid`).
 *
 * Format of an encrypted value, stored in the same text column:
 *   enc:v1:<iv base64url>:<auth tag base64url>:<ciphertext base64url>
 * AES-256-GCM with a random 12-byte IV per value. The column name is bound as
 * additional authenticated data, so a value cannot be moved to the other
 * column and still decrypt.
 *
 * Key: `ESPN_COOKIE_KEY`, 32 random bytes in base64 (server only, never
 * NEXT_PUBLIC_). Generate with `openssl rand -base64 32`.
 *
 * Rows written before this existed hold the bare value. They still read, and
 * `cookiesNeedUpgrade` tells a caller that has the row to rewrite them
 * encrypted. Without a key, writes store the bare value (and log a warning
 * once) so the app keeps working until the key is set; reads of an encrypted
 * value without the right key return null, which the app already treats as
 * "no cookies".
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export type CookieColumn = 'espn_s2' | 'swid'

const PREFIX = 'enc:v1:'
const KEY_ENV = 'ESPN_COOKIE_KEY'

let warnedNoKey = false

/** The key from the environment, or null when unset or malformed. */
export function cookieKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env[KEY_ENV]?.trim()
  if (!raw) return null
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    console.error(`${KEY_ENV} must be 32 bytes in base64; ignoring it.`)
    return null
  }
  return key
}

export function isEncryptedCookie(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX)
}

/** Value to store in `column`. Null and empty stay null. */
export function encryptCookie(
  plain: string | null | undefined,
  column: CookieColumn,
  key: Buffer | null = cookieKey(),
): string | null {
  if (plain == null || plain === '') return null
  if (!key) {
    if (!warnedNoKey) {
      warnedNoKey = true
      console.warn(`${KEY_ENV} is not set; ESPN cookies are stored unencrypted.`)
    }
    return plain
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(column))
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`
}

/**
 * The bare cookie value from a stored column value. A legacy bare value is
 * returned as is. An encrypted value that cannot be decrypted (no key, wrong
 * key, tampered) returns null. Never logs the value.
 */
export function decryptCookie(
  stored: unknown,
  column: CookieColumn,
  key: Buffer | null = cookieKey(),
): string | null {
  if (typeof stored !== 'string' || stored === '') return null
  if (!stored.startsWith(PREFIX)) return stored
  if (!key) {
    console.error(`An encrypted ESPN cookie was read but ${KEY_ENV} is not set.`)
    return null
  }
  const parts = stored.slice(PREFIX.length).split(':')
  if (parts.length !== 3) return null
  try {
    const [iv, tag, ciphertext] = parts.map((p) => Buffer.from(p, 'base64url'))
    if (iv.length !== 12 || tag.length !== 16) return null
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from(column))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    console.error(`An ESPN cookie in ${column} could not be decrypted.`)
    return null
  }
}

/** Both columns, encrypted for an insert or update. */
export function encryptCookieColumns(
  cookies: { espnS2?: string | null; swid?: string | null } | null | undefined,
  key: Buffer | null = cookieKey(),
): { espn_s2: string | null; swid: string | null } {
  return {
    espn_s2: encryptCookie(cookies?.espnS2, 'espn_s2', key),
    swid: encryptCookie(cookies?.swid, 'swid', key),
  }
}

/** Both columns, decrypted, from a row that selected them. */
export function decryptCookieColumns(
  row: { espn_s2?: unknown; swid?: unknown },
  key: Buffer | null = cookieKey(),
): { espnS2: string | null; swid: string | null } {
  return {
    espnS2: decryptCookie(row.espn_s2, 'espn_s2', key),
    swid: decryptCookie(row.swid, 'swid', key),
  }
}

/** True when a key is set and either column still holds a bare value. */
export function cookiesNeedUpgrade(
  row: { espn_s2?: unknown; swid?: unknown },
  key: Buffer | null = cookieKey(),
): boolean {
  if (!key) return false
  return [row.espn_s2, row.swid].some(
    (v) => typeof v === 'string' && v !== '' && !isEncryptedCookie(v),
  )
}
