-- =============================================================================
-- 0024: email members about announcements and new polls.
--
--  * league_members.email_updates: a member's own switch for these emails,
--    on by default. Dues reminders are separate and not affected.
--  * announcements.emailed_at / polls.emailed_at: set once when the
--    commissioner or a co-commissioner emails it to members. The app sets it
--    with "WHERE emailed_at IS NULL", so two clicks never send twice.
--
-- No grants change: the app reads and writes these with the service-role
-- client. Deploy order: none. Until this runs, the "Email members" buttons
-- and the member switch say they need a database update.
-- Safe to run twice.
-- =============================================================================

ALTER TABLE public.league_members
    ADD COLUMN IF NOT EXISTS email_updates boolean NOT NULL DEFAULT true;

ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

ALTER TABLE public.polls
    ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
