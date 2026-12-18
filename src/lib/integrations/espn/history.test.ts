/**
 * Checks for ESPN season-final parsing (no test runner, repo convention).
 *
 *   npx tsx src/lib/integrations/espn/history.test.ts
 */
import assert from 'node:assert/strict'
import {
  SEASON_NOTES_MAX,
  championTeamLabel,
  parseESPNSeasonFinal,
  seasonRecordNotes,
  seasonsToImport,
} from './history'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const members = [
  { id: '{AAA}', displayName: 'Matt' },
  { id: '{BBB}', firstName: 'Sam', lastName: 'Lee' },
]
function team(id: number, name: string, rank: number, w: number, l: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    name,
    primaryOwner: id === 1 ? '{aaa}' : id === 2 ? '{BBB}' : undefined,
    rankCalculatedFinal: rank,
    record: { overall: { wins: w, losses: l, ties: 0 } },
    ...extra,
  }
}

check('champion, runner-up and order come from final ranks', () => {
  const final = parseESPNSeasonFinal(
    { members, teams: [team(3, 'Charlie', 3, 9, 5), team(2, 'Bravo', 2, 10, 4), team(1, 'Alpha', 1, 8, 6)] },
    2023,
  )
  assert.ok(final)
  assert.equal(final.seasonYear, 2023)
  assert.equal(final.champion.teamName, 'Alpha')
  assert.equal(final.champion.ownerName, 'Matt')
  assert.equal(final.runnerUp?.teamName, 'Bravo')
  assert.equal(final.runnerUp?.ownerName, 'Sam Lee')
  assert.deepEqual(final.places.map((p) => p.rank), [1, 2, 3])
})

check('older seasons: rankFinal and location + nickname are read', () => {
  const final = parseESPNSeasonFinal(
    { teams: [{ id: 5, location: 'Gotham', nickname: 'Knights', rankFinal: 1, rankCalculatedFinal: 0 }] },
    2015,
  )
  assert.ok(final)
  assert.equal(final.champion.teamName, 'Gotham Knights')
  assert.equal(final.champion.ownerName, null)
  assert.equal(final.runnerUp, null)
})

check('unfinished season (all ranks 0): null', () => {
  assert.equal(
    parseESPNSeasonFinal({ members, teams: [team(1, 'Alpha', 0, 8, 6), team(2, 'Bravo', 0, 9, 5)] }, 2026),
    null,
  )
})

check('two teams ranked first: null, not a guess', () => {
  assert.equal(
    parseESPNSeasonFinal({ teams: [team(1, 'Alpha', 1, 8, 6), team(2, 'Bravo', 1, 9, 5)] }, 2020),
    null,
  )
})

check('malformed payloads: null, never a throw', () => {
  for (const bad of [null, undefined, 7, 'x', [], {}, { teams: 'no' }, { teams: [null, 3] }]) {
    assert.equal(parseESPNSeasonFinal(bad, 2020), null)
  }
})

check('notes list runner-up and the final order', () => {
  const final = parseESPNSeasonFinal(
    { members, teams: [team(1, 'Alpha', 1, 8, 6), team(2, 'Bravo', 2, 10, 4, { record: { overall: { wins: 10, losses: 3, ties: 1 } } })] },
    2023,
  )!
  assert.equal(
    seasonRecordNotes(final),
    'Imported from ESPN.\nRunner-up: Bravo (Sam Lee).\n\nFinal standings:\n1. Alpha (Matt), 8-6\n2. Bravo (Sam Lee), 10-3-1',
  )
  assert.equal(championTeamLabel(final), 'Alpha (Matt)')
})

check('notes stay within the length limit, dropping whole lines', () => {
  const teams = Array.from({ length: 40 }, (_, i) => team(i + 10, `Team with a long name number ${i + 1}`, i + 1, 7, 7))
  const notes = seasonRecordNotes(parseESPNSeasonFinal({ teams }, 2022)!)
  assert.ok(notes.length <= SEASON_NOTES_MAX)
  assert.ok(notes.split('\n').at(-1)!.endsWith(', 7-7'))
})

check('seasons to import: ESPN list plus current, newest first, deduped, capped', () => {
  assert.deepEqual(seasonsToImport([2021, 2019, 2020, 2021], 2022), [2022, 2021, 2020, 2019])
  assert.deepEqual(seasonsToImport([], null), [])
  assert.deepEqual(seasonsToImport([1990, 2019.5, 2019], 2020), [2020, 2019])
  assert.equal(seasonsToImport(Array.from({ length: 50 }, (_, i) => 2000 + i), null).length, 30)
})

console.log(`espn-history: ${passed} checks passed`)
