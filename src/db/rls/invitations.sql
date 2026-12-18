-- =============================================================================
-- RLS policies for invitations (Phase 1 / T3)
-- Apply in the Supabase SQL editor AFTER the drizzle-generated migration
-- (0002_tired_ezekiel_stane.sql, invitations). Idempotent: safe to re-run.
--
-- Model:
--   * SELECT  — server only. No policy and no grant for anon/authenticated.
--               The invite page and accept flow read invitations through the
--               service-role client (src/lib/invitation-lookup.ts,
--               app/actions/invitations.ts), which bypasses RLS. Changed by
--               drizzle/0016_invitations_server_only_reads.sql; this file
--               matches it, so re-running it does not restore public reads.
--   * INSERT  — only the league's commissioner.
--   * UPDATE  — only the league's commissioner (the app only ever sets
--               revoked_at; use_count is bumped by accept_invitation, which
--               the server action calls, or by the server action itself if
--               that function is missing).
--   * DELETE  — only the league's commissioner (no UI does this yet).
--   Without SELECT, an UPDATE or DELETE whose WHERE reads a column (any
--   PostgREST filter) is refused, so in practice updates and deletes go through
--   the server. INSERT, and an UPDATE/DELETE with no filter, need no SELECT and
--   are limited only by the commissioner policies below.
--
-- Note: the app's server code uses the service-role key (src/lib/db.ts), which
-- BYPASSES RLS. These policies protect the Supabase client
-- (anon/authenticated) and any direct PostgREST access.
-- =============================================================================

ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

-- Explicit privileges so behaviour does not depend on the project's default
-- privilege era. No SELECT for anon/authenticated (reads are server only);
-- RLS below lets only the league's commissioner write.
-- anon keeps nothing; authenticated keeps only the three writes (drizzle/0018).
REVOKE ALL ON public.invitations FROM anon;
REVOKE SELECT, TRUNCATE, REFERENCES, TRIGGER ON public.invitations FROM authenticated;
REVOKE MAINTAIN ON public.invitations FROM authenticated; -- Postgres 17+
GRANT INSERT, UPDATE, DELETE ON public.invitations TO authenticated;

-- ---------- read: server only ----------
DROP POLICY IF EXISTS "invitations_select_redeemable" ON public.invitations;

-- ---------- write: commissioner only ----------
DROP POLICY IF EXISTS "invitations_insert_commissioner" ON public.invitations;
CREATE POLICY "invitations_insert_commissioner"
  ON public.invitations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.leagues l
      WHERE l.id = invitations.league_id
        AND l.commissioner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "invitations_update_commissioner" ON public.invitations;
CREATE POLICY "invitations_update_commissioner"
  ON public.invitations
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leagues l
      WHERE l.id = invitations.league_id
        AND l.commissioner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.leagues l
      WHERE l.id = invitations.league_id
        AND l.commissioner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "invitations_delete_commissioner" ON public.invitations;
CREATE POLICY "invitations_delete_commissioner"
  ON public.invitations
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.leagues l
      WHERE l.id = invitations.league_id
        AND l.commissioner_id = auth.uid()
    )
  );

-- NOTE: deliberately no changes to public.leagues policies here. Member-scoped
-- league reads are owned by the permission-model card (see rls/leagues.sql);
-- the invite page resolves the league name through the service-role client,
-- which is not subject to RLS.
