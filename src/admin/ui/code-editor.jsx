import { createPortal, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import {
    AlertCircle,
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Lock,
    Maximize2,
    Minimize2,
    Moon,
    Search,
    Sun,
    Trash2,
    WandSparkles,
    WrapText,
} from 'lucide-react';
import { CodeLangIcon, VsCodeBlock as StaticVsCodeBlock } from './code-highlight';
import { ensureVsCodeOverlayMode, OVERLAY_MODE_NAME } from './code-highlight-overlay';
import { oyisoCodeHint, shouldTriggerIntelliSense } from './code-intellisense';
import { SettingsTooltip } from './form-controls';

const THEME_STORAGE_KEY = 'oyiso_code_editor_theme';
const THEME_EVENT = 'oyiso-code-editor-theme';
const MIN_HEIGHT = 200;
const MAX_HEIGHT = 760;
const DEFAULT_HEIGHT = 320;

const text = value => value === true ? '1' : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const notifyChange = element => element?.dispatchEvent(new Event('change', { bubbles: true }));

function countIndentColumns(lineText, tabSize = 2) {
    let cols = 0;
    for (let i = 0; i < lineText.length; i += 1) {
        const ch = lineText[i];
        if (ch === ' ') {
            cols += 1;
        } else if (ch === '\t') {
            cols += tabSize - (cols % tabSize);
        } else {
            break;
        }
    }
    return cols;
}

function getLineIndentGuides(cm, lineNo, indentUnit, tabSize, total) {
    const lineText = typeof cm.getLine === 'function' ? (cm.getLine(lineNo) ?? '') : '';
    if (lineText.trim().length > 0) {
        return Math.floor(countIndentColumns(lineText, tabSize) / indentUnit);
    }

    let prevGuides = 0;
    for (let i = lineNo - 1; i >= Math.max(0, lineNo - 20); i -= 1) {
        const t = cm.getLine(i);
        if (t && t.trim().length > 0) {
            prevGuides = Math.floor(countIndentColumns(t, tabSize) / indentUnit);
            break;
        }
    }
    if (prevGuides === 0) return 0;

    let nextGuides = 0;
    for (let i = lineNo + 1; i < Math.min(total, lineNo + 20); i += 1) {
        const t = cm.getLine(i);
        if (t && t.trim().length > 0) {
            nextGuides = Math.floor(countIndentColumns(t, tabSize) / indentUnit);
            break;
        }
    }
    return Math.min(prevGuides, nextGuides);
}

function resolveIndentGuides(cm, lineHandle) {
    const lineText = typeof lineHandle?.text === 'string' ? lineHandle.text : '';
    const indentUnit = Math.max(1, Number(cm.getOption?.('indentUnit')) || 2);
    const tabSize = Math.max(1, Number(cm.getOption?.('tabSize')) || indentUnit);

    if (lineText.trim().length > 0) {
        return { guides: Math.floor(countIndentColumns(lineText, tabSize) / indentUnit), indentUnit };
    }

    const lineNo = typeof cm.getLineNumber === 'function' ? cm.getLineNumber(lineHandle) : -1;
    if (lineNo < 0 || typeof cm.getLine !== 'function' || typeof cm.lineCount !== 'function') {
        return { guides: 0, indentUnit };
    }

    return { guides: getLineIndentGuides(cm, lineNo, indentUnit, tabSize, cm.lineCount()), indentUnit };
}

function computeActiveIndentScope(cm) {
    if (!cm || typeof cm.getLine !== 'function' || typeof cm.lineCount !== 'function') return null;
    const total = cm.lineCount();
    if (total <= 0) return null;

    const head = cm.getCursor?.('head');
    const cursorLine = head ? head.line : 0;
    if (cursorLine < 0 || cursorLine >= total) return null;

    const indentUnit = Math.max(1, Number(cm.getOption?.('indentUnit')) || 2);
    const tabSize = Math.max(1, Number(cm.getOption?.('tabSize')) || indentUnit);
    const lineText = cm.getLine(cursorLine) ?? '';
    const g = getLineIndentGuides(cm, cursorLine, indentUnit, tabSize, total);

    let nextLine = -1;
    for (let i = cursorLine + 1; i < Math.min(total, cursorLine + 40); i += 1) {
        const t = cm.getLine(i);
        if (t && t.trim().length > 0) {
            nextLine = i;
            break;
        }
    }
    const gNext = nextLine >= 0 ? getLineIndentGuides(cm, nextLine, indentUnit, tabSize, total) : 0;

    let prevLine = -1;
    for (let i = cursorLine - 1; i >= Math.max(0, cursorLine - 40); i -= 1) {
        const t = cm.getLine(i);
        if (t && t.trim().length > 0) {
            prevLine = i;
            break;
        }
    }
    const gPrev = prevLine >= 0 ? getLineIndentGuides(cm, prevLine, indentUnit, tabSize, total) : 0;

    let activeCol = -1;
    let seedLine = -1;

    if (gNext > g) {
        activeCol = g;
        seedLine = cursorLine + 1;
    } else if (gPrev > g && /^\s*(?:[}\])]|<\/)/.test(lineText)) {
        activeCol = g;
        seedLine = cursorLine - 1;
    } else if (g > 0) {
        activeCol = g - 1;
        seedLine = cursorLine;
    } else {
        return null;
    }

    if (seedLine < 0 || seedLine >= total || getLineIndentGuides(cm, seedLine, indentUnit, tabSize, total) <= activeCol) {
        return null;
    }

    let from = seedLine;
    while (from > 0 && getLineIndentGuides(cm, from - 1, indentUnit, tabSize, total) > activeCol) {
        from -= 1;
    }
    let to = seedLine;
    while (to + 1 < total && getLineIndentGuides(cm, to + 1, indentUnit, tabSize, total) > activeCol) {
        to += 1;
    }

    return { col: activeCol, from, to };
}

function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createIndentAwareRangeFinder(CodeMirror) {
    return function oyisoIndentRangeFinder(cm, start) {
        if (!cm || typeof cm.lineCount !== 'function' || typeof cm.getLine !== 'function') return undefined;
        const total = cm.lineCount();
        const lineNo = typeof start?.line === 'number' ? start.line : -1;
        if (lineNo < 0 || lineNo + 1 >= total) return undefined;

        const indentUnit = Math.max(1, Number(cm.getOption?.('indentUnit')) || 2);
        const tabSize = Math.max(1, Number(cm.getOption?.('tabSize')) || indentUnit);
        const curText = cm.getLine(lineNo) ?? '';
        if (curText.trim().length === 0) return undefined;

        const curGuides = Math.floor(countIndentColumns(curText, tabSize) / indentUnit);

        // Only allow folding when the next non-empty line is more indented (matches indent guides 1:1)
        let nextLine = -1;
        for (let i = lineNo + 1; i < Math.min(total, lineNo + 40); i += 1) {
            const t = cm.getLine(i);
            if (t && t.trim().length > 0) {
                nextLine = i;
                break;
            }
        }
        if (nextLine < 0) return undefined;
        const nextGuides = Math.floor(countIndentColumns(cm.getLine(nextLine) ?? '', tabSize) / indentUnit);
        if (nextGuides <= curGuides) return undefined;

        const autoFold = CodeMirror?.fold?.auto;
        if (typeof autoFold === 'function') {
            const range = autoFold(cm, start);
            if (range && range.to.line > range.from.line) {
                return range;
            }
        }

        let endLine = nextLine;
        for (let i = nextLine + 1; i < total; i += 1) {
            const t = cm.getLine(i);
            if (!t || t.trim().length === 0) continue;
            const g = Math.floor(countIndentColumns(t, tabSize) / indentUnit);
            if (g > curGuides) {
                endLine = i;
            } else {
                break;
            }
        }
        if (endLine <= lineNo || typeof CodeMirror?.Pos !== 'function') return undefined;
        return {
            from: CodeMirror.Pos(lineNo, curText.length),
            to: CodeMirror.Pos(endLine, (cm.getLine(endLine) ?? '').length),
        };
    };
}

