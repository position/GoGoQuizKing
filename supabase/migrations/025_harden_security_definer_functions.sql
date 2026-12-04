-- 025: SECURITY DEFINER 함수 권한 정리
--
-- 배경: 008~017 마이그레이션의 SECURITY DEFINER 함수들은 REVOKE 없이 생성되어
--       PUBLIC(= anon 포함)이 직접 호출할 수 있고, p_user_id 를 신뢰하여
--       로그인 사용자가 타인 명의로(또는 임의 포인트를) 호출할 수 있었다.
--
-- 전략: 함수 본문을 복사하지 않고, 적용된 최신 정의(pg_get_functiondef)에
--       BEGIN 직후 가드를 주입한다. 시그니처/반환 타입/기존 본문은 그대로 유지된다.
--       재실행해도 안전하도록 마커(guard:025)가 있으면 건너뛴다.
--
-- ⚠️ 운영 적용 전 스테이징에서 퀴즈 풀이/미션/대결/공유 플로우를 확인할 것.

-- ─────────────────────────────────────────────────────────────
-- 1. 내부 전용 함수: 클라이언트 직접 호출 차단
--    (호출자는 모두 SECURITY DEFINER 함수이므로 소유자 권한으로 계속 동작)
-- ─────────────────────────────────────────────────────────────
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT p.oid::regprocedure AS sig
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN (
              'add_points',
              'award_quiz_points',
              'award_badge',
              'update_achievement_progress',
              'check_and_award_badges',
              'on_quiz_completed',
              'check_streak_badges',
              'complete_today_quiz'
          )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────
-- 2. 클라이언트 호출 함수: 호출자 == 대상 사용자 가드 주입
-- ─────────────────────────────────────────────────────────────
DO $$
DECLARE
    r RECORD;
    v_def TEXT;
    v_guard TEXT;
    v_count INT := 0;
    -- (함수명, 사용자 인자명)
    targets TEXT[][] := ARRAY[
        ['check_daily_attendance',   'p_user_id'],
        ['award_quiz_create_points', 'p_user_id'],
        ['award_share_points',       'p_user_id'],
        ['on_quiz_created',          'p_user_id'],
        ['get_user_daily_missions',  'p_user_id'],
        ['update_mission_progress',  'p_user_id'],
        ['claim_mission_reward',     'p_user_id'],
        ['create_battle_room',       'p_host_id'],
        ['join_battle_room',         'p_user_id'],
        ['join_matchmaking',         'p_user_id'],
        ['leave_matchmaking',        'p_user_id'],
        ['submit_battle_answer',     'p_user_id'],
        ['get_battle_history',       'p_user_id']
    ];
    i INT;
BEGIN
    FOR i IN 1 .. array_length(targets, 1) LOOP
        FOR r IN
            SELECT p.oid, p.oid::regprocedure AS sig
            FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = targets[i][1]
        LOOP
            v_def := pg_get_functiondef(r.oid);
            IF v_def LIKE '%guard:025%' THEN
                CONTINUE;
            END IF;
            IF v_def !~ '\mBEGIN\M' THEN
                RAISE EXCEPTION 'Cannot inject guard into % (no BEGIN block)', r.sig;
            END IF;

            v_guard := format($g$BEGIN
    -- guard:025
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND (auth.uid() IS NULL OR auth.uid() <> %I) THEN
        RAISE EXCEPTION 'Not allowed for another user' USING ERRCODE = '42501';
    END IF;$g$, targets[i][2]);

            -- 첫 번째 BEGIN 만 치환 (g 플래그 없음)
            v_def := regexp_replace(v_def, '\mBEGIN\M', replace(v_guard, '\', '\\'));
            EXECUTE v_def;
            v_count := v_count + 1;

            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
        END LOOP;
    END LOOP;
    RAISE NOTICE '025: guarded % functions', v_count;
END $$;

-- ─────────────────────────────────────────────────────────────
-- 3. 함수별 추가 가드
-- ─────────────────────────────────────────────────────────────

-- 3-1. 미션 진행도: 임의 증가량 차단 (클라이언트는 항상 1 사용)
DO $$
DECLARE
    r RECORD;
    v_def TEXT;
BEGIN
    FOR r IN
        SELECT p.oid
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'update_mission_progress'
    LOOP
        v_def := pg_get_functiondef(r.oid);
        IF v_def LIKE '%guard:025-increment%' THEN CONTINUE; END IF;
        v_def := regexp_replace(v_def, '-- guard:025', $g$-- guard:025-increment
    IF p_increment IS NULL OR p_increment < 1 OR p_increment > 5 THEN
        RAISE EXCEPTION 'Invalid increment' USING ERRCODE = '22023';
    END IF;
    -- guard:025$g$);
        EXECUTE v_def;
    END LOOP;
END $$;

-- 3-2. 퀴즈 생성 보상: 본인 퀴즈만, 퀴즈당 1회
DO $$
DECLARE
    r RECORD;
    v_def TEXT;
BEGIN
    FOR r IN
        SELECT p.oid
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'award_quiz_create_points'
    LOOP
        v_def := pg_get_functiondef(r.oid);
        IF v_def LIKE '%guard:025-owner%' THEN CONTINUE; END IF;
        v_def := regexp_replace(v_def, '-- guard:025', $g$-- guard:025-owner
    IF NOT EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = p_quiz_id AND q.created_by = p_user_id) THEN
        RAISE EXCEPTION 'Not the quiz owner' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.point_history ph WHERE ph.user_id = p_user_id
               AND ph.action_type = 'quiz_create' AND ph.metadata->>'quiz_id' = p_quiz_id::text) THEN
        RETURN 0;
    END IF;
    -- guard:025$g$);
        EXECUTE v_def;
    END LOOP;
END $$;

-- 3-3. 대결 종료: 방 참가자만 호출 가능 (사용자 인자 없음)
DO $$
DECLARE
    r RECORD;
    v_def TEXT;
BEGIN
    FOR r IN
        SELECT p.oid, p.oid::regprocedure AS sig
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'finish_battle'
    LOOP
        v_def := pg_get_functiondef(r.oid);
        IF v_def LIKE '%guard:025%' THEN CONTINUE; END IF;
        v_def := regexp_replace(v_def, '\mBEGIN\M', $g$BEGIN
    -- guard:025
    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT EXISTS (
        SELECT 1 FROM public.battle_rooms br
        WHERE br.id = p_room_id AND auth.uid() IN (br.host_id, br.guest_id)
    ) THEN
        RAISE EXCEPTION 'Not a participant of this battle' USING ERRCODE = '42501';
    END IF;$g$);
        EXECUTE v_def;
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END LOOP;
END $$;
