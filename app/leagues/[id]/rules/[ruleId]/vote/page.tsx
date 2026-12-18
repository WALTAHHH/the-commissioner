import { createClient } from '@/src/utils/supabase/server'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, Vote } from 'lucide-react'
import { loadLeagueContext } from '@/src/lib/dashboard'
import { loadRule } from '@/src/lib/rules'
import { loadOpenRuleVotes } from '@/src/lib/rule-votes'
import { isUuid } from '@/src/lib/invitations'
import MarkdownBody from '@/src/components/markdown-body'
import RuleVoteForm from './rule-vote-form'

export const dynamic = 'force-dynamic'

/**
 * Start a vote to change one rule (commissioner only, like creating any poll;
 * `startRuleVote` re-checks on the server). A member sent here goes back to
 * the rules page. If the rule already has a vote open, the page links to it
 * instead of offering a second one.
 */
export default async function StartRuleVotePage({
  params,
}: {
  params: Promise<{ id: string; ruleId: string }>
}) {
  const { id, ruleId } = await params
  if (!isUuid(id) || !isUuid(ruleId)) notFound()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const ctx = await loadLeagueContext(id, user.id)
  if (!ctx) notFound()
  if (!ctx.canManageLeague) redirect(`/leagues/${id}/rules`)

  const [rule, openVotes] = await Promise.all([loadRule(id, ruleId), loadOpenRuleVotes(id)])
  if (!rule) notFound()
  const openPollId = openVotes.get(rule.id)?.pollId ?? null

  return (
    <div className="space-y-8">
      <Link
        href={`/leagues/${id}/rules#rule-${rule.id}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Rules
      </Link>

      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Vote to change a rule
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {ctx.name} · write the new wording and let the league decide. If Yes
          passes when you close the vote, the rulebook updates and the decision is
          recorded.
        </p>
      </div>

      {openPollId ? (
        <div className="mx-auto w-full max-w-2xl rounded-2xl border border-border bg-card p-5">
          <p className="text-sm text-foreground">
            “{rule.title}” already has a vote in progress, or a passed change waiting to be applied.
          </p>
          <Link
            href={`/leagues/${id}/governance/polls/${openPollId}`}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Vote className="h-4 w-4" />
            Go to the vote
          </Link>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-2xl space-y-6">
          <section className="rounded-2xl border border-border bg-muted/30 p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Current rule
            </h2>
            <p className="mt-2 font-semibold text-foreground">{rule.title}</p>
            <MarkdownBody source={rule.body} className="mt-2 text-sm" />
          </section>
          <RuleVoteForm leagueId={id} rule={rule} />
        </div>
      )}
    </div>
  )
}
