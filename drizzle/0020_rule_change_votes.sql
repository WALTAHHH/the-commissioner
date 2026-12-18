-- =============================================================================
-- 0020: rule change votes.
--
-- A commissioner can start a binding poll from a rule, proposing a new title
-- and body. `rule_change_proposals` links the poll to the rule and keeps both
-- the text at the time of the proposal and the proposed text. When the poll
-- is closed and "Yes" meets the poll's threshold, the app calls
-- `apply_rule_change`, which in one transaction updates the rule, appends a
-- rule version, records the decision and marks the proposal applied.
--
-- Two functions, both SECURITY DEFINER taking the actor id as an argument,
-- so EXECUTE is for service_role only (as 0015 and 0019):
--  * create_rule_change_poll: poll + Yes/No options + proposal, atomically.
--    Refuses ('vote_open') while the rule has any pending proposal, under a
--    per-rule lock.
--  * apply_rule_change: applies a pending proposal once. Returns 'applied'
--    with the decision id, 'not_pending' when it was already resolved, or
--    'rule_deleted' when the rule was deleted while the vote ran.
--
-- The table is server only: RLS on, no policies, no grants to anon or
-- authenticated. The app reads it with the service-role client.
--
-- Deploy order: none. Until this runs, the "Start a vote" form says rule
-- votes need a database update, and every other page works as before.
-- Safe to run twice.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.rule_change_proposals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    league_id uuid NOT NULL REFERENCES public.leagues(id),
    rule_id uuid NOT NULL REFERENCES public.rules(id),
    poll_id uuid NOT NULL UNIQUE REFERENCES public.polls(id),
    yes_option_id uuid NOT NULL REFERENCES public.poll_options(id),
    previous_title text NOT NULL,
    previous_body text NOT NULL,
    proposed_title text NOT NULL,
    proposed_body text NOT NULL,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'applied', 'rejected')),
    decision_id uuid REFERENCES public.decisions(id),
    created_by uuid NOT NULL REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS rule_change_proposals_league_id_idx
    ON public.rule_change_proposals (league_id);
CREATE INDEX IF NOT EXISTS rule_change_proposals_rule_id_idx
    ON public.rule_change_proposals (rule_id);

ALTER TABLE public.rule_change_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rule_change_proposals FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.rule_change_proposals TO service_role;

-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_rule_change_poll(
    p_league_id uuid,
    p_rule_id uuid,
    p_actor_id uuid,
    p_poll_title text,
    p_poll_description text,
    p_threshold text,
    p_custom_threshold integer,
    p_window_hours integer,
    p_proposed_title text,
    p_proposed_body text
) RETURNS TABLE (
    status text,
    poll_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rule record;
    v_poll_id uuid;
    v_yes_id uuid;
BEGIN
    -- One proposal at a time per rule; released at commit.
    PERFORM pg_advisory_xact_lock(
        hashtextextended('rule_change:' || p_rule_id::text, 0)
    );

    SELECT r.id, r.title, r.body
      INTO v_rule
      FROM rules r
     WHERE r.id = p_rule_id
       AND r.league_id = p_league_id
       AND r.deleted_at IS NULL;

    IF NOT FOUND THEN
        status := 'rule_not_found';
        RETURN NEXT;
        RETURN;
    END IF;

    -- Any pending proposal blocks a new one: an open vote, or a closed vote
    -- whose passed change still waits to be applied (applying it later would
    -- overwrite a newer change).
    IF EXISTS (
        SELECT 1
          FROM rule_change_proposals p
         WHERE p.rule_id = p_rule_id
           AND p.status = 'pending'
    ) THEN
        status := 'vote_open';
        RETURN NEXT;
        RETURN;
    END IF;

    INSERT INTO polls (
        league_id, created_by, title, description, type, status,
        threshold, custom_threshold, voting_window_hours, closes_at
    ) VALUES (
        p_league_id, p_actor_id, p_poll_title, p_poll_description, 'binding', 'open',
        p_threshold, p_custom_threshold, p_window_hours,
        now() + make_interval(hours => p_window_hours)
    )
    RETURNING polls.id INTO v_poll_id;

    INSERT INTO poll_options (poll_id, text, display_order)
    VALUES (v_poll_id, 'Yes, change the rule', 0)
    RETURNING poll_options.id INTO v_yes_id;

    INSERT INTO poll_options (poll_id, text, display_order)
    VALUES (v_poll_id, 'No, keep it as it is', 1);

    INSERT INTO rule_change_proposals (
        league_id, rule_id, poll_id, yes_option_id,
        previous_title, previous_body, proposed_title, proposed_body, created_by
    ) VALUES (
        p_league_id, p_rule_id, v_poll_id, v_yes_id,
        v_rule.title, v_rule.body, p_proposed_title, p_proposed_body, p_actor_id
    );

    status := 'created';
    poll_id := v_poll_id;
    RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.apply_rule_change(
    p_poll_id uuid,
    p_actor_id uuid,
    p_decision_title text,
    p_decision_description text
) RETURNS TABLE (
    status text,
    decision_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_proposal record;
    v_decision_id uuid;
BEGIN
    SELECT p.id, p.league_id, p.rule_id, p.proposed_title, p.proposed_body
      INTO v_proposal
      FROM rule_change_proposals p
     WHERE p.poll_id = p_poll_id
       AND p.status = 'pending'
     FOR UPDATE;

    IF NOT FOUND THEN
        status := 'not_pending';
        RETURN NEXT;
        RETURN;
    END IF;

    UPDATE rules r
       SET title = v_proposal.proposed_title,
           body = v_proposal.proposed_body,
           updated_at = now()
     WHERE r.id = v_proposal.rule_id
       AND r.deleted_at IS NULL;

    IF NOT FOUND THEN
        UPDATE rule_change_proposals
           SET status = 'rejected', resolved_at = now()
         WHERE id = v_proposal.id;
        status := 'rule_deleted';
        RETURN NEXT;
        RETURN;
    END IF;

    INSERT INTO rule_versions (rule_id, body, changed_by)
    VALUES (v_proposal.rule_id, v_proposal.proposed_body, p_actor_id);

    INSERT INTO decisions (league_id, poll_id, title, description, outcome, recorded_by)
    VALUES (
        v_proposal.league_id, p_poll_id, p_decision_title, p_decision_description,
        'passed', p_actor_id
    )
    RETURNING decisions.id INTO v_decision_id;

    UPDATE rule_change_proposals
       SET status = 'applied', decision_id = v_decision_id, resolved_at = now()
     WHERE id = v_proposal.id;

    status := 'applied';
    decision_id := v_decision_id;
    RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_rule_change_poll(uuid, uuid, uuid, text, text, text, integer, integer, text, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_rule_change_poll(uuid, uuid, uuid, text, text, text, integer, integer, text, text)
    TO service_role;
REVOKE EXECUTE ON FUNCTION public.apply_rule_change(uuid, uuid, text, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_rule_change(uuid, uuid, text, text)
    TO service_role;

-- Check: proacl should list only postgres and service_role for both
-- functions, and relacl on the table should not mention anon or authenticated.
-- select proname, proacl from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('create_rule_change_poll', 'apply_rule_change');
-- select relacl, relrowsecurity from pg_class
--  where oid = 'public.rule_change_proposals'::regclass;
