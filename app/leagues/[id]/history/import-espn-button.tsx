'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download } from 'lucide-react'
import { importESPNHistoryAction } from '@/app/actions/espn-history'

/**
 * "Import from ESPN": adds a season record for each finished ESPN season
 * that has none yet. Existing records are never changed.
 */
export default function ImportESPNButton({ leagueId }: { leagueId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const handleClick = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    const result = await importESPNHistoryAction(leagueId)
    setBusy(false)

    if (!result.ok) {
      setMessage({ kind: 'error', text: result.error })
      if (result.imported?.length) router.refresh()
      return
    }
    setMessage({ kind: 'ok', text: summarize(result.imported, result.skipped) })
    if (result.imported.length > 0) router.refresh()
  }

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="inline-flex w-full items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50 sm:w-auto"
      >
        <Download className="mr-2 h-4 w-4" />
        {busy ? 'Importing…' : 'Import from ESPN'}
      </button>
      {message && (
        <p
          role="status"
          className={`max-w-xs text-xs ${message.kind === 'ok' ? 'text-muted-foreground' : 'text-destructive'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  )
}

function summarize(
  imported: number[],
  skipped: { seasonYear: number; reason: 'exists' | 'unfinished' | 'unavailable' }[],
): string {
  const parts: string[] = []
  parts.push(
    imported.length === 0
      ? 'No new seasons to import.'
      : `Imported ${listYears(imported)}.`,
  )
  const byReason = (reason: string) => skipped.filter((s) => s.reason === reason).map((s) => s.seasonYear)
  const exists = byReason('exists')
  const unfinished = byReason('unfinished')
  const unavailable = byReason('unavailable')
  if (exists.length) parts.push(`Already recorded: ${listYears(exists)}.`)
  if (unfinished.length) parts.push(`Not finished yet: ${listYears(unfinished)}.`)
  if (unavailable.length) parts.push(`ESPN had no data for ${listYears(unavailable)}.`)
  return parts.join(' ')
}

function listYears(years: number[]): string {
  return [...years].sort((a, b) => a - b).join(', ')
}
