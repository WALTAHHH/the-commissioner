'use client'

import { useState, useTransition } from 'react'
import { setMemberRole } from '@/app/actions/members'
import { Select } from '@/components/ui/select'
import { ASSIGNABLE_ROLES, ROLE_LABELS, isAssignableRole } from '@/src/lib/member-roles'

/**
 * Commissioner-only role picker on a member row. Saves on change; the server
 * action re-checks that the caller is the commissioner.
 */
export default function RoleSelect({
  leagueId,
  memberId,
  memberName,
  role,
}: {
  leagueId: string
  memberId: string
  memberName: string
  role: string
}) {
  const [value, setValue] = useState(isAssignableRole(role) ? role : 'member')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, startTransition] = useTransition()

  function change(next: string) {
    const previous = value
    setValue(next as typeof value)
    setError(null)
    setSaved(false)
    startTransition(async () => {
      const form = new FormData()
      form.set('leagueId', leagueId)
      form.set('memberId', memberId)
      form.set('role', next)
      const result = await setMemberRole(form)
      if (result.error) {
        setValue(previous)
        setError(result.error)
        return
      }
      setSaved(true)
    })
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <label className="sr-only" htmlFor={`role-${memberId}`}>
        Role for {memberName}
      </label>
      <Select
        id={`role-${memberId}`}
        value={value}
        disabled={pending}
        onChange={(e) => change(e.target.value)}
        className="h-9 w-44 text-sm"
      >
        {ASSIGNABLE_ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </Select>
      {error ? (
        <p className="max-w-[14rem] text-right text-xs text-destructive">{error}</p>
      ) : saved ? (
        <p className="text-xs text-success">Saved</p>
      ) : null}
    </div>
  )
}
