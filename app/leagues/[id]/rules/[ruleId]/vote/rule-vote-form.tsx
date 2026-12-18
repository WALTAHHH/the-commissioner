'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { startRuleVote } from '@/app/actions/rule-votes'
import type { PollThreshold } from '@/src/db/schema/governance'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormMessage } from '@/components/ui/form-message'
import { SubmitButton } from '@/components/ui/submit-button'

const MAX_TITLE = 200
const MAX_REASON = 2000

const THRESHOLDS = [
  { key: 'majority', label: 'Majority', hint: '>50% of votes' },
  { key: 'supermajority', label: 'Supermajority', hint: '>⅔ of votes' },
  { key: 'unanimous', label: 'Unanimous', hint: 'All votes' },
] as const

const WINDOWS = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
] as const

/**
 * Proposed wording + how the vote is decided. The poll it creates is always
 * binding with two options, "Yes, change the rule" and "No, keep it as it
 * is", so the form asks only for what differs from vote to vote. Limits
 * mirror `startRuleVote`, which is the authority.
 */
export default function RuleVoteForm({
  leagueId,
  rule,
}: {
  leagueId: string
  rule: { id: string; title: string; body: string }
}) {
  const router = useRouter()
  const [title, setTitle] = useState(rule.title)
  const [body, setBody] = useState(rule.body)
  const [reason, setReason] = useState('')
  const [threshold, setThreshold] = useState<PollThreshold>('majority')
  const [windowHours, setWindowHours] = useState(72)
  const [error, setError] = useState<{ message: string; field?: 'title' | 'body' } | null>(null)
  const [pending, startTransition] = useTransition()

  const unchanged = title.trim() === rule.title.trim() && body.trim() === rule.body.trim()

  function submit() {
    if (!title.trim()) {
      setError({ message: 'Title is required.', field: 'title' })
      return
    }
    if (!body.trim()) {
      setError({ message: 'The proposed rule text cannot be empty.', field: 'body' })
      return
    }
    if (unchanged) {
      setError({ message: 'Change the title or the text before starting a vote.', field: 'body' })
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await startRuleVote(rule.id, {
        proposedTitle: title.trim(),
        proposedBody: body,
        reason: reason.trim() || undefined,
        threshold,
        votingWindowHours: windowHours,
      })
      if (result.error || !result.pollId) {
        setError({ message: result.error ?? 'Failed to start the vote.' })
        return
      }
      router.push(`/leagues/${leagueId}/governance/polls/${result.pollId}`)
      router.refresh()
    })
  }

  const choiceClass = (active: boolean) =>
    `rounded-xl border px-3 py-2.5 text-left transition-colors ${
      active
        ? 'border-primary bg-primary/10 text-primary'
        : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
    }`

  return (
    <div className="space-y-6">
      <Field
        label="Proposed title"
        htmlFor="proposed-title"
        error={error?.field === 'title' ? error.message : null}
      >
        <Input
          id="proposed-title"
          type="text"
          value={title}
          maxLength={MAX_TITLE}
          disabled={pending}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={error?.field === 'title' ? true : undefined}
        />
      </Field>

      <Field
        label="Proposed rule text"
        htmlFor="proposed-body"
        hint="Markdown supported. This replaces the whole rule if the vote passes."
        error={error?.field === 'body' ? error.message : null}
      >
        <Textarea
          id="proposed-body"
          value={body}
          rows={8}
          disabled={pending}
          onChange={(e) => setBody(e.target.value)}
          className="font-mono"
          aria-invalid={error?.field === 'body' ? true : undefined}
        />
      </Field>

      <Field
        label="Why change it?"
        htmlFor="proposal-reason"
        hint="Optional. Shown on the vote."
      >
        <Textarea
          id="proposal-reason"
          value={reason}
          rows={3}
          maxLength={MAX_REASON}
          disabled={pending}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Two owners asked for a later trade deadline."
        />
      </Field>

      <Field label="Yes needs" hint="Measured against votes cast.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {THRESHOLDS.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setThreshold(option.key)}
              aria-pressed={threshold === option.key}
              className={choiceClass(threshold === option.key)}
            >
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="block text-xs text-muted-foreground">{option.hint}</span>
            </button>
          ))}
        </div>
      </Field>

      <Field label="Voting window" hint="You close the vote to make the result official.">
        <div className="flex flex-wrap gap-2">
          {WINDOWS.map((preset) => (
            <button
              key={preset.hours}
              type="button"
              onClick={() => setWindowHours(preset.hours)}
              aria-pressed={windowHours === preset.hours}
              className={choiceClass(windowHours === preset.hours)}
            >
              <span className="text-sm font-medium">{preset.label}</span>
            </button>
          ))}
        </div>
      </Field>

      {error && !error.field && <FormMessage>{error.message}</FormMessage>}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <SubmitButton
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => router.push(`/leagues/${leagueId}/rules`)}
        >
          Cancel
        </SubmitButton>
        <SubmitButton type="button" loading={pending} onClick={submit}>
          Start the vote
        </SubmitButton>
      </div>
    </div>
  )
}
