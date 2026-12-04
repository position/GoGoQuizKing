-- 포인트 이상치 점검 (읽기 전용). Supabase SQL Editor 에서 실행.
-- 025 적용 전, 일반 사용자가 add_points 등을 직접 호출해 점수를 조작했는지 확인한다.

-- 1) 단일 지급이 비정상적으로 큰 내역 (정상 최대치는 퀴즈/보상 수십~수백 점 수준)
SELECT ph.user_id, p.full_name, ph.action_type, ph.points, ph.description, ph.created_at
FROM public.point_history ph
LEFT JOIN public.profiles p ON p.id = ph.user_id
WHERE ph.points >= 500
ORDER BY ph.points DESC
LIMIT 50;

-- 2) 하루 지급 합계 상위 사용자 (일일 상한 대비 이상치)
SELECT ph.user_id, p.full_name, ph.created_at::date AS day,
       SUM(ph.points) AS total, COUNT(*) AS cnt
FROM public.point_history ph
LEFT JOIN public.profiles p ON p.id = ph.user_id
GROUP BY ph.user_id, p.full_name, ph.created_at::date
HAVING SUM(ph.points) >= 1000
ORDER BY total DESC
LIMIT 50;

-- 3) profiles.points 와 point_history 합계가 맞지 않는 계정 (히스토리 없이 직접 수정된 경우)
SELECT p.id, p.full_name, p.points AS profile_points,
       COALESCE(h.total, 0) AS history_total,
       p.points - COALESCE(h.total, 0) AS diff
FROM public.profiles p
LEFT JOIN (
    SELECT user_id, SUM(points) AS total FROM public.point_history GROUP BY user_id
) h ON h.user_id = p.id
WHERE p.points <> COALESCE(h.total, 0)
ORDER BY ABS(p.points - COALESCE(h.total, 0)) DESC
LIMIT 50;

-- 4) 존재하지 않거나 본인 것이 아닌 퀴즈로 받은 퀴즈 생성 보상
SELECT ph.user_id, ph.metadata->>'quiz_id' AS quiz_id, ph.created_at
FROM public.point_history ph
LEFT JOIN public.quizzes q ON q.id = (ph.metadata->>'quiz_id')::uuid
WHERE ph.action_type = 'quiz_create'
  AND (q.id IS NULL OR q.created_by <> ph.user_id)
ORDER BY ph.created_at DESC
LIMIT 50;

-- 5) 같은 퀴즈로 생성 보상을 여러 번 받은 경우
SELECT user_id, metadata->>'quiz_id' AS quiz_id, COUNT(*) AS times
FROM public.point_history
WHERE action_type = 'quiz_create'
GROUP BY user_id, metadata->>'quiz_id'
HAVING COUNT(*) > 1
ORDER BY times DESC
LIMIT 50;

-- 6) 원격 DB 의 함수 권한 확인 (025 적용 후 모두 false 여야 함)
SELECT p.oid::regprocedure AS func,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_can_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('add_points','award_quiz_points','award_badge','update_achievement_progress',
                    'check_and_award_badges','on_quiz_completed','check_streak_badges','complete_today_quiz');
