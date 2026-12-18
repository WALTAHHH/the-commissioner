/**
 * Checks for the ESPN cookie handoff between the import and review steps of
 * /leagues/new (no test runner, repo convention). Run with:
 *
 *   npx tsx src/lib/integrations/espn/cookie-handoff.test.ts
 */
import assert from 'node:assert/strict'
import {
  ESPN_COOKIE_HANDOFF_KEY,
  clearESPNCookies,
  saveESPNCookies,
  takeESPNCookies,
} from './cookie-handoff'

class MemoryStorage {
  map = new Map<string, string>()
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.map.set(k, v)
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
}

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

const cookies = { espnS2: 'AEB%2Fs2value', swid: '{ABC-123}' }

check('round trip for the same league', () => {
  const s = new MemoryStorage()
  saveESPNCookies('1241838', cookies, s)
  assert.deepEqual(takeESPNCookies('1241838', s), cookies)
})

check('read once: a second take finds nothing', () => {
  const s = new MemoryStorage()
  saveESPNCookies('1241838', cookies, s)
  takeESPNCookies('1241838', s)
  assert.equal(takeESPNCookies('1241838', s), undefined)
  assert.equal(s.map.size, 0)
})

check('a different league gets nothing, and the entry is removed', () => {
  const s = new MemoryStorage()
  saveESPNCookies('1241838', cookies, s)
  assert.equal(takeESPNCookies('999999', s), undefined)
  assert.equal(s.map.size, 0)
})

check('a later save replaces an earlier one', () => {
  const s = new MemoryStorage()
  saveESPNCookies('111111', cookies, s)
  saveESPNCookies('222222', { espnS2: 'x', swid: 'y' }, s)
  assert.equal(takeESPNCookies('111111', s), undefined)
  saveESPNCookies('222222', { espnS2: 'x', swid: 'y' }, s)
  assert.deepEqual(takeESPNCookies('222222', s), { espnS2: 'x', swid: 'y' })
})

check('malformed or partial entries are ignored and removed', () => {
  const s = new MemoryStorage()
  for (const bad of ['not json', 'null', '"str"', JSON.stringify({ leagueId: '1', espnS2: 'a' }), JSON.stringify({ leagueId: '1', espnS2: ' ', swid: 'b' })]) {
    s.setItem(ESPN_COOKIE_HANDOFF_KEY, bad)
    assert.equal(takeESPNCookies('1', s), undefined, bad)
    assert.equal(s.map.size, 0)
  }
})

check('clear removes the entry', () => {
  const s = new MemoryStorage()
  saveESPNCookies('1', cookies, s)
  clearESPNCookies(s)
  assert.equal(s.map.size, 0)
})

check('no storage (server, or blocked) is a no-op', () => {
  saveESPNCookies('1', cookies, null)
  assert.equal(takeESPNCookies('1', null), undefined)
})

check('throwing storage never throws to the caller', () => {
  const s = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
    removeItem() { throw new Error('blocked') },
  }
  saveESPNCookies('1', cookies, s)
  assert.equal(takeESPNCookies('1', s), undefined)
  clearESPNCookies(s)
})

console.log(`cookie-handoff: ${passed} checks passed`)
