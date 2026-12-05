import { describe, it, expect } from 'vitest';
import { sanitizeRichText } from '../sanitize';

describe('sanitizeRichText', () => {
    it('removes script tags', () => {
        expect(sanitizeRichText('<p>hi</p><script>alert(1)</script>')).toBe('<p>hi</p>');
    });

    it('removes inline event handlers', () => {
        const out = sanitizeRichText('<img src=x onerror="alert(1)"><b onclick="x()">b</b>');
        expect(out).not.toContain('onerror');
        expect(out).not.toContain('onclick');
        expect(out).not.toContain('<img');
        expect(out).toContain('<b>b</b>');
    });

    it('blocks javascript: links', () => {
        const out = sanitizeRichText('<a href="javascript:alert(1)">x</a>');
        expect(out).not.toContain('javascript:');
    });

    it('forces safe rel/target on links', () => {
        const out = sanitizeRichText('<a href="https://example.com">x</a>');
        expect(out).toContain('rel="noopener noreferrer nofollow"');
        expect(out).toContain('target="_blank"');
    });

    it('keeps editor formatting', () => {
        const html = '<div><b>굵게</b> <i>기울임</i> <u>밑줄</u></div><ul><li>a</li></ul><blockquote>q</blockquote>';
        expect(sanitizeRichText(html)).toBe(html);
    });

    it('drops style and iframe', () => {
        const out = sanitizeRichText('<div style="x">a</div><iframe src="//e.com"></iframe>');
        expect(out).toBe('<div>a</div>');
    });

    it('handles empty input', () => {
        expect(sanitizeRichText(null)).toBe('');
        expect(sanitizeRichText(undefined)).toBe('');
    });
});
