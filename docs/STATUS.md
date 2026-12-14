# Status

As of 2026-12-14. Last app commit on `main`: 2026-11-15.

## Built
- Phase 0 (discovery) and Phase 1 (commissioner MVP) are done.
- Sign-up, sign-in, leagues, multi-league switcher, invite links, members and roles, placeholder members.
- Rules with versions, governance (polls, votes, decisions, disputes), announcements, activity feed, league search.
- Finances: obligations, payments, prizes, payment instructions, and a commissioner button that emails due reminders.
- History: seasons, records, awards, recaps, season rollover.
- Member profile: obligations, awards, votes, activity.
- Phase 2 (integrations) in part: Sleeper and ESPN import, team matching, provider roles shown in the UI.
- Live at the-commissioner-blond.vercel.app. Vercel deploys `main`.

## Checks
- `npm test`: 3 scripts pass (24, 78 and 37 assertion lines). The invitation script fails when one error mapping is changed (checked 2026-12-14).
- `npm run typecheck` and `npm run build` pass (build lists 39 pages).
- `npm run lint`: not set up.
- CI runs typecheck and build on PRs and `main`. Last run on `main` passed (2026-11-15).

## Constraints
- Public repo. `main` has no branch protection or ruleset yet.
- The runtime database client uses the service-role key and bypasses row-level security, so permission checks live in app code.
- Matt applies migrations by hand. 17 SQL files in `drizzle/`; `0003` and `0008` are used twice; `0012` to `0014` are outside the Drizzle journal.
- `src/lib/auth/authorize.ts` is a stub that denies everything. Each action checks the commissioner itself.
- The Sleeper and ESPN adapter checks need live network access; cloud sessions cannot run them.
- Resend email needs `RESEND_API_KEY` in Vercel. Without `RESEND_FROM_EMAIL` it falls back to Resend's sandbox sender, which cannot reach arbitrary recipients.
- Sleeper's API is used under non-commercial terms; revisit before monetising (decision 005).

## Next up
- Finish Phase 2: automation and integrations (`docs/spec.md`).
- Set up `lint`.

## Open questions
- Which migrations in `drizzle/` have been applied to the live database? No record in the repo.
- Are `RESEND_API_KEY` and `RESEND_FROM_EMAIL` set in Vercel, so the reminder button sends?
- Do commits authored by cloud sessions deploy on this Vercel project? To check on the onboarding PR.
