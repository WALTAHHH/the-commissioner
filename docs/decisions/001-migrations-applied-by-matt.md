# 001: SQL migration protocol: Matt applies manually via Supabase SQL Editor

Date: 2026-11. Recorded by Hermanito before the Web Factory handover; moved here from the root `decisions.md` on 2026-12-14.

## Context
Needed a process for running DB migrations.

## Decision
Wolo generates migration SQL via `drizzle-kit`. SQL is extracted and pasted in chat for Matt to run manually in Supabase SQL Editor.

## Alternatives
Auto-run migrations from CI, Wolo runs migrations in kanban worker.

## Rationale
Kanban workers don't have credentials to run DDL against production. CI auto-migrations on a free-tier project with no staging environment are risky. Manual apply keeps Matt in the loop on schema changes before they hit production.

## Consequences
Matt is on the critical path for any schema-changing card. Downstream cards should be blocked until Matt confirms migration applied.
