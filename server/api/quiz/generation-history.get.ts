/**
 * 퀴즈 생성 이력 조회 API (관리자 전용)
 */
export default defineEventHandler(async (event) => {
    await requireAdmin(event);

    try {
        const supabase = getServiceClient();
        const query = getQuery(event);
        const page = Math.max(parseInt(query.page as string) || 1, 1);
        const limit = Math.min(Math.max(parseInt(query.limit as string) || 10, 1), 100);
        const offset = (page - 1) * limit;

        const { data, error, count } = await supabase
            .from('quiz_generation_history')
            .select('*, quizzes(id, title, category, difficulty)', { count: 'exact' })
            .order('generated_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        return {
            success: true,
            data: data || [],
            pagination: {
                page,
                limit,
                total: count || 0,
                totalPages: Math.ceil((count || 0) / limit),
            },
        };
    } catch (error: unknown) {
        console.error('히스토리 조회 오류:', error);
        return { success: false, error: '히스토리 조회 중 오류가 발생했습니다.' };
    }
});
