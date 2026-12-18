import Link from 'next/link'
import { Trophy } from 'lucide-react'
import { formatDate } from '@/src/lib/display'
import type { ESPNStandingsData } from '@/src/lib/integrations/espn/standings-data'
import type { ESPNWeekGame } from '@/src/lib/integrations/espn/standings'

/**
 * "Standings from ESPN" card for the league dashboard.
 *
 * Data comes from the last successful ESPN sync snapshot; there is no live
 * ESPN call on this path. Rendered only when that snapshot exists.
 */
export default function ESPNStandingsCard({
  leagueId,
  data,
}: {
  leagueId: string
  data: ESPNStandingsData
}) {
  const { view, lastSyncedAt } = data

  return (
    <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-semibold text-foreground">
          <Trophy className="h-5 w-5 text-muted-foreground" />
          Standings
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
            From ESPN
          </span>
        </h2>
        <p className="text-sm text-muted-foreground">
          {view.seasonYear ? `${view.seasonYear} · ` : ''}
          {lastSyncedAt ? `Last synced ${formatDate(lastSyncedAt)}` : 'Never synced'}
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">#</th>
              <th scope="col" className="py-2 pr-3 font-medium">Team</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">W-L-T</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">PF</th>
              <th scope="col" className="hidden py-2 text-right font-medium sm:table-cell">PA</th>
            </tr>
          </thead>
          <tbody>
            {view.standings.map((row) => (
              <tr key={row.teamId} className="border-b border-border/60 last:border-0">
                <td className="py-2.5 pr-3 tabular-nums text-muted-foreground">{row.rank}</td>
                <td className="py-2.5 pr-3">
                  <span className="font-medium text-foreground">{row.teamName}</span>
                  {row.ownerName && (
                    <span className="block text-xs text-muted-foreground">{row.ownerName}</span>
                  )}
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                  {row.wins}-{row.losses}-{row.ties}
                </td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-foreground">
                  {formatPoints(row.pointsFor)}
                </td>
                <td className="hidden py-2.5 text-right tabular-nums text-muted-foreground sm:table-cell">
                  {formatPoints(row.pointsAgainst)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {view.games.length > 0 && (
        <div className="mt-8">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            {view.week ? `Week ${view.week}` : 'This week'}
          </h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {view.games.map((game, index) => (
              <GameRow key={index} game={game} />
            ))}
          </ul>
        </div>
      )}

      <p className="mt-6 text-xs text-muted-foreground">
        Updated each time the commissioner syncs ESPN.{' '}
        <Link href={`/leagues/${leagueId}/integrations/espn`} className="text-primary hover:text-primary-hover">
          ESPN settings
        </Link>
      </p>
    </div>
  )
}

function formatPoints(value: number | null): string {
  return value === null ? '–' : value.toFixed(1)
}

function GameRow({ game }: { game: ESPNWeekGame }) {
  if (game.awayTeamName === null) {
    return (
      <li className="rounded-lg border border-border px-4 py-3 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{game.homeTeamName}</span> has a bye
      </li>
    )
  }
  const side = (name: string, score: number | null, won: boolean) => (
    <div className="flex items-center justify-between gap-3">
      <span className={won ? 'font-semibold text-foreground' : 'text-foreground'}>{name}</span>
      <span className={`tabular-nums ${won ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
        {formatPoints(score)}
      </span>
    </div>
  )
  return (
    <li className="space-y-1 rounded-lg border border-border px-4 py-3 text-sm">
      {side(game.awayTeamName, game.awayScore, game.winner === 'AWAY')}
      {side(game.homeTeamName, game.homeScore, game.winner === 'HOME')}
    </li>
  )
}
