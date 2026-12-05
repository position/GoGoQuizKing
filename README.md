# 🎯 GoGoQuizKing (고고퀴즈킹)

초등학생을 위한 퀴즈 플랫폼 — Nuxt 3 + Quasar + Supabase

## ✨ 주요 기능

- 🔐 소셜 로그인 (Google / Kakao)
- 🎮 퀴즈 풀이 (객관식 · OX · 단답형), 오프라인에서도 풀이 결과를 보관하고 온라인 시 동기화 (로컬 우선)
- ⚔️ 1:1 실시간 퀴즈 배틀 (Ably + Supabase)
- 🏅 포인트 · 레벨 · 뱃지 · 일일 미션 · 랭킹
- 🤖 자동 퀴즈 생성 (Supabase Edge Function + Gemini, 매시간)
- 📝 퀴즈 만들기, 댓글/방명록, 공지사항

## 🛠️ 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| 프레임워크 | Nuxt 3.16 (SSR + 일부 CSR 라우트), TypeScript |
| UI | Quasar, SCSS |
| 상태 관리 | Pinia (+ persistedstate) |
| 백엔드 | Supabase (PostgreSQL/RLS, RPC, Edge Functions, pg_cron) |
| 배포 | Vercel |
| 테스트 | Vitest (단위), Playwright (E2E) |

## 🚀 시작하기

패키지 매니저는 **yarn**을 사용합니다. (`yarn.lock`이 기준 락파일이며 CI도 yarn 기준)

```bash
yarn install
cp .env.example .env.local   # 없다면 docs/ENV_SETUP.md 를 보고 직접 작성
yarn dev                     # http://localhost:3010
```

| 명령 | 설명 |
| --- | --- |
| `yarn dev` | 개발 서버 (`.env.local` 사용) |
| `yarn build` | 프로덕션 빌드 |
| `yarn test` | 단위 테스트 (Vitest) |
| `yarn test:coverage` | 커버리지 리포트 |
| `yarn test:e2e` | E2E 테스트 (Playwright) |

## 🔑 환경변수 요약

비밀 키는 **서버 전용**입니다. `NUXT_PUBLIC_` 접두사나 `runtimeConfig.public` 아래에 두지 마세요.
전체 목록과 적용 순서는 [docs/ENV_SETUP.md](./docs/ENV_SETUP.md)를 참고하세요.

## 📁 디렉터리 구조

```
pages/        라우트 페이지        components/   UI 컴포넌트
store/        Pinia 스토어         composables/  재사용 로직 (local-first, auth-fetch 등)
server/api/   Nitro API (관리자/AI 생성, 인증 필수)
models/       타입/도메인 모델 (database.types.ts = Supabase 생성 타입, 단일 출처)
helper/       유틸 (sanitize, error 등)
supabase/     migrations(번호순 적용) · functions(Edge) · manual(수동 실행 SQL)
e2e/          Playwright 스펙      docs/         설계·운영 문서
```

## 📚 문서

- [개발 계획서 (진행 현황)](./docs/DEVELOPMENT_PLAN.md)
- [환경 변수 설정](./docs/ENV_SETUP.md)
- [로컬 우선 아키텍처](./docs/LOCAL_FIRST_ARCHITECTURE.md)
- [퀴즈 자동 생성 시스템](./docs/QUIZ_AUTOMATION.md)
- [PWA 설정](./docs/PWA_SETUP.md) · [SEO](./docs/GOOGLE_SEO.md) · [기획](./docs/PLANNING.md)
- [수동 실행 SQL 안내](./supabase/manual/README.md)

## 🗄️ DB 마이그레이션

`supabase/migrations/`의 파일은 번호 순서대로 적용합니다. 운영 적용 전 스테이징에서 먼저 확인하고,
`supabase migration list`로 원격 상태와 비교하세요. 025~027은 적용 순서/주의사항이 파일 상단에 있습니다.

## 🤖 AI 보조 설정 파일

저장소에는 AI 코딩 도우미용 문서가 있습니다. 앱 동작과는 무관합니다.

- `GEMINI.md` — Gemini 가이드(일부 내용이 오래됨, 필요 시 갱신)
- `.github/` (`copilot-instructions.md`, `agents/`, `instructions/`, `prompts/`, `skills/`) — Copilot/에이전트 설정
- `mcp-config.json` — MCP 서버 설정 예시
