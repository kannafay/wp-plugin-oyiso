import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Popover } from '@base-ui/react/popover';
import { Node, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Check, ChevronDown, Copy, GripVertical, LoaderCircle, Moon, Package, Pipette, RefreshCw, RotateCcw, Sun, Trash2, Ungroup } from 'lucide-react';
import { SettingsInput, SettingsSelect, SettingsTooltip } from '../../../admin/ui/form-controls';

export const PRODUCT_CARD_SHORTCODE_STANDALONE_RE = /^\[oyiso_product_cards(?:\s+[^\]]*)?\]$/;
const PRODUCT_CARD_SHORTCODE_P_RE = /<p\b[^>]*>\s*(\[oyiso_product_cards(?:\s+[^\]]*)?\])\s*<\/p>/gi;
const PRODUCT_CARD_SHORTCODE_LINE_RE = /(^|\r?\n)[ \t]*(\[oyiso_product_cards(?:\s+[^\]]*)?\])[ \t]*(?=\r?\n|$)/g;
const PRODUCT_CARD_NODE_DIV_RE = /<div\b[^>]*\bdata-oyiso-product-card-shortcode="([^"]+)"[^>]*>(?:[\s\S]*?)<\/div>/gi;

const FALLBACK_TEMPLATES = [
    { id: 'editorial', label: '横版推荐' },
    { id: 'showcase', label: '橱窗网格' },
    { id: 'minimal', label: '极简线条' },
    { id: 'spotlight', label: '焦点展台' },
    { id: 'compact', label: '紧凑横条' },
    { id: 'glass', label: '质感层卡' },
];

const FALLBACK_ACCENTS = [
    { color: '#3858e9', label: '橘子钴蓝' },
    { color: '#18181b', label: '曜石黑' },
    { color: '#0f766e', label: '深青' },
    { color: '#059669', label: '翠绿' },
    { color: '#d97706', label: '琥珀' },
    { color: '#e11d48', label: '绯红' },
];

const previewCache = new Map();
const inFlightPreviews = new Map();
const hintCache = new Map();
let pendingCollapsedMove = null;

function normalizeHexColor(value, fallback = '#3858e9') {
    if (typeof value !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value.trim())) {
        return fallback;
    }
    const hex = value.trim().toLowerCase();
    return hex.length === 4
        ? '#' + hex.slice(1).split('').map(d => d + d).join('')
        : hex;
}

