import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/models/database.types';
import type { NewlyEarnedBadge } from '@/models/badge';
import type { Question, Quiz, QuizPlayState, QuizWithAuthor } from '@/models/quiz';

const DATABASE_NAME = 'gogoquizking-local';
const DATABASE_VERSION = 1;

const STORES = {
    quizBundles: 'quiz-bundles',
    quizLists: 'quiz-lists',
    playProgress: 'play-progress',
    attemptOutbox: 'attempt-outbox',
} as const;

export interface CachedQuizBundle {
    quizId: string;
    quiz: Quiz;
    questions: Question[];
    cachedAt: string;
}

interface CachedQuizList {
    key: string;
    quizzes: QuizWithAuthor[];
    cachedAt: string;
}

export interface SavedQuizProgress {
    quizId: string;
    quizUpdatedAt: string;
    state: QuizPlayState;
    savedAt: string;
}

export interface QuizAttemptOutboxItem {
    id: string;
    userId: string;
    quizId: string;
    score: number;
    totalQuestions: number;
    timeSpent: number;
    answers: Record<string, string>;
    consecutiveCorrect: number;
    category: string;
    completedAt: string;
    /** 동기화 실패 횟수 (영구 실패 항목 폐기 판단용) */
    failedAttempts?: number;
}

/** 이 횟수만큼 실패한 outbox 항목은 폐기한다. */
export const MAX_OUTBOX_FAILURES = 10;
/** 이 기간이 지난 outbox 항목은 폐기한다. (계정 전환 등으로 영구 잔류 방지) */
export const OUTBOX_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface QuizAttemptSyncResult {
    processed: boolean;
    earnedPoints: number;
    bonusPoints: number;
    newBadges: NewlyEarnedBadge[];
}

export interface QuizOutboxFlushResult {
    syncedCount: number;
    newBadges: NewlyEarnedBadge[];
}

function canUseIndexedDb(): boolean {
    return typeof window !== 'undefined' && 'indexedDB' in window;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
    if (!canUseIndexedDb()) {
        return Promise.reject(new Error('IndexedDB is unavailable'));
    }

    if (databasePromise) return databasePromise;

    databasePromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = (event) => {
            const database = request.result;
            // 스키마 변경 시 DATABASE_VERSION 을 올리고 아래에 `if (oldVersion < N)` 블록을 추가한다.
            const oldVersion = event.oldVersion;
            if (oldVersion < 1) {
                for (const storeName of Object.values(STORES)) {
                    if (!database.objectStoreNames.contains(storeName)) {
                        const keyPath =
                            storeName === STORES.quizLists
                                ? 'key'
                                : storeName === STORES.attemptOutbox
                                  ? 'id'
                                  : 'quizId';
                        database.createObjectStore(storeName, { keyPath });
                    }
                }
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
            databasePromise = null;
            reject(request.error);
        };
        request.onblocked = () => {
            databasePromise = null;
            reject(new Error('IndexedDB upgrade is blocked'));
        };
    });

    return databasePromise;
}

async function getRecord<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
    if (!canUseIndexedDb()) return null;
    const database = await openDatabase();
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(key);
    return (await requestToPromise(request)) ?? null;
}

async function getAllRecords<T>(storeName: string): Promise<T[]> {
    if (!canUseIndexedDb()) return [];
    const database = await openDatabase();
    const request = database.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    return (await requestToPromise(request)) ?? [];
}

async function putRecord<T>(storeName: string, value: T): Promise<void> {
    if (!canUseIndexedDb()) return;
    const database = await openDatabase();
    const request = database.transaction(storeName, 'readwrite').objectStore(storeName).put(value);
    await requestToPromise(request);
}

async function deleteRecord(storeName: string, key: IDBValidKey): Promise<void> {
    if (!canUseIndexedDb()) return;
    const database = await openDatabase();
    const request = database.transaction(storeName, 'readwrite').objectStore(storeName).delete(key);
    await requestToPromise(request);
}

export function isOnline(): boolean {
    return typeof navigator === 'undefined' || navigator.onLine;
}

export async function getCachedQuizList(key = 'public-recent'): Promise<QuizWithAuthor[]> {
    try {
        return (await getRecord<CachedQuizList>(STORES.quizLists, key))?.quizzes ?? [];
    } catch (error) {
        console.warn('Failed to read the local quiz list:', error);
        return [];
    }
}

