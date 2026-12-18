import { timingSafeEqual } from 'node:crypto'

/**
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the project has
 * a CRON_SECRET environment variable. Fails closed: with no secret configured,
 * or a secret shorter than 16 characters, every request is refused.
 */
export function isCronAuthorized(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 16 || !authorization) return false
  const expected = Buffer.from(`Bearer ${secret}`)
  const given = Buffer.from(authorization)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