function hexToHsv(hex) {
    const norm = normalizeHexColor(hex);
    const r = parseInt(norm.slice(1, 3), 16) / 255;
    const g = parseInt(norm.slice(3, 5), 16) / 255;
    const b = parseInt(norm.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = Math.round(h * 60);
        if (h < 0) h += 360;
    }
    return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex(h, s, v) {
    const hue = ((h % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(1, s));
    const val = Math.max(0, Math.min(1, v));
    const c = val * sat;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = val - c;
    let r = 0; let g = 0; let b = 0;
    if (hue < 60) [r, g, b] = [c, x, 0];
    else if (hue < 120) [r, g, b] = [x, c, 0];
    else if (hue < 180) [r, g, b] = [0, c, x];
    else if (hue < 240) [r, g, b] = [0, x, c];
    else if (hue < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return '#' + [r + m, g + m, b + m].map(ch => Math.round(ch * 255).toString(16).padStart(2, '0')).join('');
}

function colorLuminance(hex) {
    const norm = normalizeHexColor(hex);
    const channels = norm.slice(1).match(/../g).map(ch => {
        const val = parseInt(ch, 16) / 255;
        return val <= 0.04045 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4);
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function AccentColorPopover({ currentAccent, defaultAccent, presets, open, onOpenChange, onCommit }) {
    const activeHex = normalizeHexColor(currentAccent || defaultAccent, '#3858e9');
    const [hsv, setHsv] = useState(() => hexToHsv(activeHex));
    const [draftHex, setDraftHex] = useState(() => activeHex);
    const [hexInput, setHexInput] = useState(() => activeHex);
    const boardRef = useRef(null);
    const hueRef = useRef(null);
    const draftHexRef = useRef(draftHex);
    draftHexRef.current = draftHex;
    const draggingRef = useRef(false);

    useEffect(() => {
        if (!open) return;
        const norm = normalizeHexColor(currentAccent || defaultAccent, '#3858e9');
        setHsv(hexToHsv(norm));
        setDraftHex(norm);
        setHexInput(norm);
    }, [open, currentAccent, defaultAccent]);

    const applyHsvDraft = (nextHsv, commitNow = false) => {
        const clamped = {
            h: ((nextHsv.h % 360) + 360) % 360,
            s: Math.max(0, Math.min(1, nextHsv.s)),
            v: Math.max(0, Math.min(1, nextHsv.v)),
        };
        const nextHex = hsvToHex(clamped.h, clamped.s, clamped.v);
        setHsv(clamped);
        setDraftHex(nextHex);
        setHexInput(nextHex);
        draftHexRef.current = nextHex;
        if (commitNow) onCommit(nextHex);
    };

    const updateBoardFromPointer = (event, commitNow = false) => {
        const rect = boardRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const s = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const v = Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height));
        applyHsvDraft({ h: hsv.h, s, v }, commitNow);
    };

    const updateHueFromPointer = (event, commitNow = false) => {
        const rect = hueRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        applyHsvDraft({ h: Math.round(ratio * 360), s: hsv.s, v: hsv.v }, commitNow);
    };

    const handleEyeDropper = async () => {
        if (typeof window.EyeDropper !== 'function') return;
        try {
            const result = await new window.EyeDropper().open();
            if (result?.sRGBHex) {
                const norm = normalizeHexColor(result.sRGBHex, activeHex);
                setHsv(hexToHsv(norm));
                setDraftHex(norm);
                setHexInput(norm);
                onCommit(norm);
            }
        } catch {
            // Cancelled
        }
    };

    const canEyeDrop = typeof window !== 'undefined' && typeof window.EyeDropper === 'function';
    const hueColor = hsvToHex(hsv.h, 1, 1);

    return (
        <Popover.Root modal={false} open={open} onOpenChange={onOpenChange}>
            <SettingsTooltip content={currentAccent ? `强调色：${currentAccent}` : '强调色（跟随全局）'}>
                <Popover.Trigger
                    type="button"
                    className={`oyiso-pe-ppc-accent-btn ${currentAccent ? 'is-custom' : ''}`}
                    aria-label="选择卡片强调色"
                >
                    <span className="oyiso-pe-ppc-accent-dot" style={{ background: activeHex }} aria-hidden="true" />
                </Popover.Trigger>
            </SettingsTooltip>
            <Popover.Portal>
                <Popover.Positioner className="oyiso-settings-popup-positioner" sideOffset={8} align="end" collisionPadding={12} positionMethod="fixed">
                    <Popover.Popup
                        initialFocus={openType => openType === 'keyboard'}
                        finalFocus={closeType => closeType === 'keyboard'}
                        className="oyiso-color-popover"
                        aria-label="自定义卡片强调色"
                        data-oyiso-ppc-control="1"
                        onMouseDown={e => e.stopPropagation()}
                    >
                        <div
                            ref={boardRef}
                            className="oyiso-color-board"
                            style={{ backgroundColor: hueColor }}
                            role="slider"
                            tabIndex={0}
                            aria-label="饱和度与亮度"
                            aria-valuetext={draftHex}
                            onPointerDown={event => {
                                event.preventDefault();
                                draggingRef.current = true;
                                event.currentTarget.setPointerCapture?.(event.pointerId);
                                updateBoardFromPointer(event, false);
                            }}
                            onPointerMove={event => {
                                if (draggingRef.current && event.buttons === 1) {
                                    updateBoardFromPointer(event, false);
                                }
                            }}
                            onPointerUp={event => {
                                if (!draggingRef.current) return;
                                draggingRef.current = false;
                                updateBoardFromPointer(event, true);
                            }}
                            onPointerCancel={() => {
                                if (!draggingRef.current) return;
                                draggingRef.current = false;
                                onCommit(draftHexRef.current);
                            }}
                            onKeyDown={event => {
                                const step = event.shiftKey ? 0.1 : 0.03;
                                if (event.key === 'ArrowRight') { event.preventDefault(); applyHsvDraft({ ...hsv, s: hsv.s + step }, true); }
                                else if (event.key === 'ArrowLeft') { event.preventDefault(); applyHsvDraft({ ...hsv, s: hsv.s - step }, true); }
                                else if (event.key === 'ArrowUp') { event.preventDefault(); applyHsvDraft({ ...hsv, v: hsv.v + step }, true); }
                                else if (event.key === 'ArrowDown') { event.preventDefault(); applyHsvDraft({ ...hsv, v: hsv.v - step }, true); }
                            }}
                        >
                            <span
                                className="oyiso-color-board-thumb"
                                style={{
                                    left: `${hsv.s * 100}%`,
                                    top: `${(1 - hsv.v) * 100}%`,
                                    backgroundColor: draftHex,
                                }}
                                aria-hidden="true"
                            />
                        </div>

                        <div className="oyiso-color-hue-row">
                            {canEyeDrop ? (
                                <SettingsTooltip content="屏幕取色">
                                    <button
                                        type="button"
                                        className="oyiso-color-eyedropper"
                                        aria-label="屏幕取色"
                                        onClick={handleEyeDropper}
                                    >
                                        <Pipette size={14} strokeWidth={1.9} aria-hidden="true" />
                                    </button>
                                </SettingsTooltip>
                            ) : null}
                            <div
                                ref={hueRef}
                                className="oyiso-color-hue-track"
                                role="slider"
                                tabIndex={0}
                                aria-label="色相"
                                aria-valuemin={0}
                                aria-valuemax={360}
                                aria-valuenow={Math.round(hsv.h)}
                                onPointerDown={event => {
                                    event.preventDefault();
                                    draggingRef.current = true;
                                    event.currentTarget.setPointerCapture?.(event.pointerId);
                                    updateHueFromPointer(event, false);
                                }}
                                onPointerMove={event => {
                                    if (draggingRef.current && event.buttons === 1) {
                                        updateHueFromPointer(event, false);
                                    }
                                }}
                                onPointerUp={event => {
                                    if (!draggingRef.current) return;
                                    draggingRef.current = false;
                                    updateHueFromPointer(event, true);
                                }}
                                onPointerCancel={() => {
                                    if (!draggingRef.current) return;
                                    draggingRef.current = false;
                                    onCommit(draftHexRef.current);
                                }}
                                onKeyDown={event => {
                                    const step = event.shiftKey ? 15 : 5;
                                    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { event.preventDefault(); applyHsvDraft({ ...hsv, h: hsv.h + step }, true); }
                                    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { event.preventDefault(); applyHsvDraft({ ...hsv, h: hsv.h - step }, true); }
                                }}
                            >
                                <span
                                    className="oyiso-color-hue-thumb"
                                    style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: hueColor }}
                                    aria-hidden="true"
                                />
                            </div>
                        </div>

                        <div className="oyiso-color-popover-footer">
                            <span className="oyiso-color-popover-preview" style={{ backgroundColor: draftHex }} aria-hidden="true" />
                            <SettingsInput
                                type="text"
                                className="oyiso-color-popover-hex"
                                value={hexInput}
                                maxLength={7}
                                aria-label="色值 HEX 输入"
                                onChange={event => {
                                    const raw = event.target.value;
                                    setHexInput(raw);
                                    if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(raw.trim())) {
                                        const norm = normalizeHexColor(raw, activeHex);
                                        setDraftHex(norm);
                                        setHsv(hexToHsv(norm));
                                        onCommit(norm);
                                    }
                                }}
                                onBlur={() => {
                                    if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hexInput.trim())) {
                                        const norm = normalizeHexColor(hexInput, activeHex);
                                        setHexInput(norm);
                                        setDraftHex(norm);
                                        setHsv(hexToHsv(norm));
                                        onCommit(norm);
                                    } else {
                                        setHexInput(draftHex);
                                    }
                                }}
                                onKeyDown={event => {
                                    if (event.key === 'Enter') {
                                        event.preventDefault();
                                        if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(hexInput.trim())) {
                                            const norm = normalizeHexColor(hexInput, activeHex);
                                            setHexInput(norm);
                                            setDraftHex(norm);
                                            setHsv(hexToHsv(norm));
                                            onCommit(norm);
                                        }
                                    }
                                }}
                            />
                            {currentAccent ? (
                                <SettingsTooltip content="恢复全局默认">
                                    <button
                                        type="button"
                                        className="oyiso-color-reset-btn"
                                        aria-label="强调色恢复全局默认"
                                        onClick={() => {
                                            onCommit('');
                                            onOpenChange(false);
                                        }}
                                    >
                                        <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
                                    </button>
                                </SettingsTooltip>
                            ) : null}
                        </div>

                        <div className="oyiso-color-popover-presets" role="group" aria-label="快捷色板">
                            {presets.map(preset => {
                                const presetNorm = normalizeHexColor(preset.color, '#3858e9');
                                const isSelected = Boolean(currentAccent) && normalizeHexColor(currentAccent, '') === presetNorm;
                                const isLight = colorLuminance(presetNorm) > 0.65;
                                return (
                                    <SettingsTooltip key={presetNorm} content={preset.label || presetNorm}>
                                        <button
                                            type="button"
                                            className="oyiso-color-preset-dot"
                                            style={{
                                                '--oyiso-preset-color': presetNorm,
                                                '--oyiso-preset-check': isLight ? '#111827' : '#ffffff',
                                                '--oyiso-preset-ring': isLight ? '#64748b' : presetNorm,
                                            }}
                                            aria-label={preset.label || presetNorm}
                                            aria-pressed={isSelected}
                                            onClick={() => {
                                                setHsv(hexToHsv(presetNorm));
                                                setDraftHex(presetNorm);
                                                setHexInput(presetNorm);
                                                onCommit(presetNorm);
                                                onOpenChange(false);
                                            }}
                                        >
                                            {isSelected ? <Check size={11} strokeWidth={2.8} aria-hidden="true" /> : null}
                                        </button>
                                    </SettingsTooltip>
                                );
                            })}
                        </div>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

function escapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function unescapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/**
 * Parse a single attribute value from `[oyiso_product_cards ...]`.
 */
export function parseShortcodeAttr(shortcode, key) {
    const raw = String(shortcode || '').trim();
    const match = raw.match(/^\[oyiso_product_cards(?:\s+([^\]]*))?\]$/i);
    if (!match || !match[1]) return '';
    const re = new RegExp(`(?:^|\\s)${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s\\]]+))`, 'i');
    const found = match[1].match(re);
    if (!found) return '';
    return String(found[1] ?? found[2] ?? found[3] ?? '').trim();
}

/**
 * Add, update, or remove a single attribute on `[oyiso_product_cards ...]`.
 * Passing an empty string removes the attribute cleanly (reverts to global default).
 */
export function setShortcodeAttr(shortcode, key, value) {
    const raw = String(shortcode || '[oyiso_product_cards]').trim();
    const match = raw.match(/^\[oyiso_product_cards(?:\s+([^\]]*))?\]$/i);
    let body = match && match[1] ? match[1].trim() : '';
    const cleanVal = String(value || '').replace(/[\[\]"]/g, '').trim();

    const re = new RegExp(`(^|\\s)${key}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s\\]]+)`, 'ig');
    if (re.test(body)) {
        if (cleanVal) {
            let replaced = false;
            body = body.replace(re, (_, lead) => {
                if (replaced) return '';
                replaced = true;
                return `${lead}${key}="${cleanVal}"`;
            });
        } else {
            body = body.replace(re, '');
        }
    } else if (cleanVal) {
        body = body ? `${body} ${key}="${cleanVal}"` : `${key}="${cleanVal}"`;
    }

    body = body.replace(/\s{2,}/g, ' ').trim();
    return body ? `[oyiso_product_cards ${body}]` : '[oyiso_product_cards]';
}

/**
 * Convert standalone `[oyiso_product_cards ...]` shortcodes into TipTap-parseable
 * block placeholders while preserving `<pre>` / `<code>` samples verbatim.
 */
export function encodeProductCardShortcodes(html) {
    if (typeof html !== 'string' || !html.includes('[oyiso_product_cards')) {
        return html || '';
    }
    const protectedBlocks = [];
    let masked = html.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, match => {
        const idx = protectedBlocks.push(match) - 1;
        return `\u0000OYISO_CODE_${idx}\u0000`;
    });

    masked = masked.replace(
        PRODUCT_CARD_SHORTCODE_P_RE,
        (_, code) => `<div data-oyiso-product-card-shortcode="${escapeHtmlAttr(code.trim())}"></div>`
    );
    masked = masked.replace(
        PRODUCT_CARD_SHORTCODE_LINE_RE,
        (_, lead, code) => `${lead}<div data-oyiso-product-card-shortcode="${escapeHtmlAttr(code.trim())}"></div>`
    );

    return masked.replace(/\u0000OYISO_CODE_(\d+)\u0000/g, (_, idx) => protectedBlocks[Number(idx)] || '');
}

/**
 * Restore TipTap placeholder divs back into clean standalone shortcodes for DB & HTML source.
 */
export function decodeProductCardShortcodes(html) {
    if (typeof html !== 'string' || !html.includes('data-oyiso-product-card-shortcode')) {
        return html || '';
    }
    return html.replace(PRODUCT_CARD_NODE_DIV_RE, (_, encoded) => {
        const raw = unescapeHtmlAttr(encoded).trim();
        return raw ? `<p>${raw}</p>` : '';
    });
}

export function stashProductCardPreviewHint(shortcode, items) {
    const code = String(shortcode || '').trim();
    if (!code || !Array.isArray(items) || items.length === 0) return;
    hintCache.set(code, items);
}

function isDeclarativeShortcode(shortcode) {
    return /\b(?:id|product_id|variation|variation_id|ids)\s*=/i.test(String(shortcode || ''));
}

