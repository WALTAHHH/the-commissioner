/**
 * Checks for picking the current ESPN matchup period (no test runner).
 *
 *   npx tsx src/lib/integrations/espn/matchup-period.test.ts
 */
import assert from 'node:assert/strict'
import { pickCurrentMatchupPeriod } from './matchup-period'
import type { ESPNMatchup } from './types'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const game = (matchupPeriodId: number): ESPNMatchup => ({
  matchupPeriodId,
  homeTeamId: 1,
  awayTeamId: 2,
  homeScore: null,
  awayScore: null,
  winner: null,
})
// 14 regular-season weeks, then two-week playoff rounds as periods 15 and 16.
const season = [...Array.from({ length: 16 }, (_, i) => game(i + 1))]

check('regular season: scoring period and matchup period agree', () => {
  assert.equal(pickCurrentMatchupPeriod({}, 9, season), 9)
})
check('two-week playoff round, second week: ESPN status names the round', () => {
  // Scoring period 16 is the second week of round one (period 15). The
  // scoring period alone would point at period 16, the next round.
  assert.equal(pickCurrentMatchupPeriod({ currentMatchupPeriod: 15 }, 16, season), 15)
})
check('past the last matchup period: shows the last games', () => {
  assert.equal(pickCurrentMatchupPeriod(null, 18, season), 16)
})
check('ESPN status wins when it names a period that has games', () => {
  assert.equal(pickCurrentMatchupPeriod({ currentMatchupPeriod: 12 }, 13, season), 12)
})
check('ESPN status naming a period without games is ignored', () => {
  assert.equal(pickCurrentMatchupPeriod({ currentMatchupPeriod: 40 }, 10, season), 10)
})
check('non-numeric status is ignored', () => {
  assert.equal(pickCurrentMatchupPeriod({ currentMatchupPeriod: '15' }, 10, season), 10)
})
check('no games: null', () => {
  assert.equal(pickCurrentMatchupPeriod({ currentMatchupPeriod: 3 }, 3, []), null)
})
check('scoring period before any game: null', () => {
  assert.equal(pickCurrentMatchupPeriod({}, 0, season), null)
})

console.log(`matchup-period: ${passed} checks passed`)
