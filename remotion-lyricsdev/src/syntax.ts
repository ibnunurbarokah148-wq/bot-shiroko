export type TokenType =
    | 'keyword'
    | 'string'
    | 'comment'
    | 'method'
    | 'number'
    | 'operator'
    | 'ident'
    | 'punct'
    | 'ws';

export interface CodeToken {
    type: TokenType;
    text: string;
}

const JS_KEYWORDS = new Set([
    'const', 'let', 'var', 'function', 'async', 'await', 'return', 'if', 'else',
    'while', 'for', 'throw', 'new', 'import', 'from', 'export', 'true', 'false', 'null',
]);

export function tokenizeJsLine(code: string): CodeToken[] {
    const src = String(code || '');
    const tokens: CodeToken[] = [];
    let i = 0;

    while (i < src.length) {
        const ch = src[i];

        if (ch === '/' && src[i + 1] === '/') {
            tokens.push({ type: 'comment', text: src.slice(i) });
            break;
        }

        if (ch === '"' || ch === "'" || ch === '`') {
            const quote = ch;
            let j = i + 1;
            while (j < src.length && src[j] !== quote) {
                if (src[j] === '\\') j++;
                j++;
            }
            if (j < src.length) j++;
            tokens.push({ type: 'string', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/\s/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /\s/.test(src[j])) j++;
            tokens.push({ type: 'ws', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/[0-9]/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /[0-9.]/.test(src[j])) j++;
            tokens.push({ type: 'number', text: src.slice(i, j) });
            i = j;
            continue;
        }

        if (/[A-Za-z_$]/.test(ch)) {
            let j = i + 1;
            while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
            const word = src.slice(i, j);
            let nextIdx = j;
            while (nextIdx < src.length && src[nextIdx] === ' ') nextIdx++;
            let type: TokenType = 'ident';
            if (JS_KEYWORDS.has(word)) type = 'keyword';
            else if (src[nextIdx] === '(') type = 'method';
            tokens.push({ type, text: word });
            i = j;
            continue;
        }

        if ('=<>!+-*/&|?'.includes(ch)) {
            let j = i + 1;
            while (j < src.length && '=<>!+-*/&|?'.includes(src[j])) j++;
            tokens.push({ type: 'operator', text: src.slice(i, j) });
            i = j;
            continue;
        }

        tokens.push({ type: 'punct', text: ch });
        i++;
    }

    return tokens;
}

export function makeSlug(title: string): string {
    const clean = String(title || 'lyrics')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 18);
    return clean || 'lyrics';
}

export function toIdentifier(word: string): string {
    const clean = String(word || '')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '')
        .replace(/^\d+/, '');
    return clean || 'feelings';
}
