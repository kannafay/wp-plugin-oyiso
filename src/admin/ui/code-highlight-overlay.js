const JS_KEYWORDS = new Set([
    'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for',
    'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return',
    'static', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void',
    'while', 'with', 'yield',
]);

const JS_REGEX_PREFIX_KEYWORDS = new Set([
    'await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of',
    'return', 'throw', 'typeof', 'void', 'yield',
]);

export const OVERLAY_MODE_NAME = 'oyiso-vscode-2026';

function normalizeBaseContext(rawMode) {
    const modeName = typeof rawMode === 'string'
        ? rawMode.toLowerCase()
        : rawMode?.json
            ? 'json'
            : typeof rawMode?.name === 'string'
                ? rawMode.name.toLowerCase()
                : 'htmlmixed';

    if (modeName.includes('css')) return 'css';
    if (modeName.includes('json')) return 'json';
    if (modeName.includes('shell') || modeName.includes('sh') || modeName.includes('bash')) return 'shell';
    if (modeName.includes('javascript') || modeName === 'js') return 'js';
    return 'html';
}

function resolveScriptContext(typeAttr) {
    const clean = String(typeAttr || '').trim().toLowerCase();
    if (!clean) return 'js';
    if (clean.includes('json') || clean === 'importmap' || clean === 'speculationrules') return 'json';
    if (clean.includes('javascript') || clean.includes('ecmascript') || clean === 'module') return 'js';
    return 'html';
}

function consumeQuotedString(stream, quote) {
    while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') {
            if (!stream.eol()) stream.next();
            continue;
        }
        if (ch === quote) return true;
    }
    return false;
}

function consumeRegexLiteral(stream) {
    if (stream.peek() !== '/') return false;
    const savedPos = stream.pos;
    stream.next();
    if (stream.eol() || stream.peek() === '/' || stream.peek() === '*') {
        stream.pos = savedPos;
        return false;
    }

    let inClass = false;
    while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') {
            if (!stream.eol()) stream.next();
            continue;
        }
        if (ch === '[') {
            inClass = true;
            continue;
        }
        if (ch === ']') {
            inClass = false;
            continue;
        }
        if (ch === '/' && !inClass) {
            stream.match(/^[a-z]*/i);
            return true;
        }
    }

    stream.pos = savedPos;
    return false;
}

/**
 * Lightweight CodeMirror 5 overlay that enriches htmlmixed / css / js / json tokens
 * to match VS Code 2026 semantic colors:
 * - Splits HTML `<!doctype html>` punctuation / tag / attribute tokens
 * - Tags CSS context so selectors & keyword values differ from HTML tags & JS atoms
 * - Tags JS & CSS function/method calls before `(`
 * - Highlights JS `=>` arrow and template literal `${` / `}` expressions
 * - Adds 3-level bracket pair colorization (`{}`, `()`, `[]`)
 */
export function createVsCodeHighlightOverlay(rawMode) {
    const baseCtx = normalizeBaseContext(rawMode);
    const baseIsHtml = baseCtx === 'html';

    return {
        name: 'oyiso-vscode-2026',
        startState() {
            return {
                ctx: baseCtx,
                sub: null,
                quote: null,
                tagName: '',
                tagClosing: false,
                scriptType: '',
                pendingAttr: '',
                braceDepth: 0,
                tplStack: [],
                regexAllowed: true,
            };
        },
        copyState(state) {
            return {
                ...state,
                tplStack: state.tplStack.slice(),
            };
        },
        token(stream, state) {
            const startPos = stream.pos;
            const style = nextToken(stream, state, baseIsHtml);
            if (stream.pos === startPos && !stream.eol()) {
                stream.next();
            }
            return style;
        },
    };
}

/**
 * Registers a stateful CodeMirror 5 overlay mode via `CodeMirror.defineMode` +
 * `CodeMirror.overlayMode`. (CodeMirror 5's `addOverlay` throws on stateful overlays,
 * whereas `overlayMode` natively supports stateful overlays while preserving
 * `innerMode`, `indent`, `fold`, and lint helpers of the wrapped base mode.)
 */