export async function cacheQuizList(
    quizzes: QuizWithAuthor[],
    key = 'public-recent',
): Promise<void> {
    try {
        await putRecord<CachedQuizList>(STORES.quizLists, {
            key,
            quizzes,
            cachedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.warn('Failed to cache the quiz list:', error);
    }
}

export async function getCachedQuizBundle(quizId: string): Promise<CachedQuizBundle | null> {
    try {
        return await getRecord<CachedQuizBundle>(STORES.quizBundles, quizId);
    } catch (error) {
        console.warn('Failed to read the cached quiz:', error);
        return null;
    }
}

export async function cacheQuizBundle(quiz: Quiz, questions: Question[]): Promise<void> {
    try {
        await putRecord<CachedQuizBundle>(STORES.quizBundles, {
            quizId: quiz.id,
            quiz,
            questions,
            cachedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.warn('Failed to cache the quiz:', error);
    }
}

export async function getSavedQuizProgress(quizId: string): Promise<SavedQuizProgress | null> {
    try {
        return await getRecord<SavedQuizProgress>(STORES.playProgress, quizId);
    } catch (error) {
        console.warn('Failed to read quiz progress:', error);
        return null;
    }
}

export async function saveQuizProgress(progress: SavedQuizProgress): Promise<void> {
    try {
        await putRecord<SavedQuizProgress>(STORES.playProgress, progress);
    } catch (error) {
        console.warn('Failed to save quiz progress:', error);
    }
}

export async function deleteQuizProgress(quizId: string): Promise<void> {
    try {
        await deleteRecord(STORES.playProgress, quizId);
    } catch (error) {
        console.warn('Failed to delete quiz progress:', error);
    }
}

/**
 * 완료 결과를 로컬 outbox에 저장한다.
 * 시크릿 모드/용량 초과 등으로 저장이 실패해도 throw 하지 않고 false 를 반환해,
 * 호출자가 온라인이면 곧바로 서버 동기화를 시도할 수 있게 한다.
 */
export async function queueQuizAttempt(item: QuizAttemptOutboxItem): Promise<boolean> {
    try {
        await putRecord<QuizAttemptOutboxItem>(STORES.attemptOutbox, item);
        return true;
    } catch (error) {
        console.warn('Failed to queue the quiz attempt locally:', error);
        return false;
    }
}

/**
 * 재시도해도 성공할 수 없는 서버 오류인지 판별한다.
 * (규칙 위반/잘못된 입력/권한 없음/존재하지 않는 퀴즈 등)
 */
export function isPermanentSyncError(error: unknown): boolean {
    const code = (error as { code?: string } | null)?.code;
    if (!code) return false;
    return code === 'P0001' || code === '42501' || code.startsWith('22') || code.startsWith('23');
}

export async function syncQuizAttempt(
    supabase: SupabaseClient<Database>,
    item: QuizAttemptOutboxItem,
): Promise<QuizAttemptSyncResult> {
    const { data, error } = await supabase.rpc('sync_quiz_attempt', {
        p_attempt_id: item.id,
        p_user_id: item.userId,
        p_quiz_id: item.quizId,
        p_score: item.score,
        p_total_questions: item.totalQuestions,
        p_time_spent: item.timeSpent,
        p_answers: item.answers,
        p_consecutive_correct: item.consecutiveCorrect,
        p_category: item.category,
        p_completed_at: item.completedAt,
    });

    if (error) throw error;

    const result = data?.[0];
    if (!result) throw new Error('Quiz attempt sync returned no result');
    await deleteRecord(STORES.attemptOutbox, item.id);

    return {
        processed: result?.processed ?? false,
        earnedPoints: result?.base_points ?? 0,
        bonusPoints: result?.bonus_points ?? 0,
        newBadges: Array.isArray(result.new_badges)
            ? (result.new_badges as unknown as NewlyEarnedBadge[])
            : [],
    };
}

let flushPromise: Promise<QuizOutboxFlushResult> | null = null;

export function flushQuizAttemptOutbox(
    supabase: SupabaseClient<Database>,
    userId: string,
): Promise<QuizOutboxFlushResult> {
    if (flushPromise) return flushPromise;

    flushPromise = (async () => {
        if (!isOnline()) return { syncedCount: 0, newBadges: [] };

        const attempts = await getAllRecords<QuizAttemptOutboxItem>(STORES.attemptOutbox);
        let syncedCount = 0;
        const newBadges: NewlyEarnedBadge[] = [];
        const now = Date.now();

        for (const attempt of attempts) {
            // 너무 오래된 항목은 계정과 무관하게 폐기
            const age = now - new Date(attempt.completedAt).getTime();
            if (Number.isFinite(age) && age > OUTBOX_MAX_AGE_MS) {
                await deleteRecord(STORES.attemptOutbox, attempt.id).catch(() => undefined);
                continue;
            }
            // 다른 계정 항목은 해당 계정으로 로그인했을 때 처리
            if (attempt.userId !== userId) continue;

            try {
                const result = await syncQuizAttempt(supabase, attempt);
                newBadges.push(...result.newBadges);
                syncedCount++;
            } catch (error) {
                const failedAttempts = (attempt.failedAttempts ?? 0) + 1;
                if (isPermanentSyncError(error) || failedAttempts >= MAX_OUTBOX_FAILURES) {
                    console.warn(`Dropping unsyncable quiz attempt ${attempt.id}:`, error);
                    await deleteRecord(STORES.attemptOutbox, attempt.id).catch(() => undefined);
                } else {
                    console.warn(`Failed to sync queued quiz attempt ${attempt.id}:`, error);
                    await putRecord<QuizAttemptOutboxItem>(STORES.attemptOutbox, {
                        ...attempt,
                        failedAttempts,
                    }).catch(() => undefined);
                }
            }
        }

        return { syncedCount, newBadges };
    })().finally(() => {
        flushPromise = null;
    });

    return flushPromise;
}
