-- =============================================================================
-- 0022: shareable public hall of fame.
--
-- `leagues.hall_of_fame_token` is NULL while sharing is off. When the
-- commissioner turns sharing on, the app stores a fresh random token and the
-- page /hall-of-fame/<token> shows champions, runners-up and awards by team
-- name to anyone with the link. Turning sharing off sets it back to NULL, so
-- old links stop working; turning it on again makes a new link.
--
-- The token must not be readable through the public anon key. `leagues` has
-- row-level security (src/db/rls/leagues.sql: anon has no policy, a signed-in
-- user sees only leagues they commission). The block below refuses to run if
-- row-level security is off, so the column is never added to an open table.
--
-- Deploy order: none. Until this runs, the share card on the History page
-- says it needs a database update.
-- Safe to run twice.
-- =============================================================================

DO $$
BEGIN
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.leagues'::regclass) THEN
        RAISE EXCEPTION 'public.leagues has row-level security off; apply src/db/rls/leagues.sql first';
    END IF;
END
$$;

ALTER TABLE public.leagues
    ADD COLUMN IF NOT EXISTS hall_of_fame_token text;

CREATE UNIQUE INDEX IF NOT EXISTS leagues_hall_of_fame_token_idx
    ON public.leagues (hall_of_fame_token)
    WHERE hall_of_fame_token IS NOT NULL;
