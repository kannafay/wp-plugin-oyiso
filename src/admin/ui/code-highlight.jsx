import { Check, Copy } from 'lucide-react';
import { SettingsTooltip } from './form-controls';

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
    let depth = 0;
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
        } else if (full === '{' || full === '[') {
            tokens.push({ type: `brace-${depth % 3}`, value: full });
            depth += 1;
        } else if (full === '}' || full === ']') {
            depth = Math.max(0, depth - 1);
            tokens.push({ type: `brace-${depth % 3}`, value: full });
        } else if (full === ',' || full === ':') {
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
            tokens.push({ type: 'method', value });
        } else {
            tokens.push({ type: 'command', value });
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

export function VsCodeBlock({
    code,
    language = 'json',
    filename = '',
    copied = false,
    onCopy,
    copyAttr,
}) {
    const normalized = String(code ?? '').replace(/\r\n/g, '\n');
    const lineCount = normalized ? normalized.split('\n').length : 1;
    const lang = String(language || 'text').trim().toLowerCase();
    const langLabel = lang === 'bash' || lang === 'sh' || lang === 'shell' ? 'BASH' : lang.toUpperCase();
    const copyProps = copyAttr ? { [copyAttr]: '' } : {};

    return (
        <div className="oyiso-vscode-block" data-language={lang}>
            <div className="oyiso-vscode-bar">
                <div className="oyiso-vscode-tab">
                    <span className="oyiso-vscode-lang-dot" data-lang={lang} aria-hidden="true" />
                    <span className="oyiso-vscode-filename">{filename || `example.${lang}`}</span>
                    <span className="oyiso-vscode-lang-badge">{langLabel}</span>
                </div>
                {onCopy ? (
                    <SettingsTooltip content={copied ? '已复制代码' : '复制代码'}>
                        <button
                            type="button"
                            className={'oyiso-vscode-copy' + (copied ? ' is-copied' : '')}
                            aria-label={copied ? '已复制代码' : '复制代码'}
                            onClick={onCopy}
                            {...copyProps}
                        >
                            {copied
                                ? <Check size={13.5} strokeWidth={2.2} aria-hidden="true" />
                                : <Copy size={13.5} strokeWidth={1.8} aria-hidden="true" />}
                        </button>
                    </SettingsTooltip>
                ) : null}
            </div>
            <div className="oyiso-vscode-body">
                <div className="oyiso-vscode-gutter" aria-hidden="true">
                    {Array.from({ length: lineCount }, (_, index) => (
                        <span key={index}>{index + 1}</span>
                    ))}
                </div>
                <pre className="oyiso-vscode-pre">
                    <HighlightedCode code={normalized} language={lang} />
                </pre>
            </div>
        </div>
    );
}
