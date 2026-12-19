import { createPortal, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Menu } from '@base-ui/react/menu';
import {
    AlertCircle,
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    Check,
    CheckCircle2,
    Copy,
    CopyPlus,
    FolderOpen,
    Lock,
    Maximize2,
    Minimize2,
    Moon,
    PanelLeft,
    Pencil,
    Plus,
    Search,
    Sun,
    Trash2,
    WandSparkles,
    WrapText,
    X,
} from 'lucide-react';
import { CodeLangIcon, VsCodeBlock as StaticVsCodeBlock } from './code-highlight';
import { ensureVsCodeOverlayMode, OVERLAY_MODE_NAME } from './code-highlight-overlay';
import { oyisoCodeHint, shouldTriggerIntelliSense } from './code-intellisense';
import { SettingsTooltip } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';

const THEME_STORAGE_KEY = 'oyiso_code_editor_theme';
const THEME_EVENT = 'oyiso-code-editor-theme';
const EXPLORER_WIDTH_STORAGE_KEY = 'oyiso_code_editor_explorer_width';
const EXPLORER_WIDTH_EVENT = 'oyiso-code-editor-explorer-width';
const DEFAULT_EXPLORER_WIDTH = 204;
const MIN_EXPLORER_WIDTH = 148;
const MAX_EXPLORER_WIDTH = 420;
const MIN_MAIN_EDITOR_WIDTH = 360;
const MIN_HEIGHT = 200;
const MAX_HEIGHT = 960;
const DEFAULT_HEIGHT = 320;
const MAX_VIRTUAL_FILES = 20;
const LONG_PRESS_ARM_MS = 240;
const LONG_PRESS_MS = 460;
const LONG_PRESS_MOVE_TOLERANCE = 8;
const NARROW_WORKBENCH_WIDTH = 680;
const VIRTUAL_FILE_TYPES = [
    { ext: 'html', label: 'HTML', stemPrefix: 'snippet' },
    { ext: 'css', label: 'CSS', stemPrefix: 'style' },
    { ext: 'js', label: 'JavaScript', stemPrefix: 'script' },
];
const ALLOWED_VIRTUAL_EXTS = new Set(VIRTUAL_FILE_TYPES.map(item => item.ext));

const text = value => value === true ? '1' : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const notifyChange = element => element?.dispatchEvent(new Event('change', { bubbles: true }));

function moveArrayItem(list, fromIndex, toIndex) {
    if (!Array.isArray(list) || fromIndex === toIndex) return list;
    if (fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) return list;
    const next = list.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    return next;
}

function createAxisDragSession({
    axis,
    containerEl,
    itemAttr,
    ids,
    dragId,
    padStart = 0,
    padEnd = 0,
}) {
    if (!containerEl || !Array.isArray(ids) || ids.length < 2) return null;
    const startIndex = ids.indexOf(dragId);
    if (startIndex < 0) return null;
    const isY = axis === 'y';
    const slots = [];
    for (let i = 0; i < ids.length; i += 1) {
        const el = containerEl.querySelector(`[${itemAttr}="${ids[i]}"]`);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const start = isY ? rect.top : rect.left;
        const end = isY ? rect.bottom : rect.right;
        const size = isY ? rect.height : rect.width;
        slots.push({
            id: ids[i],
            el,
            start,
            end,
            size,
            mid: start + (size / 2),
        });
    }
    const dragSlot = slots[startIndex];
    const firstSlot = slots[0];
    const lastSlot = slots[slots.length - 1];
    const containerRect = containerEl.getBoundingClientRect();
    const containerSize = isY ? containerRect.height : containerRect.width;
    let minStart = firstSlot.start;
    let maxEnd = lastSlot.end;
    if (containerSize > 0) {
        minStart = Math.max(minStart, (isY ? containerRect.top : containerRect.left) + padStart);
        maxEnd = Math.min(maxEnd, (isY ? containerRect.bottom : containerRect.right) - padEnd);
    }
    const minDelta = Math.min(0, minStart - dragSlot.start);
    const maxDelta = Math.max(0, maxEnd - dragSlot.end);
    const gapAfter = startIndex < slots.length - 1
        ? Math.max(0, slots[startIndex + 1].start - dragSlot.end)
        : 0;
    const gapBefore = startIndex > 0
        ? Math.max(0, dragSlot.start - slots[startIndex - 1].end)
        : 0;
    const forwardSpan = dragSlot.size + gapAfter;
    const backwardSpan = dragSlot.size + gapBefore;
    const startScroll = isY ? (containerEl.scrollTop || 0) : (containerEl.scrollLeft || 0);
    const transformFn = isY ? 'translateY' : 'translateX';

    let targetIndex = startIndex;

    const update = rawDelta => {
        const curScroll = isY ? (containerEl.scrollTop || 0) : (containerEl.scrollLeft || 0);
        const scrollDelta = curScroll - startScroll;
        const clampedDelta = Math.max(minDelta, Math.min(maxDelta, rawDelta + scrollDelta));
        dragSlot.el.style.transform = `${transformFn}(${clampedDelta}px)`;

        let nextTarget = startIndex;
        if (clampedDelta > 0) {
            const dragEnd = dragSlot.end + clampedDelta;
            while (nextTarget < slots.length - 1 && dragEnd > slots[nextTarget + 1].mid) {
                nextTarget += 1;
            }
        } else if (clampedDelta < 0) {
            const dragStart = dragSlot.start + clampedDelta;
            while (nextTarget > 0 && dragStart < slots[nextTarget - 1].mid) {
                nextTarget -= 1;
            }
        }

        if (nextTarget !== targetIndex) {
            targetIndex = nextTarget;
            for (let i = 0; i < slots.length; i += 1) {
                if (i === startIndex) continue;
                let shift = 0;
                if (targetIndex > startIndex && i > startIndex && i <= targetIndex) {
                    shift = -forwardSpan;
                } else if (targetIndex < startIndex && i >= targetIndex && i < startIndex) {
                    shift = backwardSpan;
                }
                slots[i].el.style.transform = shift ? `${transformFn}(${shift}px)` : '';
            }
        }

        return { clampedDelta, targetIndex };
    };

    const clearTransforms = (suppressTransition = false) => {
        for (let i = 0; i < slots.length; i += 1) {
            const { el } = slots[i];
            if (suppressTransition) {
                el.style.transition = 'none';
            }
            el.style.transform = '';
        }
        if (suppressTransition) {
            requestAnimationFrame(() => {
                for (let i = 0; i < slots.length; i += 1) {
                    slots[i].el.style.transition = '';
                }
            });
        }
    };

    return {
        startIndex,
        dragEl: dragSlot.el,
        getTargetIndex: () => targetIndex,
        hasMoved: () => targetIndex !== startIndex,
        update,
        clearTransforms,
    };
}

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

function clampExplorerWidth(value, maxWidth = MAX_EXPLORER_WIDTH) {
    const ceiling = Math.max(MIN_EXPLORER_WIDTH, Math.min(MAX_EXPLORER_WIDTH, Math.round(maxWidth)));
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return DEFAULT_EXPLORER_WIDTH;
    return Math.max(MIN_EXPLORER_WIDTH, Math.min(ceiling, Math.round(parsed)));
}

function readStoredExplorerWidth() {
    try {
        const stored = window.localStorage?.getItem(EXPLORER_WIDTH_STORAGE_KEY);
        if (stored !== null && stored !== '') {
            return clampExplorerWidth(Number(stored));
        }
    } catch {
        // Ignore storage errors in restricted environments.
    }
    return DEFAULT_EXPLORER_WIDTH;
}

function persistExplorerWidth(nextWidth) {
    const clamped = clampExplorerWidth(nextWidth);
    try {
        if (clamped === DEFAULT_EXPLORER_WIDTH) {
            window.localStorage?.removeItem(EXPLORER_WIDTH_STORAGE_KEY);
        } else {
            window.localStorage?.setItem(EXPLORER_WIDTH_STORAGE_KEY, String(clamped));
        }
    } catch {
        // Ignore storage errors in restricted environments.
    }
    document.dispatchEvent(new CustomEvent(EXPLORER_WIDTH_EVENT, { detail: clamped }));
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

    const cmMode = typeof rawMode === 'string' && rawMode.trim() ? rawMode.trim() : 'htmlmixed';
    return { lang, dot, filename, placeholder, cmMode, allowLint: dot === 'html' };
}

function splitVirtualFilename(raw, fallback = 'snippet.html') {
    const fbMatch = String(fallback || 'snippet.html').match(/^(.*)\.([a-zA-Z0-9]+)$/);
    const fbExt = fbMatch && ALLOWED_VIRTUAL_EXTS.has(fbMatch[2].toLowerCase()) ? fbMatch[2].toLowerCase() : 'html';
    const fbStem = (fbMatch ? fbMatch[1] : String(fallback || 'snippet')).replace(/[\x00-\x1F\x7F/\\.]+/g, '').trim() || 'snippet';

    const clean = String(raw ?? '')
        .replace(/[\x00-\x1F\x7F/\\]+/g, '')
        .trim()
        .replace(/\.\./g, '')
        .replace(/^\.+/, '');

    let ext = fbExt;
    let stem = clean;
    const match = clean.match(/^(.*)\.([a-zA-Z0-9]+)$/);
    if (match && ALLOWED_VIRTUAL_EXTS.has(match[2].toLowerCase())) {
        ext = match[2].toLowerCase();
        stem = match[1];
    }

    const maxStem = 60 - ext.length - 1;
    stem = stem.replace(/\./g, '').trim().slice(0, maxStem).trim();
    return { stem: stem || fbStem, ext };
}

function sanitizeVirtualFilename(raw, fallback = 'snippet.html') {
    const { stem, ext } = splitVirtualFilename(raw, fallback);
    return `${stem}.${ext}`;
}

function sanitizeVirtualStem(rawStem, lockedExt, fallbackStem = 'snippet') {
    const ext = ALLOWED_VIRTUAL_EXTS.has(lockedExt) ? lockedExt : 'html';
    let stem = String(rawStem ?? '')
        .replace(/[\x00-\x1F\x7F/\\]+/g, '')
        .trim()
        .replace(/\.\./g, '')
        .replace(/^\.+/, '');
    const trailingLocked = new RegExp(`\\.${ext}$`, 'i');
    stem = stem.replace(trailingLocked, '');
    const maxStem = 60 - ext.length - 1;
    stem = stem.replace(/\./g, '').trim().slice(0, maxStem).trim();
    const safeFallback = String(fallbackStem || 'snippet').replace(/[\x00-\x1F\x7F/\\.]+/g, '').trim() || 'snippet';
    return `${stem || safeFallback}.${ext}`;
}

function dedupeVirtualFilename(name, files, excludeId = null) {
    const used = new Set(
        files
            .filter(item => item && item.id !== excludeId)
            .map(item => String(item.name || '').toLowerCase())
    );
    if (!used.has(name.toLowerCase())) return name;
    const { stem, ext } = splitVirtualFilename(name, 'snippet.html');
    for (let n = 2; n <= 99; n += 1) {
        const suffix = `-${n}`;
        const maxBase = Math.max(1, 60 - ext.length - 1 - suffix.length);
        const base = stem.slice(0, maxBase).trim() || 'snippet';
        const candidate = `${base}${suffix}.${ext}`;
        if (!used.has(candidate.toLowerCase())) return candidate;
    }
    return name;
}

function resolveFileModeMeta(filename, defaultMeta) {
    const name = String(filename || '').trim();
    const match = name.match(/\.([a-zA-Z0-9]+)$/);
    const ext = match ? match[1].toLowerCase() : '';
    if (ext === 'css') {
        return {
            lang: 'CSS',
            dot: 'css',
            cmMode: 'css',
            allowLint: false,
            placeholder: '/* 在此输入 CSS 样式（前台输出时自动包裹 <style> 标签） */',
        };
    }
    if (ext === 'js') {
        return {
            lang: 'JS',
            dot: 'js',
            cmMode: 'javascript',
            allowLint: false,
            placeholder: '// 在此输入 JavaScript 代码（前台输出时自动包裹 <script> 标签）',
        };
    }
    if (ext === 'json') {
        return {
            lang: 'JSON',
            dot: 'json',
            cmMode: 'application/json',
            allowLint: false,
            placeholder: defaultMeta.placeholder,
        };
    }
    return {
        lang: defaultMeta.lang,
        dot: defaultMeta.dot,
        cmMode: defaultMeta.cmMode || 'htmlmixed',
        allowLint: true,
        placeholder: defaultMeta.placeholder,
    };
}

