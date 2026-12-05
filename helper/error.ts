/**
 * catch 블록의 unknown 에러에서 안전하게 메시지를 꺼낸다.
 * (`catch (e: any)` 대신 사용)
 */
export function getErrorMessage(error: unknown, fallback = ''): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error) return error;
    if (error && typeof error === 'object' && 'message' in error) {
        const message = (error as { message?: unknown }).message;
        if (typeof message === 'string' && message) return message;
    }
    return fallback;
}
