# 009: ESPN cookies are encrypted by the app

## Context
`integration_connections.espn_s2` and `swid` hold a commissioner's ESPN session cookies. The table refuses the public key, but the values sat in plain text for anyone with database access or a backup.

## Decision
The server encrypts both values with AES-256-GCM before writing them (`src/lib/integrations/espn/cookie-crypto.ts`), keyed by `ESPN_COOKIE_KEY` in Vercel. The column name is bound as authenticated data. Values keep their text columns, with an `enc:v1:` prefix, so no migration is needed. Rows written earlier still read, and are rewritten encrypted the next time they are synced or viewed with a key set.

## Alternatives
- pgcrypto in SQL: the key would travel in every query and show in Postgres logs.
- Supabase Vault: ties reads to SQL functions and `db.rpc()`; more moving parts for two columns.

## Consequences
- Losing or changing the key makes stored cookies unreadable. The app treats them as missing, and the commissioner re-enters them on the integrations page.
- Without the key, the app keeps working and stores plain values (with a logged warning), so the deploy order does not matter.
- `swid` is also used as the commissioner's ESPN user id; every reader decrypts it first.
