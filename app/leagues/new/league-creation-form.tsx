'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createLeague, type CreateLeagueESPNInput } from '@/app/actions/leagues'
import { connectSleeper } from '@/app/actions/integrations'
import { SPORT_OPTIONS, FORMAT_OPTIONS } from '@/src/lib/league-options'
import { saveESPNCookies, takeESPNCookies } from '@/src/lib/integrations/espn/cookie-handoff'
import { Trophy, Users, Hash, CheckCircle, Loader2 } from 'lucide-react'

/**
 * Step 2 — review & confirm.
 *
 * Rendered in two modes from the same component:
 *  - Sleeper import: pre-filled `initialValues` + an `imported` descriptor
 *    ("Imported from Sleeper" badge, member count). On confirm we create the
 *    league and then save the Sleeper connection (`connectSleeper`) — the
 *    preview in Step 1 never writes anything to our DB.
 *  - Manual ("I'll connect later"): empty form, no `imported`, platform can
 *    be connected later from the league's integrations hub.
 *
 * All values stay editable — the import is a pre-fill, not a lock-in; the
 * commissioner may want to rename the league or adjust the format.
 */

export type ImportedInfo =
  | {
      /** Sleeper league ID — the connection row is created with this on confirm. */
      sleeperLeagueId: string
      /** League name as fetched from Sleeper (display in the badge). */
      name: string
      /** Display label for scoring/style, e.g. 'PPR Redraft'. */
      formatLabel?: string
      memberCount?: number
      teamCount?: number
    }
  | {
      /** ESPN league ID — the connection row is created with this on confirm. */
      espnLeagueId: string
      /** League name as fetched from ESPN (display in the badge). */
      name: string
      /** Season year shown in the badge. */
      seasonYear?: string
    }

interface LeagueCreationFormProps {
  /** Pre-filled values from the Sleeper/ESPN preview; empty in manual mode. */
  initialValues?: {
    name: string
    sport: string
    format: string
    season: string
  }
  /** Present only when this league was imported from Sleeper or ESPN in Step 1. */
  imported?: ImportedInfo
}

/**
 * ESPN params carried into this page through the URL — the same import-first
 * handoff style the Sleeper flow uses (`?sleeperLeagueId=…`), e.g.
 * `/leagues/new?espnLeagueId=1241838&espnSeasonYear=2026`. Cookie values for
 * private leagues are NOT in the URL: the import step leaves them in this
 * tab's sessionStorage (`cookie-handoff.ts`), and they are read once here.
 *
 * Read from `window.location` in the submit handler (not `useSearchParams`)
 * per the src/lib/auth-return.ts precedent: keeps this a plain client
 * component without a Suspense boundary.
 */
function espnParamsFromUrl(): CreateLeagueESPNInput | undefined {
  const search = new URLSearchParams(window.location.search)
  const espnLeagueId = (search.get('espnLeagueId') ?? '').trim()
  if (!espnLeagueId) return undefined

  // Blank optional params stay undefined — connectESPN treats a missing
  // season as "this year" and requires BOTH cookies or neither.
  // The import step sends `seasonYear`; `espnSeasonYear` is the older name.
  const espnSeasonYear = (search.get('espnSeasonYear') ?? search.get('seasonYear') ?? '').trim()
  const cookies = takeESPNCookies(espnLeagueId)

  return {
    espnLeagueId,
    espnSeasonYear: espnSeasonYear || undefined,
    espnS2: cookies?.espnS2,
    swid: cookies?.swid,
  }
}

