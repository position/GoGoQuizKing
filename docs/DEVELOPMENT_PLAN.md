# 🛠️ GoGoQuizKing 개발 계획서 (개선 · 버그 · 기술부채)

> 작성일: 2026-12-03 / 기준 브랜치: `develop` (최신 커밋 `db164a5`)
> 작성 방식: 코드 정적 분석 기반. **실제 운영 DB/배포 환경은 확인하지 못했으므로**, 각 항목에 "검증 필요"를 표시했습니다.

---

## 1. 요약

초등학생 대상 서비스이므로 **어린이 개인정보 · 점수 조작 · 비용 폭주**가 가장 큰 리스크입니다.
기능은 풍부하게 갖춰져 있지만(퀴즈·대결·랭킹·뱃지·미션·방명록·로컬 우선 저장), 아래 3가지가 선행되어야 합니다.

| 우선순위 | 주제 | 핵심 이유 |
| --- | --- | --- |
| **P0** | 비밀 키 노출 / 무인증 API / 포인트 RPC 권한 | 즉시 악용 가능, 비용·데이터 무결성 직결 |
| **P1** | XSS, 테스트·CI 부재, 타입 안정성 | 회귀 방지 장치가 거의 없음 |
| **P2** | 성능·UX·접근성·SEO·문서 정리 | 품질 개선 |

---

## 2. 발견 사항

### 🔴 P0 — 보안 / 데이터 무결성 (즉시)

#### S-1. 서비스 롤 키와 Gemini 키가 클라이언트 번들에 노출될 가능성
- 위치: [nuxt.config.ts](nuxt.config.ts) `runtimeConfig.public`
  - `supabaseServiceRoleKey`(중복 선언 포함), `geminiApiKey`가 **`public` 아래** 선언됨. 주석은 "서버 전용"이라고 되어 있으나 실제로는 `public`이라 `window.__NUXT__.config`로 브라우저에 전달됩니다.
  - 사용처: [server/api/quiz/generate.post.ts](server/api/quiz/generate.post.ts), [server/api/quiz/ai-generate.post.ts](server/api/quiz/ai-generate.post.ts)
- 영향: 서비스 롤 키는 **RLS를 전부 우회**합니다. 유출 시 전체 DB 읽기/쓰기/삭제 가능.
- 조치:
  1. `runtimeConfig` 최상위(비 public)로 이동, `useRuntimeConfig().supabaseServiceRoleKey` 형태로 서버에서만 접근
  2. **기존 키 전부 폐기·재발급(Rotate)** — 이미 배포된 번들에 포함됐다고 가정
  3. 배포된 페이지 소스에서 키 문자열 노출 여부 확인(검증 필요)
  4. 중복 키 선언 제거

#### S-2. 무인증 서버 API (비용·남용)
- [server/api/quiz/generate.post.ts](server/api/quiz/generate.post.ts): 인증 없이 누구나 호출 → 서비스 롤로 Edge Function 실행 → **퀴즈 무한 생성**. (`admin-guard`는 페이지 이동만 막음. API는 무방비)
- [server/api/quiz/ai-generate.post.ts](server/api/quiz/ai-generate.post.ts): 인증·레이트리밋·입력 길이 제한 없음 → **Gemini 요금 폭주 / 프롬프트 인젝션**. `questionCount`, `topic` 상한 검증 없음.
- [server/api/user/[id].put.ts](server/api/user/[id].put.ts): 소유자 검증 여부 점검 필요(검증 필요)
- 조치: 서버 미들웨어에서 Supabase JWT 검증 → 일반 API는 로그인 필수, `generate`는 `role=admin` 필수. IP/유저별 레이트리밋(예: 분당 N회), 입력 스키마(zod 등) 검증, 응답에서 `error.context`/`details` 원문 노출 제거.

