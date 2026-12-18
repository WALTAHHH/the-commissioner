'use client'

import { useState, useTransition } from 'react'
import { Mail } from 'lucide-react'
import { setMyEmailUpdates } from '@/app/actions/notify'

/** The viewer's own switch for announcement and new-poll emails. */
export default function EmailUpdatesToggle({
  leagueId,
  initial,
}: {
  leagueId: string
  initial: boolean
}) {
  const [on, setOn] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function toggle(next: boolean) {
    setOn(next)
    setError(null)
    startTransition(async () => {
      const result = await setMyEmailUpdates(leagueId, next)
      if (result.error) {
        setOn(!next)
        setError(result.error)
      }
    })
  }

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => toggle(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
        />
        <span>
          <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            <Mail className="h-4 w-4" />
            Email me announcements and new votes
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Only when the commissioner chooses to email one. Dues reminders are separate.
          </span>
        </span>
      </label>
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </div>
  )
}
