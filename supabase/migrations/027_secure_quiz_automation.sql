-- 027: 퀴즈 자동 생성 호출 보안
--
-- 1) quiz_automation_settings 는 RLS 가 꺼져 있어 PostgREST 로 읽을 수 있었다.
--    이제 공유 시크릿(automation_secret)을 저장하므로 RLS 를 켜고 API 롤 권한을 모두 회수한다.
--    (정책이 없으므로 SECURITY DEFINER 함수/관리자만 접근 가능)
-- 2) Edge Function 은 x-automation-secret 헤더가 QUIZ_AUTOMATION_SECRET 과 일치해야만 동작한다.
--    pg_cron 호출 함수가 이 헤더를 함께 보내도록 갱신한다.
--
-- ⚠️ 적용 순서
--   a. Supabase Dashboard > Edge Functions > Secrets 에 QUIZ_AUTOMATION_SECRET 등록 (긴 랜덤 문자열)
--   b. 동일 값을 quiz_automation_settings 에 등록:
--        INSERT INTO public.quiz_automation_settings (setting_key, setting_value)
--        VALUES ('automation_secret', '<같은 값>')
--        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value;
--   c. Edge Function 재배포 → 이 마이그레이션 적용 → Vercel 환경변수 QUIZ_AUTOMATION_SECRET 등록

ALTER TABLE public.quiz_automation_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.quiz_automation_settings FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trigger_daily_quiz_generation()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    function_url TEXT;
    anon_key TEXT;
    automation_secret TEXT;
    request_id BIGINT;
BEGIN
    SELECT setting_value INTO function_url
      FROM public.quiz_automation_settings WHERE setting_key = 'supabase_url';

    SELECT setting_value INTO anon_key
      FROM public.quiz_automation_settings WHERE setting_key = 'supabase_anon_key';

    SELECT setting_value INTO automation_secret
      FROM public.quiz_automation_settings WHERE setting_key = 'automation_secret';

    IF function_url IS NULL OR function_url = '' THEN
        RAISE EXCEPTION 'quiz_automation_settings.supabase_url 설정이 필요합니다.';
    END IF;

    IF anon_key IS NULL OR anon_key = '' THEN
        RAISE EXCEPTION 'quiz_automation_settings.supabase_anon_key 설정이 필요합니다.';
    END IF;

    IF automation_secret IS NULL OR automation_secret = '' THEN
        RAISE EXCEPTION 'quiz_automation_settings.automation_secret 설정이 필요합니다.';
    END IF;

    function_url := rtrim(function_url, '/') || '/functions/v1/generate-daily-quiz';

    SELECT net.http_post(
        url := function_url,
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || anon_key,
            'apikey', anon_key,
            'x-automation-secret', automation_secret
        ),
        body := jsonb_build_object('mode', 'daily')
    ) INTO request_id;

    RAISE NOTICE '퀴즈 자동 생성 Edge Function 호출 완료: request_id=%, executed_at=%', request_id, NOW();
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_daily_quiz_generation() FROM PUBLIC, anon, authenticated;
