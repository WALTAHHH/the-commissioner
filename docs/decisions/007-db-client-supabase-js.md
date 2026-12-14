# 007: DB runtime client: Supabase JS client over HTTPS, not Drizzle

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Needed a production DB client for Next.js App Router on Vercel.

## Decision
Use `@supabase/supabase-js` for all runtime queries. Drizzle used for migration SQL generation only (`drizzle-kit`), never at runtime.

## Alternatives
Drizzle runtime client (postgres-js), Prisma.

## Rationale
Supabase free tier DB host is IPv6-only. Vercel serverless is IPv4-only. Transaction pooler not provisioned on this project. Supabase JS client queries over HTTPS — no TCP, no IPv6, no pooler issues. Drizzle at runtime would require a direct TCP connection that simply doesn't work here.

## Consequences
All runtime DB access goes through PostgREST. Column names must be snake_case in `.select()`. `auth.users` not exposed via PostgREST — use `supabase.auth.admin.getUserById()`. No transactions — multi-row atomic ops need Postgres RPC via `supabase.rpc()`.
