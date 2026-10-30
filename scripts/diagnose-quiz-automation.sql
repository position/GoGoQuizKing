-- Read-only diagnostics. Run in the Supabase SQL Editor.
-- No generation is triggered and no credentials or raw HTTP bodies are returned.

SELECT now() AT TIME ZONE 'Asia/Seoul' AS checked_at_kst;

SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobname = 'daily-quiz-generation';

SELECT r.runid, r.status,
       r.start_time AT TIME ZONE 'Asia/Seoul' AS started_at_kst,
       r.end_time AT TIME ZONE 'Asia/Seoul' AS ended_at_kst,
       CASE
           WHEN r.return_message LIKE '%app.supabase_url%' THEN 'legacy_app_supabase_url_setting'
           WHEN r.return_message LIKE '%app.supabase_anon_key%' THEN 'legacy_app_supabase_anon_key_setting'
           WHEN r.return_message LIKE '%quiz_automation_settings.supabase_url%' THEN 'missing_supabase_url'
           WHEN r.return_message LIKE '%quiz_automation_settings.supabase_anon_key%' THEN 'missing_supabase_anon_key'
           WHEN r.status = 'succeeded' THEN 'SQL completed; check HTTP result separately'
           ELSE 'Inspect cron error in dashboard; redact credentials before sharing'
       END AS result_summary
FROM cron.job_run_details r
JOIN cron.job j ON j.jobid = r.jobid
WHERE j.jobname = 'daily-quiz-generation'
ORDER BY r.start_time DESC
LIMIT 24;

SELECT required.setting_key,
       coalesce(length(trim(s.setting_value)) > 0, false) AS configured,
       CASE WHEN required.setting_key = 'supabase_url'
            THEN rtrim(s.setting_value, '/') = 'https://jjfhmpqgljancosvlibm.supabase.co'
       END AS matches_expected_project
FROM (VALUES ('supabase_url'), ('supabase_anon_key')) AS required(setting_key)
LEFT JOIN public.quiz_automation_settings s USING (setting_key);

-- These are recent pg_net responses for ALL callers, not exclusively quiz generation.
-- Correlate the response id with the trigger's request_id notice.
SELECT id AS request_id, created AT TIME ZONE 'Asia/Seoul' AS received_at_kst,
       status_code, timed_out,
       CASE
           WHEN content LIKE '%CONSUMER_SUSPENDED%' THEN 'GEMINI_CONSUMER_SUSPENDED'
           WHEN content LIKE '%GEMINI_API_KEY%' THEN 'GEMINI_CONFIGURATION_ERROR'
           WHEN content LIKE '%RESOURCE_EXHAUSTED%' THEN 'GEMINI_QUOTA_EXHAUSTED'
           WHEN status_code IN (401, 403) THEN 'AUTHORIZATION_ERROR'
           WHEN timed_out THEN 'HTTP_TIMEOUT'
           WHEN error_msg IS NOT NULL THEN 'NETWORK_ERROR'
           WHEN status_code >= 400 THEN 'HTTP_ERROR: inspect Edge Function logs'
           ELSE 'Inspect Edge Function logs to confirm quiz creation'
       END AS result_summary
FROM net._http_response
ORDER BY created DESC
LIMIT 24;

SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') AS has_admin;

SELECT generated_at AT TIME ZONE 'Asia/Seoul' AS generated_at_kst, status
FROM public.quiz_generation_history
ORDER BY generated_at DESC
LIMIT 12;
