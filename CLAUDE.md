# The Commissioner

A commissioner-first admin app for private fantasy football leagues: setup, membership, rules, governance, dues, announcements, history, and Sleeper/ESPN imports. The Web Factory rules (`web-factory/CLAUDE.md` and `framework/agreements.md`) apply here. This file adds what is specific to this repo.

@AGENTS.md

## Read first
`docs/STATUS.md`, then `docs/owner-decisions.md`. Strategy is in `docs/context.md`. Product spec and design: `docs/spec.md`, `docs/architecture.md`, `docs/permission-model-spec.md`, `docs/design-system.md`.

## Stack
- Next.js 16 App Router, React 19, TypeScript. Next 16 differs from older versions: read `node_modules/next/dist/docs/` before writing Next code (see `AGENTS.md`).
- Tailwind v4 and shadcn/ui. The Turbopack CSS loader in `next.config.ts` is required, or the build ships unstyled (decision 004).
- Supabase Auth through `@supabase/ssr`. Supabase Postgres.
- Runtime database access is the Supabase JS client with the service-role key (`src/lib/db.ts`), which bypasses row-level security. Every permission check is in application code: `app/actions/*` for writes, `loadLeagueContext` in `src/lib/dashboard.ts` for page reads (decision 007). `src/lib/auth/authorize.ts` holds the Phase 1 permission table (decision 008).
- Drizzle is used only to generate migration SQL (`src/db/schema*`, `drizzle/`). Never import it at runtime.
- Email through Resend (`src/lib/email.ts`). Hosted on Vercel.

## The four commands
| Name | Command | Covers |
|---|---|---|
| test | `npm test` | Four plain `tsx` scripts with `node:assert`: permissions, invitation failures, search, announcements widget. No test runner. |
| lint | not set up | No ESLint config or dependency yet. |
| typecheck | `npm run typecheck` | `tsc --noEmit` over the whole repo |
| build | `npm run build` | `next build`. Runs without any environment variables (CI builds with none). |

`npm run verify:live` runs the Sleeper and ESPN adapter checks. They call the real APIs, so they fail in cloud sessions, whose network blocks those hosts.

CI (`.github/workflows/ci.yml`) runs typecheck and build on every PR and on `main`.

## Sensitive paths (Matt approves the PR)
- `drizzle/**`, `src/db/**`: schema, migrations, row-level security SQL
- `middleware.ts`, `src/utils/supabase/**`, `src/lib/auth.ts`, `src/lib/auth-server.ts`, `src/lib/auth-return.ts`, `src/lib/auth/**`: sessions and sign-in
- `app/login/**`, `app/signup/**`, `app/invite/**`, `app/actions/invitations.ts`, `app/actions/members.ts`, `src/lib/invitations.ts`, `src/lib/invitation-lookup.ts`: who gets in, and roles
- `src/lib/db.ts`: the service-role client
- `src/lib/dashboard.ts`: `loadLeagueContext`, the membership and commissioner gate for league pages
- `src/lib/email.ts`, `src/lib/email-templates.ts`, and any code that calls `sendEmail`: sends email
- `src/lib/integrations/**`, `app/actions/integrations.ts`, `app/actions/leagues.ts`, `app/leagues/new/**`, `app/leagues/[id]/integrations/**`: handle ESPN cookies
- `vercel.json`, `next.config.ts`, `.github/**`
- Any change to a permission or membership check (who may do what) anywhere in `app/**` or `src/lib/**`, including server actions written inside pages, even in a file not listed above

## Deploy
- Vercel project `the-commissioner`, live at the-commissioner-blond.vercel.app. Merging to `main` deploys to production.
- Environment variables live in Vercel. `README.md` lists them. Cloud sessions have none.

## Rules for this repo
- Matt applies schema changes himself in the Supabase SQL Editor (decision 001). Give him the SQL, and commit it as the next numbered file in `drizzle/`. Check the number against current `main`: `0003` and `0008` are already used twice, and seven files are not in `drizzle/meta/_journal.json`.
- Database column names in `.select()` are the raw snake_case names.
- No transactions over PostgREST. Multi-row atomic work needs a Postgres function called with `db.rpc()`.
- Anything named `NEXT_PUBLIC_*` ships to the browser.
- This repo is public. Security details stay out of `docs/STATUS.md`, PR text and commit messages until the fix is merged. They are tracked privately in `web-factory/docs/projects.md`.
- No core feature may require a fantasy platform integration or AI (`docs/spec.md`).
