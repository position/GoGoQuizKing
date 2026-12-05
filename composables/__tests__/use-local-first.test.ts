import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
    MAX_OUTBOX_FAILURES,
    flushQuizAttemptOutbox,
    isPermanentSyncError,
    queueQuizAttempt,
    syncQuizAttempt,
    type QuizAttemptOutboxItem,
} from '../use-local-first';

const USER = 'user-1';

function makeAttempt(overrides: Partial<QuizAttemptOutboxItem> = {}): QuizAttemptOutboxItem {
    return {
        id: crypto.randomUUID(),
        userId: USER,
        quizId: 'quiz-1',
        score: 3,
        totalQuestions: 5,
        timeSpent: 20,
        answers: { q1: 'a' },
        consecutiveCorrect: 2,
        category: 'general',
        completedAt: new Date().toISOString(),
        ...overrides,
    };
}

function makeSupabase(rpc: (...args: unknown[]) => unknown) {
    return { rpc: vi.fn(rpc) } as unknown as SupabaseClient<any> & { rpc: ReturnType<typeof vi.fn> };
}

const okResult = {
    data: [{ processed: true, base_points: 30, bonus_points: 5, new_badges: [{ badge_id: 'b1' }] }],
    error: null,
};

async function pendingIds(supabase: SupabaseClient<any>, userId: string) {
    // 모든 항목을 한 번 더 flush 하지 않고 확인하기 위해 rpc 를 항상 실패시키는 클라이언트로 조회하지 않고,
    // 성공 응답으로 flush 하여 남아 있던 항목 수를 센다.
    const probe = makeSupabase(async () => okResult);
    const result = await flushQuizAttemptOutbox(probe, userId);
    void supabase;
    return result.syncedCount;
}

beforeEach(async () => {
    // outbox 비우기: 성공 응답으로 모두 flush
    await flushQuizAttemptOutbox(makeSupabase(async () => okResult), USER);
    await flushQuizAttemptOutbox(makeSupabase(async () => okResult), 'user-2');
});

describe('isPermanentSyncError', () => {
    it('treats raised exceptions, permission and constraint errors as permanent', () => {
        expect(isPermanentSyncError({ code: 'P0001' })).toBe(true);
        expect(isPermanentSyncError({ code: '42501' })).toBe(true);
        expect(isPermanentSyncError({ code: '23503' })).toBe(true);
        expect(isPermanentSyncError({ code: '22023' })).toBe(true);
    });

    it('treats network / missing function errors as transient', () => {
        expect(isPermanentSyncError(new Error('Failed to fetch'))).toBe(false);
        expect(isPermanentSyncError({ code: 'PGRST202' })).toBe(false);
        expect(isPermanentSyncError(null)).toBe(false);
    });
});

describe('syncQuizAttempt', () => {
    it('maps the RPC result and removes the outbox item', async () => {
        const item = makeAttempt();
        await queueQuizAttempt(item);
        const supabase = makeSupabase(async () => okResult);

        const result = await syncQuizAttempt(supabase, item);

        expect(result).toMatchObject({ processed: true, earnedPoints: 30, bonusPoints: 5 });
        expect(result.newBadges).toHaveLength(1);
        expect(await pendingIds(supabase, USER)).toBe(0);
    });

    it('keeps the item when the RPC fails', async () => {
        const item = makeAttempt();
        await queueQuizAttempt(item);
        const failing = makeSupabase(async () => ({ data: null, error: { code: 'X', message: 'boom' } }));

        await expect(syncQuizAttempt(failing, item)).rejects.toBeTruthy();
        expect(await pendingIds(failing, USER)).toBe(1);
    });
});

describe('flushQuizAttemptOutbox', () => {
    it('syncs only the current user items and leaves other users untouched', async () => {
        await queueQuizAttempt(makeAttempt());
        await queueQuizAttempt(makeAttempt({ userId: 'user-2' }));
        const supabase = makeSupabase(async () => okResult);

        const result = await flushQuizAttemptOutbox(supabase, USER);

        expect(result.syncedCount).toBe(1);
        expect(supabase.rpc).toHaveBeenCalledTimes(1);
        expect(await pendingIds(supabase, 'user-2')).toBe(1);
    });

    it('deduplicates concurrent flushes into a single run', async () => {
        await queueQuizAttempt(makeAttempt());
        const supabase = makeSupabase(async () => okResult);

        const [a, b] = await Promise.all([
            flushQuizAttemptOutbox(supabase, USER),
            flushQuizAttemptOutbox(supabase, USER),
        ]);

        expect(a).toBe(b);
        expect(supabase.rpc).toHaveBeenCalledTimes(1);
    });

    it('drops items that fail permanently', async () => {
        await queueQuizAttempt(makeAttempt());
        const supabase = makeSupabase(async () => ({
            data: null,
            error: { code: 'P0001', message: 'Quiz not found' },
        }));

        const result = await flushQuizAttemptOutbox(supabase, USER);

        expect(result.syncedCount).toBe(0);
        expect(await pendingIds(supabase, USER)).toBe(0);
    });

    it('keeps transient failures and drops them after too many retries', async () => {
        await queueQuizAttempt(makeAttempt());
        const failing = makeSupabase(async () => {
            throw new Error('Failed to fetch');
        });

        for (let i = 0; i < MAX_OUTBOX_FAILURES - 1; i++) {
            await flushQuizAttemptOutbox(failing, USER);
        }
        // 아직 남아 있어야 함 (성공 클라이언트로 확인하면 소진되므로 rpc 호출 횟수로 검증)
        expect(failing.rpc).toHaveBeenCalledTimes(MAX_OUTBOX_FAILURES - 1);

        await flushQuizAttemptOutbox(failing, USER); // 마지막 실패 → 폐기
        const ok = makeSupabase(async () => okResult);
        expect((await flushQuizAttemptOutbox(ok, USER)).syncedCount).toBe(0);
    });

    it('discards items older than the max age', async () => {
        const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
        await queueQuizAttempt(makeAttempt({ completedAt: old }));
        const supabase = makeSupabase(async () => okResult);

        const result = await flushQuizAttemptOutbox(supabase, USER);

        expect(result.syncedCount).toBe(0);
        expect(supabase.rpc).not.toHaveBeenCalled();
    });
});

describe('queueQuizAttempt', () => {
    it('returns false instead of throwing when storage fails', async () => {
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
            throw new DOMException('quota', 'QuotaExceededError');
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        await expect(queueQuizAttempt(makeAttempt())).resolves.toBe(false);

        spy.mockRestore();
        warn.mockRestore();
    });
});