const SYMBOL_TOKEN_RE = /\b(?:variable|variable-2|variable-3|def|property|attribute|qualifier|builtin|oyiso-fn)\b/;
const EXCLUDED_OCC_TOKEN_RE = /\b(?:comment|string|string-2|number|keyword|operator|meta|bracket)\b/;
const IDENT_WORD_RE = /^[a-zA-Z_$][\w$-]{1,}$/;

function isHighlightableSymbolToken(token) {
    if (!token || !token.type || !IDENT_WORD_RE.test(token.string || '')) return false;
    if (EXCLUDED_OCC_TOKEN_RE.test(token.type)) return false;
    if (SYMBOL_TOKEN_RE.test(token.type)) return true;
    // Allow CSS element selectors (tag + oyiso-css) while skipping HTML tags (handled by matchTags)
    return /\btag\b/.test(token.type) && /\boyiso-css\b/.test(token.type);
}

function findSymbolAtCursor(cm) {
    if (!cm || typeof cm.getTokenAt !== 'function') return null;
    const head = cm.getCursor?.('head');
    if (!head) return null;
    let tok = cm.getTokenAt(head);
    if (isHighlightableSymbolToken(tok) && head.ch >= tok.start && head.ch <= tok.end) {
        return { word: tok.string, isCss: /\boyiso-css\b/.test(tok.type) };
    }
    const lineText = cm.getLine?.(head.line) ?? '';
    if (head.ch < lineText.length) {
        tok = cm.getTokenAt({ line: head.line, ch: head.ch + 1 });
        if (isHighlightableSymbolToken(tok) && head.ch >= tok.start && head.ch <= tok.end) {
            return { word: tok.string, isCss: /\boyiso-css\b/.test(tok.type) };
        }
    }
    return null;
}

function clearAccidentalDomSelection(wrapper) {
    if (typeof window === 'undefined' || !wrapper) return;
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed) return;
    if (wrapper.contains(sel.anchorNode) || wrapper.contains(sel.focusNode)) {
        sel.removeAllRanges();
    }
}

function findFoldMark(cm, CM, lineNo) {
    if (!cm || !CM?.Pos || typeof cm.findMarks !== 'function') return null;
    const marks = cm.findMarks(CM.Pos(lineNo, 0), CM.Pos(lineNo + 1, 0)) || [];
    for (const mark of marks) {
        if (mark?.__isFold) {
            const pos = typeof mark.find === 'function' ? mark.find(-1) : null;
            if (pos && pos.line === lineNo) return mark;
        }
    }
    return null;
}

function toggleFoldAtLine(cm, CM, lineNo, foldConfig) {
    if (!cm || !CM?.Pos || lineNo < 0) return false;
    const existing = findFoldMark(cm, CM, lineNo);
    if (existing) {
        existing.clear();
        return true;
    }
    if (typeof cm.foldCode === 'function') {
        cm.foldCode(CM.Pos(lineNo, 0), foldConfig);
        return true;
    }
    return false;
}

function resolveLineNumberFromRow(row) {
    const numText = row?.querySelector?.('.CodeMirror-linenumber')?.textContent?.trim();
    const parsed = numText ? parseInt(numText, 10) - 1 : -1;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : -1;
}

function animateTargets(targets, frames, options) {
    for (const el of targets) {
        if (!el || typeof el.animate !== 'function') continue;
        if (typeof el.getAnimations === 'function') {
            for (const anim of el.getAnimations()) anim.cancel();
        }
        el.animate(frames, options);
    }
}

function animateFoldTransition(cm, kind, from, to) {
    if (!cm || prefersReducedMotion()) return;
    const fromLine = typeof from?.line === 'number' ? from.line : -1;
    const toLine = typeof to?.line === 'number' ? to.line : fromLine;
    if (fromLine < 0) return;

    const span = Math.max(1, toLine - fromLine);
    const lineH = (typeof cm.defaultTextHeight === 'function' ? cm.defaultTextHeight() : 0) || 21;
    const deltaY = Math.min(span * lineH, 220);
    const easing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const duration = 200;

    requestAnimationFrame(() => {
        const wrapper = cm.getWrapperElement?.();
        if (!wrapper) return;

        // 1. Animate the fold chevron arrow on `fromLine` (CodeMirror recreates the marker element on toggle)
        const marker = cm.lineInfo?.(fromLine)?.gutterMarkers?.['CodeMirror-foldgutter'];
        if (marker && marker.classList) {
            const animClass = kind === 'fold' ? 'is-anim-folding' : 'is-anim-unfolding';
            marker.classList.remove('is-anim-folding', 'is-anim-unfolding');
            marker.classList.add(animClass);
            window.setTimeout(() => marker.classList?.remove(animClass), 240);
        }

        const codeContainer = wrapper.querySelector('.CodeMirror-code');
        if (!codeContainer) return;

        // Animate `.CodeMirror-line` and `.CodeMirror-gutter-wrapper` directly instead of the parent row,
        // so the parent row never creates a stacking context that traps gutter line numbers (z-index 4)
        // behind `.CodeMirror-gutters` (z-index 3).
        const rows = Array.from(codeContainer.children);
        for (const row of rows) {
            const numText = row.querySelector?.('.CodeMirror-linenumber')?.textContent?.trim();
            const rowLine = numText ? parseInt(numText, 10) - 1 : -1;
            if (!Number.isFinite(rowLine) || rowLine < 0) continue;

            const pre = row.querySelector?.('.CodeMirror-line');
            const gutterWrap = row.querySelector?.('.CodeMirror-gutter-wrapper');
            const targets = [pre, gutterWrap].filter(Boolean);

            if (kind === 'fold') {
                if (rowLine === fromLine) {
                    const pill = row.querySelector?.('.CodeMirror-foldmarker');
                    if (pill && typeof pill.animate === 'function') {
                        pill.animate(
                            [
                                { opacity: 0, transform: 'scale(0.72)' },
                                { opacity: 1, transform: 'scale(1)' },
                            ],
                            { duration: 180, easing }
                        );
                    }
                } else if (rowLine > fromLine) {
                    animateTargets(
                        targets,
                        [
                            { transform: `translateY(${deltaY}px)` },
                            { transform: 'translateY(0)' },
                        ],
                        { duration, easing }
                    );
                }
            } else if (rowLine > fromLine && rowLine <= toLine) {
                const delay = Math.min((rowLine - fromLine - 1) * 14, 70);
                animateTargets(
                    targets,
                    [
                        { opacity: 0, transform: 'translateY(-8px)' },
                        { opacity: 1, transform: 'translateY(0)' },
                    ],
                    { duration: 210, delay, easing, fill: 'backwards' }
                );
            } else if (rowLine > toLine) {
                animateTargets(
                    targets,
                    [
                        { transform: `translateY(${-deltaY}px)` },
                        { transform: 'translateY(0)' },
                    ],
                    { duration, easing }
                );
            }
        }
    });
}

function applyActiveGuideAttr(element, lineNo, guides, scope) {
    if (scope && lineNo >= scope.from && lineNo <= scope.to && guides > scope.col) {
        element.setAttribute('data-active-guide', String(scope.col));
        element.style.setProperty('--oyiso-active-guide', String(scope.col));
    } else {
        element.removeAttribute('data-active-guide');
        element.style.removeProperty('--oyiso-active-guide');
    }
}

