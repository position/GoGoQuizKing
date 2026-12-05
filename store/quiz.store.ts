import { defineStore } from 'pinia';
import type {
    Quiz,
    Question,
    QuizFormData,
    QuizListFilter,
    QuizWithAuthor,
    QuizPlayState,
    QuizResultData,
} from '@/models/quiz';
import { DEFAULT_QUIZ_FILTER } from '@/models/quiz';
import { ToastMessage } from '@/helper/message';
import type { Database } from '@/models/database.types';
import {
    cacheQuizBundle,
    cacheQuizList,
    deleteQuizProgress,
    getCachedQuizBundle,
    getCachedQuizList,
    getSavedQuizProgress,
    isOnline,
    queueQuizAttempt,
    saveQuizProgress,
    syncQuizAttempt,
    type QuizAttemptOutboxItem,
} from '@/composables/use-local-first';

interface QuizStoreState {
    // 퀴즈 목록
    quizzes: QuizWithAuthor[];
    myQuizzes: Quiz[];
    isLoading: boolean;
    error: string | null;

    // 페이지네이션
    pagination: {
        page: number;
        pageSize: number;
        hasMore: boolean;
    };

    // 필터
    filter: QuizListFilter;

    // 현재 퀴즈
    currentQuiz: Quiz | null;
    currentQuestions: Question[];

    // 플레이 상태
    playState: QuizPlayState;
}

const initialPlayState: QuizPlayState = {
    quiz: null,
    questions: [],
    currentIndex: 0,
    answers: {},
    startTime: 0,
    isCompleted: false,
};

// 공통 정렬 헬퍼: null/undefined, 문자열, 숫자/Date를 안전하게 비교
function compareValues<T>(
    a: T | null | undefined,
    b: T | null | undefined,
    order: 'asc' | 'desc' = 'asc',
): number {
    if (a == null && b == null) {
        return 0;
    }
    if (a == null) {
        return order === 'asc' ? 1 : -1;
    }
    if (b == null) {
        return order === 'asc' ? -1 : 1;
    }

    if (typeof a === 'string' && typeof b === 'string') {
        return order === 'asc' ? a.localeCompare(b) : b.localeCompare(a);
    }

    // number, Date 등은 <, > 비교 사용 (Date는 타임스탬프로 변환)
    const toComparable = (v: unknown): number | boolean =>
        v instanceof Date ? v.getTime() : (v as number | boolean);
    const aVal = toComparable(a);
    const bVal = toComparable(b);

    if (aVal < bVal) {
        return order === 'asc' ? -1 : 1;
    }
    if (aVal > bVal) {
        return order === 'asc' ? 1 : -1;
    }
    return 0;
}

