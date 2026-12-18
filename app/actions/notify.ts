'use server'

/**
 * Email members about an announcement or a new poll (migration 0024).
 *
 * Hard rules enforced here:
 *  - Only someone who may create announcements or polls (the commissioner or
 *    a co-commissioner, `authorize()`) may email them, and only for an
 *    announcement or poll of that same league (league read from the row).
 *  - Each item is emailed at most once: `emailed_at` is claimed with
 *    "WHERE emailed_at IS NULL" before anything is sent. If every send fails
 *    the claim is released so the sender can try again.
 *  - One email per member, addressed to them alone, never to the sender,
 *    never to a member who turned these emails off.
 *  - A member may switch their own emails on or off, nobody else's.
 */

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { db } from '@/src/lib/db'
import { authorize } from '@/src/lib/auth/authorize'
import { createClient } from '@/src/utils/supabase/server'
import { recordActivity } from '@/src/lib/activity'
import { isUuid } from '@/src/lib/invitations'
import { sendEmailBatch } from '@/src/lib/email'
import { announcementEmail, pollOpenedEmail } from '@/src/lib/email-templates'
import { isMissingColumn, loadRecipients } from '@/src/lib/member-notify'
import { isPollExpired } from '@/src/lib/governance'

export type NotifyResult = { error?: string; sent?: number; incomplete?: boolean }

const NEEDS_UPDATE = 'Emailing members needs a database update first.'

async function currentUserId(): Promise<string | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user?.id ?? null
}

async function siteOrigin(): Promise<string | null> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL
  if (configured) return configured.replace(/\/+$/, '')
  try {
    const h = await headers()
    return h.get('origin')
  } catch {
    return null
  }
}

/** "Wed, Dec 23, 4:00 PM PT": leagues have no time zone yet, so US Pacific. */
function formatCloses(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return (
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d) + ' PT'
  )
}

async function leagueName(leagueId: string): Promise<string> {
  const { data } = await db.from('leagues').select('name').eq('id', leagueId).maybeSingle()
  return (data as { name: string } | null)?.name ?? 'Your league'
}

