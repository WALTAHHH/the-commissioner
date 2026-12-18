import { cache } from 'react'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { Trophy, Medal, Award } from 'lucide-react'
import { loadPublicHallOfFame } from '@/src/lib/hall-of-fame'

// Metadata and page share one read per request.
const loadOnce = cache(loadPublicHallOfFame)

export const dynamic = 'force-dynamic'

/**
 * Public hall of fame: the one league page that needs no sign-in. Everything
 * it shows comes from buildHallOfFame (team names, titles, awards). A bad,
 * unknown or switched-off token is a 404.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>
}): Promise<Metadata> {
  const { token } = await params
  const hof = await loadOnce(token)
  return {
    title: hof ? `${hof.leagueName} hall of fame` : 'Not found',
    robots: { index: false, follow: false },
  }
}

export default async function PublicHallOfFamePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const hof = await loadOnce(token)
  if (!hof) notFound()

  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 sm:px-8 sm:py-14">
      <header className="text-center">
        <Trophy className="mx-auto h-10 w-10 text-primary" />
        <p className="mt-4 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
          Hall of fame
        </p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          {hof.leagueName}
        </h1>
      </header>

      {hof.seasons.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
          No champions recorded yet.
        </p>
      ) : (
        <>
          {hof.titleLeaders.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <h2 className="mb-4 text-xl font-semibold text-foreground">Most titles</h2>
              <ol className="space-y-3">
                {hof.titleLeaders.map((leader, index) => (
                  <li key={leader.team} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0">
                      <span className="mr-3 text-sm text-muted-foreground">{index + 1}</span>
                      <span className="font-medium text-foreground">{leader.team}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {leader.years.join(', ')}
                      </span>
                    </span>
                    <span className="shrink-0 font-serif text-2xl font-bold text-primary">
                      {leader.titles}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="space-y-4">
            {hof.seasons.map((season) => (
              <article
                key={season.year}
                className="rounded-2xl border border-border bg-card p-6 sm:p-8"
              >
                <h2 className="font-serif text-2xl font-bold text-foreground">{season.year}</h2>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  {season.champion && (
                    <div className="flex items-start gap-3">
                      <Trophy className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted-foreground">Champion</dt>
                        <dd className="font-semibold text-foreground">{season.champion}</dd>
                      </div>
                    </div>
                  )}
                  {season.runnerUp && (
                    <div className="flex items-start gap-3">
                      <Medal className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted-foreground">Runner-up</dt>
                        <dd className="font-medium text-foreground">{season.runnerUp}</dd>
                      </div>
                    </div>
                  )}
                </dl>
                {season.awards.length > 0 && (
                  <ul className="mt-5 space-y-2 border-t border-border pt-4">
                    {season.awards.map((award, i) => (
                      <li key={`${award.name}-${i}`} className="flex items-start gap-3 text-sm">
                        <Award className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        <span>
                          <span className="font-medium text-foreground">{award.name}</span>
                          {award.winner && (
                            <span className="text-muted-foreground"> · {award.winner}</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </section>
        </>
      )}

      <footer className="pt-4 text-center text-xs text-muted-foreground">
        Kept by the league commissioner with The Commissioner.
      </footer>
    </main>
  )
}
