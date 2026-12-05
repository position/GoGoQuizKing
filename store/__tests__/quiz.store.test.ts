import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

// Nuxt 자동 임포트 전역(import 평가 전에 필요)
vi.hoisted(() => {
    (globalThis as Record<string, unknown>).piniaPluginPersistedstate = {
        sessionStorage: () => undefined,
    };
});

// 로컬 우선 레이어는 IndexedDB/네트워크에 의존하므로 모킹한다.
const localFirst = vi.hoisted(() => ({
    cacheQuizBundle: vi.fn(),
    cacheQuizList: vi.fn(),
    deleteQuizProgress: vi.fn().mockResolvedValue(undefined),
    getCachedQuizBundle: vi.fn(),
    getCachedQuizList: vi.fn(),
    getSavedQuizProgress: vi.fn(),
    isOnline: vi.fn().mockReturnValue(false),
    queueQuizAttempt: vi.fn().mockResolvedValue(true),
    saveQuizProgress: vi.fn().mockResolvedValue(undefined),
    syncQuizAttempt: vi.fn(),
}));
vi.mock('@/composables/use-local-first', () => localFirst);
vi.mock('@/helper/message', () => ({
    ToastMessage: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const getSession = vi.fn();
vi.stubGlobal('useSupabaseClient', () => ({
    auth: { getSession },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
}));

import { useQuizStore } from '../quiz.store';
import type { Question, Quiz, QuizWithAuthor } from '@/models/quiz';

const quiz = { id: 'quiz-1', category: 'general', updated_at: 'v1' } as unknown as Quiz;

function question(id: string, correct: string): Question {
    return {
        id,
        question_text: id,
        question_type: 'multiple',
        correct_answer: correct,
        options: ['a', 'b', 'c'],
    } as unknown as Question;
}

function listQuiz(over: Partial<QuizWithAuthor>): QuizWithAuthor {
    return {
        id: Math.random().toString(),
        title: 't',
        description: '',
        category: 'general',
        difficulty: 'easy',
        grade_level: null,
        play_count: 0,
        created_at: '2026-01-01T00:00:00Z',
        ...over,
    } as unknown as QuizWithAuthor;
}

describe('quiz.store 풀이 진행', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
        localFirst.isOnline.mockReturnValue(false);
        localFirst.queueQuizAttempt.mockResolvedValue(true);
        getSession.mockResolvedValue({ data: { session: null } });
    });

    function startedStore(questions: Question[]) {
        const store = useQuizStore();
        store.playState = {
            quiz,
            questions,
            currentIndex: 0,
            answers: {},
            startTime: Date.now() - 5000,
            isCompleted: false,
        };
        return store;
    }

    it('다음/이전 문제 이동은 범위를 벗어나지 않는다', () => {
        const store = startedStore([question('q1', 'a'), question('q2', 'a')]);
        store.prevQuestion();
        expect(store.playState.currentIndex).toBe(0);
        store.nextQuestion();
        store.nextQuestion();
        expect(store.playState.currentIndex).toBe(1);
        expect(store.isLastQuestion).toBe(true);
        expect(store.currentQuestion?.id).toBe('q2');
    });

    it('답변 제출과 이동 시 진행 상황을 로컬에 저장한다', () => {
        const store = startedStore([question('q1', 'a'), question('q2', 'a')]);
        store.submitAnswer('q1', 'b');
        store.nextQuestion();
        expect(store.playState.answers).toEqual({ q1: 'b' });
        expect(localFirst.saveQuizProgress).toHaveBeenCalledTimes(2);
    });

    it('완료된 풀이는 진행 저장을 하지 않는다', async () => {
        const store = startedStore([question('q1', 'a')]);
        store.playState.isCompleted = true;
        await store.persistPlayProgress();
        expect(localFirst.saveQuizProgress).not.toHaveBeenCalled();
    });

    it('completeQuiz가 점수·정답 목록을 계산한다 (비로그인)', async () => {
        const store = startedStore([question('q1', 'a'), question('q2', 'b'), question('q3', 'c')]);
        store.submitAnswer('q1', 'a');
        store.submitAnswer('q2', 'x');
        store.submitAnswer('q3', 'c');

        const result = await store.completeQuiz();

        expect(result?.score).toBe(2);
        expect(result?.totalQuestions).toBe(3);
        expect(result?.correctAnswers).toEqual(['q1', 'q3']);
        expect(result?.syncStatus).toBe('synced');
        expect(localFirst.queueQuizAttempt).not.toHaveBeenCalled();
        expect(localFirst.deleteQuizProgress).toHaveBeenCalledWith('quiz-1');
    });

    it('로그인 사용자는 outbox에 최대 연속 정답과 함께 기록하고, 오프라인이면 pending', async () => {
        getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
        const store = startedStore([
            question('q1', 'a'),
            question('q2', 'a'),
            question('q3', 'x'),
            question('q4', 'a'),
        ]);
        ['q1', 'q2', 'q4'].forEach((id) => store.submitAnswer(id, 'a'));
        store.submitAnswer('q3', 'a'); // 오답

        const result = await store.completeQuiz();

        const attempt = localFirst.queueQuizAttempt.mock.calls[0][0];
        expect(attempt).toMatchObject({
            userId: 'u1',
            quizId: 'quiz-1',
            score: 3,
            consecutiveCorrect: 2,
            totalQuestions: 4,
        });
        expect(localFirst.syncQuizAttempt).not.toHaveBeenCalled();
        expect(result?.syncStatus).toBe('pending');
    });

    it('동기화 실패 시 예외 없이 pending으로 돌려준다', async () => {
        getSession.mockRejectedValue(new Error('network'));
        const store = startedStore([question('q1', 'a')]);
        const result = await store.completeQuiz();
        expect(result?.syncStatus).toBe('pending');
    });

    it('resetPlay는 진행 상태를 초기화한다', () => {
        const store = startedStore([question('q1', 'a')]);
        store.submitAnswer('q1', 'a');
        store.resetPlay();
        expect(store.playState.quiz).toBeNull();
        expect(store.playState.answers).toEqual({});
        expect(store.currentQuestion).toBeNull();
        expect(store.progress).toBe(0);
    });
});

