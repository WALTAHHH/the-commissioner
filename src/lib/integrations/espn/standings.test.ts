/**
 * Checks for ESPN standings parsing (no test runner, repo convention).
 *
 *   npx tsx src/lib/integrations/espn/standings.test.ts
 */
import assert from 'node:assert/strict'
import { parseESPNStandings } from './standings'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

// Silence the parser's own error log for the malformed-input checks.
console.error = () => {}

function team(id: number, name: string, w: number, l: number, t: number, pf: number, pa: number, seed?: number) {
  return {
    id,
    name,
    abbrev: name.slice(0, 3).toUpperCase(),
    owners: [`{OWNER-${id}}`],
    playoffSeed: seed,
    record: { overall: { wins: w, losses: l, ties: t, pointsFor: pf, pointsAgainst: pa } },
  }
}

function snapshot(teams: unknown[], matchups: unknown[] = []) {
  return {
    league: {
      id: 123,
      name: 'Dynasty Bros',
      seasonYear: 2026,
      scoringPeriodId: 15,
      raw: { id: 123, seasonId: 2026, teams, settings: { name: 'Dynasty Bros' } },
    },
    members: [
      { id: '{OWNER-1}', displayName: 'Matt', teamId: 1 },
      { id: '{OWNER-2}', displayName: 'Sam', teamId: 2 },
    ],
    rosters: [],
    matchups,
    myRole: null,
  }
}

check('orders by ESPN playoff seed when every team has one', () => {
  const view = parseESPNStandings(
    snapshot([team(1, 'Alpha', 9, 5, 0, 1500, 1400, 2), team(2, 'Bravo', 8, 6, 0, 1600, 1300, 1)]),
  )
  assert.ok(view)
  assert.deepEqual(view.standings.map((r) => [r.rank, r.teamName]), [[1, 'Bravo'], [2, 'Alpha']])
})

check('falls back to win percentage, then points for, without seeds', () => {
  const view = parseESPNStandings(
    snapshot([
      team(1, 'Alpha', 7, 7, 0, 1500, 1400),
      team(2, 'Bravo', 7, 6, 1, 1300, 1300),
      team(3, 'Charlie', 7, 7, 0, 1550, 1400),
    ]),
  )
  assert.ok(view)
  assert.deepEqual(view.standings.map((r) => r.teamName), ['Bravo', 'Charlie', 'Alpha'])
})

check('duplicate seeds are not trusted', () => {
  const view = parseESPNStandings(
    // Bravo first in the input, so a seed-only sort would keep it on top.
    snapshot([team(2, 'Bravo', 4, 10, 0, 1600, 1300, 1), team(1, 'Alpha', 10, 4, 0, 1500, 1400, 1)]),
  )
  assert.ok(view)
  assert.equal(view.standings[0].teamName, 'Alpha')
})

check('record, points and owner name are carried through', () => {
  const view = parseESPNStandings(snapshot([team(1, 'Alpha', 9, 4, 1, 1501.24, 1399.5, 1)]))
  assert.ok(view)
  assert.deepEqual(view.standings[0], {
    teamId: 1,
    teamName: 'Alpha',
    ownerName: 'Matt',
    wins: 9,
    losses: 4,
    ties: 1,
    pointsFor: 1501.24,
    pointsAgainst: 1399.5,
    rank: 1,
  })
  assert.equal(view.leagueName, 'Dynasty Bros')
  assert.equal(view.seasonYear, 2026)
  assert.equal(view.week, 15)
})

check('legacy location + nickname team names are read', () => {
  const view = parseESPNStandings(
    snapshot([{ id: 4, location: 'Gotham', nickname: 'Knights', record: { overall: { wins: 1, losses: 0 } } }]),
  )
  assert.ok(view)
  assert.equal(view.standings[0].teamName, 'Gotham Knights')
  assert.equal(view.standings[0].ties, 0)
  assert.equal(view.standings[0].pointsFor, null)
})

check('games get team names, scores, winner and byes', () => {
  const view = parseESPNStandings(
    snapshot(
      [team(1, 'Alpha', 1, 0, 0, 100, 90, 1), team(2, 'Bravo', 0, 1, 0, 90, 100, 2)],
      [
        { matchupPeriodId: 15, homeTeamId: 1, awayTeamId: 2, homeScore: 101.2, awayScore: 99.8, winner: 'HOME' },
        { matchupPeriodId: 15, homeTeamId: 2, awayTeamId: null, homeScore: 80, awayScore: null, winner: null },
        { matchupPeriodId: 15, homeTeamId: 9, awayTeamId: 1, homeScore: null, awayScore: null, winner: 'SOMETHING' },
      ],
    ),
  )
  assert.ok(view)
  assert.deepEqual(view.games, [
    { homeTeamName: 'Alpha', awayTeamName: 'Bravo', homeScore: 101.2, awayScore: 99.8, winner: 'HOME' },
    { homeTeamName: 'Bravo', awayTeamName: null, homeScore: 80, awayScore: null, winner: null },
    { homeTeamName: 'Team 9', awayTeamName: 'Alpha', homeScore: null, awayScore: null, winner: null },
  ])
})

check('nothing to show: null, never a throw', () => {
  for (const bad of [null, undefined, 'x', 42, [], {}, { league: null }, { league: { raw: { teams: 'no' } } }, snapshot([])]) {
    assert.equal(parseESPNStandings(bad), null)
  }
})

check('teams without a numeric id are skipped', () => {
  const view = parseESPNStandings(snapshot([{ name: 'Ghost' }, team(1, 'Alpha', 1, 0, 0, 1, 1)]))
  assert.ok(view)
  assert.deepEqual(view.standings.map((r) => r.teamName), ['Alpha'])
})

console.log(`standings: ${passed} checks passed`)
