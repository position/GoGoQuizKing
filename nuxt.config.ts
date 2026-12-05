// https://nuxt.com/docs/api/configuration/nuxt-config
import { routeRules } from './nuxt.routes';

export default defineNuxtConfig({
    // SEO 설정
    site: {
        url: process.env.NUXT_PUBLIC_SITE_URL || 'https://www.gogoquizking.net',
        name: '고고퀴즈킹(GoGo QuizKing)',
        description:
            '고고퀴즈킹(GoGo QuizKing) - 실시간 퀴즈 게임, 상식 퀴즈, OX 퀴즈, 객관식 퀴즈를 친구들과 함께 즐겨보세요! 무료 온라인 퀴즈 플랫폼',
        defaultLocale: 'ko',
    },

    app: {
        head: {
            htmlAttrs: {
                lang: 'ko',
            },
            charset: 'utf-8',
            // 확대/축소 허용 (접근성: 저시력·저학년 사용자)
            viewport: 'width=device-width, initial-scale=1',
            title: '고고퀴즈킹(GoGo QuizKing) | 실시간 퀴즈 게임 - 상식퀴즈, OX퀴즈, 객관식 퀴즈',
            meta: [
                {
                    name: 'description',
                    content:
                        '고고퀴즈킹(GoGo QuizKing)에서 친구들과 실시간 퀴즈 대결! 상식 퀴즈, OX 퀴즈, 객관식 퀴즈, 넌센스 퀴즈 등 다양한 퀴즈를 무료로 즐기세요. 퀴즈 만들기, 1:1 대결, 랭킹 도전까지!',
                },
                {
                    name: 'keywords',
                    content:
                        '퀴즈, 퀴즈게임, 상식퀴즈, OX퀴즈, 객관식퀴즈, 넌센스퀴즈, 퀴즈대회, 실시간퀴즈, 온라인퀴즈, 무료퀴즈, 퀴즈만들기, 퀴즈풀기, 고고퀴즈킹, GoGo QuizKing, GoGoQuizKing, 친구퀴즈, 단체퀴즈, 퀴즈앱, 퀴즈대결, 1:1퀴즈',
                },
                { name: 'theme-color', content: '#667eea' },
                { name: 'author', content: 'GoGoQuizKing Team' },
                { name: 'robots', content: 'index, follow' },
                { property: 'og:type', content: 'website' },
                { property: 'og:locale', content: 'ko_KR' },
                { property: 'og:site_name', content: '고고퀴즈킹(GoGo QuizKing)' },
                {
                    property: 'og:title',
                    content:
                        '고고퀴즈킹(GoGo QuizKing) | 실시간 퀴즈 게임 - 상식퀴즈, OX퀴즈, 객관식 퀴즈',
                },
                {
                    property: 'og:description',
                    content:
                        '친구들과 실시간 퀴즈 대결! 상식 퀴즈, OX 퀴즈, 객관식 퀴즈 등 다양한 퀴즈를 무료로 즐기세요.',
                },
                {
                    property: 'og:image',
                    content:
                        (process.env.NUXT_PUBLIC_SITE_URL || 'https://www.gogoquizking.net') +
                        '/img/quizking-opengraph-v1.jpg',
                },
                {
                    property: 'og:image:width',
                    content: '1200',
                },
                {
                    property: 'og:image:height',
                    content: '630',
                },
                { name: 'twitter:card', content: 'summary_large_image' },
                {
                    name: 'twitter:title',
                    content: '고고퀴즈킹(GoGo QuizKing) | 실시간 퀴즈 게임',
                },
                {
                    name: 'twitter:description',
                    content:
                        '친구들과 실시간 퀴즈 대결! 상식 퀴즈, OX 퀴즈, 객관식 퀴즈 등 다양한 퀴즈를 무료로 즐기세요.',
                },
                {
                    name: 'twitter:image',
                    content:
                        (process.env.NUXT_PUBLIC_SITE_URL || 'https://www.gogoquizking.net') +
                        '/img/quizking-opengraph-v1.jpg',
                },
                { name: 'naver-site-verification', content: '' },
                { name: 'google-site-verification', content: '' },
            ],
            link: [
                { rel: 'icon', type: 'image/x-icon', href: '/icons/apple-touch-icon.png' },
                { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' },
                { rel: 'mask-icon', href: '/icons/apple-touch-icon.png', color: '#667eea' },
                { rel: 'manifest', href: '/manifest.webmanifest' },
                // DNS Prefetch & Preconnect for faster resource loading
                {
                    rel: 'preconnect',
                    href: 'https://xyjjnbpgkzjjghqgsmgs.supabase.co',
                    crossorigin: 'anonymous',
                },
                {
                    rel: 'dns-prefetch',
                    href: 'https://xyjjnbpgkzjjghqgsmgs.supabase.co',
                },
                {
                    rel: 'preconnect',
                    href: 'https://hangeul.pstatic.net',
                    crossorigin: 'anonymous',
                },
                {
                    rel: 'dns-prefetch',
                    href: 'https://hangeul.pstatic.net',
                },
                // Google Fonts (Fredoka 제목 / Nunito 본문) - @import 대신 비차단 link로 로드
                { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
                {
                    rel: 'preconnect',
                    href: 'https://fonts.gstatic.com',
                    crossorigin: 'anonymous',
                },
                {
                    rel: 'stylesheet',
                    href: 'https://fonts.googleapis.com/css2?family=Fredoka:wght@400;600;700&family=Nunito:wght@400;600;700&display=swap',
                    media: 'print',
                    onload: "this.media='all'",
                },
                // Font loading optimization - print trick for non-blocking
                {
                    rel: 'stylesheet',
                    href: 'https://hangeul.pstatic.net/hangeul_static/css/nanum-square.css',
                    media: 'print',
                    onload: "this.media='all'",
                },
            ],
            script: [
                {
                    type: 'application/ld+json',
                    innerHTML: JSON.stringify({
                        '@context': 'https://schema.org',
                        '@type': 'WebApplication',
                        name: '고고퀴즈킹',
                        alternateName: 'GoGoQuizKing',
                        url: 'https://www.gogoquizking.net',
                        description:
                            '친구들과 실시간 퀴즈 대결! 상식 퀴즈, OX 퀴즈, 객관식 퀴즈 등 다양한 퀴즈를 무료로 즐기세요.',
                        applicationCategory: 'GameApplication',
                        operatingSystem: 'Web',
                        offers: {
                            '@type': 'Offer',
                            price: '0',
                            priceCurrency: 'KRW',
                        },
                        author: {
                            '@type': 'Organization',
                            name: 'GoGoQuizKing Team',
                        },
                        inLanguage: 'ko',
                    }),
                },
            ],
        },
    },

    runtimeConfig: {
        // 서버 전용 (클라이언트에 노출되지 않음) - 절대 public 아래에 두지 말 것
        // 환경변수: SUPABASE_SERVICE_ROLE_KEY / GEMINI_API_KEY (또는 NUXT_SUPABASE_SERVICE_ROLE_KEY / NUXT_GEMINI_API_KEY)
        supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
        geminiApiKey: process.env.GEMINI_API_KEY || '',
        quizAutomationSecret: process.env.QUIZ_AUTOMATION_SECRET || '',
        public: {
            supabaseUrl: process.env.SUPABASE_URL,
            supabaseKey: process.env.SUPABASE_KEY,
            apiTimeout: '',
            triviaApi: '',
            supabaseStorage: '',
            cdnBase: '',
            gtmId: process.env.NUXT_PUBLIC_GTM_ID || '',
            gaId: process.env.NUXT_PUBLIC_GA_ID || '',
            siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'https://www.gogoquizking.net',
        },
    },

    components: [
        {
            path: '~/components',
            pathPrefix: false,
        },
    ],
    css: ['~/assets/scss/styles.scss'],
    routeRules,
    modules: [
        '@nuxt/eslint',
        'nuxt-time',
        'nuxt-vitalizer',
        '@nuxt/image',
        'dayjs-nuxt',
        '@pinia/nuxt',
        'pinia-plugin-persistedstate/nuxt',
        '@nuxtjs/seo',
        'nuxt-quasar-ui',
        '@nuxtjs/supabase',
        '@vite-pwa/nuxt',
    ],
    supabase: {
        // @nuxtjs/supabase 모듈은 기본적으로 SUPABASE_URL, SUPABASE_KEY 환경변수를 사용
        // 또는 NUXT_PUBLIC_SUPABASE_URL, NUXT_PUBLIC_SUPABASE_KEY도 지원
        redirect: false, // OAuth 등 리다이렉트 자동 처리 끌지 여부
        redirectOptions: {
            login: '/login',
            callback: '/confirm',
        },
    },
    dayjs: {
        locales: ['ko'],
        defaultLocale: 'ko',
        plugins: ['relativeTime'],
    },
    quasar: {
        plugins: ['Notify', 'Dialog'],
        sassVariables: '~/assets/scss/quasar-variables.scss',
        quietSassWarnings: true,
        lang: 'en-US',
        iconSet: 'material-icons',
        config: {},
        extras: {
            font: null,
            fontIcons: ['material-icons'],
            svgIcons: [],
            animations: [],
        },
    },
    image: {
        // 외부 이미지 도메인 허용
        domains: ['k.kakaocdn.net', 't1.kakaocdn.net', 'img1.kakaocdn.net'],
        // 외부 이미지는 최적화 없이 그대로 사용
        provider: 'ipx',
        ipx: {
            // 외부 이미지에 대한 최적화 비활성화 (CORS 문제 방지)
            modifiers: {
                format: 'webp',
                quality: 80,
            },
        },
    },
    pwa: {
        registerType: 'autoUpdate',
        manifest: false, // 수동으로 생성한 manifest.webmanifest 사용
        strategies: 'generateSW',
        injectRegister: 'auto',
        workbox: {
            globPatterns: ['**/*.{js,css,png,svg,ico,woff2}'],
            // navigateFallback 완전 비활성화
            navigateFallback: null,
            // HTML 파일은 precache하지 않음 (SSR 앱이므로)
            globIgnores: ['**/*.html'],
            runtimeCaching: [
                // 공개 스토리지 이미지만 캐시한다. REST/RPC/auth 응답은 개인 데이터(JWT 포함 요청)를
                // 포함할 수 있어 SW 캐시에 저장하지 않는다. (기존 'supabase-cache'는 register-sw에서 삭제)
                {
                    urlPattern: /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/.*/i,
                    handler: 'StaleWhileRevalidate',
                    options: {
                        cacheName: 'supabase-public-storage-cache',
                        expiration: {
                            maxEntries: 60,
                            maxAgeSeconds: 60 * 60 * 24 * 7,
                        },
                        cacheableResponse: {
                            statuses: [200],
                        },
                    },
                },
                {
                    urlPattern: /^https:\/\/.*kakaocdn\.net\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                        cacheName: 'kakao-image-cache',
                        expiration: {
                            maxEntries: 50,
                            maxAgeSeconds: 60 * 60 * 24 * 7,
                        },
                        cacheableResponse: {
                            statuses: [0, 200],
                        },
                    },
                },
                {
                    urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
                    handler: 'CacheFirst',
                    options: {
                        cacheName: 'google-fonts-cache',
                        expiration: {
                            maxEntries: 30,
                            maxAgeSeconds: 60 * 60 * 24 * 365,
                        },
                        cacheableResponse: {
                            statuses: [0, 200],
                        },
                    },
                },
            ],
        },
        client: {
            installPrompt: true,
        },
        includeAssets: ['favicon.ico', 'icons/*.png'],
        devOptions: {
            enabled: true,
            suppressWarnings: true,
            type: 'module',
        },
    },
    sourcemap: false,
    nitro: {
        // Vercel 배포 시 자동 감지되지만, 명시적으로 설정
        preset: process.env.VERCEL ? 'vercel' : 'node-server',
        minify: true,
        compressPublicAssets: true,
        esbuild: {
            options: {
                target: 'esnext',
            },
        },
        prerender: {
            crawlLinks: true,
        },
    },

    vite: {
        build: {
            cssCodeSplit: true,
            cssMinify: 'lightningcss',
            minify: 'terser',
            terserOptions: {
                compress: {
                    drop_console: true,
                    drop_debugger: true,
                },
            },
            rollupOptions: {
                output: {
                    manualChunks: {
                        quasar: ['quasar'],
                        supabase: ['@supabase/supabase-js'],
                        pinia: ['pinia'],
                        'vue-core': ['vue', 'vue-router'],
                    },
                },
            },
        },
        css: {
            devSourcemap: false,
            preprocessorOptions: {
                scss: {
                    additionalData: '@use "~/assets/scss/_variables.scss" as *;',
                },
            },
        },
        optimizeDeps: {
            include: ['vue', 'vue-router', 'pinia', 'quasar'],
        },
    },

    vitalizer: {
        disableStylesheets: false,
        disablePrefetchLinks: true,
    },

    features: {
        inlineStyles: false,
    },

    experimental: {
        payloadExtraction: true,
        renderJsonPayloads: true,
        componentIslands: true,
        viewTransition: true,
        asyncContext: true,
    },

    build: {
        analyze: false,
    },

    compatibilityDate: '2024-11-01',
    devServer: {
        port: 3010,
    },
    devtools: {
        enabled: true,
        timeline: {
            enabled: true,
        },
        vscode: {
            enabled: false,
        },
    },
});
