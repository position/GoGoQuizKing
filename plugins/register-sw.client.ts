/**
 * PWA 서비스워커 플러그인
 * 프로덕션 빌드에서만 서비스워커가 등록됩니다.
 * @vite-pwa/nuxt 모듈이 서비스워커를 자동으로 등록합니다.
 *
 * 과거 버전은 Supabase API 응답(인증 요청 포함)을 'supabase-cache'에 저장했다.
 * 개인 데이터가 브라우저에 남지 않도록 기존 캐시를 한 번 정리한다.
 */
export default defineNuxtPlugin(() => {
    if (typeof window === 'undefined' || !('caches' in window)) return;
    caches.delete('supabase-cache').catch(() => {});
});