#### S-3. 포인트 RPC 권한 (점수·랭킹 조작)
- [008_create_point_level_system.sql](supabase/migrations/008_create_point_level_system.sql)의 `add_points`, `award_quiz_points`, `check_daily_attendance`, `award_quiz_create_points`는 `SECURITY DEFINER`인데 **`REVOKE ... FROM PUBLIC`과 `auth.uid()` 검증이 없습니다.** Postgres 기본값은 PUBLIC 실행 허용이므로, 로그인 사용자가 `supabase.rpc('add_points', { p_user_id: <내 id>, p_points: 1000000 ... })`을 직접 호출할 수 있을 가능성이 높습니다. (검증 필요: 운영 DB에서 `has_function_privilege` 확인)
- 같은 패턴: `award_share_points`(017), 미션 함수(012), 배틀 함수(015) 등 — `p_user_id`를 인자로 받는 SECURITY DEFINER 함수 전수 점검 필요. 신규 [024](supabase/migrations/024_add_local_first_quiz_attempt_sync.sql)는 올바르게 `auth.uid()` 검증 + REVOKE 적용되어 있어 **이 패턴을 표준으로 삼으면 됩니다.**
- 조치: 새 마이그레이션 `025_harden_security_definer_functions.sql`
  - 내부 전용 함수(`add_points` 등)는 `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, 공개 RPC만 `GRANT`
  - 공개 RPC는 `auth.uid() = p_user_id` 검증 추가(또는 `p_user_id` 인자 제거 후 `auth.uid()` 사용)
  - 이미 조작된 포인트가 있는지 `point_history`로 이상치 점검 쿼리 실행

#### S-4. 퀴즈 결과를 클라이언트가 신뢰 가능한 값으로 제출
- `sync_quiz_attempt`는 `p_score`, `p_consecutive_correct`, `p_time_spent`를 클라이언트 값 그대로 신뢰합니다. 정답(`correct_answer`)도 문제 조회 시 클라이언트로 내려가 [store/quiz.store.ts](store/quiz.store.ts)에서 채점합니다.
- 현실적인 대응(초등학생 서비스 특성상 과도한 대비는 불필요): 
  - 1단계: `p_answers`를 서버에서 재채점해 `score` 계산(서버 검증), 같은 퀴즈 보상 횟수 제한(일/퀴즈당)
  - 2단계(선택): 정답 필드를 문제 조회 응답에서 분리

### 🟠 P1 — 안정성 / 품질

#### Q-1. 공지 본문 `v-html` (저장형 XSS)
- [components/notice/NoticeDetail.vue:141](components/notice/NoticeDetail.vue:141) `v-html="noticeDetail.body"` — sanitize 없음. 현재 작성은 admin만 가능하나, admin 계정 탈취 또는 DB 직접 수정 시 전 사용자에게 스크립트 실행. 아이들 대상이라 피해가 큼.
- 조치: DOMPurify로 렌더 전 sanitize(허용 태그 화이트리스트: 편집기 툴바 기능 범위), 링크는 `rel="noopener noreferrer"` 강제.

#### Q-2. 테스트·CI 거의 없음
- 단위 테스트는 [models/__tests__/battle.test.ts](models/__tests__/battle.test.ts) **1개**뿐, E2E는 5개 스펙(약 400줄). `.github/workflows` 없음 → PR 검증 자동화 0.
- 핵심 로직(스토어 866줄 `quiz.store.ts`, 735줄 `battle.store.ts`, `use-local-first.ts` outbox 동기화)이 무테스트.
- 조치: GitHub Actions(lint + typecheck + vitest + build) 추가, 우선순위 테스트 대상:
  1. `use-local-first` outbox flush(중복 전송·실패 재시도·오프라인)
  2. `quiz.store` 채점/진행 저장·복구
  3. 포인트·레벨 계산, 매칭/배틀 점수 로직

#### Q-3. 타입 안정성 / 코드 품질
- `any` 사용 약 27곳, `console.log` 약 24곳(디버그성: `use-quiz-likes`, `battle/matchmaking`, `confirm`, `register-sw`).
  - 프로덕션 빌드는 `drop_console`으로 제거되지만, 서버 로그(`server/api/*`)에는 남음 → 민감 정보 로깅 점검.
- [types/supabase.d.ts](types/supabase.d.ts)와 [models/database.types.ts](models/database.types.ts) 두 곳에 DB 타입 → 단일화(`supabase gen types`를 스크립트화).
- 대형 파일 분리: `index.vue`(808줄), `quiz.store.ts`(866줄), `supabase/functions/generate-daily-quiz/index.ts`(약 1,600줄+, 템플릿/로직 혼재).

#### Q-4. 로컬 우선(Local-first) 동기화 보강
최근 추가된 기능([docs/LOCAL_FIRST_ARCHITECTURE.md](docs/LOCAL_FIRST_ARCHITECTURE.md))이라 엣지케이스 점검이 필요합니다.
- IndexedDB 버전 1 고정 + `onupgradeneeded`에서 스토어만 생성 → **향후 스키마 변경 시 마이그레이션 경로 없음**
- `queueQuizAttempt`는 try/catch 없이 throw → 시크릿 모드·저장 용량 초과 시 풀이 결과 유실 가능
- 로그아웃/계정 전환 시 다른 유저의 outbox 항목 처리(`userId` 불일치 항목 정책) 확인
- 영구 실패 항목(서버가 계속 reject)이 outbox에 무한 잔류 → 재시도 횟수/폐기 정책 필요
- 퀴즈 수정/삭제 후 캐시된 번들(`quizUpdatedAt`) 불일치 처리 확인

#### Q-5. 자동 퀴즈 생성 (Edge Function)
- CORS `Access-Control-Allow-Origin: *` + 서비스 롤로 동작. 호출자 인증(Cron 시크릿/JWT 검증) 필요 → S-2와 함께 처리
- 최근 커밋(`19e86fb`)에서 에러 시 미저장으로 바뀌었으나 **부분 저장(퀴즈만 저장, 문제 실패)** 롤백이 트랜잭션인지 확인
- 생성 결과 품질 검증(정답 중복·보기 중복·빈 보기), 중복 퀴즈 방지 로직 테스트
- `generation-history` 기반 실패 알림(Slack/메일) 없음 → 운영자가 실패를 모름

#### Q-6. 마이그레이션 관리
- `fix_matchmaking.sql`, `fix_quiz_likes_rls.sql`이 **번호 없이** 존재 → 적용 순서·적용 여부 불명확. 번호 마이그레이션으로 정리.
- `013/014/016/018/021`처럼 fix 마이그레이션이 많음 → 로컬 `supabase db reset`으로 처음부터 재현되는지 검증.
- `supabase/.temp/cli-latest`가 git 추적됨(현재도 modified) → `.gitignore` 처리 후 추적 제거.

### 🟡 P2 — 성능 / UX / 접근성 / SEO

| ID | 항목 | 내용 |
| --- | --- | --- |
| P-1 | PWA 개발 옵션 | `pwa.devOptions.enabled: true` → 개발 중 SW 캐시로 인한 혼란 가능, 기본 false 권장 |
| P-2 | 캐시 전략 | Supabase 응답 `NetworkFirst` 24h 캐시는 **인증 필요 응답(개인 데이터)** 까지 SW 캐시에 저장될 수 있음 → 대상 경로 제한 |
| P-3 | 렌더링 규칙 | `routeRules`에 `/profile/**` `ssr:false`, `/login` `ssr:false`만 지정. 랭킹·퀴즈 목록 등 공개 페이지 SSR/캐시 전략 재검토 (SEO 및 첫 로딩) |
| P-4 | 뷰포트 | `maximum-scale=1, user-scalable=no` → **확대 불가(접근성 위반)**. 저시력·저학년 사용자 고려해 제거 권장 |
| P-5 | 폰트 | 외부 CDN(네이버 한글 폰트) `print`→`all` 트릭 사용. FOUT 확인, `font-display: swap`/셀프 호스팅 검토 |
| P-6 | 번들 | Quasar 아이콘 3종(`material-icons`, `fontawesome-v6`, `mdi-v7`) 동시 로드 → 하나로 통일 시 크기 크게 감소 |
| P-7 | 시각 요소 | 기획서의 마스코트/사운드 효과/칭찬 애니메이션 구현 현황 점검, 정답/오답 피드백 강화 |
| P-8 | 접근성 | 기획서 기준(터치 48px, 폰트 16px, 대비) 자동 점검(Lighthouse/axe) — 퀴즈 플레이어 키보드 조작, `aria-live` 정답 피드백 |
| P-9 | 관측성 | Vercel Analytics는 있으나 에러 트래킹(Sentry 등) 없음 |
| P-10 | 이메일/소셜 | 기획서상 카카오·Apple 로그인은 미구현(현재 Google 중심). 요구가 있는지 결정 |
| P-11 | 개인정보 | 14세 미만 아동 대상 → 법정대리인 동의 흐름/수집 항목 최소화/약관·방침 문구 법무 검토 필요 |
| P-12 | 문서 | README가 Nuxt 기본 템플릿 수준, `GEMINI.md`·`.github/agents`·`mcp-config.json` 등 AI 설정 파일 역할 정리, `nuxt-app` 패키지명 수정, npm/yarn 락파일 2개 → 하나로 통일 |

---

## 3. 개발 로드맵

### Phase 0 — 긴급 보안 (1~2일) ⛔ 다른 작업보다 선행
> **진행 상태 (2026-12-04)**: 0-2, 0-3, 0-4 코드 작업 완료(미커밋). 0-1(키 Rotate)·0-5(운영 DB 조사)·025 운영 적용은 사람이 직접 수행해야 함 — `scripts/audit-point-anomalies.sql` 참고.
| # | 작업 | 산출물 | 완료 기준 |
| --- | --- | --- | --- |
| 0-1 | 노출 키 전부 Rotate (Supabase service role, Gemini) | Vercel/Supabase 환경변수 갱신 | 구 키 무효화 확인 |
| 0-2 | `runtimeConfig` 비밀 키를 서버 전용으로 이동 | nuxt.config.ts, server/api 수정 | 빌드 산출물/`__NUXT__`에 키 문자열 0건 |
| 0-3 | `generate`·`ai-generate` 인증+admin/레이트리밋+입력검증 | server/utils/auth.ts 등 | 미로그인 401, 비admin 403 |
| 0-4 | SECURITY DEFINER 함수 권한 정리 마이그레이션 `025` | SQL + 점검 쿼리 | anon/일반 유저가 `add_points` 직접 호출 시 거부 |
| 0-5 | 포인트 이상치 조사 | 쿼리 결과 메모 | 비정상 계정 목록 확인/조치 |

### Phase 1 — 안정화 (1~2주)
> **진행 상태 (2026-12-05)**: 1-1, 1-2, 1-3, 1-4, 1-5, 1-6 코드 작업 완료(미커밋). 1-7은 `console.log` 정리만 완료, **에러 트래킹 도구 선택(Sentry 등)은 결정 대기**. 신규 마이그레이션 026·027은 운영 적용 전 스테이징 검증 필요.
> 참고: lint(eslint 10 호환 문제)와 typecheck(vue-tsc 미설치)는 환경 문제로 CI에서 제외 — 별도 정비 필요.
| # | 작업 | 완료 기준 |
| --- | --- | --- |
| 1-1 | 공지 `v-html` DOMPurify 적용 | `<script>`, `onerror` 삽입 테스트 통과 |
| 1-2 | GitHub Actions CI (lint/typecheck/vitest/build) | PR마다 자동 실행 |
| 1-3 | `use-local-first` 단위 테스트 + 에러 처리 보강(Q-4) | outbox 실패/중복/계정전환 시나리오 테스트 |
| 1-4 | `sync_quiz_attempt` 서버 재채점 + 보상 횟수 제한 (S-4) | 조작된 score 제출 시 서버 값 사용 |
| 1-5 | 마이그레이션 번호 정리, `supabase db reset` 재현성 검증(Q-6) | 신규 환경에서 오류 없이 구축 |
| 1-6 | Edge Function 호출자 인증 + 실패 알림(Q-5) | 시크릿 없는 호출 거부, 실패 시 알림 |
| 1-7 | 에러 트래킹 도입(P-9), `console.log` 정리 | 프로덕션 에러 수집 확인 |

### Phase 2 — 품질 개선 (2~4주)
| # | 작업 | 완료 기준 |
| --- | --- | --- |
| 2-1 | 접근성: 확대 허용(P-4), 대비/터치 영역/aria-live 점검(P-8) | Lighthouse 접근성 ≥ 95 |
| 2-2 | 번들·폰트·아이콘 최적화(P-5, P-6), SW 캐시 범위 축소(P-2) | LCP/번들 크기 Before/After 측정 |
| 2-3 | 렌더링/캐시 전략(P-3), SEO 점검 | 공개 페이지 TTFB/색인 확인 |
| 2-4 | DB 타입 단일화, `any` 제거, 대형 파일 분리(Q-3) | `nuxt typecheck` 통과, 파일 500줄 이하 지향 |
| 2-5 | 스토어/배틀/미션 핵심 로직 테스트 확대 + E2E 퀴즈 풀이 플로우 | 핵심 경로 커버리지 목표 60%+ |
| 2-6 | 개인정보/아동 보호 점검(P-11), 문서 정비(P-12) | 약관·방침 검토 완료, README 갱신 |

> **Phase 2 진행 상태 (2026-12-05, 미커밋)**
> - 2-1 ✅ 뷰포트 확대 허용, QuizPlayer aria(보기 `aria-pressed`, 진행 `role=status`, 아이콘 버튼 라벨), `.sr-only`, `prefers-reduced-motion`, 보기 버튼 최소 높이 48px. ⏳ Lighthouse ≥95 측정은 배포 환경에서 필요.
> - 2-2 ✅ 아이콘 폰트 3종 → Material Icons 1종(FontAwesome/MDI 제거, Google·X는 SVG), Google Fonts `@import`(렌더 차단) → 비차단 `<link>`, SW 캐시를 공개 스토리지 이미지로 한정하고 기존 `supabase-cache` 삭제. ⏳ LCP Before/After는 실측 필요.
> - 2-3 ✅ 약관/방침 프리렌더, 개인 화면(battle/admin/play/create/edit/confirm) CSR + `X-Robots-Tag: noindex`, 사이트맵에 ranking/terms/privacy 추가. HTML 캐시(SWR)는 개인정보 혼입 위험으로 적용하지 않음. ⏳ 색인 확인은 Search Console에서.
> - 2-4 🔶 DB 타입은 이미 `models/database.types.ts` 단일 출처(`types/supabase.d.ts`는 모듈 선언뿐). `any` 정리: 정렬 비교, 에러 catch(`helper/error.ts`), 관리자 이력·공지 목록, 필터 헬퍼, 죽은 코드(`helper/utc-date.ts`) 삭제. 남은 `any`(스토어 RPC 행 매핑, 차트 콜백)와 `nuxt typecheck`, 대형 파일 분리는 미착수(vue-tsc 미설치).
> - 2-5 🔶 `quiz.store` 테스트 9개 + `getErrorMessage` 4개 추가(총 71개 통과). 배틀/미션 스토어 테스트, E2E 퀴즈 풀이 플로우, 커버리지 60%는 미달성(측정 전).
> - 2-6 🔶 README 재작성, 패키지명 `gogoquizking`, 락파일은 yarn 기준(`package-lock.json`은 이미 gitignore). ⛔ **P-11 법률 검토는 사람이 해야 함**: `privacy.vue`/`terms.vue`가 14세 미만 동의를 "있는 것으로 간주"한다고 서술 — 개인정보보호법상 법정대리인 동의 확인 수단이 필요하므로 §5-3 정책 결정 후 법무 검토 필요(문구 임의 수정하지 않음).

### Phase 3 — 기능 확장 (이후, 기획 확정 후)
- 마스코트·사운드·칭찬 애니메이션 등 게이미피케이션 강화(P-7)
- 카카오/Apple 로그인(P-10), 친구/학급 단위 대결, 학부모/교사 대시보드
- 신고/차단 기능(댓글·방명록 관리 강화)

---

## 4. 리스크 및 의존성

| 리스크 | 대응 |
| --- | --- |
| 키 재발급 시 서비스 일시 중단 | 환경변수 교체 후 즉시 재배포, 사용 시간대 피해서 진행 |
| RPC 권한 회수로 기존 기능 깨짐 | 사용처(`store/*.ts`) 호출 목록 선확인 → 스테이징에서 E2E 확인 후 적용 |
| 서버 재채점 도입 시 오프라인 풀이 UX 영향 | 오프라인 중엔 임시 점수 표시, 동기화 후 확정 점수 표시 |
| 운영 DB와 마이그레이션 파일 불일치 | 적용 전 `supabase migration list`로 원격 상태 비교 |

## 5. 확인이 필요한 사항 (의사결정)

1. 운영 환경에서 서비스 롤 키 노출 여부를 확인했는지, 키 Rotate 가능한 시점
2. 카카오/Apple 로그인 등 Phase 3 기능의 우선순위
3. 14세 미만 사용자 처리 정책(가입 연령 제한 vs 보호자 동의)
4. 에러 트래킹/알림 도구 선택(Sentry, Slack 웹훅 등)

> ※ 본 문서의 "검증 필요" 항목은 코드만으로 확정할 수 없는 것들입니다. Phase 0 착수 시 가장 먼저 실제 환경에서 확인하세요.
