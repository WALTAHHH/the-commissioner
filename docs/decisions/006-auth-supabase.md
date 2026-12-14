# 006: Auth: Supabase Auth (`@supabase/ssr`)

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Needed auth for commissioner and league member access control.

## Decision
Supabase Auth with `@supabase/ssr`.

## Alternatives
Clerk, NextAuth.

## Rationale
Already committed to Supabase for DB; using the same platform for auth minimizes surface area and keeps RLS policies tied directly to `auth.users`. Free tier covers current scale.

## Consequences
RLS policies are tied to `auth.uid()`. All server components and API routes must use the SSR client to properly propagate session cookies.
