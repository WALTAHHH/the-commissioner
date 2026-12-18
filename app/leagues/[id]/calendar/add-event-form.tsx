'use client'

import { useActionState, useEffect, useRef } from 'react'
import { createLeagueEvent, type EventActionState } from '@/app/actions/events'
import { EVENT_KINDS, EVENT_KIND_LABELS, NOTES_MAX, TITLE_MAX } from '@/src/lib/league-events'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FormMessage } from '@/components/ui/form-message'
import { SubmitButton } from '@/components/ui/submit-button'

const initial: EventActionState = { error: null, ok: false }

/** Commissioner-only form; createLeagueEvent re-checks on the server. */
export default function AddEventForm({ leagueId }: { leagueId: string }) {
  const [state, action, pending] = useActionState(createLeagueEvent, initial)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.ok) formRef.current?.reset()
  }, [state])

  return (
    <form ref={formRef} action={action} className="space-y-4">
      <input type="hidden" name="leagueId" value={leagueId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What" htmlFor="event-kind">
          <Select id="event-kind" name="kind" defaultValue="draft" disabled={pending}>
            {EVENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {EVENT_KIND_LABELS[kind]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date" htmlFor="event-date">
          <Input id="event-date" name="date" type="date" required disabled={pending} />
        </Field>
      </div>
      <Field
        label="Name"
        htmlFor="event-title"
        hint="Optional, except for Other. Leave blank to use the kind, such as Draft."
      >
        <Input
          id="event-title"
          name="title"
          type="text"
          maxLength={TITLE_MAX}
          disabled={pending}
          placeholder="Draft night at Mike's"
        />
      </Field>
      <Field label="Notes" htmlFor="event-notes" hint="Optional: time, place, link.">
        <Textarea
          id="event-notes"
          name="notes"
          rows={2}
          maxLength={NOTES_MAX}
          disabled={pending}
          placeholder="7 PM ET, Sleeper draft room"
        />
      </Field>
      <FormMessage>{state.error}</FormMessage>
      <SubmitButton loading={pending}>Add date</SubmitButton>
    </form>
  )
}
