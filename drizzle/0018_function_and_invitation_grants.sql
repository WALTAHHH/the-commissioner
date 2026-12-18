-- =============================================================================
-- 0018: narrower function and invitation-table grants.
--
-- * is_league_member / is_league_commissioner: callable by authenticated only
--   (the four league_members policies that call them are all TO authenticated).
-- * handle_new_user (trigger on auth.users) and rls_auto_enable (event
--   trigger): no EXECUTE for PUBLIC, anon or authenticated. Triggers do not
--   need it to fire.
-- * invitations: anon keeps nothing; authenticated keeps INSERT, UPDATE,
--   DELETE (the commissioner write policies). Reads stay server only (0016).
--
-- Applied by Matt in the Supabase SQL Editor on 2026-12-18, through a guarded
-- version of these statements. Post-check confirmed the expected ACLs.
-- Safe to run twice. No deploy order: the service role keeps its access.
-- MAINTAIN exists from Postgres 17 (the live database has it).
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.is_league_member(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_league_commissioner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_league_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_league_commissioner(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.invitations FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.invitations FROM anon;

-- Check: proacl and relacl as expected.
-- select proname, proacl from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('is_league_member', 'is_league_commissioner',
--                    'handle_new_user', 'rls_auto_enable');
-- select relacl from pg_class where oid = 'public.invitations'::regclass;