describe('quiz.store 필터/정렬', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
    });

    it('카테고리·난이도·검색어로 필터링한다', () => {
        const store = useQuizStore();
        store.quizzes = [
            listQuiz({ title: '수도 퀴즈', category: 'general', difficulty: 'easy' }),
            listQuiz({ title: '과학 퀴즈', category: 'science', difficulty: 'hard' }),
        ];
        store.setFilter({ category: 'science' });
        expect(store.filteredQuizzes.map((q) => q.title)).toEqual(['과학 퀴즈']);
        store.resetFilter();
        store.setFilter({ searchQuery: '수도' });
        expect(store.filteredQuizzes.map((q) => q.title)).toEqual(['수도 퀴즈']);
    });

    it('play_count·created_at 정렬, null은 뒤로 보낸다', () => {
        const store = useQuizStore();
        store.quizzes = [
            listQuiz({ title: 'a', play_count: 1, created_at: '2026-01-01T00:00:00Z' }),
            listQuiz({ title: 'b', play_count: 9, created_at: '2026-03-01T00:00:00Z' }),
            listQuiz({ title: 'c', play_count: null as unknown as number }),
        ];
        store.setFilter({ sortBy: 'play_count', sortOrder: 'desc' });
        expect(store.filteredQuizzes.map((q) => q.title)).toEqual(['c', 'b', 'a']);
        store.setFilter({ sortBy: 'play_count', sortOrder: 'asc' });
        expect(store.filteredQuizzes.map((q) => q.title)).toEqual(['a', 'b', 'c']);
        store.setFilter({ sortBy: 'created_at', sortOrder: 'desc' });
        expect(store.filteredQuizzes[0].title).toBe('b');
    });
});
