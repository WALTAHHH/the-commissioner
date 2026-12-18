/**
 * Checks for the cron bearer check (no test runner, repo convention).
 *
 *   npx tsx src/lib/cron-auth.test.ts
 */
import assert from 'node:assert/strict'
import { isCronAuthorized } from './cron-auth'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const SECRET = 'a-long-enough-cron-secret'

check('matching bearer token: allowed', () => {
  assert.equal(isCronAuthorized(`Bearer ${SECRET}`, SECRET), true)
})
check('wrong token: refused', () => {
  assert.equal(isCronAuthorized('Bearer a-long-enough-cron-secreX', SECRET), false)
})
check('token without the Bearer prefix: refused', () => {
  assert.equal(isCronAuthorized(SECRET, SECRET), false)
})
check('no header: refused', () => {
  assert.equal(isCronAuthorized(null, SECRET), false)
})
check('no secret configured: refused, even for "Bearer undefined"', () => {
  assert.equal(isCronAuthorized('Bearer undefined', undefined), false)
  assert.equal(isCronAuthorized('Bearer ', ''), false)
})
check('short secret: refused', () => {
  assert.equal(isCronAuthorized('Bearer short', 'short'), false)
})

console.log(`cron-auth: ${passed} checks passed`)
