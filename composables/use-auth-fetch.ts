/**
 * 서버 API 호출용 인증 헤더. Supabase 세션의 access_token을 Bearer로 전달한다.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
    const supabase = useSupabaseClient();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
}
