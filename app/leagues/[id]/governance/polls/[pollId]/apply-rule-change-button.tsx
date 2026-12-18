'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { applyPassedRuleChange } from '@/app/actions/rule-votes'

/**
 * Retry for a rule change vote that passed but was not applied when the poll
 * closed. `applyPassedRuleChange` re-checks the result on the server and
 * applies the change at most once.
 */
export default function ApplyRuleChangeButton({ pollId }: { pollId: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function apply() {
    setError(null)
    startTransition(async () => {
      const result = await applyPassedRuleChange(pollId)
      if (result.error) {
        setError(result.error)
        return
      }
      router.refresh()
    })
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={apply}
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <RefreshCw className={`h-4 w-4 ${pending ? 'animate-spin' : ''}`} />
        {pending ? 'Applying…' : 'Apply the change'}
      </button>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  )
}