export const useQuizStore = defineStore('quiz', {
    state: (): QuizStoreState => ({
        quizzes: [],
        myQuizzes: [],
        isLoading: false,
        error: null,
        pagination: {
            page: 0,
            pageSize: 12,
            hasMore: true,
        },
        filter: { ...DEFAULT_QUIZ_FILTER },
        currentQuiz: null,
        currentQuestions: [],
        playState: { ...initialPlayState },
    }),

    getters: {
        filteredQuizzes(state): QuizWithAuthor[] {
            let result = [...state.quizzes];

            // 카테고리 필터
            if (state.filter.category) {
                result = result.filter((q) => q.category === state.filter.category);
            }

            // 난이도 필터
            if (state.filter.difficulty) {
                result = result.filter((q) => q.difficulty === state.filter.difficulty);
            }

            // 학년 필터
            if (state.filter.gradeLevel) {
                result = result.filter((q) => q.grade_level === state.filter.gradeLevel);
            }

            // 검색어 필터
            if (state.filter.searchQuery) {
                const query = state.filter.searchQuery.toLowerCase();
                result = result.filter(
                    (q) =>
                        q.title.toLowerCase().includes(query) ||
                        q.description?.toLowerCase().includes(query),
                );
            }

            // 정렬
            result.sort((a, b) => {
                const { sortBy, sortOrder } = state.filter;

                // 필드별 타입에 맞는 비교 수행
                if (sortBy === 'title') {
                    return compareValues<string>(a.title, b.title, sortOrder);
                }

                if (sortBy === 'play_count') {
                    return compareValues<number>(a.play_count, b.play_count, sortOrder);
                }

                if (sortBy === 'created_at') {
                    return compareValues<string | Date>(a.created_at, b.created_at, sortOrder);
                }

                // 알 수 없는 sortBy가 들어온 경우 created_at 기준으로 정렬
                return compareValues<string | Date>(a.created_at, b.created_at, sortOrder);
            });

            return result;
        },

        currentQuestion(state): Question | null {
            if (state.playState.questions.length === 0) return null;
            return state.playState.questions[state.playState.currentIndex] || null;
        },

        progress(state): number {
            if (state.playState.questions.length === 0) return 0;
            return Math.round(
                (state.playState.currentIndex / state.playState.questions.length) * 100,
            );
        },

        isLastQuestion(state): boolean {
            return state.playState.currentIndex === state.playState.questions.length - 1;
        },
    },

    actions: {
        // 퀴즈 목록 불러오기 (페이지네이션 + 필터)
        async fetchQuizzesPaginated() {
            if (this.isLoading || !this.pagination.hasMore) return;

            this.isLoading = true;
            this.error = null;
            const cacheKey = `quiz-list:${JSON.stringify(this.filter)}`;
            let hydratedFromCache = false;

            try {
                if (this.pagination.page === 0) {
                    const cachedQuizzes = await getCachedQuizList(cacheKey);
                    if (cachedQuizzes.length > 0) {
                        hydratedFromCache = true;
                        this.quizzes = cachedQuizzes;
                        this.pagination.page = Math.ceil(
                            cachedQuizzes.length / this.pagination.pageSize,
                        );
                        this.pagination.hasMore = cachedQuizzes.length >= this.pagination.pageSize;

                        if (!isOnline()) return;
                    }
                }

                const supabase = useSupabaseClient<Database>();
                const from = hydratedFromCache
                    ? 0
                    : this.pagination.page * this.pagination.pageSize;
                const to = from + this.pagination.pageSize - 1;

                let query = supabase
                    .from('quizzes')
                    .select(
                        `
                        *,
                        profiles:created_by (
                            full_name,
                            avatar_url
                        )
                    `,
                    )
                    .eq('is_public', true);

                // 필터 적용
                if (this.filter.category) {
                    query = query.eq('category', this.filter.category);
                }

                if (this.filter.difficulty) {
                    query = query.eq('difficulty', this.filter.difficulty);
                }

                if (this.filter.gradeLevel) {
                    query = query.eq('grade_level', this.filter.gradeLevel);
                }

                // 검색 필터 (제목 또는 설명에서 검색)
                if (this.filter.searchQuery) {
                    const searchTerm = `%${this.filter.searchQuery}%`;
                    query = query.or(`title.ilike.${searchTerm},description.ilike.${searchTerm}`);
                }

                // 정렬
                const ascending = this.filter.sortOrder === 'asc';
                query = query.order(this.filter.sortBy, { ascending });

                // 페이지네이션
                const { data, error } = await query.range(from, to);

                if (error) {
                    console.error('Supabase error while fetching quizzes (paginated):', error);
                    if (this.quizzes.length === 0) {
                        this.error = '퀴즈 목록을 불러오는데 실패했습니다.';
                        ToastMessage.error(this.error);
                        this.pagination.hasMore = false;
                    }
                    return;
                }

                const newQuizzes = (data as QuizWithAuthor[]) || [];
                if (hydratedFromCache) {
                    const refreshedIds = new Set(newQuizzes.map((quiz) => quiz.id));
                    this.quizzes = [
                        ...newQuizzes,
                        ...this.quizzes.filter((quiz) => !refreshedIds.has(quiz.id)),
                    ];
                    this.pagination.page = Math.ceil(
                        this.quizzes.length / this.pagination.pageSize,
                    );
                } else {
                    this.quizzes = [...this.quizzes, ...newQuizzes];
                    this.pagination.page++;
                }
                this.pagination.hasMore = newQuizzes.length === this.pagination.pageSize;
                await cacheQuizList(this.quizzes, cacheKey);
            } catch (e) {
                console.error('Failed to fetch quizzes:', e);
                if (this.quizzes.length === 0) {
                    this.error = '퀴즈 목록을 불러오는데 실패했습니다.';
                    ToastMessage.error(this.error);
                }
            } finally {
                this.isLoading = false;
            }
        },

        // 퀴즈 목록 리셋 (필터 변경 시 호출)
        resetQuizzes() {
            this.quizzes = [];
            this.pagination.page = 0;
            this.pagination.hasMore = true;
        },

        // 퀴즈 목록 불러오기 (캐시 활용)
        async fetchQuizzes(forceRefresh = false) {
            // 이미 데이터가 있고 강제 새로고침이 아니면 스킵
            if (!forceRefresh && this.quizzes.length > 0) {
                return;
            }

            this.isLoading = true;
            this.error = null;

            try {
                const cachedQuizzes = await getCachedQuizList();
                if (cachedQuizzes.length > 0) {
                    this.quizzes = cachedQuizzes;
                    if (!isOnline()) return;
                }

                const supabase = useSupabaseClient<Database>();
                const { data, error } = await supabase
                    .from('quizzes')
                    .select(
                        `
                        id,
                        created_by,
                        title,
                        description,
                        category,
                        grade_level,
                        difficulty,
                        is_public,
                        play_count,
                        created_at,
                        updated_at,
                        profiles:created_by (
                            full_name,
                            avatar_url
                        )
                    `,
                    )
                    .eq('is_public', true)
                    .order('created_at', { ascending: false })
                    .limit(50); // 초기 로드 제한

                if (error) {
                    console.error('Supabase error while fetching quizzes:', error);
                    if (this.quizzes.length === 0) {
                        this.error = '퀴즈 목록을 불러오는데 실패했습니다.';
                        ToastMessage.error(this.error);
                    }
                    return;
                }

                this.quizzes = (data || []) as unknown as QuizWithAuthor[];
                await cacheQuizList(this.quizzes);
            } catch (e) {
                console.error('Failed to fetch quizzes:', e);
                if (this.quizzes.length === 0) {
                    this.error = '퀴즈 목록을 불러오는데 실패했습니다.';
                    ToastMessage.error(this.error);
                }
            } finally {
                this.isLoading = false;
            }
        },

        // 내 퀴즈 목록 불러오기
        async fetchMyQuizzes() {
            this.isLoading = true;
            this.error = null;

            try {
                const supabase = useSupabaseClient<Database>();
                const {
                    data: { session },
                } = await supabase.auth.getSession();
                const user = session?.user;

                if (!user) {
                    this.error = '로그인이 필요합니다.';
                    ToastMessage.error(this.error);
                    this.myQuizzes = [];
                    return;
                }

                const { data, error } = await supabase
                    .from('quizzes')
                    .select('*')
                    .eq('created_by', user.id)
                    .order('created_at', { ascending: false });

                if (error) {
                    console.error('Supabase error while fetching my quizzes:', error);
                    this.error = '내 퀴즈 목록을 불러오는데 실패했습니다.';
                    ToastMessage.error(this.error);
                    this.myQuizzes = [];
                    return;
                }
                this.myQuizzes = (data as Quiz[]) || [];
            } catch (e) {
                console.error('Failed to fetch my quizzes:', e);
                this.error = '내 퀴즈 목록을 불러오는데 실패했습니다.';
                ToastMessage.error(this.error);
            } finally {
                this.isLoading = false;
            }
        },

        // 퀴즈 상세 불러오기
        async fetchQuiz(quizId: string): Promise<boolean> {
            this.isLoading = true;
            this.error = null;

            try {
                const cachedBundle = await getCachedQuizBundle(quizId);
                if (cachedBundle) {
                    this.currentQuiz = cachedBundle.quiz;
                    this.currentQuestions = cachedBundle.questions;

                    if (isOnline()) void this.refreshQuizFromServer(quizId, true);
                    return true;
                }

                return await this.refreshQuizFromServer(quizId);
            } finally {
                this.isLoading = false;
            }
        },

        async refreshQuizFromServer(quizId: string, silent = false): Promise<boolean> {
            try {
                const supabase = useSupabaseClient<Database>();
                const [quizResult, questionsResult] = await Promise.all([
                    supabase.from('quizzes').select('*').eq('id', quizId).single(),
                    supabase
                        .from('quiz_questions')
                        .select('*')
                        .eq('quiz_id', quizId)
                        .order('order_index', { ascending: true }),
                ]);

                if (quizResult.error || questionsResult.error) {
                    throw quizResult.error || questionsResult.error;
                }

                const quiz = quizResult.data as Quiz;
                const questions = (questionsResult.data as Question[]) || [];
                this.currentQuiz = quiz;
                this.currentQuestions = questions;
                await cacheQuizBundle(quiz, questions);
                return true;
            } catch (e) {
                console.error('Failed to refresh quiz:', e);
                if (!silent) {
                    this.error = '퀴즈를 불러오는데 실패했습니다.';
                    ToastMessage.error(this.error);
                    this.currentQuiz = null;
                    this.currentQuestions = [];
                }
                return false;
            }
        },

        // 퀴즈 생성
        async createQuiz(formData: QuizFormData): Promise<string | null> {
            this.isLoading = true;
            this.error = null;

            try {
                const supabase = useSupabaseClient<Database>();
                const {
                    data: { user },
                } = await supabase.auth.getUser();

                if (!user) {
                    this.error = '로그인이 필요합니다.';
                    ToastMessage.error(this.error);
                    return null;
                }

                // 퀴즈 생성
                const { data: quiz, error: quizError } = await supabase
                    .from('quizzes')
                    .insert({
                        created_by: user.id,
                        title: formData.title,
                        description: formData.description,
                        category: formData.category,
                        grade_level: formData.grade_level,
                        difficulty: formData.difficulty,
                        is_public: formData.is_public,
                    })
                    .select()
                    .single();

                if (quizError) {
                    console.error('Supabase error while creating quiz:', quizError);
                    this.error = '퀴즈 생성에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return null;
                }

                // 문제 생성
                const questions = formData.questions.map((q, index) => ({
                    quiz_id: quiz.id,
                    question_type: q.question_type,
                    question_text: q.question_text,
                    question_image_url: q.question_image_url,
                    correct_answer: q.correct_answer,
                    options: q.options,
                    hint: q.hint,
                    order_index: index,
                }));

                const { error: questionsError } = await supabase
                    .from('quiz_questions')
                    .insert(questions);

                if (questionsError) {
                    console.error('Supabase error while creating quiz questions:', questionsError);
                    this.error = '퀴즈 생성에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return null;
                }

                // 퀴즈 생성 포인트 지급
                try {
                    await supabase.rpc('award_quiz_create_points', {
                        p_user_id: user.id,
                        p_quiz_id: quiz.id,
                    });
                    const { usePointStore } = await import('@/store/point.store');
                    const pointStore = usePointStore();
                    await pointStore.fetchPointSummary();

                    // 데일리 미션 업데이트
                    const { useDailyMissionStore } = await import('@/store/dailyMission.store');
                    const dailyMissionStore = useDailyMissionStore();
                    await dailyMissionStore.onQuizCreated();

                    ToastMessage.success('퀴즈가 생성되었습니다! +20 포인트 🎉');
                } catch (pointError) {
                    console.error('Failed to award quiz create points:', pointError);
                    ToastMessage.success('퀴즈가 생성되었습니다! 🎉');
                }

                return quiz.id;
            } catch (e) {
                console.error('Failed to create quiz:', e);
                this.error = '퀴즈 생성에 실패했습니다.';
                ToastMessage.error(this.error);
                return null;
            } finally {
                this.isLoading = false;
            }
        },

        // 퀴즈 수정
        async updateQuiz(quizId: string, formData: QuizFormData): Promise<boolean> {
            this.isLoading = true;
            this.error = null;

            try {
                const supabase = useSupabaseClient<Database>();

                // 퀴즈 수정
                const { error: quizError } = await supabase
                    .from('quizzes')
                    .update({
                        title: formData.title,
                        description: formData.description,
                        category: formData.category,
                        grade_level: formData.grade_level,
                        difficulty: formData.difficulty,
                        is_public: formData.is_public,
                    })
                    .eq('id', quizId);

                if (quizError) {
                    console.error('Supabase error while updating quiz:', quizError);
                    this.error = '퀴즈 수정에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return false;
                }

                // 기존 문제 삭제
                const { error: deleteError } = await supabase
                    .from('quiz_questions')
                    .delete()
                    .eq('quiz_id', quizId);

                if (deleteError) {
                    console.error('Supabase error while deleting quiz questions:', deleteError);
                    this.error = '퀴즈 수정에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return false;
                }

                // 새 문제 생성
                const questions = formData.questions.map((q, index) => ({
                    quiz_id: quizId,
                    question_type: q.question_type,
                    question_text: q.question_text,
                    question_image_url: q.question_image_url,
                    correct_answer: q.correct_answer,
                    options: q.options,
                    hint: q.hint,
                    order_index: index,
                }));

                const { error: questionsError } = await supabase
                    .from('quiz_questions')
                    .insert(questions);

                if (questionsError) {
                    console.error(
                        'Supabase error while inserting updated quiz questions:',
                        questionsError,
                    );
                    this.error = '퀴즈 수정에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return false;
                }

                ToastMessage.success('퀴즈가 수정되었습니다! ✏️');
                return true;
            } catch (e) {
                console.error('Failed to update quiz:', e);
                this.error = '퀴즈 수정에 실패했습니다.';
                ToastMessage.error(this.error);
                return false;
            } finally {
                this.isLoading = false;
            }
        },

        // 퀴즈 삭제
        async deleteQuiz(quizId: string): Promise<boolean> {
            this.isLoading = true;
            this.error = null;

            try {
                const supabase = useSupabaseClient<Database>();
                const { error } = await supabase.from('quizzes').delete().eq('id', quizId);

                if (error) {
                    console.error('Supabase error while deleting quiz:', error);
                    this.error = '퀴즈 삭제에 실패했습니다.';
                    ToastMessage.error(this.error);
                    return false;
                }

                // 로컬 상태에서도 제거
                this.myQuizzes = this.myQuizzes.filter((q) => q.id !== quizId);
                this.quizzes = this.quizzes.filter((q) => q.id !== quizId);

                ToastMessage.success('퀴즈가 삭제되었습니다.');
                return true;
            } catch (e) {
                console.error('Failed to delete quiz:', e);
                this.error = '퀴즈 삭제에 실패했습니다.';
                ToastMessage.error(this.error);
                return false;
            } finally {
                this.isLoading = false;
            }
        },

        // 플레이 시작
        async startPlay(quizId: string) {
            const loaded = await this.fetchQuiz(quizId);

            if (!loaded || !this.currentQuiz || this.currentQuestions.length === 0) {
                this.error = '퀴즈를 불러올 수 없습니다.';
                return false;
            }

            const savedProgress = await getSavedQuizProgress(quizId);
            if (
                savedProgress &&
                savedProgress.quizUpdatedAt === this.currentQuiz.updated_at &&
                !savedProgress.state.isCompleted
            ) {
                const elapsedBeforeSave = Math.max(
                    0,
                    new Date(savedProgress.savedAt).getTime() - savedProgress.state.startTime,
                );
                this.playState = {
                    ...savedProgress.state,
                    quiz: this.currentQuiz,
                    questions: this.currentQuestions,
                    startTime: Date.now() - elapsedBeforeSave,
                };
            } else {
                this.playState = {
                    quiz: this.currentQuiz,
                    questions: this.currentQuestions,
                    currentIndex: 0,
                    answers: {},
                    startTime: Date.now(),
                    isCompleted: false,
                };
                void this.persistPlayProgress();
            }

            // 플레이 카운트 증가
            if (isOnline()) {
                const supabase = useSupabaseClient<Database>();
                void supabase.rpc('increment_quiz_play_count', { quiz_uuid: quizId });
            }

            return true;
        },

        async persistPlayProgress() {
            if (!this.playState.quiz || this.playState.isCompleted) return;
            await saveQuizProgress({
                quizId: this.playState.quiz.id,
                quizUpdatedAt: this.playState.quiz.updated_at,
                state: JSON.parse(JSON.stringify(this.playState)) as QuizPlayState,
                savedAt: new Date().toISOString(),
            });
        },

        // 답변 제출
        submitAnswer(questionId: string, answer: string) {
            this.playState.answers[questionId] = answer;
            void this.persistPlayProgress();
        },

        // 다음 문제
        nextQuestion() {
            if (this.playState.currentIndex < this.playState.questions.length - 1) {
                this.playState.currentIndex++;
                void this.persistPlayProgress();
            }
        },

        // 이전 문제
        prevQuestion() {
            if (this.playState.currentIndex > 0) {
                this.playState.currentIndex--;
                void this.persistPlayProgress();
            }
        },

        // 퀴즈 완료
        async completeQuiz(): Promise<QuizResultData | null> {
            if (!this.playState.quiz) return null;

            this.playState.isCompleted = true;
            const timeSpent = Math.floor((Date.now() - this.playState.startTime) / 1000);

            // 점수 계산
            let score = 0;
            const correctAnswers: string[] = [];
            let consecutiveCorrect = 0;
            let maxConsecutive = 0;

            this.playState.questions.forEach((question) => {
                const userAnswer = this.playState.answers[question.id];
                if (userAnswer === question.correct_answer) {
                    score++;
                    correctAnswers.push(question.id);
                    consecutiveCorrect++;
                    maxConsecutive = Math.max(maxConsecutive, consecutiveCorrect);
                } else {
                    consecutiveCorrect = 0;
                }
            });

            let earnedPoints = 0;
            let bonusPoints = 0;
            let levelUp = false;
            let syncStatus: 'synced' | 'pending' = 'synced';

            // 로컬 outbox에 먼저 기록한 뒤 서버의 멱등 RPC로 동기화한다.
            try {
                const supabase = useSupabaseClient<Database>();
                const {
                    data: { session },
                } = await supabase.auth.getSession();
                const user = session?.user;

                if (user) {
                    const attempt: QuizAttemptOutboxItem = {
                        id: crypto.randomUUID(),
                        userId: user.id,
                        quizId: this.playState.quiz.id,
                        score,
                        totalQuestions: this.playState.questions.length,
                        timeSpent,
                        answers: this.playState.answers,
                        consecutiveCorrect: maxConsecutive,
                        category: this.playState.quiz.category,
                        completedAt: new Date().toISOString(),
                    };

                    // 로컬 저장이 실패해도(용량 초과/시크릿 모드) 온라인이면 바로 서버로 동기화한다.
                    await queueQuizAttempt(attempt);
                    syncStatus = 'pending';

                    if (isOnline()) {
                        const syncResult = await syncQuizAttempt(supabase, attempt);
                        earnedPoints = syncResult.earnedPoints;
                        bonusPoints = syncResult.bonusPoints;
                        syncStatus = 'synced';

                        const { usePointStore } = await import('@/store/point.store');
                        const pointStore = usePointStore();
                        const oldLevel = pointStore.level;
                        await pointStore.fetchPointSummary();
                        levelUp = pointStore.level > oldLevel;

                        const { useBadgeStore } = await import('@/store/badge.store');
                        const { useDailyMissionStore } = await import('@/store/dailyMission.store');
                        const badgeStore = useBadgeStore();
                        if (syncResult.newBadges.length > 0) {
                            badgeStore.newlyEarnedBadges = syncResult.newBadges;
                            badgeStore.showUnlockDialog = true;
                        }
                        await Promise.all([
                            badgeStore.fetchBadges(),
                            useDailyMissionStore().fetchMissions(),
                        ]);
                    }
                }
            } catch (e) {
                syncStatus = 'pending';
                console.warn('Quiz result is saved locally and will retry synchronization:', e);
            }

            await deleteQuizProgress(this.playState.quiz.id);

            return {
                quiz: this.playState.quiz,
                questions: this.playState.questions,
                answers: this.playState.answers,
                score,
                totalQuestions: this.playState.questions.length,
                timeSpent,
                correctAnswers,
                earnedPoints,
                bonusPoints,
                levelUp,
                syncStatus,
            };
        },

        // 플레이 상태 초기화
        resetPlay() {
            this.playState = { ...initialPlayState };
        },

        // 필터 설정
        setFilter(filter: Partial<QuizListFilter>) {
            this.filter = { ...this.filter, ...filter };
        },

        // 필터 초기화
        resetFilter() {
            this.filter = { ...DEFAULT_QUIZ_FILTER };
        },
    },

    // 필터 상태를 sessionStorage에 저장 (페이지 이동 후에도 유지)
    persist: {
        pick: ['filter'],
        storage: piniaPluginPersistedstate.sessionStorage(),
    },
});
