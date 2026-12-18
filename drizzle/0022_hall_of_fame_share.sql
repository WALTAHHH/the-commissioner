-- =============================================================================
-- 0022: shareable public hall of fame.
--
-- `leagues.hall_of_fame_token` is NULL while sharing is off. When the
-- commissioner turns sharing on, the app stores a fresh random token and the
-- page /hall-of-fame/<token> shows champions, runners-up and awards by team
-- name to anyone with the link. Turning sharing off sets it back to NULL, so
-- old links stop working; turning it on again makes a new link.
--
-- No grants change: `leagues` is already read and written by the service-role
-- client only for this column.
--
-- Deploy order: none. Until this runs, the share card on the History page
-- says it needs a database update.
-- Safe to run twice.
-- =============================================================================

ALTER TABLE public.leagues
    ADD COLUMN IF NOT EXISTS hall_of_fame_token text;

CREATE UNIQUE INDEX IF NOT EXISTS leagues_hall_of_fame_token_idx
    ON public.leagues (hall_of_fame_token)
    WHERE hall_of_fame_token IS NOT NULL;
