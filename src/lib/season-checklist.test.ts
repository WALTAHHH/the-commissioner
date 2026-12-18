/**
 * Checks for the new-season checklist builder (no test runner, repo convention).
 *
 *   npx tsx src/lib/season-checklist.test.ts
 */
import assert from 'node:assert/strict'
import { buildSeasonChecklist, type SeasonChecklistFacts } from './season-checklist'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const fresh: SeasonChecklistFacts = {
  leagueId: 'L1',
  seasonYear: 2027,
  hasPreviousSeason: true,
  previousSeasonRecorded: false,
  obligationsThisSeason: 0,
  hasPaymentInstructions: false,
  prizesThisSeason: 0,
  ruleCount: 0,
  activeMembers: 1,
  unclaimedPlaceholders: 0,
  announcementsThisSeason: 0,
}
const ready: SeasonChecklistFacts = {
  ...fresh,
  previousSeasonRecorded: true,
  obligationsThisSeason: 12,
  hasPaymentInstructions: true,
  prizesThisSeason: 3,
  ruleCount: 20,
  activeMembers: 12,
  announcementsThisSeason: 1,
}
const item = (f: SeasonChecklistFacts, key: string) => {
  const found = buildSeasonChecklist(f).items.find((i) => i.key === key)
  assert.ok(found, `item ${key} missing`)
  return found
}

console.log('season-checklist')

check('a fresh season has nothing done', () => {
  const c = buildSeasonChecklist(fresh)
  assert.equal(c.items.length, 7)
  assert.equal(c.doneCount, 0)
  assert.equal(c.allDone, false)
})

check('a ready season has everything done', () => {
  const c = buildSeasonChecklist(ready)
  assert.equal(c.doneCount, 7)
  assert.equal(c.allDone, true)
})

check('the wrap-up item only shows when there is a previous season', () => {
  const c = buildSeasonChecklist({ ...fresh, hasPreviousSeason: false })
  assert.equal(c.items.length, 6)
  assert.ok(!c.items.some((i) => i.key === 'wrap-up'))
})

check('the wrap-up item names last season and links to the new-record form', () => {
  const i = item(fresh, 'wrap-up')
  assert.equal(i.label, 'Record the 2026 champion')
  assert.equal(i.href, '/leagues/L1/history/new')
  assert.equal(item(ready, 'wrap-up').href, '/leagues/L1/history')
})

check('a skipped year names the latest earlier season, not seasonYear - 1', () => {
  assert.equal(item({ ...fresh, previousSeasonYear: 2025 }, 'wrap-up').label, 'Record the 2025 champion')
})

check('an unclaimed placeholder keeps the roster open', () => {
  const i = item({ ...ready, unclaimedPlaceholders: 2 }, 'roster')
  assert.equal(i.done, false)
  assert.match(i.detail, /2 slots still waiting/)
})

check('a one-person league is not a full roster', () => {
  assert.equal(item({ ...ready, activeMembers: 1 }, 'roster').done, false)
  assert.equal(item({ ...ready, activeMembers: 2 }, 'roster').done, true)
})

check('dues and kickoff count only this season', () => {
  assert.equal(item(fresh, 'dues').done, false)
  assert.equal(item(fresh, 'dues').href, '/leagues/L1/finances/new')
  assert.equal(item({ ...fresh, obligationsThisSeason: 1 }, 'dues').done, true)
  assert.equal(item({ ...fresh, announcementsThisSeason: 1 }, 'kickoff').done, true)
})

check('prizes and dues labels carry the season year', () => {
  assert.equal(item(fresh, 'prizes').label, 'Set 2027 prizes')
  assert.equal(item(fresh, 'dues').label, 'Set 2027 dues')
})

check('the rules item opens the rulebook once rules exist', () => {
  assert.equal(item(fresh, 'rules').href, '/leagues/L1/rules/new')
  assert.equal(item(ready, 'rules').href, '/leagues/L1/rulebook')
  assert.match(item(ready, 'rules').detail, /^20 rules\./)
})

check('singular counts read correctly', () => {
  assert.match(item({ ...ready, prizesThisSeason: 1 }, 'prizes').detail, /^1 prize set/)
  assert.match(item({ ...ready, unclaimedPlaceholders: 1 }, 'roster').detail, /^1 slot still/)
})

console.log(`season-checklist: ${passed} checks passed`)
