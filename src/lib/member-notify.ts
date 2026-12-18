/**
 * Who gets announcement and new-poll emails (migration 0024).
 *
 * `pickRecipients` is pure and checked by `member-notify.test.ts`: active
 * members only, never the sender, never a member who turned emails off,
 * one email per address, and each person greeted by first name only.
 * Callers must have checked the sender's permission first.
 */

import { db } from '@/src/lib/db'
import { fetchIdentities } from '@/src/lib/dashboard'
import type { UserIdentityRow } from '@/src/db/rows'

export type NotifyMemberRow = {
  id: string
  user_id: string | null
  status: string
  is_placeholder: boolean | null
  placeholder_name: string | null
  placeholder_email: string | null
  email_updates: boolean | null
}

export type Recipient = { email: string; firstName: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function firstWord(value: string | null | undefined): string | null {
  const w = value?.trim().split(/\s+/)[0]
  return w ? w : null
}

export function pickRecipients(
  members: NotifyMemberRow[],
  identities: Map<string, Pick<UserIdentityRow, 'email' | 'fullName' | 'name' | 'nickname'>>,
  senderUserId: string,
): Recipient[] {
  const seen = new Set<string>()
  const out: Recipient[] = []
  for (const m of members) {
    if (m.status !== 'active') continue
    if (m.email_updates === false) continue
    if (m.user_id && m.user_id === senderUserId) continue
    const identity = m.user_id ? identities.get(m.user_id) : undefined
    const raw = identity?.email ?? (m.is_placeholder ? m.placeholder_email : null)
    const email = raw?.trim().toLowerCase()
    if (!email || !EMAIL.test(email) || seen.has(email)) continue
    seen.add(email)
    const firstName =
      firstWord(identity?.fullName) ??
      firstWord(identity?.name) ??
      firstWord(identity?.nickname) ??
      (m.is_placeholder ? firstWord(m.placeholder_name) : null) ??
      'there'
    out.push({ email, firstName })
  }
  return out
}

/** Postgres/PostgREST "column does not exist": 0024 not applied yet. */
export function isMissingColumn(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return code === '42703' || code === 'PGRST204'
}

export type RecipientsResult =
  | { status: 'ok'; recipients: Recipient[] }
  | { status: 'missing' }
  | { status: 'error' }

export async function loadRecipients(
  leagueId: string,
  senderUserId: string,
): Promise<RecipientsResult> {
  const { data, error } = await db
    .from('league_members')
    .select('id, user_id, status, is_placeholder, placeholder_name, placeholder_email, email_updates')
    .eq('league_id', leagueId)
    .eq('status', 'active')
  if (error) {
    if (isMissingColumn(error)) return { status: 'missing' }
    console.error('loadRecipients:', error)
    return { status: 'error' }
  }
  const members = (data ?? []) as NotifyMemberRow[]
  const userIds = members.map((m) => m.user_id).filter((id): id is string => Boolean(id))
  const identities = await fetchIdentities(userIds)
  return { status: 'ok', recipients: pickRecipients(members, identities, senderUserId) }
}

export type EmailState =
  | { status: 'ok'; emailedIds: Set<string>; myEmailUpdates: boolean | null }
  | { status: 'missing' }

/**
 * Which announcements (or polls) were already emailed, and the viewer's own
 * switch. Callers gate on league membership first.
 */
export async function loadEmailState(
  table: 'announcements' | 'polls',
  leagueId: string,
  viewerUserId: string,
): Promise<EmailState> {
  const [items, me] = await Promise.all([
    db.from(table).select('id').eq('league_id', leagueId).not('emailed_at', 'is', null),
    db
      .from('league_members')
      .select('email_updates')
      .eq('league_id', leagueId)
      .eq('user_id', viewerUserId)
      .eq('status', 'active')
      .maybeSingle(),
  ])
  if (isMissingColumn(items.error) || isMissingColumn(me.error)) return { status: 'missing' }
  if (items.error) console.error('loadEmailState items:', items.error)
  if (me.error) console.error('loadEmailState me:', me.error)
  return {
    status: 'ok',
    emailedIds: new Set(((items.data ?? []) as { id: string }[]).map((r) => r.id)),
    myEmailUpdates: me.data ? (me.data as { email_updates: boolean }).email_updates : null,
  }
}
