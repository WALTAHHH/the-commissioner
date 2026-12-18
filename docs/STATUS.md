# Status

As of 2026-12-18.

## Built
- Phase 0 (discovery) and Phase 1 (commissioner MVP) are built.
- Sign-up, sign-in, leagues, multi-league switcher, invite links, members and roles, placeholder members.
- Helper roles (decision 013): the commissioner sets a member to co-commissioner, treasurer, member or guest on the Members page. A treasurer handles dues, payments, prizes and reminders; a co-commissioner does that plus rules, votes, disputes, history, announcements and key dates. Members, roles, settings, payment instructions, rollover, integrations and hall of fame sharing stay with the commissioner. A rejoining member comes back as a plain member (`drizzle/0023`).
- Rules with versions, governance (polls, votes, decisions, disputes), announcements, activity feed, league search.
- Email members (decision 014): the commissioner or a co-commissioner presses "Email members" on an announcement or an open poll. Each active member gets their own email (never the sender), once per item. Members switch these emails off for themselves on the Announcements page (`drizzle/0024`). No Resend idempotency key yet, and placeholder members cannot reach the opt-out.
- Rulebook page (`/leagues/[id]/rulebook`): numbered contents, a link anchor on every rule, Copy link, and print styles for a clean handout or PDF. Members only.
- Rule change votes: the commissioner starts a binding Yes/No poll from a rule with new wording. Closing it with Yes passing updates the rule, adds a version and records the decision in one database call (`drizzle/0020`, decision 012).
- Finances: obligations, payments, prizes, payment instructions, a commissioner button that emails due reminders (rate-limited), and a commissioner-only Dues page with one row per member: paid up, owes, overdue or disputed, filterable by category.
- Key dates (`/leagues/[id]/calendar`, nav "Key dates"): the commissioner adds the draft, trade deadline, playoffs, dues deadline, meetings or other dates; every member sees them, and the home page shows the next three under "Coming up". Uses `drizzle/0021`.
- History: seasons, records, awards, recaps, season rollover.
- Public hall of fame: the commissioner turns on a link on the History page; `/hall-of-fame/<token>` shows champions, runners-up, title counts and awards by team name to anyone with the link, with no sign-in. No member names, emails, notes, recaps or money (`src/lib/hall-of-fame.ts`). Turning it off kills the link (`drizzle/0022`). The only page in the app that needs no sign-in besides sign-in, sign-up and invites.
- New-season checklist on the league home page, commissioner only: record last season's champion, fill the roster, share the rulebook, set dues, payment instructions and prizes, post a kickoff announcement. Items tick themselves from league data; nothing is stored (`src/lib/season-checklist.ts`).
- Member profile: obligations, awards, votes, activity.
- Phase 2 (integrations) in part: Sleeper and ESPN import, team matching, provider roles shown in the UI.
- League dashboard shows ESPN standings and the current week's games, read from the last successful ESPN sync (no live ESPN call on page view). The sync picks the week from ESPN's current matchup period, so two-week playoff rounds show their games.
- A daily Vercel cron (12:00 UTC, `vercel.json`) syncs every active Sleeper and ESPN connection, least recently synced first, within a 45-second budget. It needs `CRON_SECRET` in Vercel and refuses every call without it.
- History page: the commissioner can import finished ESPN seasons as season records (champion, runner-up and final standings in the notes). Seasons that already have a record are skipped. Seasons before 2018 use ESPN's `leagueHistory` endpoint, not yet checked against a live league.
- Live at the-commissioner-blond.vercel.app. Vercel deploys `main`; cloud squash merges deploy to production.
- Live database: Matt applied `drizzle/0019` to `0024` on 2026-12-18, and `0015` to `0018` on 2026-12-14 and 2026-12-18.

## Checks
- `npm test`: 24 plain `tsx` scripts, 256 checks, all pass (2026-12-18). The dues summary script has 13 checks, the ESPN standings script 8, the rule votes script 21, the season checklist script 11, the key dates scripts 13 and 9. The hall of fame scripts have 9 and 7, the role changes script 12, the member email scripts 8 and 11. Key dates use the US Pacific date for "today" (leagues have no time zone yet).
- `src/lib/invitation-redeem.test.ts` and `src/lib/reminder-send.test.ts` run the real redeem and reminder actions against an in-memory fake of the database client (`src/lib/testing/fake-supabase.ts`). The redeem script covers placeholder-linked invites on both paths; the reminder script covers the limits under concurrent calls.
- `npm run typecheck` and `npm run build` pass (build lists 45 routes).
- `npm run lint`: not set up.
- CI runs typecheck and build on PRs and `main`. Last run on `main` passed (2026-12-18, the member email merge).

## Constraints
- Public repo. `main` has ruleset `protect-main`: PR required, `Typecheck + build` check, squash only.
- The runtime database client uses the service-role key and bypasses row-level security, so permission checks live in app code.
- Matt applies migrations by hand. 27 SQL files in `drizzle/`; `0003` and `0008` are used twice; 14 files are outside the Drizzle journal (`0003_create_league_accept_invitation_functions`, `0008_history`, `0012` to `0024`).
- Reminder limits are checked and recorded by `reserve_dues_reminder` (`drizzle/0019`, decision 010). The older fallback check (`legacyReminderGate` in `app/actions/finances.ts`) is still in the code and can be removed now that 0019 is live.
- The next free migration number is `0025`.
- Rules have an `is_published` flag, but nothing sets it, so every rule shows as Draft to the commissioner and the rulebook lists all rules.
- Rule bodies render CommonMark only: Markdown tables show as plain text (no GFM plugin).
- Permissions are a fixed table in `src/lib/auth/authorize.ts` (decisions 008 and 013): the commissioner may do everything, a co-commissioner and a treasurer get their action lists, active members may read, vote and raise disputes, guests may only read. The spec's other roles (rules admin, historian) act as members.
- The Sleeper and ESPN adapter checks need live network access; cloud sessions cannot run them.
- Resend email needs `RESEND_API_KEY` in Vercel. Without `RESEND_FROM_EMAIL` it falls back to Resend's sandbox sender, which cannot reach arbitrary recipients.
- Sleeper's API is used under non-commercial terms; revisit before monetising (decision 005).

## Next up
- Matt's steps: confirm `CRON_SECRET` is set in Vercel (the daily sync refuses every call without it); run the first ESPN import on a real league; redeem one invite linked to a placeholder member on the live site.
- Remove the old reminder fallback now that `drizzle/0019` is live.
- Finish Phase 2: automation and integrations (`docs/spec.md`).
- Remaining spec roles (rules admin, historian) and per-member overrides (`docs/permission-model-spec.md`).
- Set up `lint`.

## Parked
- Ask the rulebook (AI answers from the league's rules): skipped for now by Matt, 2026-12-18.
- Public share link for the rulebook: members only for now (Matt, 2026-12-18).

## Open questions
- Which of `drizzle/0001` to `0014` are live? Matt's record starts at `0015`.
- Are `RESEND_API_KEY` and `RESEND_FROM_EMAIL` set in Vercel, so reminder and member emails reach real addresses?
- Does the pre-2018 ESPN history path (`leagueHistory`) work on a live league?
