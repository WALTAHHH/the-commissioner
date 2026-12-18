/**
 * New-season checklist for the commissioner's league home page.
 *
 * Nothing is stored: every item is worked out from data the league already
 * has, so an item ticks itself once the commissioner does the thing. The
 * builder is pure and checked by `season-checklist.test.ts`; the loader below
 * only counts rows. Callers must gate on `ctx.isCommissioner` first.
 */

import { db } from '@/src/lib/db'

export type SeasonChecklistFacts = {
  leagueId: string
  seasonYear: number
  /** A season before this one exists, so there is one to wrap up. */
  hasPreviousSeason: boolean
  /** The latest season year before this one (seasonYear - 1 when none is recorded). */
  previousSeasonYear?: number
  /** The previous season has a season record (champion and standings). */
  previousSeasonRecorded: boolean
  /** Obligations created since this season started. */
  obligationsThisSeason: number
  hasPaymentInstructions: boolean
  /** Prize rows for this season year. */
  prizesThisSeason: number
  /** Rules that are not deleted. */
  ruleCount: number
  /** Active members, placeholders included. */
  activeMembers: number
  /** Placeholder slots nobody has claimed yet. */
  unclaimedPlaceholders: number
  /** Announcements posted since this season started. */
  announcementsThisSeason: number
}

export type SeasonChecklistItem = {
  key: string
  label: string
  done: boolean
  /** One line on where things stand. */
  detail: string
  href: string
  action: string
}

