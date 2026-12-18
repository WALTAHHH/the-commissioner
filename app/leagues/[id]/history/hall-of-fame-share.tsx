'use client'

import { useEffect, useState, useTransition } from 'react'
import { Globe, Link2, Check } from 'lucide-react'
import { setHallOfFameSharing } from '@/app/actions/hall-of-fame'
import { FormMessage } from '@/components/ui/form-message'
import { SubmitButton } from '@/components/ui/submit-button'

/**
 * Commissioner-only card: turn the public hall of fame link on or off.
 * The action re-checks the commissioner on the server.
 */
export default function HallOfFameShare({
  leagueId,
  initialToken,
  needsUpdate,
}: {
  leagueId: string
  initialToken: string | null
  needsUpdate: boolean
}) {
  const [token, setToken] = useState(initialToken)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, startTransition] = useTransition()

  // The origin is only known in the browser; read it after mount so the
  // server and first client render match.
  const [origin, setOrigin] = useState('')
  useEffect(() => setOrigin(window.location.origin), [])
  const url = token ? `${origin}/hall-of-fame/${token}` : null

  function toggle(enabled: boolean) {
    setError(null)
    setCopied(false)
    startTransition(async () => {
      const result = await setHallOfFameSharing(leagueId, enabled)
      if (result.error) {
        setError(result.error)
        return
      }
      setToken(result.token)
    })
  }

  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <Globe className="h-5 w-5" />
        Public hall of fame
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        A page anyone with the link can open, no sign-in needed. It shows champions,
        runners-up and awards by team name as you recorded it: no member names, emails, notes, recaps or money.
      </p>

      {needsUpdate ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Sharing needs a database update before it can be turned on.
        </p>
      ) : token ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <a
              href={`/hall-of-fame/${token}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 flex-1 truncate rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground hover:border-ring/50"
            >
              {url}
            </a>
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
            >
              {copied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <SubmitButton type="button" variant="outline" loading={pending} onClick={() => toggle(false)}>
            Turn off sharing
          </SubmitButton>
          <p className="text-xs text-muted-foreground">
            Turning it off breaks the link. Turning it on again makes a new one.
          </p>
        </div>
      ) : (
        <div className="mt-4">
          <SubmitButton type="button" loading={pending} onClick={() => toggle(true)}>
            Make a public link
          </SubmitButton>
        </div>
      )}
      <FormMessage className="mt-3">{error}</FormMessage>
    </section>
  )
}
