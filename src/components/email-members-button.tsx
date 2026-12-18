'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Mail, MailCheck } from 'lucide-react'
import { emailAnnouncementToMembers, emailPollToMembers } from '@/app/actions/notify'

/**
 * "Email members" for one announcement or poll. Two steps (button, then
 * confirm) because an email cannot be unsent. The server re-checks the
 * sender and sends at most once.
 */
export default function EmailMembersButton({
  kind,
  id,
  emailed,
}: {
  kind: 'announcement' | 'poll'
  id: string
  emailed: boolean
}) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(emailed)
  const [pending, startTransition] = useTransition()

  if (done) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <MailCheck className="h-4 w-4" />
        {message ?? 'Emailed to members'}
      </span>
    )
  }

  function send() {
    setError(null)
    startTransition(async () => {
      const result =
        kind === 'announcement' ? await emailAnnouncementToMembers(id) : await emailPollToMembers(id)
      if (result.error) {
        setError(result.error)
        setConfirming(false)
        return
      }
      setMessage(
        `Emailed to ${result.sent} ${result.sent === 1 ? 'member' : 'members'}` +
          (result.incomplete ? '. The email service stopped part way, so some members may not have it.' : ''),
      )
      setDone(true)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-foreground">Email every member who has emails on?</span>
          <button
            type="button"
            onClick={send}
            disabled={pending}
            className="inline-flex items-center rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {pending ? 'Sending…' : 'Send'}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={pending}
            className="inline-flex items-center rounded-lg border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex items-center rounded-lg border border-border bg-transparent px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
        >
          <Mail className="mr-1.5 h-4 w-4" />
          Email members
        </button>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
