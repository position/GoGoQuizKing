-- Local-first quiz completion sync.
-- The client-generated attempt UUID is the idempotency key. All rewards and
-- progress updates happen in the same transaction as the attempt insertion.

CREATE OR REPLACE FUNCTION public.sync_quiz_attempt(
    p_attempt_id UUID,
    p_user_id UUID,
    p_quiz_id UUID,
    p_score INTEGER,
    p_total_questions INTEGER,
    p_time_spent INTEGER,
    p_answers JSONB,
    p_consecutive_correct INTEGER DEFAULT 0,
    p_category VARCHAR(50) DEFAULT NULL,
    p_completed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
)
RETURNS TABLE(
    processed BOOLEAN,
    base_points INTEGER,
    bonus_points INTEGER,
    new_badges JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_inserted_count INTEGER := 0;
    v_base_points INTEGER := 0;
    v_bonus_points INTEGER := 0;
    v_new_badges JSONB := '[]'::JSONB;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
        RAISE EXCEPTION 'Cannot sync an attempt for another user';
    END IF;

    IF p_score < 0 OR p_total_questions <= 0 OR p_score > p_total_questions THEN
        RAISE EXCEPTION 'Invalid quiz score';
    END IF;

    INSERT INTO public.quiz_attempts (
        id,
        user_id,
        quiz_id,
        score,
        total_questions,
        time_spent,
        answers,
        completed_at
    )
    VALUES (
        p_attempt_id,
        p_user_id,
        p_quiz_id,
        p_score,
        p_total_questions,
        GREATEST(p_time_spent, 0),
        p_answers,
        p_completed_at
    )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

    -- A retried outbox item has already been processed. Returning success while
    -- skipping every side effect makes retries safe.
    IF v_inserted_count = 0 THEN
        RETURN QUERY SELECT FALSE, 0, 0, '[]'::JSONB;
        RETURN;
    END IF;

    IF p_score > 0 THEN
        SELECT awarded.base_points, awarded.bonus_points
        INTO v_base_points, v_bonus_points
        FROM public.award_quiz_points(
            p_user_id,
            p_quiz_id,
            p_score,
            p_total_questions,
            p_consecutive_correct
        ) awarded;
    END IF;

    SELECT COALESCE(JSONB_AGG(TO_JSONB(badge)), '[]'::JSONB)
    INTO v_new_badges
    FROM public.on_quiz_completed(
        p_user_id,
        p_quiz_id,
        p_score,
        p_total_questions,
        p_category
    ) badge;

    PERFORM public.update_mission_progress(p_user_id, 'quiz_solve', 1);
    IF p_consecutive_correct >= 3 THEN
        PERFORM public.update_mission_progress(p_user_id, 'consecutive_correct', 1);
    END IF;
    PERFORM public.complete_today_quiz(p_user_id, p_quiz_id);

    RETURN QUERY SELECT TRUE, v_base_points, v_bonus_points, v_new_badges;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_quiz_attempt(
    UUID, UUID, UUID, INTEGER, INTEGER, INTEGER, JSONB, INTEGER, VARCHAR, TIMESTAMP WITH TIME ZONE
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.sync_quiz_attempt(
    UUID, UUID, UUID, INTEGER, INTEGER, INTEGER, JSONB, INTEGER, VARCHAR, TIMESTAMP WITH TIME ZONE
) TO authenticated;
