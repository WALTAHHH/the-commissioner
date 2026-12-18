/**
 * Checks for viewerAccess, the league-page gate in loadLeagueContext
 * (no test runner, repo convention). Run with:
 *
 *   npx tsx src/lib/dashboard-access.test.ts
 */
import assert from 'node:assert/strict'
import { viewerAccess } from './dashboard'

const OWNER = 'user-owner'
const OTHER = 'user-other'
let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

check('leagues.commissioner_id is commissioner with no membership row', () => {
  assert.deepEqual(viewerAccess(OWNER, OWNER, null), { isCommissioner: true, isMember: false })
})

check('active commissioner-role row is commissioner and member', () => {
  assert.deepEqual(viewerAccess(OWNER, OTHER, { role: 'commissioner', status: 'active' }), {
    isCommissioner: true,
    isMember: true,
  })
})

for (const status of ['removed', 'pending', 'invited', '']) {
  check(`commissioner-role row with status "${status}" grants nothing`, () => {
    assert.deepEqual(viewerAccess(OWNER, OTHER, { role: 'commissioner', status }), {
      isCommissioner: false,
      isMember: false,
    })
  })
}

check('active plain member is member only', () => {
  assert.deepEqual(viewerAccess(OWNER, OTHER, { role: 'member', status: 'active' }), {
    isCommissioner: false,
    isMember: true,
  })
})

check('no row and not the owner grants nothing', () => {
  assert.deepEqual(viewerAccess(OWNER, OTHER, undefined), { isCommissioner: false, isMember: false })
})

console.log(`dashboard-access: ${passed} checks passed`)
