/**
 * Checks for ESPN cookie encryption at rest (no test runner, repo
 * convention). Run with:
 *
 *   npx tsx src/lib/integrations/espn/cookie-crypto.test.ts
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  cookieKey,
  cookiesNeedUpgrade,
  decryptCookie,
  decryptCookieColumns,
  encryptCookie,
  encryptCookieColumns,
  isEncryptedCookie,
} from './cookie-crypto'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const key = randomBytes(32)
const otherKey = randomBytes(32)
const s2 = 'AEBxyz%2Babc%3D%3Dlong-espn-s2-value'
const swid = '{ABCDEF12-3456-7890-ABCD-EF1234567890}'

check('key: read from base64 env, 32 bytes only', () => {
  assert.equal(cookieKey({ ESPN_COOKIE_KEY: key.toString('base64') })?.equals(key), true)
  assert.equal(cookieKey({}), null)
  assert.equal(cookieKey({ ESPN_COOKIE_KEY: '  ' }), null)
  assert.equal(cookieKey({ ESPN_COOKIE_KEY: randomBytes(16).toString('base64') }), null)
})

check('round trip for both columns', () => {
  const enc = encryptCookieColumns({ espnS2: s2, swid }, key)
  assert.ok(isEncryptedCookie(enc.espn_s2) && isEncryptedCookie(enc.swid))
  assert.deepEqual(decryptCookieColumns(enc, key), { espnS2: s2, swid })
})

check('stored value does not contain the cookie', () => {
  const enc = encryptCookie(s2, 'espn_s2', key)!
  assert.ok(!enc.includes(s2) && !enc.includes('espn-s2-value'))
})

check('same value encrypts differently each time (random IV)', () => {
  assert.notEqual(encryptCookie(swid, 'swid', key), encryptCookie(swid, 'swid', key))
})

check('wrong key, no key, swapped column or tampering returns null', () => {
  const enc = encryptCookie(swid, 'swid', key)!
  assert.equal(decryptCookie(enc, 'swid', otherKey), null)
  assert.equal(decryptCookie(enc, 'swid', null), null)
  assert.equal(decryptCookie(enc, 'espn_s2', key), null)
  const parts = enc.split(':')
  const ct = Buffer.from(parts[4], 'base64url')
  ct[0] ^= 1
  parts[4] = ct.toString('base64url')
  assert.equal(decryptCookie(parts.join(':'), 'swid', key), null)
  assert.equal(decryptCookie('enc:v1:onlytwo:parts', 'swid', key), null)
  const shortTag = enc.split(':')
  shortTag[3] = shortTag[3].slice(0, 8)
  assert.equal(decryptCookie(shortTag.join(':'), 'swid', key), null)
})

check('legacy bare values still read, with or without a key', () => {
  assert.equal(decryptCookie(swid, 'swid', key), swid)
  assert.equal(decryptCookie(swid, 'swid', null), swid)
})

check('null, empty and non-strings stay null', () => {
  assert.deepEqual(encryptCookieColumns(null, key), { espn_s2: null, swid: null })
  assert.deepEqual(encryptCookieColumns({ espnS2: '', swid: undefined }, key), { espn_s2: null, swid: null })
  assert.equal(decryptCookie(null, 'swid', key), null)
  assert.equal(decryptCookie(42, 'swid', key), null)
})

check('without a key, writes store the bare value', () => {
  assert.deepEqual(encryptCookieColumns({ espnS2: s2, swid }, null), { espn_s2: s2, swid })
})

check('upgrade needed only with a key and a bare value', () => {
  assert.equal(cookiesNeedUpgrade({ espn_s2: s2, swid }, key), true)
  assert.equal(cookiesNeedUpgrade({ espn_s2: s2, swid }, null), false)
  assert.equal(cookiesNeedUpgrade(encryptCookieColumns({ espnS2: s2, swid }, key), key), false)
  assert.equal(cookiesNeedUpgrade({ espn_s2: null, swid: null }, key), false)
  assert.equal(cookiesNeedUpgrade({ espn_s2: encryptCookie(s2, 'espn_s2', key), swid }, key), true)
})

console.log(`cookie-crypto: ${passed} checks passed`)