function summarizeShortcode(shortcode) {
    const raw = String(shortcode || '');
    const idsMatch = raw.match(/\bids\s*=\s*"([^"]+)"/i);
    if (idsMatch) {
        const count = idsMatch[1].split(/[\s,]+/).filter(Boolean).length;
        return `声明式多品卡片（${count} 个商品）`;
    }
    const idMatch = raw.match(/\b(?:id|product_id)\s*=\s*"?(\d+)"?/i);
    const varMatch = raw.match(/\b(?:variation|variation_id)\s*=\s*"?(\d+)"?/i);
    const badgeMatch = raw.match(/\bbadge\s*=\s*"([^"]+)"/i);
    if (idMatch || varMatch) {
        const parts = [];
        if (idMatch) parts.push(`商品 #${idMatch[1]}`);
        if (varMatch && Number(varMatch[1]) > 0) parts.push(`变体 #${varMatch[1]}`);
        if (badgeMatch) parts.push(`角标「${badgeMatch[1]}」`);
        return parts.join(' · ');
    }
    const indexMatch = raw.match(/\bindex\s*=\s*"?(\d+)"?/i);
    if (indexMatch && Number(indexMatch[1]) > 0) {
        return `文章第 ${indexMatch[1]} 个关联商品卡片`;
    }
    return '文章全部关联产品卡片';
}

function readLiveMetaPayload() {
    const el = document.getElementById('oyiso-ppc-payload');
    return el && typeof el.value === 'string' ? el.value : '';
}

async function copyText(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch { /* fallback below */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); }
    return ok;
}

function collectTopLevelDropTargets(editor, excludeFrom, excludeTo) {
    const { state, view } = editor;
    const blockRects = [];
    state.doc.forEach((child, offset) => {
        const dom = view.nodeDOM(offset);
        if (!dom || typeof dom.getBoundingClientRect !== 'function') return;
        const rect = dom.getBoundingClientRect();
        if (rect.height <= 0 && rect.width <= 0) return;
        blockRects.push({
            pos: offset,
            endPos: offset + child.nodeSize,
            top: rect.top,
            bottom: rect.bottom,
        });
    });
    if (blockRects.length === 0) return [];

    const targets = [];
    for (let i = 0; i <= blockRects.length; i++) {
        const pos = i < blockRects.length ? blockRects[i].pos : blockRects[i - 1].endPos;
        let y;
        if (i === 0) y = blockRects[0].top - 4;
        else if (i === blockRects.length) y = blockRects[i - 1].bottom + 4;
        else y = (blockRects[i - 1].bottom + blockRects[i].top) / 2;
        targets.push({
            pos,
            y,
            isNoop: pos === excludeFrom || pos === excludeTo,
        });
    }
    return targets;
}