export function ensureVsCodeOverlayMode(CodeMirror) {
    if (!CodeMirror?.defineMode || !CodeMirror?.overlayMode || !CodeMirror?.getMode) {
        return false;
    }

    if (!CodeMirror.modes?.[OVERLAY_MODE_NAME]) {
        CodeMirror.defineMode(OVERLAY_MODE_NAME, (config, parserConfig) => {
            const baseSpec = parserConfig?.baseMode || 'htmlmixed';
            const baseMode = CodeMirror.getMode(config, baseSpec);
            const overlay = createVsCodeHighlightOverlay(baseSpec);
            const combined = CodeMirror.overlayMode(baseMode, overlay, true);

            combined.name = baseMode.name || OVERLAY_MODE_NAME;
            if (baseMode.helperType) combined.helperType = baseMode.helperType;
            if (baseMode.fold) combined.fold = baseMode.fold;
            if (baseMode.electricInput) combined.electricInput = baseMode.electricInput;
            if (baseMode.lineComment) combined.lineComment = baseMode.lineComment;
            if (baseMode.blockCommentStart) combined.blockCommentStart = baseMode.blockCommentStart;
            if (baseMode.blockCommentEnd) combined.blockCommentEnd = baseMode.blockCommentEnd;
            if (baseMode.closeBrackets) combined.closeBrackets = baseMode.closeBrackets;

            return combined;
        });
    }

    return true;
}

function nextToken(stream, state, baseIsHtml) {
    if (state.ctx === 'html') return tokenHtml(stream, state);
    if (state.ctx === 'css') return tokenCss(stream, state, baseIsHtml);
    if (state.ctx === 'json') return tokenJson(stream, state, baseIsHtml);
    if (state.ctx === 'shell') return tokenShell(stream, state);
    return tokenJs(stream, state, baseIsHtml);
}

