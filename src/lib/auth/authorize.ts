/**
 * League-scoped authorization for server actions.
 *
 * Phase 1 model (decision 008): the league commissioner may do everything;
 * an active member (any role except `guest`) may vote, raise disputes and
 * read the league's rules, governance and history; an active guest may only
 * read those. Everything else is denied. Finances stay commissioner-only
 * until the per-league visibility settings are wired in.
 *
 * Two helper roles from `docs/permission-model-spec.md` apply (decision 013):
 *  - `treasurer`: everything in MONEY_ACTIONS (dues, payments, prizes,
 *    reminders, the full finances view), plus what a member may do.
 *  - `co_commissioner`: MONEY_ACTIONS and LEAGUE_MANAGER_ACTIONS (rules,
 *    votes, disputes, decisions, history, announcements, key dates), plus
 *    what a member may do. Members, invitations, roles, league settings,
 *    rollover, integrations and hall of fame sharing stay with the
 *    commissioner: those actions are not in either list, so they are denied.
 * Other spec roles (rules admin, historian) and per-member overrides still
 * act as plain members.
 *
 * Callers must pass the `leagueId` of the resource they act on (read from the
 * resource row, never from user input), so a user in league A cannot reach
 * league B's data by id.
 *
 * Reads go through the service-role client in src/lib/db.ts (PostgREST over
 * HTTPS) with raw snake_case column names.
 */
import { db } from '@/src/lib/db'

export interface AuthorizeParams {
  userId: string
  leagueId: string
  action: string
  resourceId?: string
}

/** What `decide` needs to know about the caller in one league. */
export interface LeagueStanding {
  /** `leagues.commissioner_id` is the caller, or their active membership has role `commissioner`. */
  isCommissioner: boolean
  /** Role of the caller's membership row when its status is `active`; null otherwise. */
  activeRole: string | null
}

/** Actions any active member except a guest may take. */
const MEMBER_ACTIONS: ReadonlySet<string> = new Set(['castVote', 'createDispute'])

/** Read actions any active member, guests included, may take. */
const READ_ACTIONS: ReadonlySet<string> = new Set([
  'viewRules',
  'viewRuleHistory',
  'viewPolls',
  'viewDecisions',
  'viewDisputes',
  'viewHistory',
])

/** Money actions: the treasurer's job, and the co-commissioner's too. */
export const MONEY_ACTIONS: ReadonlySet<string> = new Set([
  'viewFinances',
  'createObligation',
  'recordPayment',
  'updateObligationStatus',
  'setPrizePlace',
  'deletePrizePlace',
  'createPrize',
  'awardPrize',
  'deletePrize',
  'sendDueReminders',
])

/** Running the league day to day: the co-commissioner's job. */
export const LEAGUE_MANAGER_ACTIONS: ReadonlySet<string> = new Set([
  'createRule',
  'updateRule',
  'deleteRule',
  'createPoll',
  'closePoll',
  'resolveDispute',
  'recordDecision',
  'createSeasonRecord',
  'createAward',
  'upsertSeasonRecap',
  'createAnnouncement',
  'updateAnnouncement',
  'deleteAnnouncement',
  'createKeyDate',
  'deleteKeyDate',
])

/** Pure decision: no I/O. Unknown actions are denied. */
export function decide(action: string, standing: LeagueStanding): boolean {
  if (standing.isCommissioner) return true
  const role = standing.activeRole
  if (role === null) return false
  if (READ_ACTIONS.has(action)) return true
  if (MEMBER_ACTIONS.has(action)) return role !== 'guest'
  if (MONEY_ACTIONS.has(action)) return role === 'treasurer' || role === 'co_commissioner'
  if (LEAGUE_MANAGER_ACTIONS.has(action)) return role === 'co_commissioner'
  return false
}

/** What the viewer may manage, for showing or hiding controls on pages. */
export function capabilities(standing: LeagueStanding): {
  canManageMoney: boolean
  canManageLeague: boolean
} {
  return {
    canManageMoney: decide('recordPayment', standing),
    canManageLeague: decide('createRule', standing),
  }
}

/** Loads the caller's standing in a league. Fails closed on any read error. */
export async function loadStanding(userId: string, leagueId: string): Promise<LeagueStanding> {
  const denied: LeagueStanding = { isCommissioner: false, activeRole: null }

  const { data: league, error: leagueError } = await db
    .from('leagues')
    .select('commissioner_id')
    .eq('id', leagueId)
    .maybeSingle()
  if (leagueError) {
    console.error('authorize: league read failed', leagueError)
    return denied
  }
  if (!league) return denied

  const { data: membership, error: membershipError } = await db
    .from('league_members')
    .select('role, status')
    .eq('league_id', leagueId)
    .eq('user_id', userId)
    .maybeSingle()
  if (membershipError) {
    console.error('authorize: membership read failed', membershipError)
    return denied
  }

  const row = membership as { role: string; status: string } | null
  const activeRole = row && row.status === 'active' ? row.role : null
  const isCommissioner =
    (league as { commissioner_id: string }).commissioner_id === userId ||
    activeRole === 'commissioner'

  return { isCommissioner, activeRole }
}

export async function authorize({ userId, leagueId, action }: AuthorizeParams): Promise<boolean> {
  if (!userId || !leagueId) return false
  return decide(action, await loadStanding(userId, leagueId))
}
