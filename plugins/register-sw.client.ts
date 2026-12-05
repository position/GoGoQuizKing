/**
 * PWA 서비스워커 플러그인
 * 프로덕션 빌드에서만 서비스워커가 등록됩니다.
 * @vite-pwa/nuxt 모듈이 서비스워커를 자동으로 등록합니다.
 */
export default defineNuxtPlugin(() => {
    if (typeof window === 'undefined') return;
});
