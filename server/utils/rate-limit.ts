import type { H3Event } from 'h3';

const buckets = new Map<string, number[]>();

/**
 * 인메모리 슬라이딩 윈도우 레이트리밋.
 * 서버리스(Vercel)에서는 인스턴스별로 카운트되므로 완전한 제한은 아니고 남용 완화용이다.
 * 엄격한 제한이 필요하면 Upstash/Redis 등 공유 저장소로 교체할 것.
 */
export function rateLimit(event: H3Event, key: string, limit: number, windowMs: number) {
    const now = Date.now();
    const bucketKey = `${key}`;
    const hits = (buckets.get(bucketKey) ?? []).filter((t) => now - t < windowMs);
    if (hits.length >= limit) {
        const retryAfter = Math.ceil((windowMs - (now - hits[0]!)) / 1000);
        setResponseHeader(event, 'Retry-After', retryAfter);
        throw createError({ statusCode: 429, statusMessage: 'Too Many Requests' });
    }
    hits.push(now);
    buckets.set(bucketKey, hits);

    if (buckets.size > 5000) {
        for (const [k, v] of buckets) {
            if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
        }
    }
}