export default function LeagueCreationForm({
  initialValues = { name: '', sport: '', format: '', season: '' },
  imported,
}: LeagueCreationFormProps) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    const formData = new FormData(e.currentTarget)
    // ESPN handoff (if any) lives in the URL, not the form fields — the
    // server action chains connectESPN after the league row is created.
    const espn = espnParamsFromUrl()
    const result = await createLeague(formData, espn)
    if (result.error || !result.leagueId) {
      // The cookies were read once above; put them back so a retry still has them.
      if (espn?.espnS2 && espn?.swid) {
        saveESPNCookies(espn.espnLeagueId, { espnS2: espn.espnS2, swid: espn.swid })
      }
      setError(result.error ?? 'Something went wrong.')
      setLoading(false)
      return
    }

    // The league row is committed at this point. If the Sleeper connection
    // fails (e.g. a race against another league claiming the same Sleeper
    // ID), we must NOT park the user on this form — a retry would create a
    // second league. The league exists and is fully usable; Sleeper can be
    // connected (or retried) from the integrations hub at any time.
    if (imported && 'sleeperLeagueId' in imported) {
      const connection = await connectSleeper(result.leagueId, imported.sleeperLeagueId)
      if (connection.error) {
        console.warn('League created, but Sleeper connect failed:', connection.error)
      }
    }
    // Same policy for ESPN: createLeague already attempted connectESPN and
    // reported any failure via espnError. Do not retry here (a second
    // createLeague would double-create the league) — just redirect; ESPN can
    // be connected from the integrations hub.
    if (result.espnError) {
      console.warn('League created, but ESPN connect failed:', result.espnError)
    }

    router.push(`/leagues/${result.leagueId}`)
  }

  const isESPN = !!imported && 'espnLeagueId' in imported

  // Property-presence checks must be inline `in` expressions: a boolean
  // variable (e.g. `const isSleeper = 'sleeperLeagueId' in imported`) does
  // not narrow the union, so `imported.memberCount` would be a TS error.
  const badgeFacts = imported
    ? [
        'memberCount' in imported && imported.memberCount
          ? `${imported.memberCount} members`
          : 'teamCount' in imported && imported.teamCount
            ? `${imported.teamCount} teams`
            : null,
        'formatLabel' in imported && imported.formatLabel ? imported.formatLabel : null,
        initialValues.season ? `${initialValues.season} season` : null,
      ].filter(Boolean)
    : []

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {imported && (
        <div className="rounded-lg border border-border bg-blue-50/50 p-4 dark:bg-blue-900/30">
          <div className="flex items-start gap-3">
            <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
            <div>
              <p className="font-medium text-foreground">
                Imported from {isESPN ? 'ESPN' : 'Sleeper'}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {[imported.name, ...badgeFacts].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
        </div>
      )}

      <div>
        <label
          htmlFor="name"
          className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground"
        >
          <Hash className="h-4 w-4" />
          League name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          minLength={2}
          maxLength={80}
          placeholder="Sunday Bloodbath"
          required
          defaultValue={initialValues.name}
          className="w-full rounded-lg border border-input bg-transparent px-4 py-3 text-foreground placeholder:text-muted-foreground/70 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
      </div>

      <div>
        <label
          htmlFor="sport"
          className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground"
        >
          <Trophy className="h-4 w-4" />
          Sport
        </label>
        <select
          id="sport"
          name="sport"
          defaultValue={initialValues.sport || 'football'}
          className="w-full rounded-lg border border-input bg-transparent px-4 py-3 text-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
        >
          {SPORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="format"
          className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground"
        >
          <Users className="h-4 w-4" />
          Format
        </label>
        <select
          id="format"
          name="format"
          defaultValue={initialValues.format || 'redraft'}
          className="w-full rounded-lg border border-input bg-transparent px-4 py-3 text-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/30"
        >
          {FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p className="mt-2 text-xs text-muted-foreground">
          {imported && initialValues.season
            ? `Your Sleeper league is on the ${initialValues.season} season; the league record starts in the current season either way.`
            : 'The league record starts in the current season.'}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full rounded-lg bg-primary px-4 py-3 text-base font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background disabled:opacity-50"
      >
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Creating…
          </>
        ) : 'Create league'}
      </button>
    </form>
  )
}