export function buildDeclarativeItemShortcode(item, overrides = {}) {
    const pid = Number(item?.product_id) || 0;
    const vid = Number(item?.variation_id) || 0;
    const badge = String(item?.badge || '').replace(/[\[\]"]/g, '').trim().slice(0, 24);
    const parts = ['oyiso_product_cards'];
    if (pid > 0) parts.push(`id="${pid}"`);
    if (vid > 0) parts.push(`variation="${vid}"`);
    if (badge) parts.push(`badge="${badge}"`);
    if (overrides.template) parts.push(`template="${overrides.template}"`);
    if (overrides.theme) parts.push(`theme="${overrides.theme}"`);
    if (overrides.accent) parts.push(`accent="${overrides.accent}"`);
    return `[${parts.join(' ')}]`;
}

export function moveProductCardBlock(editor, fromPos, targetPos) {
    if (!editor || editor.isDestroyed) return false;
    const { state, view } = editor;
    if (typeof fromPos !== 'number' || typeof targetPos !== 'number') return false;
    const movingNode = state.doc.nodeAt(fromPos);
    if (!movingNode || movingNode.type.name !== 'productCardShortcode') return false;
    const fromEnd = fromPos + movingNode.nodeSize;
    if (targetPos === fromPos || targetPos === fromEnd) return false;
    if (targetPos < 0 || targetPos > state.doc.content.size) return false;

    const tr = state.tr;
    if (targetPos > fromPos) {
        tr.insert(targetPos, movingNode);
        tr.delete(fromPos, fromEnd);
    } else {
        tr.delete(fromPos, fromEnd);
        tr.insert(targetPos, movingNode);
    }
    const finalPos = targetPos > fromPos ? targetPos - movingNode.nodeSize : targetPos;
    try {
        tr.setSelection(NodeSelection.create(tr.doc, finalPos));
    } catch { /* keep selection */ }
    view.dispatch(tr.scrollIntoView());
    return true;
}

function ProductCardShortcodeView({ editor, node, getPos, selected, deleteNode, updateAttributes, extension }) {
    const shortcode = String(node.attrs?.shortcode || '[oyiso_product_cards]').trim();
    const extensionRef = useRef(extension);
    extensionRef.current = extension;
    const previewConfig = extension.options?.getPreviewConfig?.() || {};
    const canLivePreview = Boolean(previewConfig.enabled && previewConfig.ajaxUrl && previewConfig.previewAction && previewConfig.previewNonce);
    const declarative = isDeclarativeShortcode(shortcode);

    const templates = Array.isArray(previewConfig.templates) && previewConfig.templates.length > 0
        ? previewConfig.templates
        : FALLBACK_TEMPLATES;
    const accentPresets = Array.isArray(previewConfig.accentPresets) && previewConfig.accentPresets.length > 0
        ? previewConfig.accentPresets
        : FALLBACK_ACCENTS;
    const defaultTemplate = previewConfig.defaults?.template || 'editorial';
    const defaultTheme = previewConfig.defaults?.theme === 'dark' ? 'dark' : 'light';
    const defaultAccent = previewConfig.defaults?.accent || '#3858e9';
    const defaultTemplateLabel = templates.find(t => t.id === defaultTemplate)?.label || '横版推荐';

    const rawTemplate = parseShortcodeAttr(shortcode, 'template').toLowerCase();
    const currentTemplate = templates.some(t => t.id === rawTemplate) ? rawTemplate : '';
    const rawTheme = parseShortcodeAttr(shortcode, 'theme').toLowerCase();
    const currentTheme = rawTheme === 'light' || rawTheme === 'dark' ? rawTheme : '';
    const rawAccent = parseShortcodeAttr(shortcode, 'accent').toLowerCase();
    const currentAccent = /^#(?:[\da-f]{3}|[\da-f]{6})$/.test(rawAccent) ? normalizeHexColor(rawAccent) : '';

    const templateSelectItems = useMemo(() => [
        { value: 'default', label: `默认（${defaultTemplateLabel}）` },
        ...templates.map(t => ({ value: t.id, label: t.label })),
    ], [defaultTemplateLabel, templates]);

    const [metaVersion, setMetaVersion] = useState(0);
    const [copied, setCopied] = useState(false);
    const [collapsed, setCollapsed] = useState(() => {
        if (pendingCollapsedMove && pendingCollapsedMove.shortcode === shortcode && Date.now() <= pendingCollapsedMove.until) {
            pendingCollapsedMove = null;
            return true;
        }
        return false;
    });
    const collapsedRef = useRef(collapsed);
    collapsedRef.current = collapsed;
    const [accentOpen, setAccentOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    const dragCleanupRef = useRef(null);
    const [state, setState] = useState(() => {
        const liveMeta = declarative ? '' : readLiveMetaPayload();
        const key = `${shortcode}::${liveMeta}`;
        if (previewCache.has(key)) {
            const cached = previewCache.get(key);
            return { loading: false, html: cached.html, count: cached.count, items: cached.items || [], error: '' };
        }
        return { loading: canLivePreview, html: '', count: 0, items: [], error: '' };
    });
    const seqRef = useRef(0);
    const mountedRef = useRef(true);
    const hintItems = hintCache.get(shortcode) || null;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            dragCleanupRef.current?.();
        };
    }, []);

    const loadPreview = useCallback(async (force = false) => {
        const cfg = extensionRef.current?.options?.getPreviewConfig?.() || {};
        if (!cfg.enabled || !cfg.ajaxUrl || !cfg.previewAction || !cfg.previewNonce) {
            if (mountedRef.current) {
                setState(prev => (prev.loading ? { ...prev, loading: false } : prev));
            }
            return;
        }
        const liveMeta = declarative ? '' : readLiveMetaPayload();
        const cacheKey = `${shortcode}::${liveMeta}`;
        if (!force && previewCache.has(cacheKey)) {
            const cached = previewCache.get(cacheKey);
            if (mountedRef.current) {
                setState({ loading: false, html: cached.html, count: cached.count, items: cached.items || [], error: '' });
            }
            return;
        }

        const seq = ++seqRef.current;
        if (mountedRef.current) {
            setState(prev => ({ ...prev, loading: true, error: '' }));
        }

        const requestKey = `${cacheKey}::${cfg.postId || 0}`;
        let pending = !force ? inFlightPreviews.get(requestKey) : null;
        if (!pending) {
            const form = new FormData();
            form.append('action', cfg.previewAction);
            form.append('nonce', cfg.previewNonce);
            form.append('shortcode', shortcode);
            if (cfg.postId) form.append('post_id', String(cfg.postId));
            if (!declarative && liveMeta) form.append('meta_payload', liveMeta);

            pending = fetch(cfg.ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                body: form,
            })
                .then(async res => {
                    const json = await res.json().catch(() => null);
                    if (res.ok && json?.success && json.data) {
                        const payload = {
                            html: String(json.data.html || ''),
                            count: Number(json.data.count || 0),
                            items: Array.isArray(json.data.items) ? json.data.items : [],
                        };
                        previewCache.set(cacheKey, payload);
                        return { ok: true, payload };
                    }
                    return { ok: false, message: json?.data?.message || '预览加载失败' };
                })
                .catch(() => ({ ok: false, message: '预览加载失败' }))
                .finally(() => {
                    if (inFlightPreviews.get(requestKey) === pending) {
                        inFlightPreviews.delete(requestKey);
                    }
                });
            inFlightPreviews.set(requestKey, pending);
        }

        const result = await pending;
        if (!mountedRef.current || seq !== seqRef.current) return;
        if (result.ok) {
            setState({ loading: false, html: result.payload.html, count: result.payload.count, items: result.payload.items || [], error: '' });
        } else {
            setState({ loading: false, html: '', count: 0, items: [], error: result.message });
        }
    }, [declarative, shortcode]);

    useEffect(() => {
        loadPreview(false);
    }, [loadPreview, metaVersion]);

    // Refresh meta-driven shortcodes ([oyiso_product_cards] / index="1") when user edits the Meta Box
    useEffect(() => {
        if (declarative) return undefined;
        let timer = 0;
        const onMetaUpdated = () => {
            if (timer) window.clearTimeout(timer);
            timer = window.setTimeout(() => setMetaVersion(v => v + 1), 160);
        };
        window.addEventListener('oyiso:ppc-meta-updated', onMetaUpdated);
        return () => {
            window.removeEventListener('oyiso:ppc-meta-updated', onMetaUpdated);
            if (timer) window.clearTimeout(timer);
        };
    }, [declarative]);

    const applyStyleOverride = (key, value) => {
        const next = setShortcodeAttr(shortcode, key, value);
        if (next !== shortcode) {
            updateAttributes({ shortcode: next });
        }
    };

    const handleCopy = async e => {
        e.preventDefault();
        e.stopPropagation();
        if (await copyText(shortcode)) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        }
    };

    const handleRefresh = e => {
        e.preventDefault();
        e.stopPropagation();
        loadPreview(true);
    };

    const handleDelete = e => {
        e.preventDefault();
        e.stopPropagation();
        deleteNode();
    };

    const handleToggleCollapse = e => {
        e.preventDefault();
        e.stopPropagation();
        setCollapsed(prev => !prev);
    };

    const summarySource = state.items.length > 0 ? state.items : (Array.isArray(hintItems) ? hintItems : []);
    const collapsedSummary = useMemo(() => {
        if (!Array.isArray(summarySource) || summarySource.length === 0) return '';
        const firstTitle = String(summarySource[0]?.title || '').trim();
        if (!firstTitle) return '';
        return summarySource.length > 1 ? `${firstTitle} 等 ${summarySource.length} 件` : firstTitle;
    }, [summarySource]);

    const handleSplitToIndividual = e => {
        e.preventDefault();
        e.stopPropagation();
        if (!editor || editor.isDestroyed || typeof getPos !== 'function') return;
        const fromPos = getPos();
        if (typeof fromPos !== 'number') return;
        const itemsToSplit = Array.isArray(state.items) ? state.items : [];
        if (itemsToSplit.length < 2) return;
        const nodeType = editor.state.schema.nodes.productCardShortcode;
        if (!nodeType) return;
        const overrides = {
            template: currentTemplate,
            theme: currentTheme,
            accent: currentAccent,
        };
        const nodes = itemsToSplit
            .filter(it => Number(it?.product_id) > 0 || Number(it?.variation_id) > 0)
            .map(it => nodeType.create({ shortcode: buildDeclarativeItemShortcode(it, overrides) }));
        if (nodes.length < 2) return;
        const tr = editor.state.tr.replaceWith(fromPos, fromPos + node.nodeSize, nodes);
        editor.view.dispatch(tr.scrollIntoView());
    };

    const handleDragPointerDown = e => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('button:not([data-oyiso-ppc-drag-handle])')) {
            return;
        }
        if (!editor || editor.isDestroyed || typeof getPos !== 'function') return;
        const fromPos = getPos();
        if (typeof fromPos !== 'number') return;

        e.preventDefault();
        e.stopPropagation();

        const startX = e.clientX;
        const startY = e.clientY;
        const fromEnd = fromPos + node.nodeSize;
        let started = false;
        let ghostEl = null;
        let lineEl = null;
        let bestTarget = null;
        const scrollWrap = editor.view.dom.closest('.oyiso-pe-canvas-wrap');

        const updateVisuals = (clientX, clientY) => {
            if (ghostEl) {
                ghostEl.style.transform = `translate3d(${Math.round(clientX + 14)}px, ${Math.round(clientY - 18)}px, 0)`;
            }

            // Gentle auto-scroll near editor canvas edges
            if (scrollWrap) {
                const wrapRect = scrollWrap.getBoundingClientRect();
                if (clientY < wrapRect.top + 48) {
                    scrollWrap.scrollTop = Math.max(0, scrollWrap.scrollTop - 10);
                } else if (clientY > wrapRect.bottom - 48) {
                    scrollWrap.scrollTop += 10;
                }
            }

            const targets = collectTopLevelDropTargets(editor, fromPos, fromEnd);
            if (targets.length === 0) {
                bestTarget = null;
                if (lineEl) lineEl.style.opacity = '0';
                return;
            }
            let nearest = targets[0];
            let bestDist = Math.abs(targets[0].y - clientY);
            for (let i = 1; i < targets.length; i++) {
                const dist = Math.abs(targets[i].y - clientY);
                if (dist < bestDist) {
                    bestDist = dist;
                    nearest = targets[i];
                }
            }
            bestTarget = nearest;

            if (lineEl) {
                if (nearest.isNoop) {
                    lineEl.style.opacity = '0';
                } else {
                    const pmRect = editor.view.dom.getBoundingClientRect();
                    const style = window.getComputedStyle(editor.view.dom);
                    const padL = parseFloat(style.paddingLeft) || 24;
                    const padR = parseFloat(style.paddingRight) || 24;
                    lineEl.style.left = `${Math.round(pmRect.left + padL)}px`;
                    lineEl.style.width = `${Math.max(80, Math.round(pmRect.width - padL - padR))}px`;
                    lineEl.style.top = `${Math.round(nearest.y)}px`;
                    lineEl.style.opacity = '1';
                }
            }
        };

        const cleanup = () => {
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
            window.removeEventListener('pointercancel', onCancel, true);
            window.removeEventListener('keydown', onKeyDown, true);
            document.body.classList.remove('oyiso-pe-dragging-card');
            ghostEl?.remove();
            lineEl?.remove();
            ghostEl = null;
            lineEl = null;
            dragCleanupRef.current = null;
            if (mountedRef.current) setDragging(false);
        };

        const beginDrag = (clientX, clientY) => {
            started = true;
            if (mountedRef.current) setDragging(true);
            document.body.classList.add('oyiso-pe-dragging-card');

            ghostEl = document.createElement('div');
            ghostEl.className = 'oyiso-pe-ppc-drag-ghost';
            const label = document.createElement('span');
            label.className = 'oyiso-pe-ppc-drag-ghost-title';
            label.textContent = '移动产品卡片';
            const codeEl = document.createElement('code');
            codeEl.className = 'oyiso-pe-ppc-drag-ghost-code';
            codeEl.textContent = collapsedSummary || shortcode;
            ghostEl.appendChild(label);
            ghostEl.appendChild(codeEl);
            document.body.appendChild(ghostEl);

            lineEl = document.createElement('div');
            lineEl.className = 'oyiso-pe-ppc-drop-line';
            lineEl.setAttribute('aria-hidden', 'true');
            document.body.appendChild(lineEl);

            updateVisuals(clientX, clientY);
        };

        const onMove = ev => {
            if (!started) {
                if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
                beginDrag(ev.clientX, ev.clientY);
            }
            ev.preventDefault();
            updateVisuals(ev.clientX, ev.clientY);
        };

        const onUp = () => {
            const wasStarted = started;
            const dropTarget = started && bestTarget && !bestTarget.isNoop ? bestTarget.pos : null;
            cleanup();
            if (dropTarget !== null) {
                if (collapsedRef.current) {
                    pendingCollapsedMove = { shortcode, until: Date.now() + 800 };
                }
                moveProductCardBlock(editor, fromPos, dropTarget);
            } else if (!wasStarted && !editor.isDestroyed) {
                try {
                    const tr = editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, fromPos));
                    editor.view.dispatch(tr);
                } catch { /* ignore */ }
            }
        };

        const onCancel = () => {
            cleanup();
        };

        const onKeyDown = ev => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                cleanup();
            }
        };

        dragCleanupRef.current = cleanup;
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
        window.addEventListener('keydown', onKeyDown, true);
    };

    return (
        <NodeViewWrapper
            className={`oyiso-pe-ppc-node ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''} ${collapsed ? 'is-collapsed' : ''}`}
            data-oyiso-pe-ppc-node=""
            data-shortcode={shortcode}
            data-collapsed={collapsed ? '1' : '0'}
            contentEditable={false}
            draggable={false}
            onDragStart={e => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            <div className="oyiso-pe-ppc-bar">
                <div
                    className="oyiso-pe-ppc-bar-left"
                    data-oyiso-ppc-control="1"
                    onPointerDown={handleDragPointerDown}
                    onMouseDown={e => e.stopPropagation()}
                    onDoubleClick={handleToggleCollapse}
                    onDragStart={e => {
                        e.preventDefault();
                        e.stopPropagation();
                    }}
                >
                    <SettingsTooltip content="按住拖拽调整卡片位置">
                        <button
                            type="button"
                            className="oyiso-pe-ppc-drag"
                            data-oyiso-ppc-drag-handle="1"
                            data-oyiso-ppc-control="1"
                            aria-label="拖拽调整卡片位置"
                            onDragStart={e => e.preventDefault()}
                        >
                            <GripVertical size={13.5} strokeWidth={2} aria-hidden="true" />
                        </button>
                    </SettingsTooltip>
                    <SettingsTooltip content={collapsed ? '展开预览' : '折叠预览'}>
                        <button
                            type="button"
                            className="oyiso-pe-ppc-toggle"
                            data-oyiso-ppc-toggle="1"
                            data-oyiso-ppc-control="1"
                            aria-expanded={collapsed ? 'false' : 'true'}
                            aria-label={collapsed ? '展开产品卡片预览' : '折叠产品卡片预览'}
                            onMouseDown={e => e.stopPropagation()}
                            onClick={handleToggleCollapse}
                        >
                            <ChevronDown size={13.5} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                    </SettingsTooltip>
                    <span className="oyiso-pe-ppc-badge">
                        <Package size={12.5} strokeWidth={2} aria-hidden="true" />
                        <span>产品卡片</span>
                    </span>
                    {collapsed && collapsedSummary ? (
                        <span className="oyiso-pe-ppc-summary" title={`${collapsedSummary} · ${shortcode}`}>{collapsedSummary}</span>
                    ) : (
                        <code className="oyiso-pe-ppc-code" title={shortcode}>{shortcode}</code>
                    )}
                </div>

                <div
                    className="oyiso-pe-ppc-controls"
                    data-oyiso-ppc-control="1"
                    onMouseDown={e => e.stopPropagation()}
                >
                    <SettingsSelect
                        className="oyiso-pe-ppc-tpl-select"
                        items={templateSelectItems}
                        value={currentTemplate || 'default'}
                        aria-label="选择卡片样式"
                        onValueChange={val => applyStyleOverride('template', val === 'default' ? '' : val)}
                    />

                    <div className="oyiso-pe-ppc-theme-seg" role="group" aria-label="选择卡片深浅色">
                        <SettingsTooltip content={`跟随全局（${defaultTheme === 'dark' ? '深色' : '浅色'}）`}>
                            <button
                                type="button"
                                className="oyiso-pe-ppc-theme-btn"
                                data-active={!currentTheme ? 'true' : undefined}
                                aria-label="深浅色跟随全局"
                                aria-pressed={!currentTheme ? 'true' : 'false'}
                                onClick={() => applyStyleOverride('theme', '')}
                            >
                                默认
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="浅色">
                            <button
                                type="button"
                                className="oyiso-pe-ppc-theme-btn is-icon"
                                data-active={currentTheme === 'light' ? 'true' : undefined}
                                aria-label="浅色主题"
                                aria-pressed={currentTheme === 'light' ? 'true' : 'false'}
                                onClick={() => applyStyleOverride('theme', 'light')}
                            >
                                <Sun size={12} strokeWidth={2.1} aria-hidden="true" />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="深色">
                            <button
                                type="button"
                                className="oyiso-pe-ppc-theme-btn is-icon"
                                data-active={currentTheme === 'dark' ? 'true' : undefined}
                                aria-label="深色主题"
                                aria-pressed={currentTheme === 'dark' ? 'true' : 'false'}
                                onClick={() => applyStyleOverride('theme', 'dark')}
                            >
                                <Moon size={12} strokeWidth={2.1} aria-hidden="true" />
                            </button>
                        </SettingsTooltip>
                    </div>

                    <AccentColorPopover
                        currentAccent={currentAccent}
                        defaultAccent={defaultAccent}
                        presets={accentPresets}
                        open={accentOpen}
                        onOpenChange={setAccentOpen}
                        onCommit={val => applyStyleOverride('accent', val)}
                    />

                    <span className="oyiso-pe-ppc-sep" aria-hidden="true" />

                    <div className="oyiso-pe-ppc-actions">
                        {state.items.length >= 2 ? (
                            <SettingsTooltip content="拆分为独立单品卡片（可各自拖拽与设置样式）">
                                <button
                                    type="button"
                                    className="oyiso-pe-ppc-action"
                                    aria-label="拆分为独立卡片"
                                    onClick={handleSplitToIndividual}
                                >
                                    <Ungroup size={12.5} strokeWidth={2} aria-hidden="true" />
                                </button>
                            </SettingsTooltip>
                        ) : null}
                        {canLivePreview ? (
                            <SettingsTooltip content="刷新卡片预览">
                                <button
                                    type="button"
                                    className="oyiso-pe-ppc-action"
                                    aria-label="刷新卡片预览"
                                    onClick={handleRefresh}
                                >
                                    <RefreshCw size={12.5} strokeWidth={2} className={state.loading ? 'oyiso-pe-spin' : ''} aria-hidden="true" />
                                </button>
                            </SettingsTooltip>
                        ) : null}
                        <SettingsTooltip content={copied ? '已复制短代码' : '复制短代码'}>
                            <button
                                type="button"
                                className={`oyiso-pe-ppc-action ${copied ? 'is-active' : ''}`}
                                aria-label="复制短代码"
                                onClick={handleCopy}
                            >
                                {copied ? <Check size={12.5} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={12.5} strokeWidth={2} aria-hidden="true" />}
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="从正文移除此卡片">
                            <button
                                type="button"
                                className="oyiso-pe-ppc-action is-danger"
                                aria-label="移除产品卡片"
                                onClick={handleDelete}
                            >
                                <Trash2 size={12.5} strokeWidth={2} aria-hidden="true" />
                            </button>
                        </SettingsTooltip>
                    </div>
                </div>
            </div>

            <div className="oyiso-pe-ppc-body" aria-hidden={collapsed ? 'true' : undefined}>
                <div className="oyiso-pe-ppc-body-inner">
                    {state.html ? (
                        <div
                            className={`oyiso-pe-ppc-preview ${state.loading ? 'is-updating' : ''}`}
                            dangerouslySetInnerHTML={{ __html: state.html }}
                        />
                    ) : state.loading ? (
                        <div className="oyiso-pe-ppc-placeholder">
                            {hintItems && hintItems.length > 0 ? (
                                <div className="oyiso-pe-ppc-hint-list">
                                    {hintItems.slice(0, 3).map((it, idx) => (
                                        <div key={`${it.product_id || 0}-${it.variation_id || 0}-${idx}`} className="oyiso-pe-ppc-hint-item">
                                            {it.thumb ? <img src={it.thumb} alt="" className="oyiso-pe-ppc-hint-thumb" /> : <Package size={15} aria-hidden="true" />}
                                            <span className="oyiso-pe-ppc-hint-title">{it.title || summarizeShortcode(shortcode)}</span>
                                            {it.variationLabel ? <span className="oyiso-pe-ppc-hint-meta">{it.variationLabel}</span> : null}
                                            {it.priceText ? <span className="oyiso-pe-ppc-hint-price">{it.priceText}</span> : null}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <span className="oyiso-pe-ppc-status">
                                    <LoaderCircle size={14} className="oyiso-pe-spin" aria-hidden="true" />
                                    <span>正在加载产品卡片实时预览…</span>
                                </span>
                            )}
                        </div>
                    ) : (
                        <div className="oyiso-pe-ppc-placeholder">
                            <Package size={15} strokeWidth={1.8} aria-hidden="true" />
                            <span>
                                {state.error
                                    ? state.error
                                    : canLivePreview
                                        ? (declarative ? `未找到匹配商品（${summarizeShortcode(shortcode)}）` : '尚未在「文章产品卡片」面板添加商品，添加后此处将自动显示实时预览。')
                                        : `${summarizeShortcode(shortcode)}（前台动态渲染实时价格与模板）`}
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </NodeViewWrapper>
    );
}

export const OyisoProductCardShortcode = Node.create({
    name: 'productCardShortcode',
    group: 'block',
    atom: true,
    draggable: false,
    selectable: true,

    addOptions() {
        return {
            getPreviewConfig: () => ({}),
        };
    },

    addAttributes() {
        return {
            shortcode: {
                default: '[oyiso_product_cards]',
                parseHTML: el => {
                    const attr = el.getAttribute('data-oyiso-product-card-shortcode');
                    if (attr) return attr.trim();
                    const text = (el.textContent || '').trim();
                    return PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(text) ? text : '[oyiso_product_cards]';
                },
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'div[data-oyiso-product-card-shortcode]',
                priority: 70,
            },
            {
                tag: 'p',
                priority: 60,
                getAttrs: el => {
                    if (el.children && el.children.length > 0) return false;
                    const text = (el.textContent || '').trim();
                    if (!PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(text)) return false;
                    return { shortcode: text };
                },
            },
        ];
    },

    renderHTML({ node }) {
        return [
            'div',
            { 'data-oyiso-product-card-shortcode': String(node.attrs?.shortcode || '[oyiso_product_cards]').trim() },
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ProductCardShortcodeView, {
            stopEvent: ({ event }) => {
                const target = event?.target;
                if (target && typeof target.closest === 'function') {
                    if (target.closest('[data-oyiso-ppc-control="1"]')) {
                        return true;
                    }
                }
                return false;
            },
        });
    },

    addCommands() {
        return {
            insertProductCardShortcodes: shortcodes => ({ state, dispatch }) => {
                const list = (Array.isArray(shortcodes) ? shortcodes : [])
                    .map(code => String(code || '').trim())
                    .filter(code => PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(code));
                if (list.length === 0) return false;
                const nodeType = state.schema.nodes[this.name];
                const paraType = state.schema.nodes.paragraph;
                if (!nodeType) return false;
                const nodes = list.map(code => nodeType.create({ shortcode: code }));
                if (!dispatch) return true;

                const { $from } = state.selection;
                const tr = state.tr;
                let insertPos;
                if (
                    $from.depth === 1
                    && $from.parent.type.name === 'paragraph'
                    && $from.parent.content.size === 0
                ) {
                    const from = $from.before(1);
                    const to = $from.after(1);
                    tr.replaceWith(from, to, nodes);
                    insertPos = from + nodes.reduce((sum, n) => sum + n.nodeSize, 0);
                } else if ($from.depth >= 1) {
                    const afterBlock = $from.after(1);
                    tr.insert(afterBlock, nodes);
                    insertPos = afterBlock + nodes.reduce((sum, n) => sum + n.nodeSize, 0);
                } else {
                    const endPos = tr.doc.content.size;
                    tr.insert(endPos, nodes);
                    insertPos = endPos + nodes.reduce((sum, n) => sum + n.nodeSize, 0);
                }

                if (paraType && insertPos >= tr.doc.content.size) {
                    tr.insert(insertPos, paraType.create());
                }
                try {
                    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(insertPos, tr.doc.content.size)), 1));
                } catch { /* keep selection */ }

                dispatch(tr.scrollIntoView());
                return true;
            },
            insertProductCardShortcode: shortcode => ({ commands }) => commands.insertProductCardShortcodes([shortcode]),
        };
    },

    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                key: new PluginKey('oyisoProductCardShortcodePaste'),
                props: {
                    handleDOMEvents: {
                        dragstart(_view, event) {
                            const target = event?.target;
                            if (
                                target
                                && typeof target.closest === 'function'
                                && target.closest('[data-oyiso-pe-ppc-node], .node-productCardShortcode')
                            ) {
                                event.preventDefault();
                                return true;
                            }
                            return false;
                        },
                    },
                    handlePaste(_view, event) {
                        if (editor.isActive('codeBlock')) return false;
                        const dt = event.clipboardData;
                        if (!dt || (dt.files && dt.files.length > 0)) return false;
                        const plain = (dt.getData('text/plain') || '').trim();
                        if (!PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(plain)) return false;
                        event.preventDefault();
                        editor.chain().focus().insertProductCardShortcode(plain).run();
                        return true;
                    },
                },
            }),
        ];
    },
});
