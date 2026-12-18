/**
 * Roles the commissioner may give a member (decision 013). `commissioner` is
 * never one: there is exactly one, `leagues.commissioner_id`.
 */
export const ASSIGNABLE_ROLES = ['member', 'co_commissioner', 'treasurer', 'guest'] as const
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]

export const ROLE_LABELS: Record<AssignableRole, string> = {
  member: 'Member',
  co_commissioner: 'Co-commissioner',
  treasurer: 'Treasurer',
  guest: 'Guest',
}

/** One line on what each role may do, shown beside the picker. */
export const ROLE_HELP: Record<AssignableRole, string> = {
  member: 'Reads everything, votes and raises disputes.',
  co_commissioner:
    'Runs the league with you: rules, votes, disputes, history, announcements, key dates and money. Not members, roles, settings or integrations.',
  treasurer: 'Handles money: dues, payments, prizes and reminders. Otherwise a member.',
  guest: 'Reads only. Cannot vote or raise disputes.',
}

export function isAssignableRole(value: string): value is AssignableRole {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(value)
}