function readStoredTheme() {
    try {
        const stored = window.localStorage?.getItem(THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') return stored;
    } catch {
        // Ignore storage errors in restricted environments.
    }
    return 'dark';
}

function persistTheme(nextTheme) {
    try {
        window.localStorage?.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
        // Ignore storage errors in restricted environments.
    }
    document.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: nextTheme }));
}

function syncBodyPopupTheme(theme) {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.classList.add('oyiso-cm-popup-themed');
    document.body.classList.toggle('oyiso-cm-popup-dark', theme === 'dark');
}

function resolveModeMeta(field) {
    const rawMode = field?.settings?.mode;
    const modeName = typeof rawMode === 'string'
        ? rawMode.toLowerCase()
        : typeof rawMode?.name === 'string'
            ? rawMode.name.toLowerCase()
            : 'htmlmixed';

    let lang = 'HTML';
    let dot = 'html';
    let ext = 'html';
    if (modeName.includes('css')) {
        lang = 'CSS';
        dot = 'css';
        ext = 'css';
    } else if (modeName.includes('json')) {
        lang = 'JSON';
        dot = 'json';
        ext = 'json';
    } else if (modeName.includes('shell') || modeName.includes('bash') || modeName === 'sh' || modeName.includes('x-sh')) {
        lang = 'BASH';
        dot = 'bash';
        ext = 'sh';
    } else if (modeName.includes('javascript') || modeName === 'js') {
        lang = 'JS';
        dot = 'js';
        ext = 'js';
    }

    let filename = typeof field?.settings?.filename === 'string' ? field.settings.filename.trim() : '';
    if (!filename) {
        const id = String(field?.id || '');
        if (id.includes('head')) filename = `head.${ext}`;
        else if (id.includes('footer')) filename = `footer.${ext}`;
        else filename = `snippet.${ext}`;
    }

    const placeholder = typeof field?.settings?.placeholder === 'string'
        ? field.settings.placeholder
        : `<!-- 在此输入 ${lang} 代码 -->`;

    return { lang, dot, filename, placeholder };
}

async function copyTextToClipboard(value) {
    if (!value) return false;
    if (navigator?.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(value);
            return true;
        } catch {
            // Fall through to execCommand fallback.
        }
    }
    try {
        const helper = document.createElement('textarea');
        helper.value = value;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        helper.style.pointerEvents = 'none';
        document.body.appendChild(helper);
        helper.select();
        const ok = document.execCommand('copy');
        helper.remove();
        return ok;
    } catch {
        return false;
    }
}

function EditorToolButton({ label, active = false, disabled = false, danger = false, copied = false, extraProps = null, onClick, children }) {
    return (
        <SettingsTooltip content={label}>
            <button
                type="button"
                className={
                    'oyiso-code-editor-tool'
                    + (active ? ' is-active' : '')
                    + (danger ? ' is-danger' : '')
                    + (copied ? ' is-copied' : '')
                }
                aria-label={label}
                aria-pressed={active ? 'true' : undefined}
                disabled={disabled}
                onMouseDown={event => event.preventDefault()}
                onClick={onClick}
                {...(extraProps || {})}
            >
                {children}
            </button>
        </SettingsTooltip>
    );
}

