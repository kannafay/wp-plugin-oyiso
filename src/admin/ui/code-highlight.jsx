function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function tokenizeJson(code) {
    const tokens = [];
    const regex = /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:]/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(code)) !== null) {
        if (match.index > lastIndex) {
            tokens.push({ type: 'plain', value: code.slice(lastIndex, match.index) });
        }
        const [full, quoted, colon, literal] = match;
        if (quoted !== undefined) {
            if (colon !== undefined) {
                tokens.push({ type: 'key', value: quoted });
                const wsLen = colon.length - 1;
                if (wsLen > 0) {
                    tokens.push({ type: 'plain', value: colon.slice(0, wsLen) });
                }
                tokens.push({ type: 'punct', value: ':' });
            } else {
                tokens.push({ type: 'string', value: quoted });
            }
        } else if (literal !== undefined) {
            tokens.push({ type: 'keyword', value: literal });
        } else if (/^[{}\[\],:]$/.test(full)) {
            tokens.push({ type: 'punct', value: full });
        } else {
            tokens.push({ type: 'number', value: full });
        }
        lastIndex = regex.lastIndex;
    }

    if (lastIndex < code.length) {
        tokens.push({ type: 'plain', value: code.slice(lastIndex) });
    }
    return tokens;
}

function tokenizeBash(code) {
    const tokens = [];
    const regex = /#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|(?<=^|\s)(?:curl|npx|npm|node|php|wp|git)(?=\s|$)|(?<=^|\s)--?[a-zA-Z][\w-]*|\b(?:GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS)\b|\\(?=\n|$)/gm;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(code)) !== null) {
        if (match.index > lastIndex) {
            tokens.push({ type: 'plain', value: code.slice(lastIndex, match.index) });
        }
        const value = match[0];
        if (value.startsWith('#')) {
            tokens.push({ type: 'comment', value });
        } else if (value.startsWith('"') || value.startsWith("'")) {
            tokens.push({ type: 'string', value });
        } else if (value.startsWith('-')) {
            tokens.push({ type: 'flag', value });
        } else if (value === '\\') {
            tokens.push({ type: 'punct', value });
        } else if (/^(?:GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS)$/.test(value)) {
            tokens.push({ type: 'number', value });
        } else {
            tokens.push({ type: 'key', value });
        }
        lastIndex = regex.lastIndex;
    }

    if (lastIndex < code.length) {
        tokens.push({ type: 'plain', value: code.slice(lastIndex) });
    }
    return tokens;
}

export function tokenizeCode(code, language = '') {
    const source = String(code ?? '');
    const lang = String(language || '').trim().toLowerCase();
    if (lang === 'json' || lang === 'jsonc') {
        return tokenizeJson(source);
    }
    if (lang === 'bash' || lang === 'sh' || lang === 'shell' || lang === 'curl') {
        return tokenizeBash(source);
    }
    return [{ type: 'plain', value: source }];
}

export function highlightCodeHtml(code, language = '') {
    const tokens = tokenizeCode(code, language);
    return tokens.map(token => (
        token.type === 'plain'
            ? escapeHtml(token.value)
            : `<span class="oyiso-hl-${token.type}">${escapeHtml(token.value)}</span>`
    )).join('');
}

export function HighlightedCode({ code, language = 'json', className = '' }) {
    const lang = String(language || '').trim().toLowerCase();
    const tokens = tokenizeCode(code, lang);
    const cls = [lang ? `language-${lang}` : '', className].filter(Boolean).join(' ');

    return (
        <code className={cls || undefined} data-highlighted-code="true">
            {tokens.map((token, idx) => (
                token.type === 'plain'
                    ? token.value
                    : <span key={idx} className={`oyiso-hl-${token.type}`}>{token.value}</span>
            ))}
        </code>
    );
}
