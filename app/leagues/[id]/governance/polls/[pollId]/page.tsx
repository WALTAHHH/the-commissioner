import { createClient } from '@/src/utils/supabase/server'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, CalendarClock, Gavel, ScrollText, Scale, Users } from 'lucide-react'
import { loadLeagueContext } from '@/src/lib/dashboard'
import { loadMembershipId } from '@/src/lib/finances'
import {
  computeOutcome,
  isPollExpired,
  loadLinkedDecisionId,
  loadPollDetail,
} from '@/src/lib/governance'
import { formatDate, formatPercentage, pluralizeCount } from '@/src/lib/display'
import { isUuid } from '@/src/lib/invitations'
import { loadRuleChangeForPoll, ruleChangePasses } from '@/src/lib/rule-votes'
import MarkdownBody from '@/src/components/markdown-body'
import ApplyRuleChangeButton from './apply-rule-change-button'
import ClosePollButton from '../close-poll-button'
import EmailMembersButton from '@/src/components/email-members-button'
import { loadEmailState } from '@/src/lib/member-notify'
import PollVotePanel from '../poll-vote-panel'
import PollCountdown from '../../poll-countdown'
import { initialCountdownLabel } from '../../poll-countdown-label'
import {
  OutcomeBadge,
  PollStatusBadge,
  PollTypeBadge,
  ThresholdBadge,
} from '../../governance-badges'

export const dynamic = 'force-dynamic'

/**
 * Poll detail (Governance-2).
 *
 * Open poll: the ballot is the page — tap an option to vote, your own choice
 * stays highlighted, and the commissioner can close it early. Closed poll:
 * the outcome is the page — winner, counts, turnout, and whether the
 * threshold was actually met, plus the decision `closePoll` recorded when a
 * binding poll passed.
 *
 * The result math is re-derived from the stored ballots here rather than
 * trusted from a client, using the same rule set `closePoll` applies, so the
 * verdict shown is the verdict that was written.
 */