export function CodeEditor({ field, config, inputProps, onCopy: externalOnCopy = null, copied: externalCopied = undefined, copyAttr = '' }) {
    const initialValue = text(field.value);
    const meta = useMemo(() => resolveModeMeta(field), [field]);
    const isReadOnly = Boolean(inputProps?.readOnly || field?.settings?.readOnly);
    const minHeight = useMemo(() => {
        const parsed = Number(field?.settings?.minHeight);
        return Number.isFinite(parsed) && parsed >= 100 ? Math.min(MAX_HEIGHT, parsed) : MIN_HEIGHT;
    }, [field?.settings?.minHeight]);
    const resolvedHeight = useMemo(() => {
        const parsed = Number(field?.settings?.height);
        return Number.isFinite(parsed) && parsed >= minHeight ? Math.min(MAX_HEIGHT, parsed) : Math.max(minHeight, DEFAULT_HEIGHT);
    }, [field?.settings?.height, minHeight]);

    const [theme, setTheme] = useState(readStoredTheme);
    const [wrap, setWrap] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [focused, setFocused] = useState(false);
    const [internalCopied, setInternalCopied] = useState(false);
    const [codeValue, setCodeValue] = useState(initialValue);
    const [savedValue, setSavedValue] = useState(initialValue);
    const [height, setHeight] = useState(resolvedHeight);
    const [cursor, setCursor] = useState({ line: 1, col: 1, selected: 0 });
    const [stats, setStats] = useState(() => ({
        lines: initialValue ? initialValue.split(/\r?\n/).length : 1,
        chars: initialValue.length,
        empty: initialValue.trim().length === 0,
    }));
    const [lintState, setLintState] = useState({ errors: 0, warnings: 0, first: null });
    const [hasCodeMirror, setHasCodeMirror] = useState(false);

    const hiddenRef = useRef(null);
    const wrapRefEl = useRef(null);
    const shellRef = useRef(null);
    const surfaceRef = useRef(null);
    const hostNodeRef = useRef(null);
    const textareaRef = useRef(null);
    const editorRef = useRef(null);
    const copyTimerRef = useRef(0);
    const resizeCleanupRef = useRef(null);
    const toggleFullscreenRef = useRef(null);
    const inlineHeightRef = useRef(resolvedHeight + 68);
    const manualResizedRef = useRef(false);
    const heightRef = useRef(height);
    const themeRef = useRef(theme);
    const wrapStateRef = useRef(wrap);
    const settingsRef = useRef({
        fieldSettings: field.settings,
        codeEditor: config?.codeEditor,
        placeholder: meta.placeholder,
        initialValue,
        disabled: Boolean(inputProps?.disabled),
        readOnly: isReadOnly,
    });

    heightRef.current = height;
    themeRef.current = theme;
    wrapStateRef.current = wrap;
    settingsRef.current = {
        fieldSettings: field.settings,
        codeEditor: config?.codeEditor,
        placeholder: meta.placeholder,
        initialValue,
        disabled: Boolean(inputProps?.disabled),
        readOnly: isReadOnly,
    };

    const syncStatsFromValue = useCallback(value => {
        const str = typeof value === 'string' ? value : '';
        setStats({
            lines: str ? str.split(/\r?\n/).length : 1,
            chars: str.length,
            empty: str.trim().length === 0,
        });
    }, []);

    const commitValueToForm = useCallback(value => {
        const str = typeof value === 'string' ? value : '';
        setCodeValue(str);
        if (hiddenRef.current) {
            hiddenRef.current.value = str;
            notifyChange(hiddenRef.current);
        }
        syncStatsFromValue(str);
    }, [syncStatsFromValue]);

    useEffect(() => {
        function onThemeSync(event) {
            const next = event?.detail;
            if (next === 'dark' || next === 'light') {
                setTheme(next);
            }
        }
        document.addEventListener(THEME_EVENT, onThemeSync);
        return () => document.removeEventListener(THEME_EVENT, onThemeSync);
    }, []);

    useEffect(() => {
        if (isReadOnly) return undefined;
        function onSettingsSaved() {
            const current = editorRef.current
                ? editorRef.current.getValue()
                : (textareaRef.current?.value ?? '');
            setSavedValue(current);
        }
        document.addEventListener('oyiso-settings-saved', onSettingsSaved);
        document.addEventListener('oyiso-settings-restored', onSettingsSaved);
        return () => {
            document.removeEventListener('oyiso-settings-saved', onSettingsSaved);
            document.removeEventListener('oyiso-settings-restored', onSettingsSaved);
        };
    }, [isReadOnly]);

    useEffect(() => {
        syncBodyPopupTheme(theme);
    }, [theme]);

    useEffect(() => () => {
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        resizeCleanupRef.current?.();
    }, []);

    useEffect(() => {
        if (!fullscreen) return undefined;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        function onKeyDown(event) {
            if (event.key === 'Escape') {
                const cm = editorRef.current;
                if (cm?.state?.completionActive) return;
                if (cm?.getWrapperElement?.()?.querySelector('.CodeMirror-dialog')) return;
                event.preventDefault();
                setFullscreen(false);
            }
        }
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [fullscreen]);

    // Initialize CodeMirror (or fallback textarea) once inside a stable detached host node
    // so toggling fullscreen can move the live instance between inline and body portal without unmounting.
    useLayoutEffect(() => {
        const { codeEditor, fieldSettings, placeholder, initialValue: startValue, disabled, readOnly } = settingsRef.current;

        const host = document.createElement('div');
        host.className = 'oyiso-code-editor-host';

        const textarea = document.createElement('textarea');
        textarea.className = 'oyiso-code-textarea';
        textarea.value = startValue;
        textarea.placeholder = placeholder;
        textarea.spellcheck = false;
        textarea.rows = 10;
        if (disabled) textarea.disabled = true;
        if (readOnly) textarea.readOnly = true;

        host.appendChild(textarea);
        hostNodeRef.current = host;
        textareaRef.current = textarea;

        if (surfaceRef.current) {
            surfaceRef.current.appendChild(host);
        }

        if (!codeEditor || !window.wp?.codeEditor) {
            setHasCodeMirror(false);
            const onFallbackInput = () => commitValueToForm(textarea.value);
            const onFallbackSelect = () => {
                const before = textarea.value.slice(0, textarea.selectionStart || 0);
                const parts = before.split(/\r?\n/);
                setCursor({
                    line: parts.length,
                    col: parts[parts.length - 1].length + 1,
                    selected: Math.max(0, (textarea.selectionEnd || 0) - (textarea.selectionStart || 0)),
                });
            };
            const onFallbackFocus = () => setFocused(true);
            const onFallbackBlur = () => setFocused(false);

            textarea.addEventListener('input', onFallbackInput);
            textarea.addEventListener('keyup', onFallbackSelect);
            textarea.addEventListener('click', onFallbackSelect);
            textarea.addEventListener('focus', onFallbackFocus);
            textarea.addEventListener('blur', onFallbackBlur);
            syncStatsFromValue(startValue);

            return () => {
                textarea.removeEventListener('input', onFallbackInput);
                textarea.removeEventListener('keyup', onFallbackSelect);
                textarea.removeEventListener('click', onFallbackSelect);
                textarea.removeEventListener('focus', onFallbackFocus);
                textarea.removeEventListener('blur', onFallbackBlur);
                host.remove();
                hostNodeRef.current = null;
                textareaRef.current = null;
            };
        }

        let disposed = false;
        let cleanupEditor = null;

        function mountCodeMirror() {
            if (disposed) return null;
            const {
                codeEditor: activeCodeEditor,
                fieldSettings: activeFieldSettings,
                placeholder: activePlaceholder,
                disabled: activeDisabled,
                readOnly: activeReadOnly,
            } = settingsRef.current;

            if (!activeCodeEditor || !window.wp?.codeEditor) {
                setHasCodeMirror(false);
                return null;
            }

            textarea.disabled = activeDisabled;
            textarea.readOnly = activeReadOnly;

            const {
                filename: _filename,
                placeholder: _placeholder,
                height: _height,
                minHeight: _minHeight,
                language: _language,
                readOnly: _readOnly,
                ...cmOverrides
            } = activeFieldSettings || {};

            const baseCm = activeCodeEditor.codemirror || {};
            const allowLint = !activeReadOnly && cmOverrides.lint !== false && Boolean(baseCm.lint);
            const baseGutters = Array.isArray(baseCm.gutters)
                ? baseCm.gutters.filter(item => allowLint || item !== 'CodeMirror-lint-markers')
                : [];
            const gutters = Array.from(new Set([
                ...baseGutters,
                ...(allowLint ? ['CodeMirror-lint-markers'] : []),
                'CodeMirror-linenumbers',
                'CodeMirror-foldgutter',
            ]));

            const handleLintUpdate = annotations => {
                const list = Array.isArray(annotations) ? annotations : [];
                let errors = 0;
                let warnings = 0;
                for (const item of list) {
                    if (item?.severity === 'error') errors += 1;
                    else warnings += 1;
                }
                const first = list.find(item => item?.severity === 'error') || list[0] || null;
                setLintState({ errors, warnings, first });
            };

            const lintConfig = allowLint
                ? {
                    ...(typeof baseCm.lint === 'object' ? baseCm.lint : {}),
                    onUpdateLinting: handleLintUpdate,
                }
                : false;

            const hintOptions = activeReadOnly
                ? undefined
                : {
                    hint: oyisoCodeHint,
                    completeSingle: false,
                    closeOnUnfocus: true,
                };

            const cmGlobalRef = window.wp?.CodeMirror || window.CodeMirror;
            const rangeFinder = createIndentAwareRangeFinder(cmGlobalRef);
            const foldConfig = {
                rangeFinder,
                minFoldSize: 1,
                widget: '...',
            };

            const instance = window.wp.codeEditor.initialize(textarea, {
                ...activeCodeEditor,
                htmlhint: {
                    ...(activeCodeEditor.htmlhint || {}),
                    'doctype-first': false,
                    'space-tab-mixed-disabled': false,
                },
                codemirror: {
                    ...baseCm,
                    lint: lintConfig,
                    ...(hintOptions ? { hintOptions } : {}),
                    indentUnit: 2,
                    tabSize: 2,
                    indentWithTabs: false,
                    lineNumbers: true,
                    lineWrapping: wrapStateRef.current,
                    styleActiveLine: true,
                    matchBrackets: true,
                    matchTags: { bothTags: true },
                    autoCloseBrackets: !activeReadOnly,
                    autoCloseTags: !activeReadOnly,
                    foldGutter: foldConfig,
                    foldOptions: foldConfig,
                    gutters,
                    highlightSelectionMatches: { showToken: false, minChars: 2, annotateScrollbar: false },
                    placeholder: activeReadOnly ? '' : activePlaceholder,
                    readOnly: activeDisabled || activeReadOnly ? true : false,
                ...cmOverrides,
                extraKeys: {
                    ...(baseCm.extraKeys || {}),
                    ...(cmOverrides.extraKeys || {}),
                    'Ctrl-Space': cm => {
                        if (cm.getOption('readOnly') || !hintOptions) return;
                        syncBodyPopupTheme(themeRef.current);
                        cm.showHint?.(hintOptions);
                    },
                    Enter: cm => {
                        const pass = window.wp?.CodeMirror?.Pass;
                        if (cm.getOption('readOnly') || cm.somethingSelected()) return pass;
                        const cur = cm.getCursor();
                        const line = cm.getLine(cur.line) || '';
                        const before = line.slice(0, cur.ch);
                        const after = line.slice(cur.ch);
                        const indent = (line.match(/^[ \t]*/) || [''])[0];
                        const unit = ' '.repeat(cm.getOption('indentUnit') || 2);

                        const openTagMatch = before.match(/<([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?>\s*$/);
                        const closeTagMatch = after.match(/^\s*<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/);
                        const betweenTags = Boolean(
                            openTagMatch
                            && closeTagMatch
                            && !before.trimEnd().endsWith('/>')
                            && openTagMatch[1].toLowerCase() === closeTagMatch[1].toLowerCase()
                        );

                        const trimmedBefore = before.trimEnd();
                        const trimmedAfter = after.trimStart();
                        const betweenBrackets = (trimmedBefore.endsWith('{') && trimmedAfter.startsWith('}'))
                            || (trimmedBefore.endsWith('[') && trimmedAfter.startsWith(']'))
                            || (trimmedBefore.endsWith('(') && trimmedAfter.startsWith(')'));

                        if (!betweenTags && !betweenBrackets) return pass;

                        const fromCh = before.replace(/[ \t]+$/, '').length;
                        const toCh = cur.ch + (after.length - after.replace(/^[ \t]+/, '').length);
                        cm.operation(() => {
                            cm.replaceRange(
                                '\n' + indent + unit + '\n' + indent,
                                { line: cur.line, ch: fromCh },
                                { line: cur.line, ch: toCh },
                                '+input'
                            );
                            cm.setCursor({ line: cur.line + 1, ch: indent.length + unit.length });
                        });
                    },
                    Tab: cm => {
                        const pass = window.wp?.CodeMirror?.Pass;
                        if (cm.getOption('readOnly')) return pass;
                        if (cm.somethingSelected()) {
                            cm.indentSelection('add');
                        } else {
                            cm.replaceSelection('  ', 'end', '+input');
                        }
                    },
                    'Shift-Tab': cm => {
                        const pass = window.wp?.CodeMirror?.Pass;
                        if (cm.getOption('readOnly')) return pass;
                        cm.indentSelection('subtract');
                    },
                    'Shift-Alt-F': cm => {
                        if (cm.getOption('readOnly')) return;
                        cm.operation(() => {
                            const total = cm.lineCount();
                            for (let line = 0; line < total; line += 1) {
                                cm.indentLine(line, 'smart');
                            }
                        });
                    },
                    F11: () => toggleFullscreenRef.current?.(),
                },
            },
        });

        const editor = instance?.codemirror;
        if (!editor) {
            setHasCodeMirror(false);
            return null;
        }

        editorRef.current = editor;
        setHasCodeMirror(true);

        const renderedLines = new Map();
        let activeIndentScope = null;
        let editorHasFocus = false;
        let symbolMarks = [];
        let lastSymbolKey = '';

        function clearSymbolOccurrences() {
            if (symbolMarks.length > 0) {
                for (const mark of symbolMarks) {
                    mark.clear?.();
                }
                symbolMarks = [];
            }
            lastSymbolKey = '';
        }

        function syncSymbolOccurrences(forceFocusState) {
            const focusedNow = typeof forceFocusState === 'boolean'
                ? forceFocusState
                : typeof editor.hasFocus === 'function'
                    ? editor.hasFocus()
                    : editorHasFocus;

            if (!focusedNow || editor.somethingSelected?.() || typeof editor.getLineTokens !== 'function' || typeof editor.markText !== 'function') {
                clearSymbolOccurrences();
                return;
            }

            const symbol = findSymbolAtCursor(editor);
            if (!symbol) {
                clearSymbolOccurrences();
                return;
            }

            const total = editor.lineCount?.() || 0;
            const head = editor.getCursor?.('head');
            const key = `${symbol.word}:${symbol.isCss ? 'css' : 'code'}:${total}:${head?.line ?? 0}`;
            if (key === lastSymbolKey) return;

            clearSymbolOccurrences();
            lastSymbolKey = key;

            const startLine = total > 400 ? Math.max(0, (head?.line || 0) - 150) : 0;
            const endLine = total > 400 ? Math.min(total, (head?.line || 0) + 150) : total;

            editor.operation(() => {
                for (let lineNo = startLine; lineNo < endLine; lineNo += 1) {
                    const tokens = editor.getLineTokens(lineNo) || [];
                    for (const tok of tokens) {
                        if (tok.string !== symbol.word) continue;
                        if (!isHighlightableSymbolToken(tok)) continue;
                        const tokIsCss = /\boyiso-css\b/.test(tok.type);
                        if (tokIsCss !== symbol.isCss) continue;
                        const mark = editor.markText(
                            { line: lineNo, ch: tok.start },
                            { line: lineNo, ch: tok.end },
                            { className: 'oyiso-cm-symbol-occ' }
                        );
                        if (mark) symbolMarks.push(mark);
                    }
                }
            });
        }

        function syncActiveIndentScope(forceFocusState) {
            const focusedNow = typeof forceFocusState === 'boolean'
                ? forceFocusState
                : typeof editor.hasFocus === 'function'
                    ? editor.hasFocus()
                    : editorHasFocus;
            activeIndentScope = focusedNow ? computeActiveIndentScope(editor) : null;

            for (const [handle, entry] of renderedLines.entries()) {
                const lineNo = typeof editor.getLineNumber === 'function' ? editor.getLineNumber(handle) : -1;
                if (lineNo < 0 || !entry.el?.isConnected) {
                    renderedLines.delete(handle);
                    continue;
                }
                applyActiveGuideAttr(entry.el, lineNo, entry.guides, activeIndentScope);
            }
        }

        function onRenderLine(cm, line, element) {
            if (!element) return;
            const { guides, indentUnit } = resolveIndentGuides(cm, line);
            const lineNo = typeof cm.getLineNumber === 'function' ? cm.getLineNumber(line) : -1;
            if (guides > 0) {
                element.setAttribute('data-indent-guides', String(guides));
                element.style.setProperty('--oyiso-indent-guides', String(guides));
                element.style.setProperty('--oyiso-indent-unit', String(indentUnit));
                renderedLines.set(line, { el: element, guides });
                applyActiveGuideAttr(element, lineNo, guides, activeIndentScope);
            } else {
                element.removeAttribute('data-indent-guides');
                element.style.removeProperty('--oyiso-indent-guides');
                element.style.removeProperty('--oyiso-indent-unit');
                element.removeAttribute('data-active-guide');
                element.style.removeProperty('--oyiso-active-guide');
                renderedLines.delete(line);
            }
        }

        editor.on('renderLine', onRenderLine);

        const cmGlobal = window.wp?.CodeMirror || window.CodeMirror;
        const baseModeSpec = cmOverrides.mode || baseCm.mode || 'htmlmixed';
        if (ensureVsCodeOverlayMode(cmGlobal)) {
            editor.setOption('mode', { name: OVERLAY_MODE_NAME, baseMode: baseModeSpec });
        }

        function updateValue() {
            if (activeReadOnly) {
                syncStatsFromValue(editor.getValue());
                syncActiveIndentScope();
                syncSymbolOccurrences();
                return;
            }
            editor.save();
            commitValueToForm(editor.getValue());
            syncActiveIndentScope();
            syncSymbolOccurrences();
        }

        function updateCursor() {
            const head = editor.getCursor('head');
            const selected = editor.getSelection()?.length || 0;
            setCursor({ line: head.line + 1, col: head.ch + 1, selected });
            syncActiveIndentScope();
            syncSymbolOccurrences();
        }

        function onInputRead(cm, change) {
            if (activeReadOnly || !hintOptions || !cm.showHint || cm.state?.completionActive) return;
            if (!shouldTriggerIntelliSense(cm, change)) return;
            syncBodyPopupTheme(themeRef.current);
            cm.showHint(hintOptions);
        }

        function onFocus() {
            editorHasFocus = true;
            setFocused(true);
            syncBodyPopupTheme(themeRef.current);
            syncActiveIndentScope(true);
            syncSymbolOccurrences(true);
        }

        function onBlur() {
            editorHasFocus = false;
            setFocused(false);
            syncActiveIndentScope(false);
            clearSymbolOccurrences();
        }

        function onStartCompletion() {
            syncBodyPopupTheme(themeRef.current);
        }

        function onFold(cm, from, to) {
            animateFoldTransition(cm, 'fold', from, to);
            syncActiveIndentScope();
            syncSymbolOccurrences();
            if (!cm.somethingSelected?.()) {
                clearAccidentalDomSelection(cm.getWrapperElement?.());
            }
        }

        function onUnfold(cm, from, to) {
            animateFoldTransition(cm, 'unfold', from, to);
            syncActiveIndentScope();
            syncSymbolOccurrences();
            if (!cm.somethingSelected?.()) {
                clearAccidentalDomSelection(cm.getWrapperElement?.());
            }
        }

        // Handle fold chevron clicks directly and block gutter/fold events from leaking to
        // CodeMirror word-selection or external selection-popup tools (e.g. 划词翻译/工具).
        const cmWrapper = editor.getWrapperElement?.();
        const cmCode = cmWrapper?.querySelector?.('.CodeMirror-code');
        const GUTTER_OR_FOLD_SEL = '.CodeMirror-gutters, .CodeMirror-gutter-wrapper, .CodeMirror-gutter-elt, .CodeMirror-foldgutter-open, .CodeMirror-foldgutter-folded, .CodeMirror-foldmarker';

        function onWrapperDblClick(event) {
            if (event.target?.closest?.(GUTTER_OR_FOLD_SEL)) {
                event.preventDefault();
                event.stopPropagation();
            }
        }

        function onWrapperSelectStart(event) {
            if (event.target?.closest?.(GUTTER_OR_FOLD_SEL)) {
                event.preventDefault();
            }
        }

        function onWrapperMouseUpOrClickCapture(event) {
            if (event.target?.closest?.(GUTTER_OR_FOLD_SEL)) {
                event.preventDefault();
                event.stopPropagation();
                if (!editor.somethingSelected?.()) {
                    clearAccidentalDomSelection(cmWrapper);
                }
            }
        }

        function onWrapperMouseDownCapture(event) {
            if (event.button !== 0) return;
            const foldEl = event.target?.closest?.('.CodeMirror-foldgutter-open, .CodeMirror-foldgutter-folded');
            if (foldEl) {
                event.preventDefault();
                event.stopPropagation();
                const row = foldEl.closest('.CodeMirror-code > div');
                const lineNo = resolveLineNumberFromRow(row);
                if (lineNo >= 0) {
                    toggleFoldAtLine(editor, cmGlobalRef, lineNo, foldConfig);
                    if (!editor.somethingSelected?.()) {
                        clearAccidentalDomSelection(cmWrapper);
                    }
                }
                return;
            }
            if (event.target?.closest?.('.CodeMirror-gutters, .CodeMirror-gutter-wrapper, .CodeMirror-gutter-elt')) {
                event.preventDefault();
                event.stopPropagation();
            }
        }

        function onCodeMouseDownBubble(event) {
            if (event.target?.closest?.('.CodeMirror-foldmarker')) {
                event.preventDefault();
                event.stopPropagation();
                if (!editor.somethingSelected?.()) {
                    clearAccidentalDomSelection(cmWrapper);
                }
            }
        }

        cmWrapper?.addEventListener('dblclick', onWrapperDblClick, true);
        cmWrapper?.addEventListener('selectstart', onWrapperSelectStart, true);
        cmWrapper?.addEventListener('mousedown', onWrapperMouseDownCapture, true);
        cmWrapper?.addEventListener('mouseup', onWrapperMouseUpOrClickCapture, true);
        cmWrapper?.addEventListener('click', onWrapperMouseUpOrClickCapture, true);
        cmCode?.addEventListener('mousedown', onCodeMouseDownBubble, false);

        function refresh() {
            if (wrapRefEl.current?.closest('[data-section-id]:not([hidden])')) {
                requestAnimationFrame(() => editor.refresh());
            }
        }

        let wasHidden = true;
        const resizeObserver = typeof ResizeObserver === 'function'
            ? new ResizeObserver(entries => {
                const rect = entries[0]?.contentRect;
                const visible = Boolean(rect && rect.width > 0 && rect.height > 0);
                if (visible && wasHidden) {
                    wasHidden = false;
                    requestAnimationFrame(() => editor.refresh());
                } else if (!visible) {
                    wasHidden = true;
                }
            })
            : null;
        if (resizeObserver && surfaceRef.current) {
            resizeObserver.observe(surfaceRef.current);
        }

        editor.on('change', updateValue);
        editor.on('cursorActivity', updateCursor);
        editor.on('inputRead', onInputRead);
        editor.on('focus', onFocus);
        editor.on('blur', onBlur);
        editor.on('startCompletion', onStartCompletion);
        editor.on('fold', onFold);
        editor.on('unfold', onUnfold);
        document.addEventListener('oyiso-settings-section', refresh);
        syncStatsFromValue(editor.getValue());
        updateCursor();
        refresh();

            return () => {
                clearSymbolOccurrences();
                cmWrapper?.removeEventListener('dblclick', onWrapperDblClick, true);
                cmWrapper?.removeEventListener('selectstart', onWrapperSelectStart, true);
                cmWrapper?.removeEventListener('mousedown', onWrapperMouseDownCapture, true);
                cmWrapper?.removeEventListener('mouseup', onWrapperMouseUpOrClickCapture, true);
                cmWrapper?.removeEventListener('click', onWrapperMouseUpOrClickCapture, true);
                cmCode?.removeEventListener('mousedown', onCodeMouseDownBubble, false);
                renderedLines.clear();
                resizeObserver?.disconnect();
                document.removeEventListener('oyiso-settings-section', refresh);
                editor.off('renderLine', onRenderLine);
                editor.off('change', updateValue);
                editor.off('cursorActivity', updateCursor);
                editor.off('inputRead', onInputRead);
                editor.off('focus', onFocus);
                editor.off('blur', onBlur);
                editor.off('startCompletion', onStartCompletion);
                editor.off('fold', onFold);
                editor.off('unfold', onUnfold);
                editorRef.current = null;
                if (textarea.parentNode) {
                    editor.toTextArea();
                } else {
                    editor.getWrapperElement?.()?.remove();
                }
            };
        }

        let onDomReady = null;
        if (document.readyState === 'loading') {
            syncStatsFromValue(startValue);
            onDomReady = () => {
                document.removeEventListener('DOMContentLoaded', onDomReady);
                onDomReady = null;
                cleanupEditor = mountCodeMirror();
            };
            document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
        } else {
            cleanupEditor = mountCodeMirror();
        }

        return () => {
            disposed = true;
            if (onDomReady) {
                document.removeEventListener('DOMContentLoaded', onDomReady);
                onDomReady = null;
            }
            cleanupEditor?.();
            cleanupEditor = null;
            host.remove();
            hostNodeRef.current = null;
            textareaRef.current = null;
        };
    }, [field.key, commitValueToForm, syncStatsFromValue]);

    // Sync read-only code value, mode and auto-fit height when snippet props change
    const requestedMode = field?.settings?.mode;
    useEffect(() => {
        if (!isReadOnly) return;
        const cm = editorRef.current;
        if (cm && cm.getValue() !== initialValue) {
            cm.setValue(initialValue);
            cm.setCursor?.({ line: 0, ch: 0 });
            cm.scrollTo?.(0, 0);
        } else if (!cm && textareaRef.current && textareaRef.current.value !== initialValue) {
            textareaRef.current.value = initialValue;
        }
        setCodeValue(initialValue);
        syncStatsFromValue(initialValue);
    }, [initialValue, isReadOnly, syncStatsFromValue]);

    useEffect(() => {
        if (!isReadOnly || !requestedMode) return;
        const cm = editorRef.current;
        if (!cm) return;
        const cmGlobal = window.wp?.CodeMirror || window.CodeMirror;
        if (ensureVsCodeOverlayMode(cmGlobal)) {
            cm.setOption('mode', { name: OVERLAY_MODE_NAME, baseMode: requestedMode });
        } else {
            cm.setOption('mode', requestedMode);
        }
    }, [requestedMode, isReadOnly]);

    useEffect(() => {
        if (!isReadOnly || manualResizedRef.current) return;
        setHeight(resolvedHeight);
        heightRef.current = resolvedHeight;
        if (shellRef.current) {
            shellRef.current.style.setProperty('--oyiso-code-editor-height', `${resolvedHeight}px`);
        }
        requestAnimationFrame(() => editorRef.current?.refresh?.());
    }, [resolvedHeight, isReadOnly]);

    // Move live editor host node between inline surface and fullscreen portal surface
    useLayoutEffect(() => {
        const surface = surfaceRef.current;
        const host = hostNodeRef.current;
        if (surface && host && host.parentNode !== surface) {
            surface.appendChild(host);
        }
        const frame = requestAnimationFrame(() => {
            editorRef.current?.refresh?.();
            if (fullscreen) {
                syncBodyPopupTheme(themeRef.current);
                editorRef.current?.focus?.();
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [fullscreen]);

    useEffect(() => {
        const cm = editorRef.current;
        if (!cm) return;
        cm.setOption('lineWrapping', wrap);
        cm.refresh();
    }, [wrap]);

    const readCurrentValue = useCallback(() => {
        if (editorRef.current) return editorRef.current.getValue();
        return textareaRef.current?.value ?? '';
    }, []);

    const handleFormat = useCallback(() => {
        const cm = editorRef.current;
        if (!cm) return;
        cm.operation(() => {
            if (cm.somethingSelected()) {
                const from = cm.getCursor('from').line;
                const to = cm.getCursor('to').line;
                for (let line = from; line <= to; line += 1) {
                    cm.indentLine(line, 'smart');
                }
            } else {
                const total = cm.lineCount();
                for (let line = 0; line < total; line += 1) {
                    cm.indentLine(line, 'smart');
                }
            }
        });
        cm.focus();
    }, []);

    const handleSearch = useCallback(() => {
        const cm = editorRef.current;
        if (!cm) return;
        cm.focus();
        cm.execCommand('findPersistent');
    }, []);

    const handleCopy = useCallback(async () => {
        if (typeof externalOnCopy === 'function') {
            externalOnCopy();
            return;
        }
        const value = readCurrentValue();
        if (!value) return;
        const ok = await copyTextToClipboard(value);
        if (!ok) return;
        setInternalCopied(true);
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setInternalCopied(false), 1800);
    }, [externalOnCopy, readCurrentValue]);

    const handleClear = useCallback(() => {
        const cm = editorRef.current;
        if (cm) {
            cm.setValue('');
            cm.focus();
            return;
        }
        const el = textareaRef.current;
        if (!el) return;
        el.value = '';
        commitValueToForm('');
        el.focus();
    }, [commitValueToForm]);

    const handleToggleTheme = useCallback(() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        persistTheme(next);
        syncBodyPopupTheme(next);
    }, [theme]);

    const handleToggleFullscreen = useCallback(() => {
        setFullscreen(prev => {
            if (!prev && wrapRefEl.current) {
                const measured = wrapRefEl.current.getBoundingClientRect().height;
                if (measured > 0) inlineHeightRef.current = Math.round(measured);
            }
            return !prev;
        });
    }, []);
    toggleFullscreenRef.current = handleToggleFullscreen;

    const handleJumpFirstLint = useCallback(() => {
        const cm = editorRef.current;
        const target = lintState.first?.from;
        if (!cm || !target) return;
        cm.focus();
        cm.setCursor(target);
        cm.scrollIntoView(target, 60);
    }, [lintState.first]);

    const handleResizePointerDown = useCallback(event => {
        if (fullscreen || event.button !== 0) return;
        event.preventDefault();
        resizeCleanupRef.current?.();
        const grip = event.currentTarget;
        const pointerId = event.pointerId;
        const startY = event.clientY;
        const startHeight = heightRef.current;
        let currentHeight = startHeight;
        let lastRefreshHeight = startHeight;
        let rafId = 0;

        grip?.setPointerCapture?.(pointerId);
        shellRef.current?.classList.add('is-resizing');

        function applyFrame() {
            rafId = 0;
            if (shellRef.current) {
                shellRef.current.style.setProperty('--oyiso-code-editor-height', `${currentHeight}px`);
            }
            if (currentHeight - lastRefreshHeight >= 180) {
                lastRefreshHeight = currentHeight;
                editorRef.current?.refresh?.();
            }
        }

        function onMove(moveEvent) {
            const next = Math.max(minHeight, Math.min(MAX_HEIGHT, Math.round(startHeight + (moveEvent.clientY - startY))));
            if (next === currentHeight) return;
            currentHeight = next;
            manualResizedRef.current = true;
            if (!rafId) {
                rafId = requestAnimationFrame(applyFrame);
            }
        }

        function cleanup() {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            grip?.releasePointerCapture?.(pointerId);
            shellRef.current?.classList.remove('is-resizing');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', cleanup);
            window.removeEventListener('pointercancel', cleanup);
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            resizeCleanupRef.current = null;
            if (shellRef.current) {
                shellRef.current.style.setProperty('--oyiso-code-editor-height', `${currentHeight}px`);
            }
            heightRef.current = currentHeight;
            setHeight(currentHeight);
            editorRef.current?.refresh?.();
        }

        resizeCleanupRef.current = cleanup;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'ns-resize';
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', cleanup);
        window.addEventListener('pointercancel', cleanup);
    }, [fullscreen, minHeight]);

    const hasLintIssues = !isReadOnly && (lintState.errors > 0 || lintState.warnings > 0);
    const isLocked = Boolean(inputProps?.disabled || isReadOnly);
    const isDirty = !isReadOnly && codeValue !== savedValue;
    const copied = externalCopied !== undefined ? Boolean(externalCopied) : internalCopied;
    const copyExtraProps = copyAttr ? { [copyAttr]: '' } : null;

    const editorShell = (
        <div
            ref={shellRef}
            className={
                'oyiso-code-editor'
                + (focused ? ' is-focused' : '')
                + (fullscreen ? ' is-fullscreen' : '')
                + (isReadOnly ? ' is-readonly' : '')
                + (isDirty ? ' is-dirty' : '')
            }
            data-theme={theme}
            data-wrap={wrap ? 'true' : 'false'}
            style={!fullscreen
                ? {
                    '--oyiso-code-editor-height': `${height}px`,
                    '--oyiso-code-editor-min-height': `${minHeight}px`,
                }
                : undefined}
        >
            <div className="oyiso-code-editor-bar">
                <div className="oyiso-code-editor-tab">
                    <CodeLangIcon lang={meta.dot} className="oyiso-code-editor-lang-icon" />
                    <span className="oyiso-code-editor-filename">{meta.filename}</span>
                    {!isReadOnly ? (
                        <span
                            className={'oyiso-code-editor-dirty-slot' + (isDirty ? ' is-visible' : '')}
                            aria-hidden={isDirty ? undefined : 'true'}
                        >
                            <SettingsTooltip content="未保存更改">
                                <span
                                    className="oyiso-code-editor-dirty-dot"
                                    aria-label={isDirty ? '未保存更改' : undefined}
                                />
                            </SettingsTooltip>
                        </span>
                    ) : null}
                </div>

                <div className="oyiso-code-editor-actions">
                    {hasCodeMirror ? (
                        <>
                            <EditorToolButton label="查找 (Ctrl+F)" onClick={handleSearch}>
                                <Search size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            </EditorToolButton>
                            {!isReadOnly ? (
                                <EditorToolButton label="自动缩进 (Shift+Alt+F)" disabled={stats.empty || isLocked} onClick={handleFormat}>
                                    <WandSparkles size={13.5} strokeWidth={1.85} aria-hidden="true" />
                                </EditorToolButton>
                            ) : null}
                            <EditorToolButton
                                label={wrap ? '关闭自动换行' : '开启自动换行'}
                                active={wrap}
                                onClick={() => setWrap(prev => !prev)}
                            >
                                <WrapText size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            </EditorToolButton>
                            <span className="oyiso-code-editor-sep" aria-hidden="true" />
                        </>
                    ) : null}

                    <EditorToolButton
                        label={theme === 'dark' ? '切换浅色主题' : '切换 VS Code 暗色'}
                        onClick={handleToggleTheme}
                    >
                        {theme === 'dark'
                            ? <Sun size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            : <Moon size={13.5} strokeWidth={1.85} aria-hidden="true" />}
                    </EditorToolButton>

                    <EditorToolButton
                        label={copied ? '已复制' : '复制代码'}
                        disabled={stats.empty}
                        copied={copied}
                        extraProps={copyExtraProps}
                        onClick={handleCopy}
                    >
                        {copied
                            ? <Check size={13.5} strokeWidth={2.2} aria-hidden="true" />
                            : <Copy size={13.5} strokeWidth={1.85} aria-hidden="true" />}
                    </EditorToolButton>

                    {!isReadOnly ? (
                        <EditorToolButton
                            label="清空代码"
                            danger
                            disabled={stats.empty || isLocked}
                            onClick={handleClear}
                        >
                            <Trash2 size={13.5} strokeWidth={1.85} aria-hidden="true" />
                        </EditorToolButton>
                    ) : null}

                    <span className="oyiso-code-editor-sep" aria-hidden="true" />

                    <EditorToolButton
                        label={fullscreen ? '退出全屏 (Esc)' : (isReadOnly ? '全屏查看 (F11)' : '全屏编辑 (F11)')}
                        active={fullscreen}
                        onClick={handleToggleFullscreen}
                    >
                        {fullscreen
                            ? <Minimize2 size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            : <Maximize2 size={13.5} strokeWidth={1.85} aria-hidden="true" />}
                    </EditorToolButton>
                </div>
            </div>

            <div className="oyiso-code-editor-surface" ref={surfaceRef} />

            <div className="oyiso-code-editor-status">
                <div className="oyiso-code-editor-status-left">
                    {isReadOnly ? (
                        <span className="oyiso-code-editor-readonly">
                            <Lock size={11.5} strokeWidth={2} aria-hidden="true" />
                            <span>只读</span>
                        </span>
                    ) : hasLintIssues ? (
                        <button
                            type="button"
                            className="oyiso-code-editor-lint-btn"
                            data-tone={lintState.errors > 0 ? 'error' : 'warning'}
                            onClick={handleJumpFirstLint}
                        >
                            {lintState.errors > 0 ? (
                                <span className="oyiso-code-editor-lint-item is-error">
                                    <AlertCircle size={12} strokeWidth={2} aria-hidden="true" />
                                    {lintState.errors}
                                </span>
                            ) : null}
                            {lintState.warnings > 0 ? (
                                <span className="oyiso-code-editor-lint-item is-warning">
                                    <AlertTriangle size={12} strokeWidth={2} aria-hidden="true" />
                                    {lintState.warnings}
                                </span>
                            ) : null}
                        </button>
                    ) : (
                        <span className="oyiso-code-editor-lint-ok">
                            <CheckCircle2 size={12} strokeWidth={1.9} aria-hidden="true" />
                            <span>{stats.empty ? '就绪' : '语法正常'}</span>
                        </span>
                    )}
                </div>

                <div className="oyiso-code-editor-status-right">
                    <span className="oyiso-code-editor-stat">
                        行 {cursor.line}, 列 {cursor.col}
                        {cursor.selected > 0 ? ` (已选 ${cursor.selected})` : ''}
                    </span>
                    <span className="oyiso-code-editor-stat">共 {stats.lines} 行</span>
                    {!isReadOnly ? (
                        <>
                            <span className="oyiso-code-editor-stat">Spaces: 2</span>
                            <span className="oyiso-code-editor-stat">UTF-8</span>
                        </>
                    ) : null}
                    <span className="oyiso-code-editor-stat">{meta.lang}</span>
                    {!fullscreen ? (
                        <span
                            className="oyiso-code-editor-resize"
                            role="separator"
                            aria-orientation="horizontal"
                            aria-label="拖拽调整编辑器高度"
                            onPointerDown={handleResizePointerDown}
                        />
                    ) : null}
                </div>
            </div>
        </div>
    );

    return (
        <div
            ref={wrapRefEl}
            className={'oyiso-code-editor-wrap' + (fullscreen ? ' is-fullscreen-active' : '') + (isReadOnly ? ' is-readonly' : '')}
            data-code-editor=""
            data-readonly={isReadOnly ? 'true' : undefined}
            data-theme={theme}
            style={fullscreen ? { minBlockSize: `${inlineHeightRef.current}px` } : undefined}
        >
            {inputProps?.name ? (
                <textarea
                    ref={hiddenRef}
                    id={inputProps?.id}
                    name={inputProps?.name}
                    value={codeValue}
                    readOnly
                    hidden
                    aria-hidden="true"
                    tabIndex={-1}
                    disabled={inputProps?.disabled}
                />
            ) : null}
            {fullscreen && typeof document !== 'undefined'
                ? createPortal(
                    <div className="oyiso-code-editor-portal" data-theme={theme}>
                        <div
                            className="oyiso-code-editor-backdrop"
                            aria-hidden="true"
                            onClick={() => setFullscreen(false)}
                        />
                        {editorShell}
                    </div>,
                    document.body,
                )
                : editorShell}
        </div>
    );
}

function resolveReadOnlyMode(language) {
    const lang = String(language || 'text').trim().toLowerCase();
    if (lang === 'json') return 'application/json';
    if (lang === 'bash' || lang === 'sh' || lang === 'shell') return 'shell';
    if (lang === 'css') return 'css';
    if (lang === 'js' || lang === 'javascript') return 'javascript';
    return 'htmlmixed';
}

/**
 * VS Code 2026 read-only snippet workbench for documentation panels (REST API / MCP).
 * Uses the live CodeMirror 5 CodeEditor in read-only mode when WordPress code-editor
 * assets are available, and gracefully falls back to the static highlighted block otherwise.
 */
export function VsCodeBlock({
    code,
    language = 'json',
    filename = '',
    copied = false,
    onCopy,
    copyAttr = '',
}) {
    const normalized = String(code ?? '').replace(/\r\n/g, '\n');
    const codeEditorConfig = typeof window !== 'undefined' ? window.oyisoSettings?.codeEditor : null;
    const hasWpCodeEditor = Boolean(codeEditorConfig && typeof window !== 'undefined' && window.wp?.codeEditor);

    const lineCount = normalized ? normalized.split('\n').length : 1;
    const fitHeight = Math.max(120, Math.min(420, lineCount * 21 + 18));
    const mode = resolveReadOnlyMode(language);
    const stableKeyRef = useRef(filename || `readonly-${language}`);

    const field = useMemo(() => ({
        key: `readonly-${stableKeyRef.current}`,
        id: '',
        value: normalized,
        settings: {
            mode,
            filename: filename || `example.${String(language || 'txt').toLowerCase()}`,
            height: fitHeight,
            minHeight: 120,
            lint: false,
            readOnly: true,
        },
    }), [normalized, mode, filename, language, fitHeight]);

    const config = useMemo(() => ({ codeEditor: codeEditorConfig }), [codeEditorConfig]);
    const inputProps = useMemo(() => ({ readOnly: true }), []);

    if (!hasWpCodeEditor) {
        return (
            <StaticVsCodeBlock
                code={normalized}
                language={language}
                filename={filename}
                copied={copied}
                onCopy={onCopy}
                copyAttr={copyAttr}
            />
        );
    }

    return (
        <CodeEditor
            field={field}
            config={config}
            inputProps={inputProps}
            onCopy={onCopy}
            copied={copied}
            copyAttr={copyAttr}
        />
    );
}
