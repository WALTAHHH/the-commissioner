-- =============================================================================
-- 0015: create_league and accept_invitation run only for the server.
--
-- Both are SECURITY DEFINER and take the acting user's id as an argument, so
-- only trusted server code may call them. The app calls them only from server
-- actions with the service-role key (app/actions/leagues.ts,
-- app/actions/invitations.ts). Supabase grants EXECUTE on new public functions
-- to PUBLIC, anon and authenticated by default; this removes those grants.
--
-- Applied by Matt in the Supabase SQL Editor on 2026-12-14. Safe to run twice. No deploy order: the
-- app is unaffected because the service role keeps EXECUTE.
-- Signatures are the live ones (checked 2026-12-14 with
-- pg_get_function_identity_arguments).
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.create_league(text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_invitation(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_league(text, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text, uuid) TO service_role;

-- Check: proacl should list only postgres and service_role for both.
-- select proname, proacl from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('create_league', 'accept_invitation');
