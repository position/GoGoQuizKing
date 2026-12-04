import { createClient } from '@supabase/supabase-js';
import type { H3Event } from 'h3';

/**
 * 서버 전용 Supabase 서비스 롤 클라이언트.
 * RLS를 우회하므로 반드시 서버 코드에서만, 권한 검증 후에 사용한다.
 */
export function getServiceClient() {
    const config = useRuntimeConfig();
    const url = config.public.supabaseUrl as string | undefined;
    const key = config.supabaseServiceRoleKey as string | undefined;
    if (!url || !key) {
        throw createError({ statusCode: 500, statusMessage: 'Server is not configured' });
    }
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Authorization: Bearer <access_token> 헤더의 Supabase JWT를 검증하고 사용자를 반환한다.
 * 실패 시 401.
 */
export async function requireUser(event: H3Event) {
    const header = getHeader(event, 'authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
        throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    }

    const config = useRuntimeConfig();
    const url = config.public.supabaseUrl as string | undefined;
    const anonKey = config.public.supabaseKey as string | undefined;
    if (!url || !anonKey) {
        throw createError({ statusCode: 500, statusMessage: 'Server is not configured' });
    }

    const client = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) {
        throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
    }
    return data.user;
}

/** 로그인 + profiles.role === 'admin' 이어야 통과. 아니면 401/403. */
export async function requireAdmin(event: H3Event) {
    const user = await requireUser(event);
    const { data, error } = await getServiceClient()
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();
    if (error || data?.role !== 'admin') {
        throw createError({ statusCode: 403, statusMessage: 'Forbidden' });
    }
    return user;
}