function combineVirtualFiles(files) {
    const parts = [];
    for (const file of files) {
        const content = String(file?.content ?? '').replace(/\r\n?/g, '\n');
        if (!content.trim()) continue;
        const name = String(file?.name ?? '');
        const match = name.match(/\.([a-zA-Z0-9]+)$/);
        const ext = match ? match[1].toLowerCase() : '';
        if (ext === 'css' && !/^\s*(?:<!--[\s\S]*?-->\s*)*<style\b/i.test(content)) {
            parts.push(`<style>\n${content}\n</style>`);
        } else if (ext === 'js' && !/^\s*(?:<!--[\s\S]*?-->\s*)*<script\b/i.test(content)) {
            parts.push(`<script>\n${content}\n</script>`);
        } else {
            parts.push(content);
        }
    }
    return parts.join('\n');
}

function serializeFilesPayload(files) {
    return JSON.stringify(files.map(({ id, name, content }) => ({ id, name, content })));
}

function cloneFiles(files) {
    return files.map(file => ({ id: file.id, name: file.name, content: file.content }));
}

function normalizeInitialFiles(field, defaultMeta, isMultiFile) {
    if (isMultiFile && Array.isArray(field?.files_value) && field.files_value.length > 0) {
        const seen = new Set();
        const normalized = [];
        for (let i = 0; i < field.files_value.length && normalized.length < MAX_VIRTUAL_FILES; i += 1) {
            const entry = field.files_value[i];
            if (!entry || typeof entry !== 'object') continue;
            let id = String(entry.id ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
            if (!id || seen.has(id)) {
                let n = i + 1;
                id = `file-${n}`;
                while (seen.has(id)) {
                    n += 1;
                    id = `file-${n}`;
                }
            }
            seen.add(id);
            const fallbackName = normalized.length === 0 ? defaultMeta.filename : `snippet-${normalized.length}.html`;
            normalized.push({
                id,
                name: sanitizeVirtualFilename(entry.name, fallbackName),
                content: text(entry.content).replace(/\r\n?/g, '\n'),
            });
        }
        if (normalized.length > 0) return normalized;
    }
    return [{
        id: 'file-1',
        name: defaultMeta.filename,
        content: text(field?.value).replace(/\r\n?/g, '\n'),
    }];
}

function makeNextFileId(files) {
    const used = new Set(files.map(file => file.id));
    let n = files.length + 1;
    while (used.has(`file-${n}`)) n += 1;
    return `file-${n}`;
}

function makeNextFilename(files, ext = 'html') {
    const typeSpec = VIRTUAL_FILE_TYPES.find(item => item.ext === ext) || VIRTUAL_FILE_TYPES[0];
    const used = new Set(files.map(file => file.name.toLowerCase()));
    let n = 1;
    while (used.has(`${typeSpec.stemPrefix}-${n}.${typeSpec.ext}`)) n += 1;
    return `${typeSpec.stemPrefix}-${n}.${typeSpec.ext}`;
}

function makeDuplicateFilename(files, sourceName) {
    const { stem, ext } = splitVirtualFilename(sourceName, 'snippet.html');
    const baseStem = stem.replace(/-copy(?:-\d+)?$/i, '') || stem || 'snippet';
    const used = new Set(files.map(file => file.name.toLowerCase()));
    const maxBase = Math.max(1, 60 - ext.length - 1 - 8);
    const trimmedBase = baseStem.slice(0, maxBase);
    const first = `${trimmedBase}-copy.${ext}`;
    if (!used.has(first.toLowerCase())) return first;
    for (let i = 2; i <= 99; i += 1) {
        const candidate = `${trimmedBase}-copy-${i}.${ext}`;
        if (!used.has(candidate.toLowerCase())) return candidate;
    }
    return makeNextFilename(files, ext);
}

function areFilesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        if (a[i].id !== b[i].id || a[i].name !== b[i].name || a[i].content !== b[i].content) {
            return false;
        }
    }
    return true;
}

