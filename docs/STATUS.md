# Status

As of 2026-12-14. Last app commit on `main`: 2026-11-15.

## Built
- Phase 0 (discovery) and Phase 1 (commissioner MVP) are built, but many actions are blocked: see Constraints.
- Sign-up, sign-in, leagues, multi-league switcher, invite links, members and roles, placeholder members.
- Rules with versions, governance (polls, votes, decisions, disputes), announcements, activity feed, league search. Rules, polls, votes, decisions and disputes are blocked: see Constraints.
- Finances: obligations, payments, prizes, payment instructions, and a commissioner button that emails due reminders. Obligations, payments and prizes are blocked: see Constraints.
- History: seasons, records, awards, recaps, season rollover. Parts are blocked: see Constraints.
- Member profile: obligations, awards, votes, activity.
- Phase 2 (integrations) in part: Sleeper and ESPN import, team matching, provider roles shown in the UI.
- Live at the-commissioner-blond.vercel.app. Vercel deploys `main`.

## Checks
- `npm test`: 3 scripts, 39 checks (6, 21, 12), all pass. The invitation script fails when one error mapping is changed (checked 2026-12-14).
- `npm run typecheck` and `npm run build` pass (build lists 39 pages).
- `npm run lint`: not set up.
- CI runs typecheck and build on PRs and `main`. Last run on `main` passed (2026-11-15).

## Constraints
- Public repo. `main` has no branch protection or ruleset yet.
- The runtime database client uses the service-role key and bypasses row-level security, so permission checks live in app code.
- Matt applies migrations by hand. 17 SQL files in `drizzle/`; `0003` and `0008` are used twice; 5 files are outside the Drizzle journal (`0003_create_league_accept_invitation_functions`, `0008_history`, `0012` to `0014`).
- `src/lib/auth/authorize.ts` is a stub that denies everything. 28 server actions call it and so always return "not authorized": all of `app/actions/rules.ts` (5), `governance.ts` (10: polls, votes, disputes, decisions), `finances.ts` (9: obligations, payments, ledger, prizes) and `history.ts` (4: season records, awards, recaps, history read). The other action files check the commissioner themselves.
- The Sleeper and ESPN adapter checks need live network access; cloud sessions cannot run them.
- Resend email needs `RESEND_API_KEY` in Vercel. Without `RESEND_FROM_EMAIL` it falls back to Resend's sandbox sender, which cannot reach arbitrary recipients.
- Sleeper's API is used under non-commercial terms; revisit before monetising (decision 005).

## Next up
- Finish Phase 2: automation and integrations (`docs/spec.md`).
- Replace the `authorize()` stub with real permission checks (`docs/permission-model-spec.md`), so rules, governance, finances and history work.
- Set up `lint`.

## Open questions
- Which migrations in `drizzle/` have been applied to the live database? No record in the repo.
- Are `RESEND_API_KEY` and `RESEND_FROM_EMAIL` set in Vercel, so the reminder button sends?
- A cloud commit built a Vercel preview (PR #49). Does the squash merge deploy to production? To check after the merge.
