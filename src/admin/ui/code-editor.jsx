import { createPortal, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import {
    AlertCircle,
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    Maximize2,
    Minimize2,
    Moon,
    Search,
    Sun,
    Trash2,
    WandSparkles,
    WrapText,
} from 'lucide-react';
import { CodeLangIcon } from './code-highlight';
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

function EditorToolButton({ label, active = false, disabled = false, danger = false, copied = false, onClick, children }) {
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
            >
                {children}
            </button>
        </SettingsTooltip>
    );
}

export function CodeEditor({ field, config, inputProps }) {
    const initialValue = text(field.value);
    const meta = useMemo(() => resolveModeMeta(field), [field]);

    const [theme, setTheme] = useState(readStoredTheme);
    const [wrap, setWrap] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [focused, setFocused] = useState(false);
    const [copied, setCopied] = useState(false);
    const [codeValue, setCodeValue] = useState(initialValue);
    const [height, setHeight] = useState(() => {
        const parsed = Number(field?.settings?.height);
        return Number.isFinite(parsed) && parsed >= MIN_HEIGHT ? Math.min(MAX_HEIGHT, parsed) : DEFAULT_HEIGHT;
    });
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
    const inlineHeightRef = useRef(DEFAULT_HEIGHT + 68);
    const heightRef = useRef(height);
    const themeRef = useRef(theme);
    const wrapStateRef = useRef(wrap);
    const settingsRef = useRef({
        fieldSettings: field.settings,
        codeEditor: config?.codeEditor,
        placeholder: meta.placeholder,
        initialValue,
        disabled: Boolean(inputProps?.disabled),
        readOnly: Boolean(inputProps?.readOnly),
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
        readOnly: Boolean(inputProps?.readOnly),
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

        const {
            filename: _filename,
            placeholder: _placeholder,
            height: _height,
            language: _language,
            ...cmOverrides
        } = fieldSettings || {};

        const baseCm = codeEditor.codemirror || {};
        const baseGutters = Array.isArray(baseCm.gutters) ? baseCm.gutters : [];
        const gutters = Array.from(new Set([
            ...baseGutters,
            'CodeMirror-lint-markers',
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

        const lintConfig = baseCm.lint
            ? {
                ...(typeof baseCm.lint === 'object' ? baseCm.lint : {}),
                onUpdateLinting: handleLintUpdate,
            }
            : false;

        const hintOptions = {
            hint: oyisoCodeHint,
            completeSingle: false,
            closeOnUnfocus: true,
        };

        const instance = window.wp.codeEditor.initialize(textarea, {
            ...codeEditor,
            htmlhint: {
                ...(codeEditor.htmlhint || {}),
                'doctype-first': false,
                'space-tab-mixed-disabled': false,
            },
            codemirror: {
                ...baseCm,
                lint: lintConfig,
                hintOptions,
                indentUnit: 2,
                tabSize: 2,
                indentWithTabs: false,
                lineNumbers: true,
                lineWrapping: wrapStateRef.current,
                styleActiveLine: true,
                matchBrackets: true,
                matchTags: { bothTags: true },
                autoCloseBrackets: true,
                autoCloseTags: true,
                foldGutter: true,
                gutters,
                highlightSelectionMatches: { showToken: false, minChars: 2, annotateScrollbar: false },
                placeholder,
                readOnly: disabled || readOnly ? true : false,
                ...cmOverrides,
                extraKeys: {
                    ...(baseCm.extraKeys || {}),
                    ...(cmOverrides.extraKeys || {}),
                    'Ctrl-Space': cm => {
                        syncBodyPopupTheme(themeRef.current);
                        cm.showHint?.(hintOptions);
                    },
                    Enter: cm => {
                        const pass = window.wp?.CodeMirror?.Pass;
                        if (cm.somethingSelected()) return pass;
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
                        if (cm.somethingSelected()) {
                            cm.indentSelection('add');
                        } else {
                            cm.replaceSelection('  ', 'end', '+input');
                        }
                    },
                    'Shift-Tab': cm => cm.indentSelection('subtract'),
                    'Shift-Alt-F': cm => {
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
            return () => {
                host.remove();
                hostNodeRef.current = null;
                textareaRef.current = null;
            };
        }

        editorRef.current = editor;
        setHasCodeMirror(true);

        const cmGlobal = window.wp?.CodeMirror || window.CodeMirror;
        const baseModeSpec = cmOverrides.mode || baseCm.mode || 'htmlmixed';
        if (ensureVsCodeOverlayMode(cmGlobal)) {
            editor.setOption('mode', { name: OVERLAY_MODE_NAME, baseMode: baseModeSpec });
        }

        function updateValue() {
            editor.save();
            commitValueToForm(editor.getValue());
        }

        function updateCursor() {
            const head = editor.getCursor('head');
            const selected = editor.getSelection()?.length || 0;
            setCursor({ line: head.line + 1, col: head.ch + 1, selected });
        }

        function onInputRead(cm, change) {
            if (!cm.showHint || cm.state?.completionActive) return;
            if (!shouldTriggerIntelliSense(cm, change)) return;
            syncBodyPopupTheme(themeRef.current);
            cm.showHint(hintOptions);
        }

        function onFocus() {
            setFocused(true);
            syncBodyPopupTheme(themeRef.current);
        }

        function onBlur() {
            setFocused(false);
        }

        function onStartCompletion() {
            syncBodyPopupTheme(themeRef.current);
        }

        function refresh() {
            if (wrapRefEl.current?.closest('[data-section-id]:not([hidden])')) {
                requestAnimationFrame(() => editor.refresh());
            }
        }

        editor.on('change', updateValue);
        editor.on('cursorActivity', updateCursor);
        editor.on('inputRead', onInputRead);
        editor.on('focus', onFocus);
        editor.on('blur', onBlur);
        editor.on('startCompletion', onStartCompletion);
        document.addEventListener('oyiso-settings-section', refresh);
        syncStatsFromValue(editor.getValue());
        updateCursor();
        refresh();

        return () => {
            document.removeEventListener('oyiso-settings-section', refresh);
            editor.off('change', updateValue);
            editor.off('cursorActivity', updateCursor);
            editor.off('inputRead', onInputRead);
            editor.off('focus', onFocus);
            editor.off('blur', onBlur);
            editor.off('startCompletion', onStartCompletion);
            editorRef.current = null;
            if (textarea.parentNode) {
                editor.toTextArea();
            } else {
                editor.getWrapperElement?.()?.remove();
            }
            host.remove();
            hostNodeRef.current = null;
            textareaRef.current = null;
        };
    }, [field.key, commitValueToForm, syncStatsFromValue]);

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
        const value = readCurrentValue();
        if (!value) return;
        const ok = await copyTextToClipboard(value);
        if (!ok) return;
        setCopied(true);
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    }, [readCurrentValue]);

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
            const next = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(startHeight + (moveEvent.clientY - startY))));
            if (next === currentHeight) return;
            currentHeight = next;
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
    }, [fullscreen]);

    const hasLintIssues = lintState.errors > 0 || lintState.warnings > 0;
    const isLocked = Boolean(inputProps?.disabled || inputProps?.readOnly);

    const editorShell = (
        <div
            ref={shellRef}
            className={'oyiso-code-editor' + (focused ? ' is-focused' : '') + (fullscreen ? ' is-fullscreen' : '')}
            data-theme={theme}
            data-wrap={wrap ? 'true' : 'false'}
            style={!fullscreen ? { '--oyiso-code-editor-height': `${height}px` } : undefined}
        >
            <div className="oyiso-code-editor-bar">
                <div className="oyiso-code-editor-tab">
                    <CodeLangIcon lang={meta.dot} className="oyiso-code-editor-lang-icon" />
                    <span className="oyiso-code-editor-filename">{meta.filename}</span>
                </div>

                <div className="oyiso-code-editor-actions">
                    {hasCodeMirror ? (
                        <>
                            <EditorToolButton label="查找 (Ctrl+F)" onClick={handleSearch}>
                                <Search size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            </EditorToolButton>
                            <EditorToolButton label="自动缩进 (Shift+Alt+F)" disabled={stats.empty || isLocked} onClick={handleFormat}>
                                <WandSparkles size={13.5} strokeWidth={1.85} aria-hidden="true" />
                            </EditorToolButton>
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
                        onClick={handleCopy}
                    >
                        {copied
                            ? <Check size={13.5} strokeWidth={2.2} aria-hidden="true" />
                            : <Copy size={13.5} strokeWidth={1.85} aria-hidden="true" />}
                    </EditorToolButton>

                    <EditorToolButton
                        label="清空代码"
                        danger
                        disabled={stats.empty || isLocked}
                        onClick={handleClear}
                    >
                        <Trash2 size={13.5} strokeWidth={1.85} aria-hidden="true" />
                    </EditorToolButton>

                    <span className="oyiso-code-editor-sep" aria-hidden="true" />

                    <EditorToolButton
                        label={fullscreen ? '退出全屏 (Esc)' : '全屏编辑 (F11)'}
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
                    {hasLintIssues ? (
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
                    <span className="oyiso-code-editor-stat">Spaces: 2</span>
                    <span className="oyiso-code-editor-stat">UTF-8</span>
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
            className={'oyiso-code-editor-wrap' + (fullscreen ? ' is-fullscreen-active' : '')}
            data-code-editor=""
            data-theme={theme}
            style={fullscreen ? { minBlockSize: `${inlineHeightRef.current}px` } : undefined}
        >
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
