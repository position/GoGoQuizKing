interface GenerateQuizBody {
    mode?: 'daily' | 'all' | 'single' | 'batch';
    index?: number;
    count?: number;
}

const MODES = ['daily', 'all', 'single', 'batch'] as const;

/**
 * 퀴즈 자동 생성 API (관리자 전용)
 *
 * @body mode - 생성 모드 ('daily' | 'all' | 'single' | 'batch')
 * @body index - single 모드에서 사용할 템플릿 인덱스
 * @body count - batch 모드에서 생성할 퀴즈 개수 (1~10)
 */
export default defineEventHandler(async (event) => {
    const user = await requireAdmin(event);
    rateLimit(event, `quiz-generate:${user.id}`, 5, 60_000);

    const body = (await readBody<GenerateQuizBody>(event)) ?? {};

    const mode = body.mode ?? 'daily';
    if (!MODES.includes(mode)) {
        throw createError({ statusCode: 400, statusMessage: 'Invalid mode' });
    }
    if (
        body.index !== undefined &&
        (!Number.isInteger(body.index) || body.index < 0 || body.index > 1000)
    ) {
        throw createError({ statusCode: 400, statusMessage: 'Invalid index' });
    }
    if (
        body.count !== undefined &&
        (!Number.isInteger(body.count) || body.count < 1 || body.count > 10)
    ) {
        throw createError({ statusCode: 400, statusMessage: 'Invalid count' });
    }

    try {
        const supabase = getServiceClient();
        const secret = useRuntimeConfig().quizAutomationSecret as string;
        if (!secret) {
            console.error('QUIZ_AUTOMATION_SECRET 이 설정되지 않았습니다.');
            return { success: false, error: '자동 생성이 설정되지 않았습니다.' };
        }
        const { data, error } = await supabase.functions.invoke('generate-daily-quiz', {
            headers: { 'x-automation-secret': secret },
            body: { mode, index: body.index, count: body.count },
        });

        if (error) {
            // 상세 내부 오류는 서버 로그에만 남기고 클라이언트에는 일반 메시지만 반환
            console.error('Edge Function 호출 에러:', error.name, error.message);
            let message = 'Edge Function 호출 실패';
            if (error.name === 'FunctionsHttpError') {
                const errorData = await (
                    error as { context?: { json?: () => Promise<{ error?: string }> } }
                ).context?.json?.();
                message = errorData?.error || message;
            }
            return { success: false, error: message };
        }

        return { success: true, ...data };
    } catch (error: unknown) {
        console.error('퀴즈 생성 오류:', error);
        return { success: false, error: '퀴즈 생성 중 오류가 발생했습니다.' };
    }
});
