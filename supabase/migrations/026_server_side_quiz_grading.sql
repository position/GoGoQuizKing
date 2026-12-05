-- 026: 퀴즈 결과 서버 재채점 + 보상 어뷰징 제한
--
-- sync_quiz_attempt 는 지금까지 클라이언트가 보낸 p_score / p_consecutive_correct 를 그대로 신뢰했다.
-- 이제 p_answers 를 quiz_questions 의 정답과 대조해 점수와 최대 연속 정답을 서버에서 계산한다.
-- (시그니처는 유지하므로 클라이언트 변경 없이 동작한다. p_score / p_consecutive_correct 는 무시된다.)
--
-- 보상 제한: 같은 사용자가 같은 퀴즈로 받는 포인트·뱃지·미션 진행은 하루 1회, 0점 풀이는 보상 없음.
--           (반복 풀이 기록 자체는 quiz_attempts 에 남는다.)

-- 보상 제한 판정은 클라이언트가 보낸 completed_at 이 아니라 서버 수신 시각으로 한다.
ALTER TABLE public.quiz_attempts
    ADD COLUMN IF NOT EXISTS created_at_server TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_quiz_created
    ON public.quiz_attempts (user_id, quiz_id, created_at_server DESC);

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
    v_quiz RECORD;
    v_q RECORD;
    v_total INTEGER := 0;
    v_score INTEGER := 0;
    v_streak INTEGER := 0;
    v_max_streak INTEGER := 0;
    v_answers JSONB := CASE WHEN jsonb_typeof(p_answers) = 'object' THEN p_answers ELSE '{}'::JSONB END;
    v_already_rewarded BOOLEAN;
BEGIN
    IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
        RAISE EXCEPTION 'Cannot sync an attempt for another user';
    END IF;

    SELECT id, category, is_public, created_by
    INTO v_quiz
    FROM public.quizzes
    WHERE id = p_quiz_id;

    IF NOT FOUND OR NOT (v_quiz.is_public OR v_quiz.created_by = p_user_id) THEN
        RAISE EXCEPTION 'Quiz not found';
    END IF;

    -- 서버 재채점
    FOR v_q IN
        SELECT id, correct_answer
        FROM public.quiz_questions
        WHERE quiz_id = p_quiz_id
        ORDER BY order_index, created_at, id
    LOOP
        v_total := v_total + 1;
        IF v_answers ->> v_q.id::TEXT IS NOT DISTINCT FROM v_q.correct_answer THEN
            v_score := v_score + 1;
            v_streak := v_streak + 1;
            v_max_streak := GREATEST(v_max_streak, v_streak);
        ELSE
            v_streak := 0;
        END IF;
    END LOOP;

    IF v_total = 0 THEN
        RAISE EXCEPTION 'Quiz has no questions';
    END IF;

    INSERT INTO public.quiz_attempts (
        id, user_id, quiz_id, score, total_questions, time_spent, answers, completed_at
    )
    VALUES (
        p_attempt_id,
        p_user_id,
        p_quiz_id,
        v_score,
        v_total,
        GREATEST(COALESCE(p_time_spent, 0), 0),
        v_answers,
        -- 미래 시각 차단 (오프라인 지연 동기화는 허용)
        LEAST(COALESCE(p_completed_at, NOW()), NOW())
    )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

    -- 재시도된 outbox 항목: 이미 처리됨
    IF v_inserted_count = 0 THEN
        RETURN QUERY SELECT FALSE, 0, 0, '[]'::JSONB;
        RETURN;
    END IF;

    -- 0점 풀이는 기록만 남김 (빈 제출로 미션/뱃지 진행도를 올리는 어뷰징 방지)
    IF v_score = 0 THEN
        RETURN QUERY SELECT TRUE, 0, 0, '[]'::JSONB;
        RETURN;
    END IF;

    -- 오늘 이 퀴즈로 이미 보상을 받았다면 기록만 남기고 보상/진행도는 건너뜀
    SELECT EXISTS (
        SELECT 1
        FROM public.quiz_attempts qa
        WHERE qa.user_id = p_user_id
          AND qa.quiz_id = p_quiz_id
          AND qa.id <> p_attempt_id
          AND qa.score > 0
          AND (qa.created_at_server AT TIME ZONE 'Asia/Seoul')::DATE
              = (NOW() AT TIME ZONE 'Asia/Seoul')::DATE
    ) INTO v_already_rewarded;

    IF v_already_rewarded THEN
        RETURN QUERY SELECT TRUE, 0, 0, '[]'::JSONB;
        RETURN;
    END IF;

    SELECT awarded.base_points, awarded.bonus_points
    INTO v_base_points, v_bonus_points
    FROM public.award_quiz_points(p_user_id, p_quiz_id, v_score, v_total, v_max_streak) awarded;

    SELECT COALESCE(JSONB_AGG(TO_JSONB(badge)), '[]'::JSONB)
    INTO v_new_badges
    FROM public.on_quiz_completed(p_user_id, p_quiz_id, v_score, v_total, v_quiz.category) badge;

    PERFORM public.update_mission_progress(p_user_id, 'quiz_solve', 1);
    IF v_max_streak >= 3 THEN
        PERFORM public.update_mission_progress(p_user_id, 'consecutive_correct', 1);
    END IF;
    PERFORM public.complete_today_quiz(p_user_id, p_quiz_id);

    RETURN QUERY SELECT TRUE, v_base_points, v_bonus_points, v_new_badges;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_quiz_attempt(
    UUID, UUID, UUID, INTEGER, INTEGER, INTEGER, JSONB, INTEGER, VARCHAR, TIMESTAMP WITH TIME ZONE
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.sync_quiz_attempt(
    UUID, UUID, UUID, INTEGER, INTEGER, INTEGER, JSONB, INTEGER, VARCHAR, TIMESTAMP WITH TIME ZONE
) TO authenticated;
