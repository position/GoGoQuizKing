import type { NitroConfig } from 'nitropack';

export const routeRules: NitroConfig['routeRules'] = {
    /*
        Home
     */

    '/': {
        ssr: true,
        prerender: false,
    },
    '/login': {
        ssr: false,
        prerender: false,
    },
    '/notice/**': {
        ssr: true,
        prerender: false,
    },
    '/quiz/**': {
        ssr: true,
        prerender: false,
    },
    '/profile/**': {
        ssr: false,
        prerender: false,
    },

    /*
        정적 페이지 - 빌드 시 프리렌더 (TTFB 최소화, 색인 대상)
     */
    '/terms': { prerender: true },
    '/privacy': { prerender: true },

    /*
        공개 목록 페이지 - SSR 유지 (SEO). 사용자별 데이터는 클라이언트에서 로드하므로
        HTML 자체는 캐시하지 않는다(개인정보 혼입 방지).
     */
    '/ranking/**': { ssr: true, prerender: false },

    /*
        로그인 사용자 전용·관리 화면 - 클라이언트 렌더, 검색 엔진 제외
     */
    '/battle/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/admin/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/confirm': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/quiz/quiz-create': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/quiz/my-quizzes': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/quiz/edit/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/quiz/play/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/notice/create-notice': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/notice/edit-notice/**': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },

    /*
        API Cache Rules
     */
    '/api/quiz/questions': {
        cache: {
            maxAge: 60, // 1분 캐시
        },
    },

    /*
        Static Assets Cache
     */
    '/_nuxt/**': {
        headers: {
            'cache-control': 'public, max-age=31536000, immutable',
        },
    },
    '/favicon.ico': {
        headers: {
            'cache-control': 'public, max-age=86400',
        },
    },
};
