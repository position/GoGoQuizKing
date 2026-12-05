import { describe, it, expect } from 'vitest';
import { getErrorMessage } from '../error';

describe('getErrorMessage', () => {
    it('Error 인스턴스의 message를 반환한다', () => {
        expect(getErrorMessage(new Error('boom'))).toBe('boom');
    });
    it('문자열 에러를 그대로 반환한다', () => {
        expect(getErrorMessage('plain')).toBe('plain');
    });
    it('message 속성을 가진 객체(Supabase 에러 등)를 처리한다', () => {
        expect(getErrorMessage({ message: 'rls denied', code: '42501' })).toBe('rls denied');
    });
    it('알 수 없는 값은 fallback을 반환한다', () => {
        expect(getErrorMessage(null, 'fb')).toBe('fb');
        expect(getErrorMessage(undefined)).toBe('');
        expect(getErrorMessage({ message: 123 }, 'fb')).toBe('fb');
    });
});
