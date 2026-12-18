# 010: Integrations sync daily through Vercel Cron

## Context
Standings and the week's games on the league dashboard come from the last sync. Until now a sync ran only when the commissioner pressed "Sync now", so the data went stale between visits.

## Decision
A Vercel cron calls `/api/cron/sync-integrations` once a day at 12:00 UTC (`vercel.json`). It runs the existing Sleeper and ESPN syncs for every active connection, least recently synced first, up to 50 per run with a 240-second budget. The route accepts only Vercel Cron's bearer token, compared against `CRON_SECRET`, and refuses every call when that variable is missing or shorter than 16 characters.

## Alternatives
- Sync on page view: puts ESPN latency and rate limits in front of every dashboard load.
- More often than daily: the Vercel Hobby plan allows daily crons only, and daily is enough for weekly fantasy scoring.

## Consequences
- `CRON_SECRET` must be set in Vercel before any automatic sync runs.
- An ESPN connection whose cookies expire is marked `auth_required` by the cron run, as it would be by a manual sync, and the commissioner sees the reconnect prompt.
- With more than 50 active connections, the rest wait for later runs (least recently synced go first).