export default async function PollDetailPage({
  params,
}: {
  params: Promise<{ id: string; pollId: string }>
}) {
  const { id, pollId } = await params
  if (!isUuid(id) || !isUuid(pollId)) notFound()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const ctx = await loadLeagueContext(id, user.id)
  if (!ctx) notFound()

  const membershipId = await loadMembershipId(id, user.id)
  const [poll, ruleChange] = await Promise.all([
    loadPollDetail(id, pollId, membershipId),
    loadRuleChangeForPoll(id, pollId),
  ])
  if (!poll) notFound()

  const expired = isPollExpired(poll)
  const isClosed = poll.status !== 'open'
  const emailState =
    !isClosed && !expired && ctx.canManageLeague
      ? await loadEmailState('polls', id, user.id)
      : ({ status: 'missing' } as const)
  // A commissioner who never joined league_members has no ballot to cast, and
  // guests may not vote (decision 008); the action layer refuses both, so the
  // UI must not offer it.
  const votable =
    poll.status === 'open' && !expired && membershipId !== null && ctx.viewerRole !== 'guest'
  const outcome = isClosed ? computeOutcome(poll) : null
  const linkedDecisionId = isClosed ? await loadLinkedDecisionId(id, poll.id) : null
  const userChoice = poll.options.find((o) => o.id === poll.userVoteOptionId)
  // A closed rule vote that passed but whose change is still pending: the
  // apply step failed when the poll closed, so the commissioner can retry.
  const ruleChangeYesPassed =
    ruleChange !== null &&
    outcome !== null &&
    ruleChangePasses({
      type: poll.type,
      thresholdMet: outcome.thresholdMet,
      winningOptionId: outcome.winningOption?.id ?? null,
      yesOptionId: ruleChange.yesOptionId,
    })
  const ruleChangeNeedsApply = ruleChangeYesPassed && ruleChange?.status === 'pending'

  return (
    <div className="space-y-6">
      <Link
        href={`/leagues/${id}/governance`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Governance
      </Link>

      {/* Header */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {poll.title}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {ctx.name} · started by {poll.createdByName}{' '}
              {formatDate(new Date(poll.createdAt))}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <PollStatusBadge status={poll.status} expired={expired} />
            <PollTypeBadge type={poll.type} />
          </div>
        </div>

        {poll.description && (
          <p className="whitespace-pre-line rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
            {poll.description}
          </p>
        )}
      </div>

      {/* Rule change vote: current vs proposed wording, and what happened */}
      {ruleChange && (
        <section
          aria-labelledby="rule-change-heading"
          className="rounded-2xl border border-border bg-card p-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <ScrollText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h2 id="rule-change-heading" className="text-lg font-semibold text-foreground">
              Proposed rule change
            </h2>
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-medium ${
                ruleChange.status === 'applied'
                  ? 'border-success/30 bg-success/10 text-success'
                  : ruleChange.status === 'rejected'
                    ? 'border-border bg-muted text-muted-foreground'
                    : 'border-primary/30 bg-primary/10 text-primary'
              }`}
            >
              {ruleChange.status === 'applied'
                ? 'Rule updated'
                : ruleChange.status === 'rejected'
                  ? 'Rule kept'
                  : ruleChangeNeedsApply
                    ? 'Not applied yet'
                    : isClosed
                      ? 'Rule kept'
                      : 'Voting'}
            </span>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {ruleChange.status === 'applied'
              ? `Yes passed, so the rulebook now uses the proposed text${
                  ruleChange.resolvedAt ? ` (since ${formatDate(new Date(ruleChange.resolvedAt))})` : ''
                }.`
              : ruleChange.status === 'rejected'
                ? ruleChangeYesPassed
                  ? 'Yes passed, but the rule was deleted while the vote ran, so nothing changed.'
                  : 'Yes did not pass, so the rule stays as it was.'
                : ruleChangeNeedsApply
                  ? 'Yes passed, but the change has not been applied to the rulebook yet.'
                  : isClosed
                    ? 'Yes did not pass, so the rule stays as it was.'
                    : 'If Yes meets the threshold when the poll is closed, the rule changes to the proposed text and the decision is recorded.'}
          </p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {ruleChange.status === 'applied' ? 'Before' : 'Current'}
              </h3>
              <p className="mt-2 font-semibold text-foreground">{ruleChange.previousTitle}</p>
              <MarkdownBody source={ruleChange.previousBody} className="mt-1 text-sm" />
            </div>
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-primary">
                {ruleChange.status === 'applied' ? 'Now' : 'Proposed'}
              </h3>
              <p className="mt-2 font-semibold text-foreground">{ruleChange.proposedTitle}</p>
              <MarkdownBody source={ruleChange.proposedBody} className="mt-1 text-sm" />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Link
              href={`/leagues/${id}/rules#rule-${ruleChange.ruleId}`}
              className="text-sm font-medium text-primary underline-offset-2 hover:underline"
            >
              See it in the rulebook
            </Link>
          </div>
          {ruleChangeNeedsApply && ctx.canManageLeague && (
            <div className="mt-4 border-t border-border pt-4">
              <ApplyRuleChangeButton pollId={poll.id} />
            </div>
          )}
        </section>
      )}

      {/* Meta strip */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-4 text-sm sm:grid-cols-3">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold tabular-nums text-foreground">
              {pluralizeCount(poll.totalVotes, 'vote')}
            </span>
            {poll.eligibleVoters > 0 && (
              <>
                {' from '}
                <span className="tabular-nums text-foreground">
                  {formatPercentage(poll.totalVotes, poll.eligibleVoters)}
                </span>
                {` of ${poll.eligibleVoters} members`}
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2 text-muted-foreground">
          <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
          {poll.status === 'open' && poll.closesAt ? (
            <PollCountdown
              closesAt={poll.closesAt}
              initialLabel={initialCountdownLabel(poll.closesAt)}
            />
          ) : poll.closedAt ? (
            <span>Closed {formatDate(new Date(poll.closedAt))}</span>
          ) : (
            <span>No close date</span>
          )}
        </div>

        <div className="flex items-center gap-2 text-muted-foreground">
          <Scale className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{outcome?.thresholdLabel ?? 'To be decided'}</span>
        </div>
      </div>

      {/* Outcome banner (closed polls only) */}
      {isClosed && outcome && (
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold text-foreground">Result</h2>
            <OutcomeBadge passed={outcome.thresholdMet} isTie={outcome.isTie} />
          </div>

          {outcome.winningOption ? (
            <p className="mt-3 text-sm text-foreground">
              <span className="font-semibold">{outcome.winningOption.text}</span>{' '}
              led with{' '}
              {pluralizeCount(outcome.leadingVoteCount, 'vote')} (
              {formatPercentage(outcome.leadingVoteCount, outcome.totalVotes)} of votes
              cast).
            </p>
          ) : outcome.isTie ? (
            <p className="mt-3 text-sm text-foreground">
              Tie at {pluralizeCount(outcome.leadingVoteCount, 'vote')} — no option won,
              so no result was recorded.
            </p>
          ) : (
            <p className="mt-3 text-sm text-foreground">
              No votes were cast on this poll.
            </p>
          )}

          <p className="mt-2 text-sm text-muted-foreground">
            {poll.type === 'binding'
              ? outcome.thresholdMet
                ? `Binding: the ${outcome.thresholdLabel.toLowerCase()} rule was satisfied.`
                : `Binding: the ${outcome.thresholdLabel.toLowerCase()} rule was not satisfied, so nothing takes effect.`
              : 'Informal: this result is advisory and records no decision by itself.'}
            {outcome.turnoutPct !== null &&
              ` Turnout ${outcome.turnoutPct}% (${poll.totalVotes}/${poll.eligibleVoters}).`}
          </p>

          {linkedDecisionId && (
            <Link
              href={`/leagues/${id}/governance/decisions`}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
            >
              <Gavel className="h-4 w-4" aria-hidden="true" />
              View the decision recorded from this poll
            </Link>
          )}
        </div>
      )}

      {/* Ballot */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">
            {isClosed ? 'Options' : 'Cast your vote'}
          </h2>
          {userChoice && (
            <span className="text-xs text-muted-foreground">
              You voted for “{userChoice.text}”.
            </span>
          )}
        </div>

        <PollVotePanel leagueId={id} poll={poll} votable={votable} />

        {!isClosed && expired && (
          <p className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
            The voting window ended on {poll.closesAt ? formatDate(new Date(poll.closesAt)) : 'its deadline'} but
            the poll has not been closed yet, so its result is not official.
            {ctx.canManageLeague ? ' Use “Close poll” to record the outcome.' : ''}
          </p>
        )}

        {!isClosed && !membershipId && (
          <p className="text-xs text-muted-foreground">
            You are not an active member of this league, so you cannot vote on its polls.
          </p>
        )}
      </section>

      {/* Commissioner controls */}
      {!isClosed && ctx.canManageLeague && (
        <section className="space-y-2 border-t border-border pt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Commissioner
          </h2>
          <div className="flex flex-wrap items-start gap-3">
            <ClosePollButton pollId={poll.id} />
            {emailState.status === 'ok' && (
              <EmailMembersButton kind="poll" id={poll.id} emailed={emailState.emailedIds.has(poll.id)} />
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Closing tallies the ballots and scores them against{' '}
            {outcome?.thresholdLabel ?? poll.threshold.toLowerCase()}
            {poll.type === 'binding'
              ? '. If the threshold is met, a decision is recorded automatically.'
              : '. Informal polls never record a decision.'}
          </p>
        </section>
      )}

      <div className="flex flex-wrap gap-2 border-t border-border pt-6">
        <ThresholdBadge threshold={poll.threshold} customThreshold={poll.customThreshold} />
        <span className="inline-flex items-center rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
          {poll.votingWindowHours}h window
        </span>
      </div>
    </div>
  )
}
