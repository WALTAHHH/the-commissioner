/**
 * Verification for src/lib/auth/authorize.ts (no test runner — repo
 * convention, see search.test.ts). Run with:
 *
 *   npx tsx src/lib/auth/authorize.test.ts
 *
 * Covers:
 *  1. `decide` — the action table for commissioner, member, guest, inactive
 *     and non-member callers, and that unknown actions are denied.
 *  2. `authorize` end to end against an in-process PostgREST stub (node:http
 *     + the service-role supabase client), so the league and membership
 *     queries are exercised as wire filters: league isolation, removed
 *     members, a commissioner identified by `leagues.commissioner_id`, and
 *     fail-closed behaviour when PostgREST errors.
 *
 * Exits 1 if any assertion fails.
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

let failures = 0
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    console.log(`  ok  ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL  ${name}`)
    console.error(err)
  }
}

const id = (n: number) => n.toString().padStart(8, 'b') + '-0000-4000-8000-000000000000'
const L1 = id(1)
const L2 = id(2)
const COMMISH = id(10)
const MEMBER = id(11)
const GUEST = id(12)
const REMOVED = id(13)
const ROLE_COMMISH = id(14) // commissioner by membership role, not leagues.commissioner_id
const OUTSIDER = id(15)
const EX_COMMISH = id(16) // membership role commissioner, but removed

const TABLES: Record<string, Record<string, unknown>[]> = {
  leagues: [
    { id: L1, commissioner_id: COMMISH },
    { id: L2, commissioner_id: OUTSIDER },
  ],
  league_members: [
    { league_id: L1, user_id: COMMISH, role: 'commissioner', status: 'active' },
    { league_id: L1, user_id: MEMBER, role: 'member', status: 'active' },
    { league_id: L1, user_id: GUEST, role: 'guest', status: 'active' },
    { league_id: L1, user_id: REMOVED, role: 'member', status: 'removed' },
    { league_id: L1, user_id: ROLE_COMMISH, role: 'commissioner', status: 'active' },
    { league_id: L1, user_id: EX_COMMISH, role: 'commissioner', status: 'removed' },
    { league_id: L2, user_id: OUTSIDER, role: 'commissioner', status: 'active' },
  ],
}
let failTables = new Set<string>()

function servePostgrest(): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub')
    const table = url.pathname.replace(/^\/(rest\/v1\/)?/, '')
    res.setHeader('content-type', 'application/json')
    if (failTables.has(table)) {
      res.statusCode = 500
      res.end(JSON.stringify({ message: 'stub failure' }))
      return
    }
    const rows = (TABLES[table] ?? []).filter((row) => {
      for (const [key, raw] of url.searchParams) {
        if (key === 'select') continue
        if (!raw.startsWith('eq.')) return false
        if (String(row[key]) !== raw.slice(3)) return false
      }
      return true
    })
    res.end(JSON.stringify(rows))
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

async function main() {
  const { decide, authorize } = await import('@/src/lib/auth/authorize')

  console.log('decide')
  const commissioner = { isCommissioner: true, activeRole: 'commissioner' }
  const member = { isCommissioner: false, activeRole: 'member' }
  const treasurer = { isCommissioner: false, activeRole: 'treasurer' }
  const guest = { isCommissioner: false, activeRole: 'guest' }
  const none = { isCommissioner: false, activeRole: null }

  const writes = [
    'createRule', 'updateRule', 'deleteRule',
    'createPoll', 'closePoll', 'resolveDispute', 'recordDecision',
    'createObligation', 'recordPayment', 'updateObligationStatus',
    'setPrizePlace', 'deletePrizePlace', 'viewFinances',
    'createSeasonRecord', 'createAward', 'upsertSeasonRecap',
  ]
  const reads = ['viewRules', 'viewRuleHistory', 'viewPolls', 'viewDecisions', 'viewDisputes', 'viewHistory']

  await check('commissioner may take every action', () => {
    for (const a of [...writes, ...reads, 'castVote', 'createDispute']) assert.equal(decide(a, commissioner), true, a)
  })
  await check('member may vote, raise disputes and read', () => {
    for (const a of ['castVote', 'createDispute', ...reads]) assert.equal(decide(a, member), true, a)
  })
  const coCommish = { isCommissioner: false, activeRole: 'co_commissioner' }
  const money = [
    'viewFinances', 'createObligation', 'recordPayment', 'updateObligationStatus',
    'setPrizePlace', 'deletePrizePlace', 'createPrize', 'awardPrize', 'deletePrize', 'sendDueReminders',
  ]
  const running = writes.filter((a) => !money.includes(a)).concat([
    'createAnnouncement', 'updateAnnouncement', 'deleteAnnouncement', 'createKeyDate', 'deleteKeyDate',
  ])
  const commissionerOnly = [
    'removeMember', 'changeMemberRole', 'createInvitation', 'updateLeague', 'rolloverSeason',
    'connectIntegration', 'shareHallOfFame', 'deleteLeague',
  ]

  await check('member may not take commissioner actions', () => {
    for (const a of [...writes, ...money, ...running]) assert.equal(decide(a, member), false, a)
  })
  await check('treasurer may handle money and nothing else beyond a member', () => {
    for (const a of money) assert.equal(decide(a, treasurer), true, `treasurer ${a}`)
    for (const a of running) assert.equal(decide(a, treasurer), false, `treasurer ${a}`)
    for (const a of ['castVote', 'createDispute', ...reads]) assert.equal(decide(a, treasurer), true, a)
  })
  await check('co-commissioner may handle money and run the league', () => {
    for (const a of [...money, ...running, ...reads, 'castVote']) assert.equal(decide(a, coCommish), true, `co ${a}`)
  })
  await check('only the commissioner manages members, roles, settings and integrations', () => {
    for (const a of commissionerOnly) {
      assert.equal(decide(a, coCommish), false, `co ${a}`)
      assert.equal(decide(a, treasurer), false, `treasurer ${a}`)
      assert.equal(decide(a, commissioner), true, a)
    }
  })
  await check('a guest or removed member with a helper role name gets nothing extra', () => {
    for (const a of [...money, ...running]) {
      assert.equal(decide(a, guest), false, a)
      assert.equal(decide(a, none), false, a)
    }
  })
  await check('guest may read but not vote or raise disputes', () => {
    for (const a of reads) assert.equal(decide(a, guest), true, a)
    assert.equal(decide('castVote', guest), false)
    assert.equal(decide('createDispute', guest), false)
  })
  await check('non-member and inactive callers are denied everything', () => {
    for (const a of [...writes, ...reads, 'castVote']) assert.equal(decide(a, none), false, a)
  })
  await check('unknown actions are denied to members', () => {
    assert.equal(decide('deleteLeague', member), false)
    assert.equal(decide('', member), false)
  })

  const server = await servePostgrest()
  const port = (server.address() as AddressInfo).port
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'stub-service-role-key'

  console.log('authorize (in-process PostgREST)')
  const can = (userId: string, leagueId: string, action: string) => authorize({ userId, leagueId, action })

  await check('league commissioner can create a rule', async () => {
    assert.equal(await can(COMMISH, L1, 'createRule'), true)
  })
  await check('member role "commissioner" counts as commissioner', async () => {
    assert.equal(await can(ROLE_COMMISH, L1, 'recordPayment'), true)
  })
  await check('active member can vote but not create a poll', async () => {
    assert.equal(await can(MEMBER, L1, 'castVote'), true)
    assert.equal(await can(MEMBER, L1, 'createPoll'), false)
  })
  await check('guest cannot vote', async () => {
    assert.equal(await can(GUEST, L1, 'castVote'), false)
    assert.equal(await can(GUEST, L1, 'viewRules'), true)
  })
  await check('removed member is denied, reads included', async () => {
    assert.equal(await can(REMOVED, L1, 'viewRules'), false)
    assert.equal(await can(REMOVED, L1, 'castVote'), false)
  })
  await check('removed membership with role "commissioner" is denied', async () => {
    assert.equal(await can(EX_COMMISH, L1, 'createRule'), false)
    assert.equal(await can(EX_COMMISH, L1, 'viewRules'), false)
  })
  await check('commissioner of one league has no rights in another', async () => {
    assert.equal(await can(COMMISH, L2, 'viewRules'), false)
    assert.equal(await can(OUTSIDER, L1, 'createRule'), false)
  })
  await check('unknown league is denied', async () => {
    assert.equal(await can(COMMISH, id(99), 'viewRules'), false)
  })
  await check('empty ids are denied', async () => {
    assert.equal(await can('', L1, 'viewRules'), false)
    assert.equal(await can(COMMISH, '', 'viewRules'), false)
  })
  await check('fails closed when the league read errors', async () => {
    failTables = new Set(['leagues'])
    try {
      assert.equal(await can(COMMISH, L1, 'createRule'), false)
    } finally {
      failTables = new Set()
    }
  })
  await check('fails closed when the membership read errors', async () => {
    failTables = new Set(['league_members'])
    try {
      assert.equal(await can(MEMBER, L1, 'castVote'), false)
    } finally {
      failTables = new Set()
    }
  })

  server.close()
  if (failures > 0) {
    console.error(`${failures} authorize check(s) failed`)
    process.exit(1)
  }
  console.log('all authorize checks passed')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
