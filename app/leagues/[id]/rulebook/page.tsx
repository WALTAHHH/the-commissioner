import { createClient } from '@/src/utils/supabase/server'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, Vote } from 'lucide-react'
import { loadLeagueContext } from '@/src/lib/dashboard'
import { loadRulebook } from '@/src/lib/rules'
import { loadAppliedRuleVotes } from '@/src/lib/rule-votes'
import { isUuid } from '@/src/lib/invitations'
import { formatDate, pluralizeCount } from '@/src/lib/display'
import MarkdownBody from '@/src/components/markdown-body'
import RulebookActions from './rulebook-actions'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return {}
  const supabase = await createClient()
  const { data: { user: authUser } } = await supabase.auth.getUser()
  if (!authUser) return {}

  const ctx = await loadLeagueContext(id, authUser.id)
  return {
    title: ctx ? `${ctx.name} rulebook — The Commissioner` : 'League not found',
  }
}

/**
 * The league's rulebook as one clean document: numbered sections and rules,
 * a contents list, and a link anchor on every rule (`#rule-<id>`), so a
 * member can send "the trade rule" as a link. Print styles drop the app
 * chrome and buttons, so "Print or save PDF" gives a plain handout.
 *
 * Members only (Matt's choice, 2026-12-18): the same gate as every league
 * page. A public share link is a later option.
 */
export default async function RulebookPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!isUuid(id)) notFound()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const ctx = await loadLeagueContext(id, user.id)
  if (!ctx) notFound()

  const [allGroups, votedChanges] = await Promise.all([loadRulebook(id), loadAppliedRuleVotes(id)])
  const groups = allGroups.filter((group) => group.rules.length > 0)
  const ruleCount = groups.reduce((total, group) => total + group.rules.length, 0)
  const lastUpdated = groups
    .flatMap((group) => group.rules.map((rule) => new Date(rule.updatedAt).getTime()))
    .filter(Number.isFinite)
    .reduce((latest, t) => Math.max(latest, t), 0)

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 print:max-w-none print:space-y-6">
      <Link
        href={`/leagues/${id}/rules`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground print:hidden"
      >
        <ArrowLeft className="h-4 w-4" />
        Rules
      </Link>

      <header className="flex flex-col items-start justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Official rulebook
          </p>
          <h1 className="mt-1 font-serif text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {ctx.name}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {pluralizeCount(ruleCount, 'rule')}
            {lastUpdated > 0 && <> · current as of {formatDate(new Date(lastUpdated))}</>}
          </p>
        </div>
        {ruleCount > 0 && <RulebookActions />}
      </header>

      {ruleCount === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          This league has no rules yet.
        </p>
      ) : (
        <>
          <nav aria-label="Contents" className="rounded-2xl border border-border bg-card p-5 print:break-after-page print:border-0 print:p-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Contents
            </h2>
            <ol className="mt-3 space-y-3 text-sm">
              {groups.map((group, groupIndex) => (
                <li key={group.id}>
                  <a
                    href={`#section-${group.id}`}
                    className="font-semibold text-foreground hover:underline"
                  >
                    {groupIndex + 1}. {group.name}
                  </a>
                  <ol className="mt-1 space-y-1 pl-5">
                    {group.rules.map((rule, ruleIndex) => (
                      <li key={rule.id}>
                        <a
                          href={`#rule-${rule.id}`}
                          className="text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {groupIndex + 1}.{ruleIndex + 1} {rule.title}
                        </a>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          </nav>

          {groups.map((group, groupIndex) => (
            <section
              key={group.id}
              id={`section-${group.id}`}
              aria-labelledby={`section-heading-${group.id}`}
              className="scroll-mt-24 space-y-6"
            >
              <h2
                id={`section-heading-${group.id}`}
                className="border-b border-border pb-2 font-serif text-2xl font-bold text-foreground"
              >
                {groupIndex + 1}. {group.name}
              </h2>
              {group.rules.map((rule, ruleIndex) => {
                const voted = votedChanges.get(rule.id)
                return (
                  <article
                    key={rule.id}
                    id={`rule-${rule.id}`}
                    className="scroll-mt-24 break-inside-avoid"
                  >
                    <h3 className="group flex items-baseline gap-2 text-lg font-semibold text-foreground">
                      <span className="tabular-nums text-muted-foreground">
                        {groupIndex + 1}.{ruleIndex + 1}
                      </span>
                      <span>{rule.title}</span>
                      <a
                        href={`#rule-${rule.id}`}
                        aria-label={`Link to rule ${rule.title}`}
                        className="text-sm font-normal text-muted-foreground opacity-60 hover:opacity-100 print:hidden"
                      >
                        #
                      </a>
                    </h3>
                    <MarkdownBody source={rule.body} className="mt-2" />
                    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Last changed {formatDate(new Date(rule.updatedAt))}</span>
                      {voted && (
                        <>
                          <span aria-hidden="true">·</span>
                          <Link
                            href={`/leagues/${id}/governance/polls/${voted.pollId}`}
                            className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                          >
                            <Vote className="h-3 w-3 print:hidden" aria-hidden="true" />
                            changed by league vote {formatDate(new Date(voted.resolvedAt))}
                          </Link>
                        </>
                      )}
                    </p>
                  </article>
                )
              })}
            </section>
          ))}
        </>
      )}
    </div>
  )
}