function isSingleFileDirty(file, savedFiles) {
    const baseline = savedFiles.find(item => item.id === file.id);
    if (!baseline) return true;
    return baseline.name !== file.name || baseline.content !== file.content;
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

export function CodeEditor({ field, config, inputProps, revertEpoch = 0, onCopy: externalOnCopy = null, copied: externalCopied = undefined, copyAttr = '' }) {
    const initialValue = text(field.value);
    const meta = useMemo(() => resolveModeMeta(field), [field]);
    const isReadOnly = Boolean(inputProps?.readOnly || field?.settings?.readOnly);
    const isMultiFile = Boolean(field?.settings?.multiFile) && !isReadOnly;
    const minHeight = useMemo(() => {
        const parsed = Number(field?.settings?.minHeight);
        return Number.isFinite(parsed) && parsed >= 100 ? Math.min(MAX_HEIGHT, parsed) : MIN_HEIGHT;
    }, [field?.settings?.minHeight]);
    const resolvedHeight = useMemo(() => {
        const parsed = Number(field?.settings?.height);
        return Number.isFinite(parsed) && parsed >= minHeight ? Math.min(MAX_HEIGHT, parsed) : Math.max(minHeight, DEFAULT_HEIGHT);
    }, [field?.settings?.height, minHeight]);

    const initialFiles = useMemo(() => normalizeInitialFiles(field, meta, isMultiFile), [field.key]);
    const initialCombined = isMultiFile ? combineVirtualFiles(initialFiles) : initialFiles[0].content;
    const initialActiveContent = initialFiles[0]?.content ?? '';

    const [theme, setTheme] = useState(readStoredTheme);
    const [wrap, setWrap] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [focused, setFocused] = useState(false);
    const [internalCopied, setInternalCopied] = useState(false);
    const [files, setFiles] = useState(initialFiles);
    const [savedFiles, setSavedFiles] = useState(() => cloneFiles(initialFiles));
    const [openTabIds, setOpenTabIds] = useState(() => initialFiles.map(item => item.id));
    const [activeFileId, setActiveFileId] = useState(() => initialFiles[0].id);
    const [editingTabId, setEditingTabId] = useState(null);
    const [editingSource, setEditingSource] = useState('tab');
    const [editingStem, setEditingStem] = useState('');
    const [editingExt, setEditingExt] = useState('html');
    const [addMenuOpen, setAddMenuOpen] = useState(false);
    const [explorerAddMenuOpen, setExplorerAddMenuOpen] = useState(false);
    const [desktopExplorerOpen, setDesktopExplorerOpen] = useState(true);
    const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
    const [explorerWidth, setExplorerWidth] = useState(readStoredExplorerWidth);
    const [isNarrowWorkbench, setIsNarrowWorkbench] = useState(() => (
        typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth <= 640 : false
    ));
    const [draggingTabId, setDraggingTabId] = useState(null);
    const [draggingExplorerId, setDraggingExplorerId] = useState(null);
    const [liftedExplorerId, setLiftedExplorerId] = useState(null);
    const [contextMenu, setContextMenu] = useState(null);
    const [contextMenuPos, setContextMenuPos] = useState(null);
    const [pendingDeleteFile, setPendingDeleteFile] = useState(null);
    const [tabOverflow, setTabOverflow] = useState({ left: false, right: false });
    const [codeValue, setCodeValue] = useState(initialCombined);
    const [savedValue, setSavedValue] = useState(initialCombined);
    const [height, setHeight] = useState(resolvedHeight);
    const [cursor, setCursor] = useState({ line: 1, col: 1, selected: 0 });
    const [stats, setStats] = useState(() => ({
        lines: initialActiveContent ? initialActiveContent.split(/\r?\n/).length : 1,
        chars: initialActiveContent.length,
        empty: initialActiveContent.trim().length === 0,
    }));
    const [lintState, setLintState] = useState({ errors: 0, warnings: 0, first: null });
    const [hasCodeMirror, setHasCodeMirror] = useState(false);

    const hiddenRef = useRef(null);
    const filesHiddenRef = useRef(null);
    const wrapRefEl = useRef(null);
    const shellRef = useRef(null);
    const surfaceRef = useRef(null);
    const tabsListRef = useRef(null);
    const explorerListRef = useRef(null);
    const contextMenuRef = useRef(null);
    const lastContextTriggerRef = useRef(null);
    const renameInputRef = useRef(null);
    const hostNodeRef = useRef(null);
    const textareaRef = useRef(null);
    const editorRef = useRef(null);
    const docsMapRef = useRef(new Map());
    const baseLintConfigRef = useRef(false);
    const suppressEditorChangeRef = useRef(false);
    const suppressNextTabClickRef = useRef(false);
    const suppressNextContextClickRef = useRef(false);
    const suppressContextClickTimerRef = useRef(0);
    const copyTimerRef = useRef(0);
    const resizeCleanupRef = useRef(null);
    const explorerResizeCleanupRef = useRef(null);
    const explorerResetTimerRef = useRef(0);
    const dragCleanupRef = useRef(null);
    const explorerDragCleanupRef = useRef(null);
    const longPressCleanupRef = useRef(null);
    const toggleFullscreenRef = useRef(null);
    const inlineHeightRef = useRef(resolvedHeight + 68);
    const manualResizedRef = useRef(false);
    const heightRef = useRef(height);
    const explorerWidthRef = useRef(explorerWidth);
    const themeRef = useRef(theme);
    const wrapStateRef = useRef(wrap);
    const filesRef = useRef(files);
    const savedFilesRef = useRef(savedFiles);
    const openTabIdsRef = useRef(openTabIds);
    const activeFileIdRef = useRef(activeFileId);
    const editingTabIdRef = useRef(editingTabId);
    const pendingDeleteRef = useRef(pendingDeleteFile);
    const addMenuOpenRef = useRef(addMenuOpen);
    const explorerAddMenuOpenRef = useRef(explorerAddMenuOpen);
    const contextMenuStateRef = useRef(contextMenu);
    const mobileExplorerOpenRef = useRef(mobileExplorerOpen);
    const isNarrowWorkbenchRef = useRef(isNarrowWorkbench);
    const fieldRef = useRef(field);
    const metaRef = useRef(meta);
    const isMultiFileRef = useRef(isMultiFile);
    const settingsRef = useRef({
        fieldSettings: field.settings,
        codeEditor: config?.codeEditor,
        placeholder: meta.placeholder,
        initialValue: initialActiveContent,
        disabled: Boolean(inputProps?.disabled),
        readOnly: isReadOnly,
    });

    heightRef.current = height;
    explorerWidthRef.current = explorerWidth;
    themeRef.current = theme;
    wrapStateRef.current = wrap;
    filesRef.current = files;
    savedFilesRef.current = savedFiles;
    openTabIdsRef.current = openTabIds;
    activeFileIdRef.current = activeFileId;
    editingTabIdRef.current = editingTabId;
    pendingDeleteRef.current = pendingDeleteFile;
    addMenuOpenRef.current = addMenuOpen;
    explorerAddMenuOpenRef.current = explorerAddMenuOpen;
    contextMenuStateRef.current = contextMenu;
    mobileExplorerOpenRef.current = mobileExplorerOpen;
    isNarrowWorkbenchRef.current = isNarrowWorkbench;
    fieldRef.current = field;
    metaRef.current = meta;
    isMultiFileRef.current = isMultiFile;
    settingsRef.current = {
        fieldSettings: field.settings,
        codeEditor: config?.codeEditor,
        placeholder: meta.placeholder,
        initialValue: initialActiveContent,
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

    const commitFilesToForm = useCallback((nextFiles, activeContentOverride = undefined) => {
        filesRef.current = nextFiles;
        setFiles(nextFiles);
        const multi = isMultiFileRef.current;
        const nextCombined = multi ? combineVirtualFiles(nextFiles) : (nextFiles[0]?.content ?? '');
        setCodeValue(nextCombined);
        if (filesHiddenRef.current && multi) {
            filesHiddenRef.current.value = serializeFilesPayload(nextFiles);
        }
        if (hiddenRef.current) {
            hiddenRef.current.value = nextCombined;
            notifyChange(hiddenRef.current);
        }
        const activeFile = activeFileIdRef.current
            ? nextFiles.find(item => item.id === activeFileIdRef.current) || null
            : (multi ? null : (nextFiles[0] || null));
        syncStatsFromValue(activeContentOverride !== undefined ? activeContentOverride : (activeFile?.content ?? ''));
    }, [syncStatsFromValue]);

    const commitValueToForm = useCallback(value => {
        const str = typeof value === 'string' ? value : '';
        const targetId = activeFileIdRef.current;
        const nextFiles = filesRef.current.map(file => (
            file.id === targetId ? { ...file, content: str } : file
        ));
        commitFilesToForm(nextFiles, str);
    }, [commitFilesToForm]);

    const resolveCodeMirrorMode = useCallback(fileMeta => {
        const cmGlobal = window.wp?.CodeMirror || window.CodeMirror;
        const baseModeSpec = fileMeta.cmMode || 'htmlmixed';
        if (ensureVsCodeOverlayMode(cmGlobal)) {
            return { name: OVERLAY_MODE_NAME, baseMode: baseModeSpec };
        }
        return baseModeSpec;
    }, []);

    const applyFileToEditor = useCallback(file => {
        if (!file) return;
        const fileMeta = isMultiFileRef.current ? resolveFileModeMeta(file.name, metaRef.current) : metaRef.current;
        const cm = editorRef.current;
        const cmGlobal = window.wp?.CodeMirror || window.CodeMirror;
        const modeSpec = resolveCodeMirrorMode(fileMeta);

        suppressEditorChangeRef.current = true;
        try {
            if (cm) {
                const canSwapDoc = typeof cm.swapDoc === 'function' && typeof cmGlobal?.Doc === 'function';
                if (canSwapDoc) {
                    let doc = docsMapRef.current.get(file.id);
                    if (!doc) {
                        doc = new cmGlobal.Doc(file.content, modeSpec);
                        docsMapRef.current.set(file.id, doc);
                    } else if (doc.getValue() !== file.content) {
                        doc.setValue(file.content);
                    }
                    if (cm.getDoc?.() !== doc) {
                        cm.swapDoc(doc);
                    }
                    cm.setOption('mode', modeSpec);
                } else {
                    if (cm.getValue() !== file.content) {
                        cm.setValue(file.content);
                    }
                    cm.setOption('mode', modeSpec);
                }
                cm.setOption('placeholder', isReadOnly ? '' : fileMeta.placeholder);
                const nextLint = !isReadOnly && fileMeta.allowLint && baseLintConfigRef.current
                    ? baseLintConfigRef.current
                    : false;
                cm.setOption('lint', nextLint);
                if (!nextLint) {
                    setLintState({ errors: 0, warnings: 0, first: null });
                }
                const head = cm.getCursor?.('head');
                const selected = cm.getSelection?.()?.length || 0;
                if (head) {
                    setCursor({ line: head.line + 1, col: head.ch + 1, selected });
                }
                requestAnimationFrame(() => cm.refresh?.());
            } else if (textareaRef.current) {
                textareaRef.current.value = file.content;
                textareaRef.current.placeholder = isReadOnly ? '' : fileMeta.placeholder;
                setCursor({ line: 1, col: 1, selected: 0 });
            }
        } finally {
            suppressEditorChangeRef.current = false;
        }
        syncStatsFromValue(file.content);
    }, [isReadOnly, resolveCodeMirrorMode, syncStatsFromValue]);

    const updateTabOverflow = useCallback(() => {
        const el = tabsListRef.current;
        if (!el) return;
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        const left = el.scrollLeft > 2;
        const right = maxScroll - el.scrollLeft > 2;
        setTabOverflow(prev => (prev.left === left && prev.right === right ? prev : { left, right }));
    }, []);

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
        if (!isMultiFile) return undefined;
        function onExplorerWidthSync(event) {
            const next = clampExplorerWidth(event.detail);
            setExplorerWidth(prev => (prev === next ? prev : next));
        }
        document.addEventListener(EXPLORER_WIDTH_EVENT, onExplorerWidthSync);
        return () => document.removeEventListener(EXPLORER_WIDTH_EVENT, onExplorerWidthSync);
    }, [isMultiFile]);

    useEffect(() => {
        if (isReadOnly) return undefined;
        function onSettingsSaved() {
            const snap = cloneFiles(filesRef.current);
            savedFilesRef.current = snap;
            setSavedFiles(snap);
            const currentCombined = isMultiFileRef.current ? combineVirtualFiles(snap) : (snap[0]?.content ?? '');
            setSavedValue(currentCombined);
        }
        document.addEventListener('oyiso-settings-saved', onSettingsSaved);
        return () => {
            document.removeEventListener('oyiso-settings-saved', onSettingsSaved);
        };
    }, [isReadOnly]);

    useEffect(() => {
        if (!revertEpoch || isReadOnly) return;
        const isUndoOverride = Boolean(fieldRef.current?.__isUndoOverride);
        const restored = normalizeInitialFiles(fieldRef.current, metaRef.current, isMultiFileRef.current);
        docsMapRef.current.clear();
        filesRef.current = restored;
        setFiles(restored);
        const combined = isMultiFileRef.current ? combineVirtualFiles(restored) : restored[0].content;
        if (!isUndoOverride) {
            const savedSnap = cloneFiles(restored);
            savedFilesRef.current = savedSnap;
            setSavedFiles(savedSnap);
            setSavedValue(combined);
        }
        const restoredTabIds = restored.map(item => item.id);
        openTabIdsRef.current = restoredTabIds;
        setOpenTabIds(restoredTabIds);
        activeFileIdRef.current = restored[0].id;
        setActiveFileId(restored[0].id);
        setEditingTabId(null);
        setLiftedExplorerId(null);
        setContextMenu(null);
        setContextMenuPos(null);
        setPendingDeleteFile(null);
        setCodeValue(combined);
        if (hiddenRef.current) hiddenRef.current.value = combined;
        if (filesHiddenRef.current && isMultiFileRef.current) {
            filesHiddenRef.current.value = serializeFilesPayload(restored);
        }
        applyFileToEditor(restored[0]);
    }, [revertEpoch, isReadOnly, applyFileToEditor]);

    useEffect(() => {
        syncBodyPopupTheme(theme);
    }, [theme]);

    useEffect(() => () => {
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        if (suppressContextClickTimerRef.current) window.clearTimeout(suppressContextClickTimerRef.current);
        if (explorerResetTimerRef.current) window.clearTimeout(explorerResetTimerRef.current);
        resizeCleanupRef.current?.();
        explorerResizeCleanupRef.current?.();
        dragCleanupRef.current?.();
        explorerDragCleanupRef.current?.();
        longPressCleanupRef.current?.();
    }, []);

    useEffect(() => {
        if (!isMultiFile) return undefined;
        const measureNarrow = () => {
            const shell = shellRef.current;
            const rectWidth = shell?.getBoundingClientRect?.().width || shell?.clientWidth || 0;
            const next = rectWidth > 0
                ? rectWidth <= NARROW_WORKBENCH_WIDTH
                : (typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth <= 640 : false);
            setIsNarrowWorkbench(prev => (prev === next ? prev : next));
        };
        measureNarrow();
        const shell = shellRef.current;
        let observer = null;
        if (shell && typeof ResizeObserver === 'function') {
            observer = new ResizeObserver(measureNarrow);
            observer.observe(shell);
        }
        window.addEventListener('resize', measureNarrow);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measureNarrow);
        };
    }, [isMultiFile, fullscreen]);

    const explorerOpen = isMultiFile && (isNarrowWorkbench ? mobileExplorerOpen : desktopExplorerOpen);
    const explorerOpenRef = useRef(explorerOpen);
    explorerOpenRef.current = explorerOpen;

    useEffect(() => {
        if (!isMultiFile) return undefined;
        const frame = requestAnimationFrame(() => {
            editorRef.current?.refresh?.();
            updateTabOverflow();
        });
        const timer = window.setTimeout(() => {
            editorRef.current?.refresh?.();
            updateTabOverflow();
        }, 210);
        return () => {
            cancelAnimationFrame(frame);
            window.clearTimeout(timer);
        };
    }, [isMultiFile, explorerOpen, isNarrowWorkbench, updateTabOverflow]);

    useEffect(() => {
        setContextMenu(null);
        setContextMenuPos(null);
    }, [fullscreen]);

    useLayoutEffect(() => {
        if (!contextMenu) {
            setContextMenuPos(null);
            return;
        }
        const menuEl = contextMenuRef.current;
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const margin = 10;
        const rect = menuEl?.getBoundingClientRect?.();
        const w = rect?.width || 192;
        const h = rect?.height || 260;
        const left = Math.max(margin, Math.min(contextMenu.x, vw - w - margin));
        const top = Math.max(margin, Math.min(contextMenu.y, vh - h - margin));
        setContextMenuPos({ left, top });
        menuEl?.focus?.({ preventScroll: true });
    }, [contextMenu]);

    useEffect(() => {
        if (!contextMenu) return undefined;
        function handleOutsidePointerDown(event) {
            if (contextMenuRef.current?.contains?.(event.target)) return;
            setContextMenu(null);
        }
        function handleKeyDown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setContextMenu(null);
                lastContextTriggerRef.current?.focus?.();
                return;
            }
            const menuEl = contextMenuRef.current;
            if (!menuEl) return;
            const items = [...menuEl.querySelectorAll('[role="menuitem"]:not(:disabled)')];
            if (!items.length) return;
            const currentIdx = items.indexOf(document.activeElement);
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                items[(currentIdx + 1 + items.length) % items.length]?.focus?.();
            } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                items[(currentIdx - 1 + items.length) % items.length]?.focus?.();
            } else if (event.key === 'Home') {
                event.preventDefault();
                items[0]?.focus?.();
            } else if (event.key === 'End') {
                event.preventDefault();
                items[items.length - 1]?.focus?.();
            }
        }
        function handleScroll(event) {
            if (contextMenuRef.current?.contains?.(event.target)) return;
            setContextMenu(null);
        }
        function handleResize() {
            setContextMenu(null);
        }
        window.addEventListener('pointerdown', handleOutsidePointerDown, true);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        return () => {
            window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
        };
    }, [contextMenu]);

    useEffect(() => {
        if (!isMultiFile) return undefined;
        updateTabOverflow();
        const el = tabsListRef.current;
        if (!el || typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(updateTabOverflow);
        observer.observe(el);
        return () => observer.disconnect();
    }, [isMultiFile, files.length, fullscreen, updateTabOverflow]);

    useEffect(() => {
        if (!editingTabId) return undefined;
        const focusInput = () => {
            const input = renameInputRef.current;
            if (!input) return;
            input.focus();
            input.select?.();
        };
        focusInput();
        const frame = requestAnimationFrame(focusInput);
        return () => cancelAnimationFrame(frame);
    }, [editingTabId]);

    useEffect(() => {
        if (!fullscreen) return undefined;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        function onKeyDown(event) {
            if (event.key === 'Escape') {
                if (
                    event.defaultPrevented
                    || editingTabIdRef.current
                    || pendingDeleteRef.current
                    || addMenuOpenRef.current
                    || explorerAddMenuOpenRef.current
                    || contextMenuStateRef.current
                ) {
                    return;
                }
                if (isNarrowWorkbenchRef.current && mobileExplorerOpenRef.current) {
                    event.preventDefault();
                    setMobileExplorerOpen(false);
                    return;
                }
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
                multiFile: _multiFile,
                filesOption: _filesOption,
                ...cmOverrides
            } = activeFieldSettings || {};

            const activeStartFile = filesRef.current.find(item => item.id === activeFileIdRef.current) || filesRef.current[0];
            const activeStartMeta = isMultiFileRef.current && activeStartFile
                ? resolveFileModeMeta(activeStartFile.name, metaRef.current)
                : metaRef.current;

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
            baseLintConfigRef.current = lintConfig;
            const effectiveInitialLint = activeStartMeta.allowLint ? lintConfig : false;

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
                    lint: effectiveInitialLint,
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
                    placeholder: activeReadOnly ? '' : (activeStartMeta.placeholder || activePlaceholder),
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
        const baseModeSpec = activeStartMeta.cmMode || cmOverrides.mode || baseCm.mode || 'htmlmixed';
        if (ensureVsCodeOverlayMode(cmGlobal)) {
            editor.setOption('mode', { name: OVERLAY_MODE_NAME, baseMode: baseModeSpec });
        } else {
            editor.setOption('mode', baseModeSpec);
        }
        if (activeStartFile && typeof editor.getDoc === 'function') {
            docsMapRef.current.set(activeStartFile.id, editor.getDoc());
        }

        function updateValue() {
            if (suppressEditorChangeRef.current) return;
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
        let revealRefreshTimer = 0;
        const resizeObserver = typeof ResizeObserver === 'function'
            ? new ResizeObserver(entries => {
                const rect = entries[0]?.contentRect;
                const visible = Boolean(rect && rect.width > 0 && rect.height > 0);
                if (visible && wasHidden) {
                    wasHidden = false;
                    requestAnimationFrame(() => editor.refresh());
                    if (revealRefreshTimer) window.clearTimeout(revealRefreshTimer);
                    revealRefreshTimer = window.setTimeout(() => {
                        revealRefreshTimer = 0;
                        editor.refresh();
                    }, 280);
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
                if (revealRefreshTimer) {
                    window.clearTimeout(revealRefreshTimer);
                    revealRefreshTimer = 0;
                }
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
                docsMapRef.current.clear();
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
        if (isMultiFileRef.current && !activeFileIdRef.current) return;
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
        if (isMultiFileRef.current && !activeFileIdRef.current) return;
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
        if (isMultiFileRef.current && !activeFileIdRef.current) return;
        const value = readCurrentValue();
        if (!value) return;
        const ok = await copyTextToClipboard(value);
        if (!ok) return;
        setInternalCopied(true);
        if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setInternalCopied(false), 1800);
    }, [externalOnCopy, readCurrentValue]);

    const handleClear = useCallback(() => {
        if (isMultiFileRef.current && !activeFileIdRef.current) return;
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

    const getMaxExplorerWidth = useCallback(() => {
        const shellWidth = shellRef.current?.getBoundingClientRect?.().width || shellRef.current?.clientWidth || 0;
        if (shellWidth > 0) {
            return Math.max(MIN_EXPLORER_WIDTH, Math.min(MAX_EXPLORER_WIDTH, Math.floor(shellWidth - MIN_MAIN_EDITOR_WIDTH)));
        }
        return MAX_EXPLORER_WIDTH;
    }, []);

    const scheduleExplorerLayoutSync = useCallback((delayMs = 0) => {
        requestAnimationFrame(() => {
            editorRef.current?.refresh?.();
            updateTabOverflow();
        });
        if (delayMs > 0) {
            if (explorerResetTimerRef.current) window.clearTimeout(explorerResetTimerRef.current);
            explorerResetTimerRef.current = window.setTimeout(() => {
                explorerResetTimerRef.current = 0;
                editorRef.current?.refresh?.();
                updateTabOverflow();
            }, delayMs);
        }
    }, [updateTabOverflow]);

    const commitExplorerWidth = useCallback((nextWidth, { delaySyncMs = 0 } = {}) => {
        const clamped = clampExplorerWidth(nextWidth, getMaxExplorerWidth());
        explorerWidthRef.current = clamped;
        if (shellRef.current) {
            shellRef.current.style.setProperty('--oyiso-code-explorer-width', `${clamped}px`);
        }
        setExplorerWidth(clamped);
        persistExplorerWidth(clamped);
        scheduleExplorerLayoutSync(delaySyncMs);
    }, [getMaxExplorerWidth, scheduleExplorerLayoutSync]);

    const handleExplorerWidthReset = useCallback(() => {
        if (!isMultiFile || isNarrowWorkbench || !explorerOpenRef.current) return;
        explorerResizeCleanupRef.current?.();
        commitExplorerWidth(DEFAULT_EXPLORER_WIDTH, { delaySyncMs: 200 });
    }, [isMultiFile, isNarrowWorkbench, commitExplorerWidth]);

    const handleExplorerResizePointerDown = useCallback(event => {
        if (!isMultiFile || isNarrowWorkbench || !explorerOpenRef.current || event.button !== 0) return;
        event.preventDefault();
        explorerResizeCleanupRef.current?.();

        const sash = event.currentTarget;
        const pointerId = event.pointerId;
        const startX = Number(event.clientX) || 0;
        const maxWidth = getMaxExplorerWidth();
        const startWidth = clampExplorerWidth(explorerWidthRef.current, maxWidth);
        let currentWidth = startWidth;
        let moved = false;
        let rafId = 0;
        let captured = false;
        let closed = false;

        if (typeof pointerId === 'number') {
            try {
                sash?.setPointerCapture?.(pointerId);
                captured = true;
            } catch { /* ignore */ }
        }
        shellRef.current?.classList.add('is-resizing-explorer');
        sash?.classList.add('is-active');

        function applyFrame() {
            rafId = 0;
            if (shellRef.current) {
                shellRef.current.style.setProperty('--oyiso-code-explorer-width', `${currentWidth}px`);
            }
        }

        function onMove(moveEvent) {
            if (moveEvent.pointerType === 'mouse' && typeof moveEvent.buttons === 'number' && moveEvent.buttons === 0) {
                finish(true);
                return;
            }
            const next = clampExplorerWidth(startWidth + ((Number(moveEvent.clientX) || 0) - startX), maxWidth);
            if (next === currentWidth) return;
            currentWidth = next;
            moved = true;
            if (!rafId) {
                rafId = requestAnimationFrame(applyFrame);
            }
        }

        function onPointerUp() {
            finish(true);
        }

        function onCancel() {
            finish(false);
        }

        function onVisibilityChange() {
            if (document.hidden) finish(false);
        }

        function onKeyDown(keyEvent) {
            if (keyEvent.key === 'Escape') {
                keyEvent.preventDefault();
                finish(false);
            }
        }

        function finish(shouldCommit) {
            if (closed) return;
            closed = true;
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = 0;
            }
            if (captured && typeof pointerId === 'number') {
                try {
                    if (sash?.hasPointerCapture?.(pointerId)) {
                        sash.releasePointerCapture(pointerId);
                    }
                } catch { /* ignore */ }
            }
            shellRef.current?.classList.remove('is-resizing-explorer');
            sash?.classList.remove('is-active');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('blur', onCancel);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('keydown', onKeyDown);
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            explorerResizeCleanupRef.current = null;

            const finalWidth = shouldCommit ? currentWidth : startWidth;
            if (shellRef.current) {
                shellRef.current.style.setProperty('--oyiso-code-explorer-width', `${finalWidth}px`);
            }
            if (moved || finalWidth !== explorerWidthRef.current) {
                explorerWidthRef.current = finalWidth;
                setExplorerWidth(finalWidth);
                if (shouldCommit) {
                    persistExplorerWidth(finalWidth);
                }
                scheduleExplorerLayoutSync(0);
            }
        }

        explorerResizeCleanupRef.current = onCancel;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('keydown', onKeyDown);
    }, [isMultiFile, isNarrowWorkbench, getMaxExplorerWidth, scheduleExplorerLayoutSync]);

    const handleExplorerResizeKeyDown = useCallback(event => {
        if (!isMultiFile || isNarrowWorkbench || !explorerOpenRef.current) return;
        const step = event.shiftKey ? 40 : 16;
        if (event.key === 'ArrowLeft') {
            event.preventDefault();
            commitExplorerWidth(explorerWidthRef.current - step);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            commitExplorerWidth(explorerWidthRef.current + step);
        } else if (event.key === 'Home' || event.key === 'Enter' || event.key === '0') {
            event.preventDefault();
            handleExplorerWidthReset();
        }
    }, [isMultiFile, isNarrowWorkbench, commitExplorerWidth, handleExplorerWidthReset]);

    const isLocked = Boolean(inputProps?.disabled || isReadOnly);

    const selectFile = useCallback((targetId, { focusEditor = false } = {}) => {
        const target = filesRef.current.find(file => file.id === targetId);
        if (!target) return;
        if (isMultiFileRef.current && !openTabIdsRef.current.includes(target.id)) {
            const nextOpen = [...openTabIdsRef.current, target.id];
            openTabIdsRef.current = nextOpen;
            setOpenTabIds(nextOpen);
        }
        activeFileIdRef.current = target.id;
        setActiveFileId(target.id);
        applyFileToEditor(target);
        requestAnimationFrame(() => {
            const tabEl = tabsListRef.current?.querySelector?.(`[data-code-tab-id="${target.id}"]`);
            tabEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            updateTabOverflow();
            if (focusEditor) {
                editorRef.current?.focus?.();
                if (!editorRef.current) textareaRef.current?.focus?.();
            }
        });
    }, [applyFileToEditor, updateTabOverflow]);

    const closeTabById = useCallback(targetId => {
        if (!isMultiFile) return;
        const currentTabs = openTabIdsRef.current;
        const idx = currentTabs.indexOf(targetId);
        if (idx < 0) return;
        const nextTabs = currentTabs.filter(id => id !== targetId);
        openTabIdsRef.current = nextTabs;
        setOpenTabIds(nextTabs);
        if (editingTabIdRef.current === targetId && editingSource !== 'explorer') {
            editingTabIdRef.current = null;
            setEditingTabId(null);
        }
        if (activeFileIdRef.current === targetId) {
            const nextActiveId = nextTabs[Math.min(idx, nextTabs.length - 1)] || null;
            activeFileIdRef.current = nextActiveId;
            setActiveFileId(nextActiveId);
            if (nextActiveId) {
                const nextFile = filesRef.current.find(item => item.id === nextActiveId);
                if (nextFile) applyFileToEditor(nextFile);
            }
        }
        requestAnimationFrame(updateTabOverflow);
    }, [isMultiFile, editingSource, applyFileToEditor, updateTabOverflow]);

    const closeOtherTabs = useCallback(keepId => {
        if (!isMultiFile || !keepId) return;
        const target = filesRef.current.find(item => item.id === keepId);
        if (!target) return;
        openTabIdsRef.current = [keepId];
        setOpenTabIds([keepId]);
        if (activeFileIdRef.current !== keepId) {
            activeFileIdRef.current = keepId;
            setActiveFileId(keepId);
            applyFileToEditor(target);
        }
        requestAnimationFrame(updateTabOverflow);
    }, [isMultiFile, applyFileToEditor, updateTabOverflow]);

    const revealInExplorer = useCallback(targetId => {
        if (!isMultiFile || !targetId) return;
        if (isNarrowWorkbench) {
            setMobileExplorerOpen(true);
        } else {
            setDesktopExplorerOpen(true);
        }
        requestAnimationFrame(() => {
            const el = explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${targetId}"]`);
            el?.scrollIntoView?.({ block: 'nearest' });
            el?.focus?.();
        });
    }, [isMultiFile, isNarrowWorkbench]);

    const openContextMenu = useCallback(({ kind, fileId = null, x = 0, y = 0, source = 'explorer', triggerEl = null, openedByLongPress = false }) => {
        if (!isMultiFile) return;
        lastContextTriggerRef.current = triggerEl;
        setAddMenuOpen(false);
        setExplorerAddMenuOpen(false);
        setContextMenu({ kind, fileId, x, y, source, openedByLongPress });
    }, [isMultiFile]);

    const closeContextMenu = useCallback((restoreFocus = false) => {
        setContextMenu(null);
        if (restoreFocus) {
            lastContextTriggerRef.current?.focus?.();
        }
    }, []);

    const startLongPress = useCallback((event, { kind, fileId = null, source = 'explorer', allowDrag = false }) => {
        if (!isMultiFile) return;
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        if (event.target?.closest?.('button, input')) return;
        longPressCleanupRef.current?.();

        const triggerEl = event.currentTarget;
        const pointerId = event.pointerId;
        const startX = Number(event.clientX) || 0;
        const startY = Number(event.clientY) || 0;
        let armed = false;
        let dragging = false;
        let menuFired = false;
        let captured = false;
        let closed = false;
        let session = null;

        const canTouchDrag = Boolean(
            allowDrag
            && kind === 'file'
            && source === 'explorer'
            && fileId
            && !isLocked
            && filesRef.current.length > 1
            && !editingTabIdRef.current
        );

        const armTimer = window.setTimeout(() => {
            armed = true;
            if (canTouchDrag) {
                session = createAxisDragSession({
                    axis: 'y',
                    containerEl: explorerListRef.current,
                    itemAttr: 'data-code-explorer-id',
                    ids: filesRef.current.map(item => item.id),
                    dragId: fileId,
                    padStart: 2,
                    padEnd: 2,
                });
                setLiftedExplorerId(fileId);
            }
            try { navigator.vibrate?.(10); } catch { /* ignore */ }
        }, LONG_PRESS_ARM_MS);

        const menuTimer = window.setTimeout(() => {
            if (dragging) return;
            menuFired = true;
            setLiftedExplorerId(null);
            suppressNextContextClickRef.current = true;
            if (suppressContextClickTimerRef.current) window.clearTimeout(suppressContextClickTimerRef.current);
            suppressContextClickTimerRef.current = window.setTimeout(() => {
                suppressNextContextClickRef.current = false;
            }, 600);
            try { navigator.vibrate?.(12); } catch { /* ignore */ }
            openContextMenu({ kind, fileId, x: startX, y: startY, source, triggerEl, openedByLongPress: true });
            finish(false);
        }, LONG_PRESS_MS);

        function onMove(moveEvent) {
            const curX = Number(moveEvent.clientX) || 0;
            const curY = Number(moveEvent.clientY) || 0;
            const dx = curX - startX;
            const dy = curY - startY;

            if (!armed) {
                if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) {
                    finish(false);
                }
                return;
            }

            if (canTouchDrag && session && !dragging && Math.abs(dy) > 6) {
                window.clearTimeout(menuTimer);
                dragging = true;
                setLiftedExplorerId(null);
                setDraggingExplorerId(fileId);
                suppressNextTabClickRef.current = true;
                suppressNextContextClickRef.current = true;
                document.body.style.userSelect = 'none';
                if (typeof pointerId === 'number') {
                    try {
                        triggerEl.setPointerCapture?.(pointerId);
                        captured = true;
                    } catch { /* ignore */ }
                }
            }

            if (!dragging) {
                if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) {
                    finish(false);
                }
                return;
            }

            if (moveEvent.cancelable) moveEvent.preventDefault();
            session?.update(dy);
        }

        function onPointerUp() {
            finish(true);
        }

        function onCancel() {
            finish(false);
        }

        function onVisibilityChange() {
            if (document.hidden) finish(false);
        }

        function finish(shouldCommit) {
            if (closed) return;
            closed = true;
            window.clearTimeout(armTimer);
            window.clearTimeout(menuTimer);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('blur', onCancel);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            if (captured && typeof pointerId === 'number') {
                try {
                    if (triggerEl.hasPointerCapture?.(pointerId)) {
                        triggerEl.releasePointerCapture(pointerId);
                    }
                } catch { /* ignore */ }
            }
            document.body.style.userSelect = '';
            setLiftedExplorerId(null);
            if (dragging) {
                const didReorder = Boolean(shouldCommit && session?.hasMoved());
                if (didReorder) {
                    const nextFiles = moveArrayItem(filesRef.current, session.startIndex, session.getTargetIndex());
                    setDraggingExplorerId(null);
                    commitFilesToForm(nextFiles);
                } else {
                    session?.clearTransforms(true);
                    setDraggingExplorerId(null);
                }
                requestAnimationFrame(() => {
                    suppressNextTabClickRef.current = false;
                    suppressNextContextClickRef.current = false;
                });
            } else {
                session?.clearTransforms(true);
            }
            if (!menuFired) {
                longPressCleanupRef.current = null;
            }
        }

        longPressCleanupRef.current = onCancel;
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        document.addEventListener('visibilitychange', onVisibilityChange);
    }, [isMultiFile, isLocked, openContextMenu, commitFilesToForm]);

    const handleAddFile = useCallback((ext = 'html', source = 'tab') => {
        if (!isMultiFile || isLocked || filesRef.current.length >= MAX_VIRTUAL_FILES) return;
        const lockedExt = ALLOWED_VIRTUAL_EXTS.has(ext) ? ext : 'html';
        const nextName = makeNextFilename(filesRef.current, lockedExt);
        const { stem } = splitVirtualFilename(nextName, nextName);
        const nextFile = {
            id: makeNextFileId(filesRef.current),
            name: nextName,
            content: '',
        };
        const nextFiles = [...filesRef.current, nextFile];
        const nextOpenTabs = [...openTabIdsRef.current, nextFile.id];
        openTabIdsRef.current = nextOpenTabs;
        setOpenTabIds(nextOpenTabs);
        activeFileIdRef.current = nextFile.id;
        setActiveFileId(nextFile.id);
        setAddMenuOpen(false);
        setExplorerAddMenuOpen(false);
        setContextMenu(null);
        commitFilesToForm(nextFiles, '');
        applyFileToEditor(nextFile);
        editingTabIdRef.current = nextFile.id;
        setEditingSource(source === 'explorer' && explorerOpenRef.current ? 'explorer' : 'tab');
        setEditingTabId(nextFile.id);
        setEditingStem(stem);
        setEditingExt(lockedExt);
        requestAnimationFrame(() => {
            const listEl = tabsListRef.current;
            if (listEl) listEl.scrollLeft = listEl.scrollWidth;
            const explorerEl = explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${nextFile.id}"]`);
            explorerEl?.scrollIntoView?.({ block: 'nearest' });
            updateTabOverflow();
        });
    }, [isMultiFile, isLocked, commitFilesToForm, applyFileToEditor, updateTabOverflow]);

    const handleDuplicateFile = useCallback(file => {
        if (!isMultiFile || isLocked || !file || filesRef.current.length >= MAX_VIRTUAL_FILES) return;
        const list = filesRef.current;
        const idx = list.findIndex(item => item.id === file.id);
        if (idx < 0) return;
        const copyFile = {
            id: makeNextFileId(list),
            name: makeDuplicateFilename(list, file.name),
            content: typeof file.content === 'string' ? file.content : '',
        };
        const nextFiles = list.slice();
        nextFiles.splice(idx + 1, 0, copyFile);
        const nextOpenTabs = [...openTabIdsRef.current, copyFile.id];
        openTabIdsRef.current = nextOpenTabs;
        setOpenTabIds(nextOpenTabs);
        activeFileIdRef.current = copyFile.id;
        setActiveFileId(copyFile.id);
        setContextMenu(null);
        commitFilesToForm(nextFiles, copyFile.content);
        applyFileToEditor(copyFile);
        requestAnimationFrame(() => {
            const tabEl = tabsListRef.current?.querySelector?.(`[data-code-tab-id="${copyFile.id}"]`);
            tabEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            const explorerEl = explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${copyFile.id}"]`);
            explorerEl?.scrollIntoView?.({ block: 'nearest' });
            updateTabOverflow();
        });
    }, [isMultiFile, isLocked, commitFilesToForm, applyFileToEditor, updateTabOverflow]);

    const handleCopyFileContent = useCallback(async file => {
        const value = typeof file?.content === 'string' ? file.content : '';
        if (!value) return;
        const ok = await copyTextToClipboard(value);
        if (!ok) return;
        if (file.id === activeFileIdRef.current) {
            setInternalCopied(true);
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setInternalCopied(false), 1800);
        }
    }, []);

    const startRenameFile = useCallback((file, source = 'tab') => {
        if (!isMultiFile || isLocked || !file) return;
        setContextMenu(null);
        if (activeFileIdRef.current !== file.id) {
            selectFile(file.id);
        }
        const { stem, ext } = splitVirtualFilename(file.name, metaRef.current.filename);
        editingTabIdRef.current = file.id;
        setEditingSource(source === 'explorer' && explorerOpenRef.current ? 'explorer' : 'tab');
        setEditingTabId(file.id);
        setEditingStem(stem);
        setEditingExt(ext);
    }, [isMultiFile, isLocked, selectFile]);

    const cancelRenameFile = useCallback(() => {
        editingTabIdRef.current = null;
        setEditingTabId(null);
        setEditingStem('');
    }, []);

    const commitRenameFile = useCallback(() => {
        const targetId = editingTabIdRef.current;
        if (!targetId) return;
        editingTabIdRef.current = null;
        const current = filesRef.current.find(file => file.id === targetId);
        setEditingTabId(null);
        if (!current) return;
        const { stem: fallbackStem, ext: lockedExt } = splitVirtualFilename(current.name, metaRef.current.filename);
        const rawNextName = sanitizeVirtualStem(editingStem, lockedExt, fallbackStem);
        const nextName = dedupeVirtualFilename(rawNextName, filesRef.current, targetId);
        if (nextName === current.name) return;
        const nextFiles = filesRef.current.map(file => (
            file.id === targetId ? { ...file, name: nextName } : file
        ));
        commitFilesToForm(nextFiles);
    }, [editingStem, commitFilesToForm]);

    const handleToggleExplorer = useCallback(() => {
        if (editingTabIdRef.current) {
            commitRenameFile();
        }
        setContextMenu(null);
        if (isNarrowWorkbench) {
            setMobileExplorerOpen(prev => !prev);
        } else {
            setDesktopExplorerOpen(prev => !prev);
        }
    }, [commitRenameFile, isNarrowWorkbench]);

    const removeFileById = useCallback(targetId => {
        if (!isMultiFile || isLocked || filesRef.current.length <= 1) return;
        const currentList = filesRef.current;
        const idx = currentList.findIndex(file => file.id === targetId);
        if (idx < 0) return;
        const nextFiles = currentList.filter(file => file.id !== targetId);
        docsMapRef.current.delete(targetId);
        const currentTabs = openTabIdsRef.current;
        const tabIdx = currentTabs.indexOf(targetId);
        let nextTabs = currentTabs.filter(id => id !== targetId);
        const wasActive = activeFileIdRef.current === targetId;
        let nextActive = null;
        if (wasActive) {
            const nextTabId = nextTabs[Math.min(Math.max(0, tabIdx), nextTabs.length - 1)] || null;
            nextActive = nextTabId
                ? nextFiles.find(file => file.id === nextTabId) || null
                : (nextFiles[Math.min(idx, nextFiles.length - 1)] || nextFiles[0] || null);
            if (nextActive && !nextTabs.includes(nextActive.id)) {
                nextTabs = [...nextTabs, nextActive.id];
            }
            activeFileIdRef.current = nextActive?.id || null;
            setActiveFileId(nextActive?.id || null);
        } else {
            nextActive = nextFiles.find(file => file.id === activeFileIdRef.current) || null;
        }
        openTabIdsRef.current = nextTabs;
        setOpenTabIds(nextTabs);
        if (editingTabIdRef.current === targetId) {
            editingTabIdRef.current = null;
            setEditingTabId(null);
        }
        commitFilesToForm(nextFiles, nextActive?.content ?? '');
        if (wasActive && nextActive) {
            applyFileToEditor(nextActive);
        }
        requestAnimationFrame(updateTabOverflow);
    }, [isMultiFile, isLocked, commitFilesToForm, applyFileToEditor, updateTabOverflow]);

    const handleRequestDeleteFile = useCallback(file => {
        if (!isMultiFile || isLocked || filesRef.current.length <= 1 || !file) return;
        if (!String(file.content || '').trim()) {
            removeFileById(file.id);
            return;
        }
        setPendingDeleteFile({ id: file.id, name: file.name });
    }, [isMultiFile, isLocked, removeFileById]);

    // Reorder canonical directory/output order ONLY — right editor tabs stay untouched
    const moveFileByOffset = useCallback((targetId, delta) => {
        if (!isMultiFile || isLocked || filesRef.current.length <= 1) return;
        const list = filesRef.current;
        const fromIdx = list.findIndex(file => file.id === targetId);
        const toIdx = fromIdx + delta;
        if (fromIdx < 0 || toIdx < 0 || toIdx >= list.length) return;
        const nextFiles = list.slice();
        const [moved] = nextFiles.splice(fromIdx, 1);
        nextFiles.splice(toIdx, 0, moved);
        commitFilesToForm(nextFiles);
        requestAnimationFrame(() => {
            const el = explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${targetId}"]`);
            el?.focus?.();
            el?.scrollIntoView?.({ block: 'nearest' });
        });
    }, [isMultiFile, isLocked, commitFilesToForm]);

    // Reorder open editor tabs ONLY — directory/output order stays untouched
    const moveTabByOffset = useCallback((targetId, delta) => {
        if (!isMultiFile || openTabIdsRef.current.length <= 1) return;
        const list = openTabIdsRef.current;
        const fromIdx = list.indexOf(targetId);
        const toIdx = fromIdx + delta;
        if (fromIdx < 0 || toIdx < 0 || toIdx >= list.length) return;
        const nextTabs = list.slice();
        const [moved] = nextTabs.splice(fromIdx, 1);
        nextTabs.splice(toIdx, 0, moved);
        openTabIdsRef.current = nextTabs;
        setOpenTabIds(nextTabs);
        requestAnimationFrame(() => {
            const el = tabsListRef.current?.querySelector?.(`[data-code-tab-id="${targetId}"]`);
            el?.focus?.();
            el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            updateTabOverflow();
        });
    }, [isMultiFile, updateTabOverflow]);

    // Clear drag transforms synchronously right after React commits reordered DOM (zero snap-back flicker)
    useLayoutEffect(() => {
        if (draggingExplorerId) return;
        const listEl = explorerListRef.current;
        if (!listEl) return;
        const rows = listEl.querySelectorAll('[data-code-explorer-id]');
        let clearedAny = false;
        rows.forEach(el => {
            if (el.style.transform) {
                el.style.transition = 'none';
                el.style.transform = '';
                clearedAny = true;
            }
        });
        if (!clearedAny) return undefined;
        const frame = requestAnimationFrame(() => {
            rows.forEach(el => {
                if (el.style.transition === 'none') {
                    el.style.transition = '';
                }
            });
        });
        return () => cancelAnimationFrame(frame);
    }, [files, draggingExplorerId]);

    useLayoutEffect(() => {
        if (draggingTabId) return;
        const listEl = tabsListRef.current;
        if (!listEl) return;
        const tabs = listEl.querySelectorAll('[data-code-tab-id]');
        let clearedAny = false;
        tabs.forEach(el => {
            if (el.style.transform) {
                el.style.transition = 'none';
                el.style.transform = '';
                clearedAny = true;
            }
        });
        if (!clearedAny) return undefined;
        const frame = requestAnimationFrame(() => {
            tabs.forEach(el => {
                if (el.style.transition === 'none') {
                    el.style.transition = '';
                }
            });
        });
        return () => cancelAnimationFrame(frame);
    }, [openTabIds, draggingTabId]);

    const handleTabPointerDown = useCallback((event, file) => {
        if (!isMultiFile || openTabIdsRef.current.length <= 1 || editingTabIdRef.current) return;
        if (event.pointerType === 'touch') return;
        if (event.button !== 0) return;
        if (event.target?.closest?.('button, input')) return;

        dragCleanupRef.current?.();
        const tabEl = event.currentTarget;
        const pointerId = event.pointerId;
        const dragId = file.id;
        const startX = Number(event.clientX) || 0;
        const session = createAxisDragSession({
            axis: 'x',
            containerEl: tabsListRef.current,
            itemAttr: 'data-code-tab-id',
            ids: openTabIdsRef.current,
            dragId,
        });
        if (!session) return;

        let dragging = false;
        let captured = false;
        let closed = false;

        function onMove(moveEvent) {
            if (dragging && moveEvent.pointerType === 'mouse' && typeof moveEvent.buttons === 'number' && moveEvent.buttons === 0) {
                finish(false);
                return;
            }
            const dx = (Number(moveEvent.clientX) || 0) - startX;
            if (!dragging && Math.abs(dx) < 5) return;
            if (!dragging) {
                dragging = true;
                suppressNextTabClickRef.current = true;
                setDraggingTabId(dragId);
                if (activeFileIdRef.current !== dragId) {
                    selectFile(dragId);
                }
                document.body.style.userSelect = 'none';
                document.body.style.cursor = 'grabbing';
                if (typeof pointerId === 'number') {
                    try {
                        tabEl.setPointerCapture?.(pointerId);
                        captured = true;
                    } catch { /* ignore */ }
                }
            }
            session.update(dx);
        }

        function onPointerUp() {
            finish(true);
        }

        function onCancel() {
            finish(false);
        }

        function onVisibilityChange() {
            if (document.hidden) finish(false);
        }

        function onKeyDown(keyEvent) {
            if (dragging && keyEvent.key === 'Escape') {
                keyEvent.preventDefault();
                finish(false);
            }
        }

        function finish(shouldCommit) {
            if (closed) return;
            closed = true;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('blur', onCancel);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('keydown', onKeyDown);
            if (captured && typeof pointerId === 'number') {
                try {
                    if (tabEl.hasPointerCapture?.(pointerId)) {
                        tabEl.releasePointerCapture(pointerId);
                    }
                } catch { /* ignore */ }
            }
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            dragCleanupRef.current = null;
            if (dragging) {
                const didReorder = Boolean(shouldCommit && session.hasMoved());
                if (didReorder) {
                    const nextTabs = moveArrayItem(openTabIdsRef.current, session.startIndex, session.getTargetIndex());
                    openTabIdsRef.current = nextTabs;
                    setOpenTabIds(nextTabs);
                    setDraggingTabId(null);
                    requestAnimationFrame(updateTabOverflow);
                } else {
                    session.clearTransforms(true);
                    setDraggingTabId(null);
                }
                requestAnimationFrame(() => {
                    suppressNextTabClickRef.current = false;
                });
            } else {
                session.clearTransforms(true);
            }
        }

        dragCleanupRef.current = onCancel;
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('keydown', onKeyDown);
    }, [isMultiFile, selectFile, updateTabOverflow]);

    const handleExplorerPointerDown = useCallback((event, file) => {
        if (!isMultiFile || isLocked || filesRef.current.length <= 1 || editingTabIdRef.current) return;
        if (event.pointerType === 'touch') return;
        if (event.button !== 0) return;
        if (event.target?.closest?.('button, input')) return;

        explorerDragCleanupRef.current?.();
        const rowEl = event.currentTarget;
        const pointerId = event.pointerId;
        const dragId = file.id;
        const startY = Number(event.clientY) || 0;
        const session = createAxisDragSession({
            axis: 'y',
            containerEl: explorerListRef.current,
            itemAttr: 'data-code-explorer-id',
            ids: filesRef.current.map(item => item.id),
            dragId,
            padStart: 2,
            padEnd: 2,
        });
        if (!session) return;

        let dragging = false;
        let captured = false;
        let closed = false;

        function onMove(moveEvent) {
            if (dragging && moveEvent.pointerType === 'mouse' && typeof moveEvent.buttons === 'number' && moveEvent.buttons === 0) {
                finish(false);
                return;
            }
            const dy = (Number(moveEvent.clientY) || 0) - startY;
            if (!dragging && Math.abs(dy) < 5) return;
            if (!dragging) {
                dragging = true;
                suppressNextTabClickRef.current = true;
                setDraggingExplorerId(dragId);
                document.body.style.userSelect = 'none';
                document.body.style.cursor = 'grabbing';
                if (typeof pointerId === 'number') {
                    try {
                        rowEl.setPointerCapture?.(pointerId);
                        captured = true;
                    } catch { /* ignore */ }
                }
            }
            session.update(dy);
        }

        function onPointerUp() {
            finish(true);
        }

        function onCancel() {
            finish(false);
        }

        function onVisibilityChange() {
            if (document.hidden) finish(false);
        }

        function onKeyDown(keyEvent) {
            if (dragging && keyEvent.key === 'Escape') {
                keyEvent.preventDefault();
                finish(false);
            }
        }

        function finish(shouldCommit) {
            if (closed) return;
            closed = true;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onCancel);
            window.removeEventListener('blur', onCancel);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('keydown', onKeyDown);
            if (captured && typeof pointerId === 'number') {
                try {
                    if (rowEl.hasPointerCapture?.(pointerId)) {
                        rowEl.releasePointerCapture(pointerId);
                    }
                } catch { /* ignore */ }
            }
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            explorerDragCleanupRef.current = null;
            if (dragging) {
                const didReorder = Boolean(shouldCommit && session.hasMoved());
                if (didReorder) {
                    const nextFiles = moveArrayItem(filesRef.current, session.startIndex, session.getTargetIndex());
                    setDraggingExplorerId(null);
                    commitFilesToForm(nextFiles);
                } else {
                    session.clearTransforms(true);
                    setDraggingExplorerId(null);
                }
                requestAnimationFrame(() => {
                    suppressNextTabClickRef.current = false;
                });
            } else {
                session.clearTransforms(true);
            }
        }

        explorerDragCleanupRef.current = onCancel;
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('keydown', onKeyDown);
    }, [isMultiFile, isLocked, commitFilesToForm]);

    const handleTabsWheel = useCallback(event => {
        const el = tabsListRef.current;
        if (!el || el.scrollWidth <= el.clientWidth) return;
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
            event.preventDefault();
            el.scrollLeft += event.deltaY;
            updateTabOverflow();
        }
    }, [updateTabOverflow]);

    const openTabFiles = useMemo(() => (
        isMultiFile
            ? openTabIds.map(id => files.find(file => file.id === id)).filter(Boolean)
            : files
    ), [isMultiFile, openTabIds, files]);
    const activeFile = isMultiFile
        ? (activeFileId ? files.find(file => file.id === activeFileId) || null : null)
        : files[0];
    const hasOpenEditor = !isMultiFile || Boolean(activeFile);
    const activeMeta = isMultiFile && activeFile ? resolveFileModeMeta(activeFile.name, meta) : meta;
    const filesJson = useMemo(() => (isMultiFile ? serializeFilesPayload(files) : ''), [isMultiFile, files]);
    const hasLintIssues = !isReadOnly && activeMeta.allowLint && (lintState.errors > 0 || lintState.warnings > 0);
    const isDirty = !isReadOnly && (isMultiFile ? !areFilesEqual(files, savedFiles) : codeValue !== savedValue);
    const copied = externalCopied !== undefined ? Boolean(externalCopied) : internalCopied;
    const copyExtraProps = copyAttr ? { [copyAttr]: '' } : null;
    const canAddFile = isMultiFile && !isLocked && files.length < MAX_VIRTUAL_FILES;
    const contextFile = contextMenu?.kind === 'file'
        ? files.find(item => item.id === contextMenu.fileId) || null
        : null;
    const contextFileIndex = contextFile ? files.indexOf(contextFile) : -1;

    const renderInlineRename = () => (
        <span className="oyiso-code-editor-rename-wrap">
            <span className="oyiso-code-editor-rename-field" data-value={editingStem}>
                <input
                    ref={renameInputRef}
                    type="text"
                    size={1}
                    className="oyiso-code-editor-rename-input"
                    data-code-tab-rename=""
                    aria-label="重命名文件"
                    maxLength={55}
                    value={editingStem}
                    onChange={event => setEditingStem(event.target.value)}
                    onBlur={commitRenameFile}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            event.stopPropagation();
                            commitRenameFile();
                            requestAnimationFrame(() => editorRef.current?.focus?.());
                        } else if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            cancelRenameFile();
                        }
                    }}
                />
            </span>
            <span className="oyiso-code-editor-rename-ext" data-code-tab-rename-ext="">.{editingExt}</span>
        </span>
    );

    const editorShell = (
        <div
            ref={shellRef}
            className={
                'oyiso-code-editor'
                + (focused ? ' is-focused' : '')
                + (fullscreen ? ' is-fullscreen' : '')
                + (isReadOnly ? ' is-readonly' : '')
                + (isDirty ? ' is-dirty' : '')
                + (isMultiFile ? ' is-multifile' : '')
                + (explorerOpen ? ' has-explorer-open' : '')
            }
            data-theme={theme}
            data-wrap={wrap ? 'true' : 'false'}
            style={!fullscreen
                ? {
                    '--oyiso-code-editor-height': `${height}px`,
                    '--oyiso-code-editor-min-height': `${minHeight}px`,
                    '--oyiso-code-explorer-width': `${explorerWidth}px`,
                }
                : {
                    '--oyiso-code-explorer-width': `${explorerWidth}px`,
                }}
        >
            <div className="oyiso-code-editor-workbench">
                {isMultiFile ? (
                    <>
                        {isNarrowWorkbench && explorerOpen ? (
                            <div
                                className="oyiso-code-editor-explorer-backdrop"
                                aria-hidden="true"
                                onClick={() => setMobileExplorerOpen(false)}
                            />
                        ) : null}
                        <aside
                            className="oyiso-code-editor-explorer"
                            data-code-explorer=""
                            data-open={explorerOpen ? 'true' : 'false'}
                            data-overlay={isNarrowWorkbench ? 'true' : 'false'}
                            aria-hidden={!explorerOpen ? 'true' : undefined}
                        >
                            <div className="oyiso-code-editor-explorer-inner">
                                <div className="oyiso-code-editor-explorer-head">
                                    <span className="oyiso-code-editor-explorer-heading">
                                        <span>目录</span>
                                    </span>
                                    <div className="oyiso-code-editor-explorer-head-actions">
                                        {!isLocked ? (
                                            <Menu.Root modal={false} open={explorerAddMenuOpen} onOpenChange={setExplorerAddMenuOpen}>
                                                <SettingsTooltip
                                                    content={files.length >= MAX_VIRTUAL_FILES ? `最多支持 ${MAX_VIRTUAL_FILES} 个文件` : '新建文件'}
                                                    disabled={explorerAddMenuOpen}
                                                    allowWhenDisabled
                                                >
                                                    <Menu.Trigger
                                                        className="oyiso-code-editor-explorer-icon-btn"
                                                        data-code-explorer-add=""
                                                        aria-label="新建文件"
                                                        disabled={!canAddFile}
                                                    >
                                                        <Plus size={13.5} strokeWidth={2} aria-hidden="true" />
                                                    </Menu.Trigger>
                                                </SettingsTooltip>
                                                <Menu.Portal>
                                                    <Menu.Positioner
                                                        className="oyiso-code-editor-menu-positioner"
                                                        align="start"
                                                        side="bottom"
                                                        sideOffset={6}
                                                        collisionPadding={10}
                                                    >
                                                        <Menu.Popup
                                                            className="oyiso-code-editor-menu"
                                                            data-theme={theme}
                                                            finalFocus={false}
                                                        >
                                                            {VIRTUAL_FILE_TYPES.map(item => (
                                                                <Menu.Item
                                                                    key={item.ext}
                                                                    className="oyiso-code-editor-menu-item"
                                                                    data-code-explorer-add-type={item.ext}
                                                                    onClick={() => handleAddFile(item.ext, 'explorer')}
                                                                >
                                                                    <CodeLangIcon lang={item.ext} className="oyiso-code-editor-menu-icon" />
                                                                    <span className="oyiso-code-editor-menu-label">{item.label}</span>
                                                                    <span className="oyiso-code-editor-menu-ext">.{item.ext}</span>
                                                                </Menu.Item>
                                                            ))}
                                                        </Menu.Popup>
                                                    </Menu.Positioner>
                                                </Menu.Portal>
                                            </Menu.Root>
                                        ) : null}
                                        {isNarrowWorkbench ? (
                                            <button
                                                type="button"
                                                className="oyiso-code-editor-explorer-icon-btn"
                                                aria-label="关闭目录"
                                                onClick={() => setMobileExplorerOpen(false)}
                                            >
                                                <X size={13.5} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        ) : null}
                                    </div>
                                </div>
                                <div
                                    ref={explorerListRef}
                                    className={'oyiso-code-editor-explorer-list' + (draggingExplorerId ? ' is-dragging-list' : '')}
                                    role="tree"
                                    aria-label="代码文件目录"
                                    data-code-explorer-list=""
                                    onPointerDown={event => {
                                        if (event.target?.closest?.('[data-code-explorer-id]')) return;
                                        startLongPress(event, { kind: 'blank', source: 'explorer' });
                                    }}
                                    onContextMenu={event => {
                                        if (event.target?.closest?.('[data-code-explorer-id]')) return;
                                        event.preventDefault();
                                        openContextMenu({
                                            kind: 'blank',
                                            x: event.clientX,
                                            y: event.clientY,
                                            source: 'explorer',
                                            triggerEl: event.currentTarget,
                                        });
                                    }}
                                >
                                    {files.map((file, index) => {
                                        const isActive = file.id === activeFile?.id;
                                        const isExplorerEditing = editingTabId === file.id && editingSource === 'explorer';
                                        const isDragging = draggingExplorerId === file.id;
                                        const isLifted = liftedExplorerId === file.id;
                                        const tabMeta = resolveFileModeMeta(file.name, meta);
                                        const tabDirty = isSingleFileDirty(file, savedFiles);
                                        const isContextTarget = contextMenu?.kind === 'file' && contextMenu.fileId === file.id;
                                        return (
                                            <div
                                                key={file.id}
                                                role="treeitem"
                                                tabIndex={explorerOpen ? (isActive || (!activeFile && index === 0) ? 0 : -1) : -1}
                                                aria-selected={isActive}
                                                data-code-explorer-id={file.id}
                                                data-code-explorer-index={index}
                                                className={
                                                    'oyiso-code-editor-tree-item'
                                                    + (isActive ? ' is-active' : '')
                                                    + (isExplorerEditing ? ' is-editing' : '')
                                                    + (isDragging ? ' is-dragging' : '')
                                                    + (isLifted ? ' is-lifted' : '')
                                                    + (isContextTarget ? ' is-context-target' : '')
                                                }
                                                onDragStart={event => event.preventDefault()}
                                                onPointerDown={event => {
                                                    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                                                        startLongPress(event, { kind: 'file', fileId: file.id, source: 'explorer', allowDrag: true });
                                                    } else {
                                                        handleExplorerPointerDown(event, file);
                                                    }
                                                }}
                                                onClick={() => {
                                                    if (suppressNextTabClickRef.current || suppressNextContextClickRef.current || isExplorerEditing) {
                                                        suppressNextContextClickRef.current = false;
                                                        return;
                                                    }
                                                    selectFile(file.id, { focusEditor: !isNarrowWorkbench });
                                                    if (isNarrowWorkbench) setMobileExplorerOpen(false);
                                                }}
                                                onDoubleClick={event => {
                                                    if (event.target?.closest?.('button, input')) return;
                                                    event.preventDefault();
                                                    startRenameFile(file, 'explorer');
                                                }}
                                                onContextMenu={event => {
                                                    event.preventDefault();
                                                    event.stopPropagation();
                                                    openContextMenu({
                                                        kind: 'file',
                                                        fileId: file.id,
                                                        x: event.clientX,
                                                        y: event.clientY,
                                                        source: 'explorer',
                                                        triggerEl: event.currentTarget,
                                                    });
                                                }}
                                                onKeyDown={event => {
                                                    if (isExplorerEditing) return;
                                                    if (event.key === 'F2') {
                                                        event.preventDefault();
                                                        startRenameFile(file, 'explorer');
                                                    } else if (event.key === 'Delete' && !isLocked && files.length > 1) {
                                                        event.preventDefault();
                                                        handleRequestDeleteFile(file);
                                                    } else if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
                                                        event.preventDefault();
                                                        const rect = event.currentTarget.getBoundingClientRect();
                                                        openContextMenu({
                                                            kind: 'file',
                                                            fileId: file.id,
                                                            x: rect.left + 24,
                                                            y: rect.bottom,
                                                            source: 'explorer',
                                                            triggerEl: event.currentTarget,
                                                        });
                                                    } else if (event.altKey && event.key === 'ArrowUp') {
                                                        event.preventDefault();
                                                        moveFileByOffset(file.id, -1);
                                                    } else if (event.altKey && event.key === 'ArrowDown') {
                                                        event.preventDefault();
                                                        moveFileByOffset(file.id, 1);
                                                    } else if (!event.altKey && event.key === 'ArrowUp' && index > 0) {
                                                        event.preventDefault();
                                                        selectFile(files[index - 1].id);
                                                        explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${files[index - 1].id}"]`)?.focus?.();
                                                    } else if (!event.altKey && event.key === 'ArrowDown' && index < files.length - 1) {
                                                        event.preventDefault();
                                                        selectFile(files[index + 1].id);
                                                        explorerListRef.current?.querySelector?.(`[data-code-explorer-id="${files[index + 1].id}"]`)?.focus?.();
                                                    } else if (event.key === 'Enter' || event.key === ' ') {
                                                        event.preventDefault();
                                                        selectFile(file.id, { focusEditor: true });
                                                        if (isNarrowWorkbench) setMobileExplorerOpen(false);
                                                    }
                                                }}
                                            >
                                                <CodeLangIcon lang={tabMeta.dot} className="oyiso-code-editor-lang-icon" />
                                                {isExplorerEditing ? renderInlineRename() : (
                                                    <span className="oyiso-code-editor-tree-name">{file.name}</span>
                                                )}
                                                {tabDirty ? (
                                                    <span className="oyiso-code-editor-tree-dirty" aria-label="未保存更改" />
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </aside>
                        <div
                            className="oyiso-code-editor-explorer-sash"
                            role="separator"
                            aria-orientation="vertical"
                            aria-label="调整目录宽度（双击恢复默认）"
                            aria-valuemin={MIN_EXPLORER_WIDTH}
                            aria-valuemax={MAX_EXPLORER_WIDTH}
                            aria-valuenow={explorerWidth}
                            tabIndex={explorerOpen && !isNarrowWorkbench ? 0 : -1}
                            data-code-explorer-sash=""
                            data-open={explorerOpen && !isNarrowWorkbench ? 'true' : 'false'}
                            onPointerDown={handleExplorerResizePointerDown}
                            onDoubleClick={handleExplorerWidthReset}
                            onKeyDown={handleExplorerResizeKeyDown}
                        />
                    </>
                ) : null}

                <div className="oyiso-code-editor-main">
                    <div className="oyiso-code-editor-bar">
                        {isMultiFile ? (
                            <div
                                className={
                                    'oyiso-code-editor-tabs-wrap'
                                    + (tabOverflow.left ? ' has-left-fade' : '')
                                    + (tabOverflow.right ? ' has-right-fade' : '')
                                }
                            >
                                <EditorToolButton
                                    label={explorerOpen ? '收起目录' : '展开目录'}
                                    extraProps={{
                                        className: 'oyiso-code-editor-tool oyiso-code-editor-explorer-toggle' + (explorerOpen ? ' is-explorer-open' : ''),
                                        'data-code-explorer-toggle': '',
                                        'aria-expanded': explorerOpen,
                                    }}
                                    onClick={handleToggleExplorer}
                                >
                                    <PanelLeft size={13.5} strokeWidth={1.85} aria-hidden="true" />
                                </EditorToolButton>
                                <span className="oyiso-code-editor-sep oyiso-code-editor-explorer-sep" aria-hidden="true" />
                                <div
                                    ref={tabsListRef}
                                    className={'oyiso-code-editor-tabs' + (draggingTabId ? ' is-dragging-tabs' : '')}
                                    role="tablist"
                                    aria-label="已打开的编辑器页签"
                                    onScroll={updateTabOverflow}
                                    onWheel={handleTabsWheel}
                                >
                                    {openTabFiles.map((file, index) => {
                                        const isActive = file.id === activeFile?.id;
                                        const isTabEditing = editingTabId === file.id && editingSource !== 'explorer';
                                        const isDragging = draggingTabId === file.id;
                                        const tabMeta = resolveFileModeMeta(file.name, meta);
                                        const tabDirty = isSingleFileDirty(file, savedFiles);
                                        return (
                                            <div
                                                key={file.id}
                                                role="tab"
                                                tabIndex={isActive ? 0 : -1}
                                                aria-selected={isActive}
                                                data-code-tab-id={file.id}
                                                data-code-tab-index={index}
                                                className={
                                                    'oyiso-code-editor-tab'
                                                    + (isActive ? ' is-active' : ' is-inactive')
                                                    + (index === 0 ? ' is-first' : '')
                                                    + (isTabEditing ? ' is-editing' : '')
                                                    + (isDragging ? ' is-dragging' : '')
                                                    + (tabDirty ? ' is-tab-dirty' : '')
                                                    + ' is-closable'
                                                }
                                                onDragStart={event => event.preventDefault()}
                                                onPointerDown={event => {
                                                    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                                                        startLongPress(event, { kind: 'file', fileId: file.id, source: 'tab' });
                                                    } else {
                                                        handleTabPointerDown(event, file);
                                                    }
                                                }}
                                                onClick={() => {
                                                    if (suppressNextTabClickRef.current || suppressNextContextClickRef.current || isTabEditing) {
                                                        suppressNextContextClickRef.current = false;
                                                        return;
                                                    }
                                                    if (!isActive) selectFile(file.id);
                                                }}
                                                onDoubleClick={event => {
                                                    if (event.target?.closest?.('button, input')) return;
                                                    event.preventDefault();
                                                    startRenameFile(file, 'tab');
                                                }}
                                                onContextMenu={event => {
                                                    event.preventDefault();
                                                    event.stopPropagation();
                                                    openContextMenu({
                                                        kind: 'file',
                                                        fileId: file.id,
                                                        x: event.clientX,
                                                        y: event.clientY,
                                                        source: 'tab',
                                                        triggerEl: event.currentTarget,
                                                    });
                                                }}
                                                onKeyDown={event => {
                                                    if (isTabEditing) return;
                                                    if (event.key === 'F2') {
                                                        event.preventDefault();
                                                        startRenameFile(file, 'tab');
                                                    } else if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
                                                        event.preventDefault();
                                                        const rect = event.currentTarget.getBoundingClientRect();
                                                        openContextMenu({
                                                            kind: 'file',
                                                            fileId: file.id,
                                                            x: rect.left + 12,
                                                            y: rect.bottom + 4,
                                                            source: 'tab',
                                                            triggerEl: event.currentTarget,
                                                        });
                                                    } else if (event.altKey && event.key === 'ArrowLeft') {
                                                        event.preventDefault();
                                                        moveTabByOffset(file.id, -1);
                                                    } else if (event.altKey && event.key === 'ArrowRight') {
                                                        event.preventDefault();
                                                        moveTabByOffset(file.id, 1);
                                                    } else if (!event.altKey && event.key === 'ArrowLeft' && index > 0) {
                                                        event.preventDefault();
                                                        selectFile(openTabFiles[index - 1].id);
                                                        tabsListRef.current?.querySelector?.(`[data-code-tab-id="${openTabFiles[index - 1].id}"]`)?.focus?.();
                                                    } else if (!event.altKey && event.key === 'ArrowRight' && index < openTabFiles.length - 1) {
                                                        event.preventDefault();
                                                        selectFile(openTabFiles[index + 1].id);
                                                        tabsListRef.current?.querySelector?.(`[data-code-tab-id="${openTabFiles[index + 1].id}"]`)?.focus?.();
                                                    }
                                                }}
                                            >
                                                <CodeLangIcon lang={tabMeta.dot} className="oyiso-code-editor-lang-icon" />
                                                {isTabEditing ? renderInlineRename() : (
                                                    <span className="oyiso-code-editor-filename">{file.name}</span>
                                                )}
                                                <span className="oyiso-code-editor-tab-trail">
                                                    <span
                                                        className={'oyiso-code-editor-dirty-slot' + (tabDirty ? ' is-visible' : '')}
                                                        aria-hidden={tabDirty ? undefined : 'true'}
                                                    >
                                                        <span
                                                            className="oyiso-code-editor-dirty-dot"
                                                            aria-label={tabDirty ? '未保存更改' : undefined}
                                                        />
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="oyiso-code-editor-tab-close"
                                                        data-code-tab-close={file.id}
                                                        aria-label={`关闭 ${file.name}`}
                                                        tabIndex={-1}
                                                        onPointerDown={event => event.stopPropagation()}
                                                        onClick={event => {
                                                            event.stopPropagation();
                                                            closeTabById(file.id);
                                                        }}
                                                    >
                                                        <X size={12} strokeWidth={2} aria-hidden="true" />
                                                    </button>
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                                {!isLocked ? (
                                    <Menu.Root modal={false} open={addMenuOpen} onOpenChange={setAddMenuOpen}>
                                        <SettingsTooltip
                                            content={files.length >= MAX_VIRTUAL_FILES ? `最多支持 ${MAX_VIRTUAL_FILES} 个文件` : '新建文件'}
                                            disabled={addMenuOpen}
                                            allowWhenDisabled
                                        >
                                            <Menu.Trigger
                                                className="oyiso-code-editor-tab-add"
                                                data-code-tab-add=""
                                                aria-label="新建文件"
                                                disabled={!canAddFile}
                                            >
                                                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                                            </Menu.Trigger>
                                        </SettingsTooltip>
                                        <Menu.Portal>
                                            <Menu.Positioner
                                                className="oyiso-code-editor-menu-positioner"
                                                align="start"
                                                side="bottom"
                                                sideOffset={6}
                                                collisionPadding={10}
                                            >
                                                <Menu.Popup
                                                    className="oyiso-code-editor-menu"
                                                    data-theme={theme}
                                                    data-code-tab-add-menu=""
                                                    finalFocus={false}
                                                >
                                                    {VIRTUAL_FILE_TYPES.map(item => (
                                                        <Menu.Item
                                                            key={item.ext}
                                                            className="oyiso-code-editor-menu-item"
                                                            data-code-tab-add-type={item.ext}
                                                            onClick={() => handleAddFile(item.ext, 'tab')}
                                                        >
                                                            <CodeLangIcon lang={item.ext} className="oyiso-code-editor-menu-icon" />
                                                            <span className="oyiso-code-editor-menu-label">{item.label}</span>
                                                            <span className="oyiso-code-editor-menu-ext">.{item.ext}</span>
                                                        </Menu.Item>
                                                    ))}
                                                </Menu.Popup>
                                            </Menu.Positioner>
                                        </Menu.Portal>
                                    </Menu.Root>
                                ) : null}
                            </div>
                        ) : (
                            <div className="oyiso-code-editor-tab is-active is-first">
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
                        )}

                        <div className="oyiso-code-editor-actions">
                            {hasCodeMirror ? (
                                <>
                                    <EditorToolButton label="查找 (Ctrl+F)" disabled={!hasOpenEditor} onClick={handleSearch}>
                                        <Search size={13.5} strokeWidth={1.85} aria-hidden="true" />
                                    </EditorToolButton>
                                    {!isReadOnly ? (
                                        <EditorToolButton label="自动缩进 (Shift+Alt+F)" disabled={!hasOpenEditor || stats.empty || isLocked} onClick={handleFormat}>
                                            <WandSparkles size={13.5} strokeWidth={1.85} aria-hidden="true" />
                                        </EditorToolButton>
                                    ) : null}
                                    <EditorToolButton
                                        label={wrap ? '关闭自动换行' : '开启自动换行'}
                                        active={wrap}
                                        disabled={!hasOpenEditor}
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
                                disabled={!hasOpenEditor || stats.empty}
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
                                    label={isMultiFile && files.length > 1 ? '清空当前文件' : '清空代码'}
                                    danger
                                    disabled={!hasOpenEditor || stats.empty || isLocked}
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

                    <div className="oyiso-code-editor-surface-wrap">
                        <div className="oyiso-code-editor-surface" ref={surfaceRef} />
                        {!hasOpenEditor ? (
                            <div className="oyiso-code-editor-empty-pane" data-code-empty-pane="">
                                <FolderOpen size={22} strokeWidth={1.5} aria-hidden="true" />
                                <span>从目录中选择文件开始编辑</span>
                                {!explorerOpen ? (
                                    <button
                                        type="button"
                                        className="oyiso-code-editor-empty-btn"
                                        data-code-empty-open-explorer=""
                                        onClick={handleToggleExplorer}
                                    >
                                        打开目录
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                </div>
            </div>

            <div className="oyiso-code-editor-status">
                <div className="oyiso-code-editor-status-left">
                    {isLocked ? (
                        <span className="oyiso-code-editor-readonly">
                            <Lock size={11.5} strokeWidth={2} aria-hidden="true" />
                            <span>只读</span>
                        </span>
                    ) : !hasOpenEditor ? (
                        <span className="oyiso-code-editor-stat">未打开文件</span>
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
                    {isMultiFile && files.length > 1 ? (
                        <span className="oyiso-code-editor-stat">{files.length} 个文件</span>
                    ) : null}
                    {hasOpenEditor ? (
                        <>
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
                            <span className="oyiso-code-editor-stat">{activeMeta.lang}</span>
                        </>
                    ) : null}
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
            {isMultiFile && field.files_name ? (
                <input
                    ref={filesHiddenRef}
                    type="hidden"
                    name={field.files_name}
                    value={filesJson}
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
            {isMultiFile ? (
                <AlertDialog.Root
                    open={Boolean(pendingDeleteFile)}
                    onOpenChange={nextOpen => {
                        if (!nextOpen) setPendingDeleteFile(null);
                    }}
                >
                    <AlertDialog.Portal>
                        <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop oyiso-code-editor-confirm-backdrop" />
                        <AlertDialog.Popup className="oyiso-settings-dialog oyiso-code-editor-confirm-dialog">
                            <MobileSheetHandle onClose={() => setPendingDeleteFile(null)} />
                            <div className="oyiso-settings-dialog-head">
                                <AlertDialog.Title>删除文件</AlertDialog.Title>
                                <AlertDialog.Close className="oyiso-dialog-close" aria-label="关闭">
                                    <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                </AlertDialog.Close>
                            </div>
                            <div className="oyiso-settings-dialog-body">
                                <AlertDialog.Description>
                                    确定删除「{pendingDeleteFile?.name}」？该文件中的代码将在保存更改后从前台输出中移除。
                                </AlertDialog.Description>
                            </div>
                            <div className="oyiso-settings-dialog-footer">
                                <AlertDialog.Close className="oyiso-settings-dialog-cancel">取消</AlertDialog.Close>
                                <button
                                    type="button"
                                    className="oyiso-settings-dialog-confirm"
                                    data-code-tab-delete-confirm=""
                                    onClick={() => {
                                        const id = pendingDeleteFile?.id;
                                        setPendingDeleteFile(null);
                                        if (id) removeFileById(id);
                                    }}
                                >
                                    删除
                                </button>
                            </div>
                        </AlertDialog.Popup>
                    </AlertDialog.Portal>
                </AlertDialog.Root>
            ) : null}
            {isMultiFile && contextMenu && typeof document !== 'undefined' ? createPortal(
                <div
                    ref={contextMenuRef}
                    className="oyiso-code-editor-context-menu"
                    role="menu"
                    tabIndex={-1}
                    data-theme={theme}
                    data-code-context-menu=""
                    data-context-kind={contextMenu.kind}
                    style={{
                        left: `${contextMenuPos?.left ?? contextMenu.x}px`,
                        top: `${contextMenuPos?.top ?? contextMenu.y}px`,
                    }}
                    onContextMenu={event => event.preventDefault()}
                >
                    {contextMenu.kind === 'file' && contextFile && contextMenu.source === 'tab' ? (
                        <>
                            <div className="oyiso-code-editor-context-header">
                                <CodeLangIcon lang={resolveFileModeMeta(contextFile.name, meta).dot} className="oyiso-code-editor-menu-icon" />
                                <span className="oyiso-code-editor-context-title">{contextFile.name}</span>
                            </div>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="close-tab"
                                onClick={() => {
                                    closeTabById(contextFile.id);
                                    closeContextMenu();
                                }}
                            >
                                <X size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">关闭页签</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="close-others"
                                disabled={openTabIds.length <= 1}
                                onClick={() => {
                                    closeOtherTabs(contextFile.id);
                                    closeContextMenu();
                                }}
                            >
                                <X size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">关闭其他页签</span>
                            </button>
                            <div className="oyiso-code-editor-context-sep" role="separator" />
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="rename"
                                disabled={isLocked}
                                onClick={() => startRenameFile(contextFile, 'tab')}
                            >
                                <Pencil size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">重命名</span>
                                <span className="oyiso-code-editor-context-kbd">F2</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="copy"
                                disabled={!String(contextFile.content || '').trim()}
                                onClick={() => {
                                    handleCopyFileContent(contextFile);
                                    closeContextMenu();
                                }}
                            >
                                <Copy size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">复制代码</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="reveal"
                                onClick={() => {
                                    closeContextMenu();
                                    revealInExplorer(contextFile.id);
                                }}
                            >
                                <FolderOpen size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">在目录中定位</span>
                            </button>
                        </>
                    ) : contextMenu.kind === 'file' && contextFile ? (
                        <>
                            <div className="oyiso-code-editor-context-header">
                                <CodeLangIcon lang={resolveFileModeMeta(contextFile.name, meta).dot} className="oyiso-code-editor-menu-icon" />
                                <span className="oyiso-code-editor-context-title">{contextFile.name}</span>
                            </div>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="rename"
                                disabled={isLocked}
                                onClick={() => startRenameFile(contextFile, 'explorer')}
                            >
                                <Pencil size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">重命名</span>
                                <span className="oyiso-code-editor-context-kbd">F2</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="duplicate"
                                disabled={!canAddFile}
                                onClick={() => handleDuplicateFile(contextFile)}
                            >
                                <CopyPlus size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">创建副本</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="copy"
                                disabled={!String(contextFile.content || '').trim()}
                                onClick={() => {
                                    handleCopyFileContent(contextFile);
                                    closeContextMenu();
                                }}
                            >
                                <Copy size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">复制代码</span>
                            </button>
                            <div className="oyiso-code-editor-context-sep" role="separator" />
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="move-up"
                                disabled={isLocked || contextFileIndex <= 0}
                                onClick={() => {
                                    moveFileByOffset(contextFile.id, -1);
                                    closeContextMenu();
                                }}
                            >
                                <ArrowUp size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">上移</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item"
                                data-code-context-action="move-down"
                                disabled={isLocked || contextFileIndex < 0 || contextFileIndex >= files.length - 1}
                                onClick={() => {
                                    moveFileByOffset(contextFile.id, 1);
                                    closeContextMenu();
                                }}
                            >
                                <ArrowDown size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">下移</span>
                            </button>
                            <div className="oyiso-code-editor-context-sep" role="separator" />
                            {VIRTUAL_FILE_TYPES.map(item => (
                                <button
                                    key={item.ext}
                                    type="button"
                                    role="menuitem"
                                    className="oyiso-code-editor-context-item"
                                    data-code-context-action={`add-${item.ext}`}
                                    disabled={!canAddFile}
                                    onClick={() => handleAddFile(item.ext, 'explorer')}
                                >
                                    <CodeLangIcon lang={item.ext} className="oyiso-code-editor-menu-icon" />
                                    <span className="oyiso-code-editor-menu-label">新建 {item.label}</span>
                                    <span className="oyiso-code-editor-menu-ext">.{item.ext}</span>
                                </button>
                            ))}
                            <div className="oyiso-code-editor-context-sep" role="separator" />
                            <button
                                type="button"
                                role="menuitem"
                                className="oyiso-code-editor-context-item is-danger"
                                data-code-context-action="delete"
                                disabled={isLocked || files.length <= 1}
                                onClick={() => {
                                    closeContextMenu();
                                    handleRequestDeleteFile(contextFile);
                                }}
                            >
                                <Trash2 size={13} strokeWidth={1.85} className="oyiso-code-editor-context-icon" aria-hidden="true" />
                                <span className="oyiso-code-editor-menu-label">删除文件</span>
                                <span className="oyiso-code-editor-context-kbd">Del</span>
                            </button>
                        </>
                    ) : (
                        <>
                            {VIRTUAL_FILE_TYPES.map(item => (
                                <button
                                    key={item.ext}
                                    type="button"
                                    role="menuitem"
                                    className="oyiso-code-editor-context-item"
                                    data-code-context-action={`add-${item.ext}`}
                                    disabled={!canAddFile}
                                    onClick={() => handleAddFile(item.ext, 'explorer')}
                                >
                                    <CodeLangIcon lang={item.ext} className="oyiso-code-editor-menu-icon" />
                                    <span className="oyiso-code-editor-menu-label">新建 {item.label}</span>
                                    <span className="oyiso-code-editor-menu-ext">.{item.ext}</span>
                                </button>
                            ))}
                        </>
                    )}
                </div>,
                document.body
            ) : null}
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