export type SeasonChecklist = {
  seasonYear: number
  items: SeasonChecklistItem[]
  doneCount: number
  allDone: boolean
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function buildSeasonChecklist(f: SeasonChecklistFacts): SeasonChecklist {
  const base = `/leagues/${f.leagueId}`
  const items: SeasonChecklistItem[] = []

  if (f.hasPreviousSeason) {
    const prev = f.previousSeasonYear ?? f.seasonYear - 1
    items.push({
      key: 'wrap-up',
      label: `Record the ${prev} champion`,
      done: f.previousSeasonRecorded,
      detail: f.previousSeasonRecorded
        ? `${prev} is in the history book.`
        : `${prev} has no season record yet.`,
      href: f.previousSeasonRecorded ? `${base}/history` : `${base}/history/new`,
      action: f.previousSeasonRecorded ? 'View history' : 'Add record',
    })
  }

  const openSlots = f.unclaimedPlaceholders
  const rosterReady = f.activeMembers >= 2 && openSlots === 0
  items.push({
    key: 'roster',
    label: 'Fill the roster',
    done: rosterReady,
    detail:
      openSlots > 0
        ? `${plural(openSlots, 'slot')} still waiting for an owner to join.`
        : f.activeMembers < 2
          ? 'Invite your league members.'
          : `${plural(f.activeMembers, 'member')}, every slot claimed.`,
    href: `${base}/members`,
    action: rosterReady ? 'View members' : 'Invite members',
  })

  items.push({
    key: 'rules',
    label: 'Share the rulebook',
    done: f.ruleCount > 0,
    detail:
      f.ruleCount > 0
        ? `${plural(f.ruleCount, 'rule')}. Send the link before the draft.`
        : 'No rules written yet.',
    href: f.ruleCount > 0 ? `${base}/rulebook` : `${base}/rules/new`,
    action: f.ruleCount > 0 ? 'Open rulebook' : 'Add a rule',
  })

  items.push({
    key: 'dues',
    label: `Set ${f.seasonYear} dues`,
    done: f.obligationsThisSeason > 0,
    detail:
      f.obligationsThisSeason > 0
        ? `${plural(f.obligationsThisSeason, 'charge')} added this season.`
        : 'Nothing charged since the season started.',
    href: f.obligationsThisSeason > 0 ? `${base}/finances` : `${base}/finances/new`,
    action: f.obligationsThisSeason > 0 ? 'View finances' : 'Add dues',
  })

  items.push({
    key: 'payment-instructions',
    label: 'Say how to pay',
    done: f.hasPaymentInstructions,
    detail: f.hasPaymentInstructions
      ? 'Payment instructions are set.'
      : 'Members can’t see where to send money yet.',
    href: `${base}/settings`,
    action: f.hasPaymentInstructions ? 'Edit' : 'Add instructions',
  })

  items.push({
    key: 'prizes',
    label: `Set ${f.seasonYear} prizes`,
    done: f.prizesThisSeason > 0,
    detail:
      f.prizesThisSeason > 0
        ? `${plural(f.prizesThisSeason, 'prize')} set for ${f.seasonYear}.`
        : `No prizes set for ${f.seasonYear}.`,
    href: f.prizesThisSeason > 0 ? `${base}/finances/prizes` : `${base}/finances/prizes/new`,
    action: f.prizesThisSeason > 0 ? 'View prizes' : 'Add prizes',
  })

  items.push({
    key: 'kickoff',
    label: 'Post a kickoff announcement',
    done: f.announcementsThisSeason > 0,
    detail:
      f.announcementsThisSeason > 0
        ? `${plural(f.announcementsThisSeason, 'announcement')} posted this season.`
        : 'Nothing posted since the season started.',
    href:
      f.announcementsThisSeason > 0 ? `${base}/announcements` : `${base}/announcements/new`,
    action: f.announcementsThisSeason > 0 ? 'View' : 'Write one',
  })

  const doneCount = items.filter((i) => i.done).length
  return { seasonYear: f.seasonYear, items, doneCount, allDone: doneCount === items.length }
}

/**
 * Counts the facts for one league. The season starts when its
 * `league_seasons` row was created (for a rolled-over league, the moment of
 * the rollover), or when the league was, if it has none. Dues and
 * announcements made before the rollover count toward the old season.
 * Returns null when a query fails, so the page leaves the card out.
 */
export async function loadSeasonChecklist(
  leagueId: string,
  seasonYear: number,
): Promise<SeasonChecklist | null> {
  const [league, seasons] = await Promise.all([
    db.from('leagues').select('created_at, payment_instructions').eq('id', leagueId).single(),
    db.from('league_seasons').select('season_year, created_at').eq('league_id', leagueId),
  ])
  if (league.error || seasons.error || !league.data) {
    console.error('loadSeasonChecklist:', league.error ?? seasons.error)
    return null
  }
  const leagueRow = league.data as { created_at: string; payment_instructions: string | null }
  const seasonRows = (seasons.data ?? []) as { season_year: number; created_at: string }[]
  const thisSeason = seasonRows.find((s) => s.season_year === seasonYear)
  const since = thisSeason?.created_at ?? leagueRow.created_at
  const earlier = seasonRows.map((s) => s.season_year).filter((y) => y < seasonYear)
  const hasPreviousSeason = earlier.length > 0
  const previousSeasonYear = hasPreviousSeason ? Math.max(...earlier) : seasonYear - 1

  const count = { count: 'exact' as const, head: true }
  const [record, obligations, prizes, rules, members, placeholders, announcements] =
    await Promise.all([
      db.from('season_records').select('id', count).eq('league_id', leagueId).eq('season_year', previousSeasonYear),
      db.from('financial_obligations').select('id', count).eq('league_id', leagueId).is('deleted_at', null).gte('created_at', since),
      db.from('prize_structure').select('id', count).eq('league_id', leagueId).eq('season_year', seasonYear),
      db.from('rules').select('id', count).eq('league_id', leagueId).is('deleted_at', null),
      db.from('league_members').select('id', count).eq('league_id', leagueId).eq('status', 'active'),
      db.from('league_members').select('id', count).eq('league_id', leagueId).eq('status', 'active').eq('is_placeholder', true).is('user_id', null),
      db.from('announcements').select('id', count).eq('league_id', leagueId).is('deleted_at', null).gte('created_at', since),
    ])
  const results = [record, obligations, prizes, rules, members, placeholders, announcements]
  const failed = results.find((r) => r.error)
  if (failed) {
    console.error('loadSeasonChecklist count:', failed.error)
    return null
  }

  return buildSeasonChecklist({
    leagueId,
    seasonYear,
    hasPreviousSeason,
    previousSeasonYear,
    previousSeasonRecorded: (record.count ?? 0) > 0,
    obligationsThisSeason: obligations.count ?? 0,
    hasPaymentInstructions: Boolean(leagueRow.payment_instructions?.trim()),
    prizesThisSeason: prizes.count ?? 0,
    ruleCount: rules.count ?? 0,
    activeMembers: members.count ?? 0,
    unclaimedPlaceholders: placeholders.count ?? 0,
    announcementsThisSeason: announcements.count ?? 0,
  })
}