/** Claims `emailed_at` on one row. 'claimed' only for the caller that set it. */
async function claim(
  table: 'announcements' | 'polls',
  id: string,
  leagueId: string,
): Promise<'claimed' | 'already' | 'missing' | 'error'> {
  const { data, error } = await db
    .from(table)
    .update({ emailed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('league_id', leagueId)
    .is('emailed_at', null)
    .select('id')
  if (error) {
    if (isMissingColumn(error)) return 'missing'
    console.error(`notify claim ${table}:`, error)
    return 'error'
  }
  return (data ?? []).length > 0 ? 'claimed' : 'already'
}

async function release(table: 'announcements' | 'polls', id: string, leagueId: string) {
  const { error } = await db.from(table).update({ emailed_at: null }).eq('id', id).eq('league_id', leagueId)
  if (error) console.error(`notify release ${table}:`, error)
}

export async function emailAnnouncementToMembers(announcementId: string): Promise<NotifyResult> {
  if (!isUuid(announcementId)) return { error: 'Announcement not found.' }
  const userId = await currentUserId()
  if (!userId) return { error: 'You must be signed in.' }

  const { data } = await db
    .from('announcements')
    .select('id, league_id, title, body')
    .eq('id', announcementId)
    .is('deleted_at', null)
    .maybeSingle()
  const row = data as { id: string; league_id: string; title: string; body: string } | null
  if (!row) return { error: 'Announcement not found.' }
  if (!(await authorize({ userId, leagueId: row.league_id, action: 'createAnnouncement' }))) {
    return { error: 'Only the commissioner or a co-commissioner can email members.' }
  }

  const recipients = await loadRecipients(row.league_id, userId)
  if (recipients.status === 'missing') return { error: NEEDS_UPDATE }
  if (recipients.status === 'error') return { error: 'Could not load members. Try again.' }
  if (recipients.recipients.length === 0) return { error: 'No members to email yet.' }

  const claimed = await claim('announcements', row.id, row.league_id)
  if (claimed === 'missing') return { error: NEEDS_UPDATE }
  if (claimed === 'already') return { error: 'This announcement was already emailed.' }
  if (claimed === 'error') return { error: 'Could not send. Try again.' }

  const [name, origin] = await Promise.all([leagueName(row.league_id), siteOrigin()])
  const url = origin ? `${origin}/leagues/${row.league_id}/announcements` : null
  try {
    const { accepted, incomplete } = await sendEmailBatch(
      recipients.recipients.map((r) => ({
        to: r.email,
        subject: `${row.title} — ${name}`,
        html: announcementEmail({ memberName: r.firstName, leagueName: name, title: row.title, body: row.body, url }),
      })),
    )
    await recordActivity(row.league_id, userId, 'announcement_emailed', `Emailed an announcement to ${accepted} members${incomplete ? ' (stopped part way)' : ''}`, {
      announcementId: row.id,
      count: accepted,
    })
    revalidatePath(`/leagues/${row.league_id}/announcements`)
    return { sent: accepted, incomplete }
  } catch (err) {
    console.error('emailAnnouncementToMembers send failed:', err)
    await release('announcements', row.id, row.league_id)
    return { error: 'The email service refused the send. Nothing was sent; try again later.' }
  }
}

export async function emailPollToMembers(pollId: string): Promise<NotifyResult> {
  if (!isUuid(pollId)) return { error: 'Poll not found.' }
  const userId = await currentUserId()
  if (!userId) return { error: 'You must be signed in.' }

  const { data } = await db
    .from('polls')
    .select('id, league_id, title, description, status, closes_at')
    .eq('id', pollId)
    .maybeSingle()
  const row = data as
    | { id: string; league_id: string; title: string; description: string | null; status: string; closes_at: string | null }
    | null
  if (!row) return { error: 'Poll not found.' }
  if (!(await authorize({ userId, leagueId: row.league_id, action: 'createPoll' }))) {
    return { error: 'Only the commissioner or a co-commissioner can email members.' }
  }
  if (row.status !== 'open' || isPollExpired({ status: row.status, closesAt: row.closes_at })) {
    return { error: 'This poll is closed.' }
  }

  const recipients = await loadRecipients(row.league_id, userId)
  if (recipients.status === 'missing') return { error: NEEDS_UPDATE }
  if (recipients.status === 'error') return { error: 'Could not load members. Try again.' }
  if (recipients.recipients.length === 0) return { error: 'No members to email yet.' }

  const claimed = await claim('polls', row.id, row.league_id)
  if (claimed === 'missing') return { error: NEEDS_UPDATE }
  if (claimed === 'already') return { error: 'This poll was already emailed.' }
  if (claimed === 'error') return { error: 'Could not send. Try again.' }

  const [name, origin] = await Promise.all([leagueName(row.league_id), siteOrigin()])
  const url = origin ? `${origin}/leagues/${row.league_id}/governance/polls/${row.id}` : null
  try {
    const { accepted, incomplete } = await sendEmailBatch(
      recipients.recipients.map((r) => ({
        to: r.email,
        subject: `New vote: ${row.title} — ${name}`,
        html: pollOpenedEmail({
          memberName: r.firstName,
          leagueName: name,
          pollTitle: row.title,
          description: row.description,
          closesAt: row.closes_at ? formatCloses(row.closes_at) : null,
          url,
        }),
      })),
    )
    await recordActivity(row.league_id, userId, 'poll_emailed', `Emailed a new vote to ${accepted} members${incomplete ? ' (stopped part way)' : ''}`, {
      pollId: row.id,
      count: accepted,
    })
    revalidatePath(`/leagues/${row.league_id}/governance/polls/${row.id}`)
    return { sent: accepted, incomplete }
  } catch (err) {
    console.error('emailPollToMembers send failed:', err)
    await release('polls', row.id, row.league_id)
    return { error: 'The email service refused the send. Nothing was sent; try again later.' }
  }
}

/** The signed-in member switches their own announcement and poll emails. */
export async function setMyEmailUpdates(leagueId: string, enabled: boolean): Promise<NotifyResult> {
  if (!isUuid(leagueId)) return { error: 'League not found.' }
  if (typeof enabled !== 'boolean') return { error: 'Invalid request.' }
  const userId = await currentUserId()
  if (!userId) return { error: 'You must be signed in.' }
  const { data, error } = await db
    .from('league_members')
    .update({ email_updates: enabled })
    .eq('league_id', leagueId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .select('id')
  if (error) {
    if (isMissingColumn(error)) return { error: NEEDS_UPDATE }
    console.error('setMyEmailUpdates:', error)
    return { error: 'Could not save. Try again.' }
  }
  if ((data ?? []).length === 0) return { error: 'You are not an active member of this league.' }
  revalidatePath(`/leagues/${leagueId}/announcements`)
  return {}
}
