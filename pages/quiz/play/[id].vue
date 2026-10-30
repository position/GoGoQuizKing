<template>
    <div class="quiz-play-page">
        <div v-if="isLoading" class="loading-state">
            <q-spinner-dots color="primary" size="60px" />
            <p>퀴즈를 불러오는 중...</p>
        </div>

        <div v-else-if="error" class="error-state">
            <q-icon name="error_outline" color="negative" size="60px" />
            <p>{{ error }}</p>
            <q-btn @click="router.back()" label="돌아가기" color="primary" />
        </div>

        <QuizPlayer
            v-else-if="!showResult"
            :questions="quizStore.playState.questions"
            :current-index="quizStore.playState.currentIndex"
            :answers="quizStore.playState.answers"
            @answer="handleAnswer"
            @next="handleNext"
            @prev="handlePrev"
            @complete="handleComplete"
            @exit="handleExit"
        />

        <QuizResult
            v-else-if="resultData"
            :result="resultData"
            @retry="handleRetry"
            @home="handleHome"
        />
    </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { useQuasar } from 'quasar';
import { useQuizStore } from '@/store/quiz.store';
import type { QuizResultData } from '@/models/quiz';
import QuizPlayer from '@/components/quiz/QuizPlayer.vue';
import QuizResult from '@/components/quiz/QuizResult.vue';

const route = useRoute();
const router = useRouter();
const quizStore = useQuizStore();
const $q = useQuasar();

const isLoading = ref(true);
const error = ref<string | null>(null);
const showResult = ref(false);
const resultData = ref<QuizResultData | null>(null);

// 동적 SEO - 퀴즈 정보에 따라 메타 태그 설정
const quizTitle = computed(() => quizStore.currentQuiz?.title || '퀴즈');
const quizDescription = computed(
    () => quizStore.currentQuiz?.description || '재미있는 퀴즈에 도전해보세요!',
);

useSeoMeta({
    title: () => `${quizTitle.value} - 고고퀴즈킹(GoGo QuizKing)`,
    description: () => quizDescription.value,
    ogTitle: () => `${quizTitle.value} - 고고퀴즈킹(GoGo QuizKing)`,
    ogDescription: () => quizDescription.value,
    robots: 'noindex, nofollow',
});

onMounted(async () => {
    window.addEventListener('local-first:synced', handleLocalFirstSynced);
    const quizId = route.params.id as string;

    if (!quizId) {
        error.value = '퀴즈를 찾을 수 없습니다.';
        isLoading.value = false;
        return;
    }

    const success = await quizStore.startPlay(quizId);
    if (!success) {
        error.value = quizStore.error || '퀴즈를 불러올 수 없습니다.';
    }

    isLoading.value = false;
});

onUnmounted(() => {
    window.removeEventListener('local-first:synced', handleLocalFirstSynced);
    quizStore.resetPlay();
});

function handleLocalFirstSynced() {
    if (resultData.value?.syncStatus === 'pending') {
        resultData.value.syncStatus = 'synced';
        $q.notify({
            type: 'positive',
            message: '퀴즈 기록과 보상이 서버에 반영되었습니다.',
            position: 'top',
        });
    }
}

function handleAnswer(questionId: string, answer: string) {
    quizStore.submitAnswer(questionId, answer);
}

function handleNext() {
    quizStore.nextQuestion();
}

function handlePrev() {
    quizStore.prevQuestion();
}

async function handleComplete() {
    resultData.value = await quizStore.completeQuiz();
    showResult.value = true;
}

function handleExit() {
    $q.dialog({
        title: '퀴즈 나가기',
        message: '진행 상황은 이 기기에 저장됩니다. 나중에 이어서 풀 수 있어요.',
        cancel: {
            label: '취소',
            flat: true,
            color: 'grey-7',
        },
        ok: {
            label: '나가기',
            color: 'negative',
            unelevated: true,
        },
        persistent: false,
    }).onOk(() => {
        router.push('/quiz/quiz-list');
    });
}

async function handleRetry() {
    showResult.value = false;
    const quizId = route.params.id as string;
    await quizStore.startPlay(quizId);
}

function handleHome() {
    router.push('/quiz/quiz-list');
}
</script>

<style scoped lang="scss">
.quiz-play-page {
    min-height: 100vh;
    margin: -16px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);

    .loading-state,
    .error-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: 60vh;
        gap: 16px;
        text-align: center;

        p {
            font-size: 16px;
            color: var(--text-secondary);
        }
    }
}
</style>