function tokenHtml(stream, state) {
    if (state.sub === 'html-comment') {
        if (stream.skipTo('-->')) {
            stream.match('-->');
            state.sub = null;
        } else {
            stream.skipToEnd();
        }
        return null;
    }

    if (state.sub === 'doctype') {
        if (stream.eatSpace()) return null;
        if (stream.eat('>')) {
            state.sub = null;
            return 'oyiso-punct';
        }
        if (stream.match(/^doctype\b/i)) return 'oyiso-html-tag';
        if (stream.match(/^"[^"]*"?/) || stream.match(/^'[^']*'?/)) return 'oyiso-string';
        if (stream.match(/^[a-zA-Z_][\w:-]*/)) return 'oyiso-html-attr';
        stream.next();
        return 'oyiso-punct';
    }

    if (state.sub === 'html-tag') {
        if (state.quote) {
            const valStart = stream.pos;
            const closed = consumeQuotedString(stream, state.quote);
            if (state.pendingAttr === 'type' && state.tagName === 'script') {
                const raw = stream.string.slice(valStart, closed ? stream.pos - 1 : stream.pos);
                state.scriptType += raw;
            }
            if (closed) {
                state.quote = null;
                state.pendingAttr = '';
            }
            return null;
        }

        if (stream.eatSpace()) return null;

        if (stream.match(/^\/>/)) {
            resetTagState(state);
            return null;
        }

        if (stream.eat('>')) {
            const closing = state.tagClosing;
            const tag = state.tagName;
            const scriptType = state.scriptType;
            resetTagState(state);
            if (!closing && tag === 'style') {
                state.ctx = 'css';
                state.braceDepth = 0;
            } else if (!closing && tag === 'script') {
                const nextCtx = resolveScriptContext(scriptType);
                state.ctx = nextCtx;
                state.braceDepth = 0;
                state.tplStack = [];
                state.regexAllowed = true;
            }
            return null;
        }

        const ch = stream.peek();
        if (ch === '"' || ch === "'") {
            state.quote = stream.next();
            const valStart = stream.pos;
            const closed = consumeQuotedString(stream, state.quote);
            if (state.pendingAttr === 'type' && state.tagName === 'script') {
                state.scriptType = stream.string.slice(valStart, closed ? stream.pos - 1 : stream.pos);
            }
            if (closed) {
                state.quote = null;
                state.pendingAttr = '';
            }
            return null;
        }

        const attrMatch = stream.match(/^([a-zA-Z_:][\w:.-]*)(?=\s*=)/);
        if (attrMatch) {
            state.pendingAttr = attrMatch[1].toLowerCase();
            return null;
        }

        if (stream.eat('=')) {
            if (state.pendingAttr === 'type' && state.tagName === 'script') {
                const unquoted = stream.match(/^\s*([^\s>"']+)/);
                if (unquoted) {
                    state.scriptType = unquoted[1];
                    state.pendingAttr = '';
                }
            }
            return null;
        }

        state.pendingAttr = '';
        if (!stream.match(/^[^\s>"'=]+/)) stream.next();
        return null;
    }

    if (stream.match(/^<!--/)) {
        state.sub = 'html-comment';
        return null;
    }

    if (stream.match(/^<!(?=\s*doctype\b)/i)) {
        state.sub = 'doctype';
        return 'oyiso-punct';
    }

    if (stream.match(/^<\/([a-zA-Z][a-zA-Z0-9:-]*)/)) {
        state.sub = 'html-tag';
        state.tagClosing = true;
        state.tagName = '';
        state.scriptType = '';
        state.pendingAttr = '';
        return null;
    }

    const openMatch = stream.match(/^<([a-zA-Z][a-zA-Z0-9:-]*)/);
    if (openMatch) {
        state.sub = 'html-tag';
        state.tagClosing = false;
        state.tagName = openMatch[1].toLowerCase();
        state.scriptType = '';
        state.pendingAttr = '';
        return null;
    }

    if (!stream.match(/^[^<]+/)) stream.next();
    return null;
}

function resetTagState(state) {
    state.sub = null;
    state.quote = null;
    state.tagName = '';
    state.tagClosing = false;
    state.scriptType = '';
    state.pendingAttr = '';
}

function tokenCss(stream, state, baseIsHtml) {
    if (baseIsHtml && stream.match(/^<\/style\b/i, false)) {
        state.ctx = 'html';
        state.sub = 'html-tag';
        state.tagClosing = true;
        state.tagName = 'style';
        state.quote = null;
        state.braceDepth = 0;
        stream.match(/^<\/style\b/i);
        return null;
    }

    if (state.sub === 'block-comment') {
        if (stream.skipTo('*/')) {
            stream.match('*/');
            state.sub = null;
        } else {
            stream.skipToEnd();
        }
        return null;
    }

    if (state.sub === 'string') {
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
        }
        return null;
    }

    if (stream.eatSpace()) return null;

    if (stream.match(/^\/\*/)) {
        state.sub = 'block-comment';
        return null;
    }

    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
        state.quote = stream.next();
        state.sub = 'string';
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
        }
        return null;
    }

    if (ch === '{' || ch === '(' || ch === '[') {
        const cls = 'oyiso-css oyiso-brace-' + (state.braceDepth % 3);
        state.braceDepth += 1;
        stream.next();
        return cls;
    }

    if (ch === '}' || ch === ')' || ch === ']') {
        state.braceDepth = Math.max(0, state.braceDepth - 1);
        const cls = 'oyiso-css oyiso-brace-' + (state.braceDepth % 3);
        stream.next();
        return cls;
    }

    if (stream.match(/^@[a-zA-Z_-][\w-]*/) || stream.match(/^::?[a-zA-Z_-][\w-]*/)) {
        return 'oyiso-css';
    }

    if (stream.match(/^[a-zA-Z_-][\w-]*(?=\s*\()/)) {
        return 'oyiso-css oyiso-fn';
    }

    if (!stream.match(/^(?:#[0-9a-fA-F]+|[a-zA-Z_-][\w-]*|\d*\.?\d+[a-zA-Z%]*)/)) {
        stream.next();
    }
    return 'oyiso-css';
}

function tokenJs(stream, state, baseIsHtml) {
    if (baseIsHtml && stream.match(/^<\/script\b/i, false)) {
        state.ctx = 'html';
        state.sub = 'html-tag';
        state.tagClosing = true;
        state.tagName = 'script';
        state.quote = null;
        state.braceDepth = 0;
        state.tplStack = [];
        stream.match(/^<\/script\b/i);
        return null;
    }

    if (state.sub === 'block-comment') {
        if (stream.skipTo('*/')) {
            stream.match('*/');
            state.sub = null;
        } else {
            stream.skipToEnd();
        }
        return null;
    }

    if (state.sub === 'string') {
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
            state.regexAllowed = false;
        }
        return null;
    }

    if (state.sub === 'template') {
        if (stream.eat('`')) {
            state.sub = null;
            state.regexAllowed = false;
            return null;
        }
        if (stream.match(/^\$\{/)) {
            state.tplStack.push(state.braceDepth);
            state.sub = null;
            state.regexAllowed = true;
            return 'oyiso-tpl-expr';
        }
        if (stream.peek() === '\\') {
            stream.next();
            if (!stream.eol()) stream.next();
            return null;
        }
        if (!stream.match(/^[^`$\\<]+/)) {
            stream.next();
        }
        return null;
    }

    if (stream.eatSpace()) return null;

    if (stream.match(/^\/\//)) {
        if (baseIsHtml) {
            const rest = stream.string.slice(stream.pos);
            const idx = rest.search(/<\/script\b/i);
            if (idx >= 0) {
                stream.pos += idx;
                return null;
            }
        }
        stream.skipToEnd();
        return null;
    }

    if (stream.match(/^\/\*/)) {
        state.sub = 'block-comment';
        return null;
    }

    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
        state.quote = stream.next();
        state.sub = 'string';
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
            state.regexAllowed = false;
        }
        return null;
    }

    if (ch === '`') {
        stream.next();
        state.sub = 'template';
        return null;
    }

    if (ch === '/' && state.regexAllowed && consumeRegexLiteral(stream)) {
        state.regexAllowed = false;
        return null;
    }

    if (ch === '}' && state.tplStack.length > 0 && state.braceDepth === state.tplStack[state.tplStack.length - 1]) {
        stream.next();
        state.tplStack.pop();
        state.sub = 'template';
        return 'oyiso-tpl-expr';
    }

    if (stream.match(/^=>/)) {
        state.regexAllowed = true;
        return 'oyiso-js-arrow';
    }

    if (ch === '{' || ch === '(' || ch === '[') {
        const cls = 'oyiso-brace-' + (state.braceDepth % 3);
        state.braceDepth += 1;
        state.regexAllowed = true;
        stream.next();
        return cls;
    }

    if (ch === '}' || ch === ')' || ch === ']') {
        state.braceDepth = Math.max(0, state.braceDepth - 1);
        const cls = 'oyiso-brace-' + (state.braceDepth % 3);
        state.regexAllowed = false;
        stream.next();
        return cls;
    }

    const ident = stream.match(/^[a-zA-Z_$][\w$]*/);
    if (ident) {
        const word = ident[0];
        state.regexAllowed = JS_REGEX_PREFIX_KEYWORDS.has(word);
        if (!JS_KEYWORDS.has(word) && stream.match(/^\s*\(/, false)) {
            return 'oyiso-fn';
        }
        return null;
    }

    if (stream.match(/^(?:0x[0-9a-fA-F_]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i)) {
        state.regexAllowed = false;
        return null;
    }

    if (stream.match(/^[=:,;?!&|^~+\-*%<>]+/)) {
        state.regexAllowed = true;
        return null;
    }

    stream.next();
    state.regexAllowed = false;
    return null;
}

function tokenJson(stream, state, baseIsHtml) {
    if (baseIsHtml && stream.match(/^<\/script\b/i, false)) {
        state.ctx = 'html';
        state.sub = 'html-tag';
        state.tagClosing = true;
        state.tagName = 'script';
        state.quote = null;
        state.braceDepth = 0;
        stream.match(/^<\/script\b/i);
        return null;
    }

    if (state.sub === 'string') {
        if (consumeQuotedString(stream, '"')) {
            state.sub = null;
        }
        return null;
    }

    if (stream.eatSpace()) return null;

    const ch = stream.peek();
    if (ch === '"') {
        stream.next();
        state.sub = 'string';
        if (consumeQuotedString(stream, '"')) {
            state.sub = null;
        }
        return null;
    }

    if (ch === '{' || ch === '[') {
        const cls = 'oyiso-brace-' + (state.braceDepth % 3);
        state.braceDepth += 1;
        stream.next();
        return cls;
    }

    if (ch === '}' || ch === ']') {
        state.braceDepth = Math.max(0, state.braceDepth - 1);
        const cls = 'oyiso-brace-' + (state.braceDepth % 3);
        stream.next();
        return cls;
    }

    if (!stream.match(/^[^"{}[\]<]+/)) {
        stream.next();
    }
    return null;
}

function tokenShell(stream, state) {
    if (state.sub === 'string') {
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
        }
        return null;
    }

    if (stream.eatSpace()) return null;

    if (stream.peek() === '#') {
        stream.skipToEnd();
        return null;
    }

    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
        state.quote = stream.next();
        state.sub = 'string';
        if (consumeQuotedString(stream, state.quote)) {
            state.sub = null;
            state.quote = null;
        }
        return null;
    }

    if (stream.match(/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/)) {
        return 'oyiso-html-tag';
    }

    if (stream.match(/^(?:curl|npx|node|npm|wp)\b/)) {
        return 'oyiso-fn';
    }

    if (!stream.match(/^[^\s"'#]+/)) {
        stream.next();
    }
    return null;
}
