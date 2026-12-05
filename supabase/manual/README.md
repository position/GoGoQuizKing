# supabase/manual

Supabase CLI 마이그레이션이 **아닌**, SQL Editor 에서 수동 실행하던 진단/수정 스크립트 보관소입니다.
CLI(`supabase db push/reset`)는 이 폴더를 읽지 않습니다.

- `fix_matchmaking.sql`: 수정된 `join_matchmaking` 은 `015_create_battle_system.sql` 끝에 반영됨 (참고용)
- `fix_quiz_likes_rls.sql`: 동일한 정책/트리거가 `011_create_quiz_comments_likes.sql` 에 있음 (진단용)

새 스키마 변경은 반드시 `NNN_설명.sql` 형식의 번호 마이그레이션으로 추가하세요.
