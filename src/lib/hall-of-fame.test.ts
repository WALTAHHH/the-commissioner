/**
 * Checks for the public hall of fame: what it shows, and that it shows
 * nothing else. No test runner, repo convention:
 *
 *   npx tsx src/lib/hall-of-fame.test.ts
 */
import assert from 'node:assert/strict'
import { buildHallOfFame, isHallOfFameToken, newHallOfFameToken } from './hall-of-fame'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const teams = { m1: 'Gronk Shots', m2: 'Waiver Wire Warriors', m3: null, m4: '  ' }

console.log('hall-of-fame')

check('seasons are newest first with champion and runner-up by team name', () => {
  const h = buildHallOfFame('L', [
    { season_year: 2024, champion_member_id: 'm1', champion_team_name: null, runner_up_member_id: 'm2' },
    { season_year: 2025, champion_member_id: 'm2', champion_team_name: null, runner_up_member_id: 'm1' },
  ], [], teams)
  assert.deepEqual(h.seasons.map((s) => s.year), [2025, 2024])
  assert.equal(h.seasons[1].champion, 'Gronk Shots')
  assert.equal(h.seasons[1].runnerUp, 'Waiver Wire Warriors')
})

check('a linked champion is named by their team, never by the recorded label', () => {
  // The ESPN import records "Team (Owner Name)": the owner must not show.
  const h = buildHallOfFame('L', [
    { season_year: 2019, champion_member_id: 'm1', champion_team_name: 'Gronk Shots (Jane Smith)', runner_up_member_id: null },
  ], [], teams)
  assert.equal(h.seasons[0].champion, 'Gronk Shots')
  assert.ok(!JSON.stringify(h).includes('Jane'))
  assert.equal(h.seasons[0].runnerUp, null)
})

check('an unlinked imported champion drops the owner in brackets', () => {
  const h = buildHallOfFame('L', [
    { season_year: 2015, champion_member_id: null, champion_team_name: 'Old Timers (Bob Jones)', runner_up_member_id: null },
    { season_year: 2016, champion_member_id: null, champion_team_name: 'Plain Name', runner_up_member_id: null },
  ], [], teams)
  assert.equal(h.seasons[1].champion, 'Old Timers')
  assert.equal(h.seasons[0].champion, 'Plain Name')
  assert.ok(!JSON.stringify(h).includes('Bob'))
})

check('a member with no team name shows as Unnamed team, never a person', () => {
  const h = buildHallOfFame('L', [
    { season_year: 2020, champion_member_id: 'm3', champion_team_name: null, runner_up_member_id: 'm4' },
  ], [{ season_year: 2020, member_id: 'gone', award_name: 'Sacko' }], teams)
  assert.equal(h.seasons[0].champion, 'Unnamed team')
  assert.equal(h.seasons[0].runnerUp, 'Unnamed team')
  assert.equal(h.seasons[0].awards[0].winner, 'Unnamed team')
})

check('title leaders count titles, most first, with years', () => {
  const h = buildHallOfFame('L', [
    { season_year: 2021, champion_member_id: 'm1', champion_team_name: null, runner_up_member_id: null },
    { season_year: 2023, champion_member_id: 'm1', champion_team_name: null, runner_up_member_id: null },
    { season_year: 2022, champion_member_id: 'm2', champion_team_name: null, runner_up_member_id: null },
  ], [], teams)
  assert.deepEqual(h.titleLeaders, [
    { team: 'Gronk Shots', titles: 2, years: [2021, 2023] },
    { team: 'Waiver Wire Warriors', titles: 1, years: [2022] },
  ])
})

check('awards group by season, sorted by name; blank award names are dropped', () => {
  const h = buildHallOfFame('L', [], [
    { season_year: 2024, member_id: 'm2', award_name: 'Sacko' },
    { season_year: 2024, member_id: 'm1', award_name: 'Best Trade' },
    { season_year: 2024, member_id: null, award_name: '  ' },
  ], teams)
  assert.deepEqual(h.seasons[0].awards, [
    { name: 'Best Trade', winner: 'Gronk Shots' },
    { name: 'Sacko', winner: 'Waiver Wire Warriors' },
  ])
})

check('the output carries only league name, years, team names and award names', () => {
  const h = buildHallOfFame('My League', [
    { season_year: 2024, champion_member_id: 'm1', champion_team_name: null, runner_up_member_id: 'm2',
      // Extra row fields a caller might pass by mistake must not come through.
      ...({ notes: 'SECRET NOTES', created_by: 'user-1' } as object) },
  ], [{ season_year: 2024, member_id: 'm1', award_name: 'MVP', ...({ description: 'SECRET DESC' } as object) }], teams)
  const json = JSON.stringify(h)
  assert.ok(!json.includes('SECRET'))
  assert.ok(!json.includes('user-1'))
  assert.ok(!json.includes('"m1"'))
  assert.deepEqual(Object.keys(h).sort(), ['leagueName', 'seasons', 'titleLeaders'])
  assert.deepEqual(Object.keys(h.seasons[0]).sort(), ['awards', 'champion', 'runnerUp', 'year'])
})

check('new tokens are 24 url-safe characters and differ each time', () => {
  const a = newHallOfFameToken()
  const b = newHallOfFameToken()
  assert.equal(a.length, 24)
  assert.ok(isHallOfFameToken(a))
  assert.notEqual(a, b)
})

check('token shape check refuses anything else', () => {
  assert.equal(isHallOfFameToken(''), false)
  assert.equal(isHallOfFameToken('short'), false)
  assert.equal(isHallOfFameToken('a'.repeat(25)), false)
  assert.equal(isHallOfFameToken("abc'--;drop table leagues"), false)
})

console.log(`hall-of-fame: ${passed} checks passed`)
