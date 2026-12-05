import sanitizeHtml from 'sanitize-html';

/**
 * 공지 등 사용자가 작성한 HTML을 v-html로 렌더링하기 전에 정제한다.
 * Quasar q-editor 툴바(굵게/기울임/밑줄/취소선/인용/목록/링크)가 만드는 태그만 허용한다.
 */
const OPTIONS: sanitizeHtml.IOptions = {
    allowedTags: [
        'p',
        'br',
        'div',
        'span',
        'b',
        'strong',
        'i',
        'em',
        'u',
        's',
        'strike',
        'blockquote',
        'ul',
        'ol',
        'li',
        'a',
        'h1',
        'h2',
        'h3',
        'h4',
    ],
    allowedAttributes: {
        a: ['href', 'target', 'rel'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
        a: (tagName, attribs) => ({
            tagName,
            attribs: {
                ...attribs,
                target: '_blank',
                rel: 'noopener noreferrer nofollow',
            },
        }),
    },
};

export function sanitizeRichText(html: string | null | undefined): string {
    if (!html) return '';
    return sanitizeHtml(html, OPTIONS);
}
