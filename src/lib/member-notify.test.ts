/**
 * Checks for pickRecipients (src/lib/member-notify.ts): who gets announcement
 * and new-poll emails. No test runner, repo convention:
 *
 *   npx tsx src/lib/member-notify.test.ts
 */
import assert from 'node:assert/strict'
import { isMissingColumn, pickRecipients, type NotifyMemberRow } from './member-notify'

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`  ok  ${name}`)
}

let n = 0
function member(over: Partial<NotifyMemberRow> = {}): NotifyMemberRow {
  n++
  return {
    id: `m${n}`,
    user_id: `u${n}`,
    status: 'active',
    is_placeholder: false,
    placeholder_name: null,
    placeholder_email: null,
    email_updates: true,
    ...over,
  }
}

type Identity = { email: string | null; fullName: string | null; name: string | null; nickname: string | null }
function ids(entries: Record<string, Partial<Identity>>) {
  const map = new Map<string, Identity>()
  for (const [id, v] of Object.entries(entries)) {
    map.set(id, { email: null, fullName: null, name: null, nickname: null, ...v })
  }
  return map
}

console.log('member-notify')

check('active members with an email are picked, greeted by first name', () => {
  const a = member()
  const out = pickRecipients([a], ids({ [a.user_id!]: { email: 'A@Example.com', fullName: 'Alex Smith' } }), 'sender')
  assert.deepEqual(out, [{ email: 'a@example.com', firstName: 'Alex' }])
})

check('the sender is never emailed', () => {
  const a = member()
  const out = pickRecipients([a], ids({ [a.user_id!]: { email: 'a@x.com' } }), a.user_id!)
  assert.deepEqual(out, [])
})

check('members who turned emails off are skipped', () => {
  const a = member({ email_updates: false })
  const out = pickRecipients([a], ids({ [a.user_id!]: { email: 'a@x.com' } }), 'sender')
  assert.deepEqual(out, [])
})

check('removed and invited members are skipped', () => {
  const a = member({ status: 'removed' })
  const b = member({ status: 'invited' })
  const out = pickRecipients([a, b], ids({ [a.user_id!]: { email: 'a@x.com' }, [b.user_id!]: { email: 'b@x.com' } }), 's')
  assert.deepEqual(out, [])
})

check('one email per address', () => {
  const a = member()
  const b = member({ user_id: null, is_placeholder: true, placeholder_email: 'a@x.com', placeholder_name: 'Al' })
  const out = pickRecipients([a, b], ids({ [a.user_id!]: { email: 'a@x.com' } }), 's')
  assert.equal(out.length, 1)
})

check('a placeholder with an email is picked; no name greets "there"', () => {
  const a = member({ user_id: null, is_placeholder: true, placeholder_email: 'p@x.com', placeholder_name: 'Pat Q' })
  const b = member()
  const out = pickRecipients([a, b], ids({ [b.user_id!]: { email: 'b@x.com' } }), 's')
  assert.deepEqual(out, [
    { email: 'p@x.com', firstName: 'Pat' },
    { email: 'b@x.com', firstName: 'there' },
  ])
})

check('members without a valid email are skipped', () => {
  const a = member()
  const b = member({ user_id: null, is_placeholder: true, placeholder_email: 'not-an-email' })
  const out = pickRecipients([a, b], ids({}), 's')
  assert.deepEqual(out, [])
})

check('missing-column errors are recognised', () => {
  assert.equal(isMissingColumn({ code: '42703' }), true)
  assert.equal(isMissingColumn({ code: 'PGRST204' }), true)
  assert.equal(isMissingColumn({ code: '23505' }), false)
  assert.equal(isMissingColumn(null), false)
})

console.log(`member-notify: ${passed} checks passed`)
