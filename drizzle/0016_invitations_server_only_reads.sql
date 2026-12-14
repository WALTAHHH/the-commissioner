-- =============================================================================
-- 0016: invitations are read only by the server.
--
-- Every invitation read in the app goes through the service-role client
-- (app/actions/invitations.ts, src/lib/invitation-lookup.ts,
-- src/lib/placeholder.ts), which bypasses row-level security. No browser or
-- session client reads this table, so anon and authenticated need no SELECT.
-- This drops the redeemable-rows select policy and the SELECT grant.
--
-- Applied by Matt in the Supabase SQL Editor on 2026-12-14. Safe to run twice.
-- No deploy order: the app is unaffected because the service role keeps access.
-- src/db/rls/invitations.sql is updated to match, so re-running it does not
-- bring the policy back.
-- =============================================================================

DROP POLICY IF EXISTS "invitations_select_redeemable" ON public.invitations;
REVOKE SELECT ON public.invitations FROM anon, authenticated;
