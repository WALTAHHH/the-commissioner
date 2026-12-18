-- =============================================================================
-- 0021: league key dates (calendar).
--
-- One row per date the league cares about: the draft, the trade deadline,
-- playoffs, a dues deadline or anything else. Members read them on the
-- league calendar and the home page; only the commissioner adds or removes
-- them (checked in app/actions/events.ts). Deletes are soft (`deleted_at`).
--
-- The table is server only: RLS on, no policies, no grants to anon or
-- authenticated. The app reads and writes it with the service-role client.
--
-- Deploy order: none. Until this runs, the calendar page says key dates need
-- a database update and the home page leaves the "Coming up" card out.
-- Safe to run twice.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.league_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    league_id uuid NOT NULL REFERENCES public.leagues(id),
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    kind text NOT NULL DEFAULT 'other'
        CHECK (kind IN ('draft', 'trade_deadline', 'playoffs', 'dues', 'meeting', 'other')),
    event_date date NOT NULL,
    notes text CHECK (notes IS NULL OR char_length(notes) <= 500),
    created_by uuid NOT NULL REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS league_events_league_date_idx
    ON public.league_events (league_id, event_date);

ALTER TABLE public.league_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.league_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.league_events TO service_role;
