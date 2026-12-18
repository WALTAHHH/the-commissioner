-- =============================================================================
-- 0019: reserve_dues_reminder, one atomic step for the dues-reminder limits.
--
-- sendDueReminders (app/actions/finances.ts) used to read the recent
-- `dues_reminder_sent` events, send, then write the event. Two calls at the
-- same moment could both pass the read. This function takes a per-league
-- transaction lock, checks both limits and writes the event in one
-- transaction, so concurrent calls queue and the second one sees the first.
--
-- Returns one row: status 'reserved' (event_id set), 'cooldown' or
-- 'league_cap'. The app sends only after 'reserved', and deletes the event
-- by event_id if the send then fails, so a failed send does not use a slot.
--
-- SECURITY DEFINER and it takes the actor id as an argument, so only the
-- server may call it: EXECUTE for service_role only (as 0015).
--
-- Deploy order: none. Until this runs, the app logs that the function is
-- missing and uses the old read-then-write check.
-- Safe to run twice.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.reserve_dues_reminder(
    p_league_id uuid,
    p_obligation_id uuid,
    p_actor_id uuid,
    p_window_hours integer,
    p_league_cap integer
) RETURNS TABLE (
    status text,
    event_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_since timestamptz := now() - make_interval(hours => p_window_hours);
    v_count integer;
BEGIN
    -- One reservation at a time per league; released at commit.
    PERFORM pg_advisory_xact_lock(
        hashtextextended('dues_reminder:' || p_league_id::text, 0)
    );

    IF EXISTS (
        SELECT 1 FROM activity_events e
        WHERE e.league_id = p_league_id
          AND e.event_type = 'dues_reminder_sent'
          AND e.created_at >= v_since
          AND e.metadata ->> 'obligationId' = p_obligation_id::text
    ) THEN
        status := 'cooldown';
        RETURN NEXT;
        RETURN;
    END IF;

    SELECT count(*) INTO v_count FROM activity_events e
    WHERE e.league_id = p_league_id
      AND e.event_type = 'dues_reminder_sent'
      AND e.created_at >= v_since;

    IF v_count >= p_league_cap THEN
        status := 'league_cap';
        RETURN NEXT;
        RETURN;
    END IF;

    INSERT INTO activity_events (league_id, actor_id, event_type, description, metadata)
    VALUES (
        p_league_id,
        p_actor_id,
        'dues_reminder_sent',
        'Sent a dues reminder',
        jsonb_build_object('obligationId', p_obligation_id::text)
    )
    RETURNING activity_events.id INTO event_id;

    status := 'reserved';
    RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_dues_reminder(uuid, uuid, uuid, integer, integer)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_dues_reminder(uuid, uuid, uuid, integer, integer)
    TO service_role;

-- Check: proacl should list only postgres and service_role.
-- select proname, proacl from pg_proc
--  where pronamespace = 'public'::regnamespace and proname = 'reserve_dues_reminder';
