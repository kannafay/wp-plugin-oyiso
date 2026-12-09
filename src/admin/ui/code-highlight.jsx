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

export function CodeLangIcon({ lang = 'html', className = '' }) {
    const normalized = String(lang || 'html').trim().toLowerCase();
    const cls = ('oyiso-code-lang-icon ' + className).trim();

    if (normalized === 'html' || normalized === 'xml') {
        return (
            <svg className={cls} data-lang="html" viewBox="0 0 16 16" aria-hidden="true">
                <path fill="#E44D26" d="M2 1.5h12l-1.1 11.7L8 14.7l-4.9-1.5L2 1.5z" />
                <path fill="#F16529" d="M8 2.5v11.1l3.9-1.1.9-10H8z" />
                <path fill="#FFFFFF" d="M4.6 4.4h6.8l-.2 1.4H6.1l.1 1.5h4.9l-.4 4.1L8 12.2l-2.7-.8-.2-2h1.4l.1 1 1.4.4 1.4-.4.2-1.7H4.9l-.3-4.3z" />
            </svg>
        );
    }

    if (normalized === 'css' || normalized === 'scss' || normalized === 'less') {
        return (
            <svg className={cls} data-lang="css" viewBox="0 0 16 16" aria-hidden="true">
                <path fill="#264DE4" d="M2 1.5h12l-1.1 11.7L8 14.7l-4.9-1.5L2 1.5z" />
                <path fill="#2965F1" d="M8 2.5v11.1l3.9-1.1.9-10H8z" />
                <path fill="#FFFFFF" d="M4.6 4.4h6.8l-.6 6.8L8 12.1l-2.7-.8-.2-2h1.4l.1 1 1.4.4 1.4-.4.2-1.6H5.2l-.1-1.4h4.7l.1-1.5H4.7l-.1-1.4z" />
            </svg>
        );
    }

    if (normalized === 'js' || normalized === 'javascript') {
        return (
            <svg className={cls} data-lang="js" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="1.5" y="1.5" width="13" height="13" rx="2.2" fill="#F7DF1E" />
                <path fill="#1E1E1E" d="M6.9 6.8v4.5c0 1.2-.7 1.8-1.9 1.8-.8 0-1.4-.3-1.8-.9l1-.7c.2.4.5.5.8.5.4 0 .6-.2.6-.7V6.8h1.3zm3.9 6.3c-1.1 0-1.9-.5-2.3-1.2l1-.7c.3.5.7.8 1.3.8.5 0 .9-.2.9-.6 0-.4-.3-.6-1.1-.9l-.4-.2c-1-.4-1.6-.9-1.6-1.9 0-1 .8-1.8 2-1.8.9 0 1.5.3 2 1.1l-1 .6c-.2-.4-.5-.6-1-.6-.4 0-.7.2-.7.6 0 .4.3.6 1 .8l.4.2c1.2.5 1.8 1 1.8 2 0 1.2-.9 1.9-2.3 1.9z" />
            </svg>
        );
    }

    if (normalized === 'bash' || normalized === 'sh' || normalized === 'shell') {
        return (
            <svg className={cls} data-lang="bash" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.8 4.8 6.4 8l-3.6 3.2M8.2 11.4h5" />
            </svg>
        );
    }

    return (
        <svg className={cls} data-lang="json" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5.8 3C4.7 3 4.2 3.7 4.2 4.7v1.7c0 .7-.4 1.3-1.2 1.6.8.3 1.2.9 1.2 1.6v1.7c0 1 .5 1.7 1.6 1.7" />
            <path d="M10.2 3c1.1 0 1.6.7 1.6 1.7v1.7c0 .7.4 1.3 1.2 1.6-.8.3-1.2.9-1.2 1.6v1.7c0 1-.5 1.7-1.6 1.7" />
        </svg>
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
                    <CodeLangIcon lang={lang} className="oyiso-vscode-lang-icon" />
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
