import { createElement, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import { Popover } from '@base-ui/react/popover';
import { Check, Clock, Eye, HelpCircle, LoaderCircle, Moon, Pipette, RotateCcw, Sun, X } from 'lucide-react';
import { SettingsButton, SettingsInput, SettingsSegmentedControl, SettingsTooltip } from './form-controls';

const DEFAULT_ACCENT = '#a36616';
const DEFAULT_TEMPLATES = [
    { id: 'default', label: '标准卡片' },
    { id: 'minimal', label: '极简纯白' },
    { id: 'soft', label: '居中提示' },
    { id: 'sheet', label: '底栏分隔' },
    { id: 'editorial', label: '衬线画报' },
    { id: 'banner', label: '顶部色头' },
    { id: 'outline', label: '硬边线稿' },
    { id: 'compact', label: '紧凑轻窗' },
];
const DEFAULT_PRESETS = [
    { color: '#a36616', label: '默认琥珀' },
    { color: '#18181b', label: '曜石黑' },
    { color: '#3858e9', label: '钴蓝' },
    { color: '#0f766e', label: '深青' },
    { color: '#e11d48', label: '绯红' },
    { color: '#4f46e5', label: '靛蓝' },
];

export function normalizeMaintenanceColor(value, fallback = DEFAULT_ACCENT) {
    if (typeof value !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value.trim())) {
        return fallback;
    }
    const hex = value.trim().toLowerCase();
    return hex.length === 4
        ? '#' + hex.slice(1).split('').map(digit => digit + digit).join('')
        : hex;
}

function hexToHsv(hex) {
    const norm = normalizeMaintenanceColor(hex);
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
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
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
    const channels = hex.slice(1).match(/../g).map(channel => {
        const value = parseInt(channel, 16) / 255;
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastingText(hex) {
    const luminance = colorLuminance(hex);
    return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}

export function computeSurfaceColorVars(value, fallback = DEFAULT_ACCENT, prefix = '--oyiso-maintenance') {
    const accent = normalizeMaintenanceColor(value, fallback);
    const lum = colorLuminance(accent);
    const hover = lum < 0.04
        ? '#' + accent.slice(1).match(/../g).map(channel => (
            Math.min(255, parseInt(channel, 16) + 22).toString(16).padStart(2, '0')
        )).join('')
        : '#' + accent.slice(1).match(/../g).map(channel => (
            Math.round(parseInt(channel, 16) * 0.9).toString(16).padStart(2, '0')
        )).join('');
    const darkSurfaceAccent = lum < 0.06 ? '#f4f4f5' : accent;
    const darkSurfaceHover = lum < 0.06 ? '#ffffff' : hover;
    return {
        [`${prefix}-accent`]: accent,
        [`${prefix}-on-accent`]: contrastingText(accent),
        [`${prefix}-accent-hover`]: hover,
        [`${prefix}-on-accent-hover`]: contrastingText(hover),
        [`${prefix}-dark-accent`]: darkSurfaceAccent,
        [`${prefix}-on-dark-accent`]: contrastingText(darkSurfaceAccent),
        [`${prefix}-dark-accent-hover`]: darkSurfaceHover,
        [`${prefix}-on-dark-accent-hover`]: contrastingText(darkSurfaceHover),
    };
}

function computeColorVars(value, fallback = DEFAULT_ACCENT) {
    return computeSurfaceColorVars(value, fallback, '--oyiso-maintenance');
}

function notifyFormChange(element) {
    element?.dispatchEvent(new Event('change', { bubbles: true }));
}

export function previewEventName(channel, kind) {
    return channel && channel !== 'maintenance'
        ? `oyiso-${channel}-${kind}-preview`
        : `oyiso-maintenance-${kind}-preview`;
}

function broadcastAccent(color, channel = 'maintenance') {
    document.dispatchEvent(new CustomEvent(previewEventName(channel, 'accent'), { detail: color }));
}

function broadcastTheme(theme, channel = 'maintenance') {
    document.dispatchEvent(new CustomEvent(previewEventName(channel, 'theme'), { detail: theme }));
}

export function CheckoutMaintenanceTemplateWidget({ field, revertEpoch = 0 }) {
    const channel = field.widget_data?.channel || 'maintenance';
    const fallback = field.widget_data?.default || field.default || 'default';
    const initialTheme = field.widget_data?.theme === 'dark' || field.value === 'dark' ? 'dark' : 'light';
    const themeName = typeof field.name === 'string'
        ? field.name.replace(/\[template\]$/, '[theme]')
        : 'oyiso[oyiso_wc_checkout_maintenance_options][theme]';
    const templates = useMemo(
        () => (Array.isArray(field.widget_data?.templates) && field.widget_data.templates.length
            ? field.widget_data.templates
            : DEFAULT_TEMPLATES),
        [field.widget_data]
    );
    const resolveTemplate = useCallback(
        value => {
            if (value === 'dark' && !templates.some(item => item.id === 'dark')) return fallback;
            return templates.some(item => item.id === value) ? value : fallback;
        },
        [fallback, templates]
    );
    const resolvedTemplate = resolveTemplate(field.value || fallback);
    const resolvedAccent = normalizeMaintenanceColor(field.widget_data?.accent || DEFAULT_ACCENT);
    const [selected, setSelected] = useState(() => resolvedTemplate);
    const [theme, setTheme] = useState(() => initialTheme);
    const [previewAccent, setPreviewAccent] = useState(() => resolvedAccent);
    const inputRef = useRef(null);
    const themeInputRef = useRef(null);
    const savedThemeRef = useRef(initialTheme);
    const lastRevertRef = useRef(revertEpoch);
    const lastFieldValueRef = useRef(resolvedTemplate);
    const lastFieldThemeRef = useRef(initialTheme);
    const lastFieldAccentRef = useRef(resolvedAccent);
    const themeRef = useRef(theme);
    themeRef.current = theme;

    if (lastFieldThemeRef.current !== initialTheme) {
        lastFieldThemeRef.current = initialTheme;
        savedThemeRef.current = initialTheme;
        if (theme !== initialTheme) setTheme(initialTheme);
    }
    if (lastFieldValueRef.current !== resolvedTemplate) {
        lastFieldValueRef.current = resolvedTemplate;
        if (selected !== resolvedTemplate) setSelected(resolvedTemplate);
    }
    if (lastFieldAccentRef.current !== resolvedAccent) {
        lastFieldAccentRef.current = resolvedAccent;
        if (previewAccent !== resolvedAccent) setPreviewAccent(resolvedAccent);
    }
    if (lastRevertRef.current !== revertEpoch) {
        lastRevertRef.current = revertEpoch;
        if (selected !== resolvedTemplate) setSelected(resolvedTemplate);
        if (theme !== savedThemeRef.current) setTheme(savedThemeRef.current);
    }

    useEffect(() => {
        broadcastTheme(theme, channel);
    }, [theme, revertEpoch, channel]);

    useEffect(() => {
        const accentEvent = previewEventName(channel, 'accent');
        const onAccent = event => {
            if (typeof event.detail === 'string') {
                setPreviewAccent(normalizeMaintenanceColor(event.detail, resolvedAccent));
            }
        };
        const onSaved = event => {
            if (event?.detail?.operation && event.detail.operation !== 'save') return;
            savedThemeRef.current = themeRef.current;
        };
        document.addEventListener(accentEvent, onAccent);
        document.addEventListener('oyiso-settings-saved', onSaved);
        return () => {
            document.removeEventListener(accentEvent, onAccent);
            document.removeEventListener('oyiso-settings-saved', onSaved);
        };
    }, [channel, resolvedAccent]);

    function selectTemplate(id) {
        if (id === selected) return;
        setSelected(id);
        queueMicrotask(() => notifyFormChange(inputRef.current));
    }

    function selectTheme(nextTheme) {
        const resolved = nextTheme === 'dark' ? 'dark' : 'light';
        if (resolved === theme) return;
        setTheme(resolved);
        broadcastTheme(resolved, channel);
        queueMicrotask(() => notifyFormChange(themeInputRef.current));
    }

    const previewVars = useMemo(() => computeColorVars(previewAccent), [previewAccent]);

    return (
        <div className="oyiso-maintenance-template-widget" data-theme={theme} style={previewVars}>
            <input ref={inputRef} type="hidden" id={field.key} name={field.name} value={selected} />
            <input ref={themeInputRef} type="hidden" name={themeName} value={theme} data-oyiso-maintenance-theme="" />
            <SettingsSegmentedControl
                className="oyiso-maintenance-theme-bar"
                ariaLabel="弹窗外观模式"
                value={theme}
                onValueChange={selectTheme}
                items={[
                    {
                        value: 'light',
                        label: '浅色',
                        icon: <Sun size={13} strokeWidth={1.9} aria-hidden="true" />,
                        itemProps: { 'data-theme-option': 'light' },
                    },
                    {
                        value: 'dark',
                        label: '深色',
                        icon: <Moon size={13} strokeWidth={1.9} aria-hidden="true" />,
                        itemProps: { 'data-theme-option': 'dark' },
                    },
                ]}
            />
            <div className="oyiso-maintenance-template-grid" role="radiogroup" aria-labelledby={field.key + '-label'}>
                {templates.map(item => {
                    const active = selected === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active ? 'true' : 'false'}
                            className="oyiso-maintenance-template-card"
                            data-template-option={item.id}
                            data-selected={active ? 'true' : undefined}
                            onClick={() => selectTemplate(item.id)}
                        >
                            <span
                                className="oyiso-maintenance-template-stage"
                                data-preview={item.id}
                                data-theme={theme}
                                aria-hidden="true"
                            >
                                <span className="oyiso-tpl-mini">
                                    <span className="oyiso-tpl-mini-head">
                                        <span className="oyiso-tpl-mini-type">Aa</span>
                                    </span>
                                    <span className="oyiso-tpl-mini-foot">
                                        <span className="oyiso-tpl-mini-cta" />
                                    </span>
                                </span>
                            </span>
                            <span className="oyiso-maintenance-template-name">{item.label}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export function CheckoutMaintenanceAccentWidget({ field, revertEpoch = 0, broadcast = true }) {
    const channel = field.widget_data?.channel || 'maintenance';
    const followable = Boolean(field.widget_data?.followable);
    const modeField = typeof field.widget_data?.modeField === 'string' && field.widget_data.modeField
        ? field.widget_data.modeField
        : 'accent_mode';
    const modeName = followable && typeof field.name === 'string'
        ? field.name.replace(/\[[^\]]+\]$/, `[${modeField}]`)
        : '';
    const fallback = normalizeMaintenanceColor(field.widget_data?.default || field.default || DEFAULT_ACCENT, DEFAULT_ACCENT);
    const brandColor = normalizeMaintenanceColor(field.widget_data?.brandColor || fallback, fallback);
    const initialMode = followable ? (field.widget_data?.mode === 'custom' ? 'custom' : 'follow') : 'custom';
    const presets = useMemo(
        () => (Array.isArray(field.widget_data?.presets) && field.widget_data.presets.length
            ? field.widget_data.presets
            : DEFAULT_PRESETS),
        [field.widget_data]
    );
    const resolvedAccent = normalizeMaintenanceColor(field.value || fallback, fallback);
    const [mode, setMode] = useState(() => initialMode);
    const [accent, setAccent] = useState(() => resolvedAccent);
    const [hexText, setHexText] = useState(() => resolvedAccent);
    const [hsv, setHsv] = useState(() => hexToHsv(resolvedAccent));
    const [pickerOpen, setPickerOpen] = useState(false);
    const colorInputRef = useRef(null);
    const modeInputRef = useRef(null);
    const boardRef = useRef(null);
    const hueRef = useRef(null);
    const savedModeRef = useRef(initialMode);
    const lastFieldModeRef = useRef(initialMode);
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const lastRevertRef = useRef(revertEpoch);
    const lastFieldAccentRef = useRef(resolvedAccent);

    if (followable && lastFieldModeRef.current !== initialMode) {
        lastFieldModeRef.current = initialMode;
        savedModeRef.current = initialMode;
        if (mode !== initialMode) setMode(initialMode);
    }
    if (lastFieldAccentRef.current !== resolvedAccent) {
        lastFieldAccentRef.current = resolvedAccent;
        if (accent !== resolvedAccent) setAccent(resolvedAccent);
        if (hexText !== resolvedAccent) setHexText(resolvedAccent);
        setHsv(hexToHsv(resolvedAccent));
    }
    if (lastRevertRef.current !== revertEpoch) {
        lastRevertRef.current = revertEpoch;
        if (accent !== resolvedAccent) setAccent(resolvedAccent);
        if (hexText !== resolvedAccent) setHexText(resolvedAccent);
        setHsv(hexToHsv(resolvedAccent));
        if (followable && mode !== savedModeRef.current) setMode(savedModeRef.current);
    }

    const effectiveAccent = followable && mode === 'follow' ? brandColor : accent;

    useEffect(() => {
        if (broadcast) broadcastAccent(effectiveAccent, channel);
    }, [effectiveAccent, revertEpoch, broadcast, channel]);

    useEffect(() => {
        if (!followable) return undefined;
        const onSaved = event => {
            if (event?.detail?.operation && event.detail.operation !== 'save') return;
            savedModeRef.current = modeRef.current;
        };
        document.addEventListener('oyiso-settings-saved', onSaved);
        return () => document.removeEventListener('oyiso-settings-saved', onSaved);
    }, [followable]);

    const selectMode = useCallback(nextMode => {
        const resolved = nextMode === 'custom' ? 'custom' : 'follow';
        if (resolved === modeRef.current) return;
        modeRef.current = resolved;
        setMode(resolved);
        if (resolved !== 'custom') setPickerOpen(false);
        const nextEffective = resolved === 'follow' ? brandColor : accent;
        if (modeInputRef.current) modeInputRef.current.value = resolved;
        if (colorInputRef.current) colorInputRef.current.dataset.oyisoEffectiveAccent = nextEffective;
        if (broadcast) broadcastAccent(nextEffective, channel);
        (modeInputRef.current || colorInputRef.current)?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
        queueMicrotask(() => notifyFormChange(modeInputRef.current || colorInputRef.current));
    }, [accent, brandColor, broadcast, channel]);

    const commitColor = useCallback((rawValue, notify = true) => {
        const next = normalizeMaintenanceColor(rawValue, fallback);
        setAccent(next);
        setHexText(next);
        setHsv(hexToHsv(next));
        if (colorInputRef.current) {
            colorInputRef.current.value = next;
            if (!followable || modeRef.current === 'custom') {
                colorInputRef.current.dataset.oyisoEffectiveAccent = next;
            }
        }
        if (broadcast && (!followable || modeRef.current === 'custom')) broadcastAccent(next, channel);
        if (notify) {
            queueMicrotask(() => notifyFormChange(colorInputRef.current));
        }
    }, [fallback, broadcast, channel, followable]);

    const commitHsv = useCallback((nextHsv, notify = true) => {
        const clamped = {
            h: ((nextHsv.h % 360) + 360) % 360,
            s: Math.max(0, Math.min(1, nextHsv.s)),
            v: Math.max(0, Math.min(1, nextHsv.v)),
        };
        const next = hsvToHex(clamped.h, clamped.s, clamped.v);
        setHsv(clamped);
        setAccent(next);
        setHexText(next);
        if (colorInputRef.current) {
            colorInputRef.current.value = next;
            if (!followable || modeRef.current === 'custom') {
                colorInputRef.current.dataset.oyisoEffectiveAccent = next;
            }
        }
        if (broadcast && (!followable || modeRef.current === 'custom')) broadcastAccent(next, channel);
        if (notify) {
            queueMicrotask(() => notifyFormChange(colorInputRef.current));
        }
    }, [broadcast, channel, followable]);

    function handleNativeChange(event) {
        const next = normalizeMaintenanceColor(event.target.value, fallback);
        setAccent(next);
        setHexText(next);
        setHsv(hexToHsv(next));
        if (colorInputRef.current && (!followable || modeRef.current === 'custom')) {
            colorInputRef.current.dataset.oyisoEffectiveAccent = next;
        }
        if (broadcast && (!followable || modeRef.current === 'custom')) broadcastAccent(next, channel);
    }

    function handleHexInput(event) {
        const raw = event.target.value;
        setHexText(raw);
        if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(raw.trim())) {
            const next = normalizeMaintenanceColor(raw, fallback);
            setAccent(next);
            setHsv(hexToHsv(next));
            if (colorInputRef.current) {
                colorInputRef.current.value = next;
                if (!followable || modeRef.current === 'custom') {
                    colorInputRef.current.dataset.oyisoEffectiveAccent = next;
                }
            }
            if (broadcast && (!followable || modeRef.current === 'custom')) broadcastAccent(next, channel);
            queueMicrotask(() => notifyFormChange(colorInputRef.current));
        }
    }

    function handleHexBlur() {
        commitColor(hexText, true);
    }

    function updateBoardFromPointer(event) {
        const rect = boardRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const s = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const v = Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height));
        commitHsv({ h: hsv.h, s, v }, true);
    }

    function updateHueFromPointer(event) {
        const rect = hueRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        commitHsv({ h: Math.round(ratio * 360), s: hsv.s, v: hsv.v }, true);
    }

    async function handleEyeDropper() {
        if (typeof window.EyeDropper !== 'function') return;
        try {
            const result = await new window.EyeDropper().open();
            if (result?.sRGBHex) commitColor(result.sRGBHex, true);
        } catch {
            // User cancelled eyedropper.
        }
    }

    const canEyeDrop = typeof window !== 'undefined' && typeof window.EyeDropper === 'function';
    const hueColor = hsvToHex(hsv.h, 1, 1);

    const paletteRow = (
        <div className="oyiso-maintenance-accent-row">
            <div className="oyiso-maintenance-color-presets" role="group" aria-label="预设颜色">
                {presets.map(preset => {
                    const selected = accent === preset.color;
                    const isLight = colorLuminance(preset.color) > 0.65;
                    return (
                        <SettingsTooltip key={preset.color} content={preset.label}>
                            <button
                                type="button"
                                className="oyiso-maintenance-color-preset"
                                data-oyiso-maintenance-color={preset.color}
                                style={{
                                    '--oyiso-preset-color': preset.color,
                                    '--oyiso-preset-check': isLight ? '#111827' : '#ffffff',
                                    '--oyiso-preset-ring': isLight ? '#64748b' : preset.color,
                                }}
                                aria-label={preset.label}
                                aria-pressed={selected}
                                onClick={() => commitColor(preset.color, true)}
                            >
                                {selected ? <Check size={11} strokeWidth={2.8} aria-hidden="true" /> : null}
                            </button>
                        </SettingsTooltip>
                    );
                })}
            </div>
            <span className="oyiso-accent-divider" aria-hidden="true" />
            <div className="oyiso-accent-controls">
                <div className="oyiso-accent-pill">
                    <Popover.Root open={pickerOpen} onOpenChange={setPickerOpen}>
                        <SettingsTooltip content="自定义颜色">
                            <Popover.Trigger
                                type="button"
                                className="oyiso-color-swatch-trigger"
                                aria-label="选择强调色"
                            >
                                <span className="oyiso-color-swatch-chip" style={{ backgroundColor: accent }} aria-hidden="true" />
                            </Popover.Trigger>
                        </SettingsTooltip>
                        <Popover.Portal>
                            <Popover.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={8} collisionPadding={10}>
                                <Popover.Popup className="oyiso-color-popover" aria-label="自定义强调色">
                                    <div
                                        ref={boardRef}
                                        className="oyiso-color-board"
                                        style={{ backgroundColor: hueColor }}
                                        role="slider"
                                        tabIndex={0}
                                        aria-label="饱和度与亮度"
                                        aria-valuetext={accent}
                                        onPointerDown={event => {
                                            event.preventDefault();
                                            event.currentTarget.setPointerCapture?.(event.pointerId);
                                            updateBoardFromPointer(event);
                                        }}
                                        onPointerMove={event => {
                                            if (event.buttons === 1) updateBoardFromPointer(event);
                                        }}
                                        onKeyDown={event => {
                                            const step = event.shiftKey ? 0.1 : 0.03;
                                            if (event.key === 'ArrowRight') { event.preventDefault(); commitHsv({ ...hsv, s: hsv.s + step }); }
                                            else if (event.key === 'ArrowLeft') { event.preventDefault(); commitHsv({ ...hsv, s: hsv.s - step }); }
                                            else if (event.key === 'ArrowUp') { event.preventDefault(); commitHsv({ ...hsv, v: hsv.v + step }); }
                                            else if (event.key === 'ArrowDown') { event.preventDefault(); commitHsv({ ...hsv, v: hsv.v - step }); }
                                        }}
                                    >
                                        <span
                                            className="oyiso-color-board-thumb"
                                            style={{
                                                left: `${hsv.s * 100}%`,
                                                top: `${(1 - hsv.v) * 100}%`,
                                                backgroundColor: accent,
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
                                                event.currentTarget.setPointerCapture?.(event.pointerId);
                                                updateHueFromPointer(event);
                                            }}
                                            onPointerMove={event => {
                                                if (event.buttons === 1) updateHueFromPointer(event);
                                            }}
                                            onKeyDown={event => {
                                                const step = event.shiftKey ? 15 : 5;
                                                if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { event.preventDefault(); commitHsv({ ...hsv, h: hsv.h + step }); }
                                                else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { event.preventDefault(); commitHsv({ ...hsv, h: hsv.h - step }); }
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
                                        <span className="oyiso-color-popover-preview" style={{ backgroundColor: accent }} aria-hidden="true" />
                                        <SettingsInput
                                            type="text"
                                            className="oyiso-color-popover-hex"
                                            value={hexText}
                                            maxLength={7}
                                            aria-label="弹窗色值输入"
                                            onChange={handleHexInput}
                                            onBlur={handleHexBlur}
                                            onKeyDown={event => {
                                                if (event.key === 'Enter') {
                                                    event.preventDefault();
                                                    commitColor(hexText, true);
                                                }
                                            }}
                                        />
                                    </div>
                                    <div className="oyiso-color-popover-presets" role="group" aria-label="快捷色板">
                                        {presets.map(preset => {
                                            const selected = accent === preset.color;
                                            const isLight = colorLuminance(preset.color) > 0.65;
                                            return (
                                                <SettingsTooltip key={preset.color} content={preset.label}>
                                                    <button
                                                        type="button"
                                                        className="oyiso-maintenance-color-preset"
                                                        style={{
                                                            '--oyiso-preset-color': preset.color,
                                                            '--oyiso-preset-check': isLight ? '#111827' : '#ffffff',
                                                            '--oyiso-preset-ring': isLight ? '#64748b' : preset.color,
                                                        }}
                                                        aria-label={preset.label}
                                                        aria-pressed={selected}
                                                        onClick={() => commitColor(preset.color, true)}
                                                    >
                                                        {selected ? <Check size={10} strokeWidth={2.8} aria-hidden="true" /> : null}
                                                    </button>
                                                </SettingsTooltip>
                                            );
                                        })}
                                    </div>
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>
                    <SettingsInput
                        type="text"
                        className="oyiso-accent-pill-hex"
                        value={hexText}
                        maxLength={7}
                        pattern="#[a-fA-F0-9]{3}([a-fA-F0-9]{3})?"
                        aria-label="强调色色值"
                        data-oyiso-maintenance-accent-hex=""
                        onChange={handleHexInput}
                        onBlur={handleHexBlur}
                        onKeyDown={event => {
                            if (event.key === 'Enter') {
                                event.preventDefault();
                                commitColor(hexText, true);
                            }
                        }}
                    />
                </div>
                <SettingsTooltip content={accent === fallback ? '已是默认颜色' : '恢复默认颜色'} allowWhenDisabled>
                    <SettingsButton
                        variant="secondary"
                        iconOnly
                        className="oyiso-accent-reset-btn"
                        aria-label="恢复默认颜色"
                        data-oyiso-color-reset=""
                        disabled={accent === fallback}
                        onClick={() => commitColor(fallback, true)}
                    >
                        <RotateCcw size={14} strokeWidth={1.9} aria-hidden="true" />
                    </SettingsButton>
                </SettingsTooltip>
            </div>
        </div>
    );

    return (
        <div className="oyiso-maintenance-accent-widget" data-accent-mode={followable ? mode : 'custom'}>
            {followable && modeName ? (
                <input
                    ref={modeInputRef}
                    type="hidden"
                    name={modeName}
                    value={mode}
                    data-oyiso-accent-mode=""
                />
            ) : null}
            <input
                ref={colorInputRef}
                id={field.key}
                type="color"
                className="screen-reader-text"
                tabIndex={-1}
                aria-hidden="true"
                name={field.name}
                value={accent}
                data-oyiso-maintenance-accent=""
                data-oyiso-effective-accent={effectiveAccent}
                onChange={handleNativeChange}
            />
            {followable ? (
                <div className="oyiso-accent-mode-bar">
                    <SettingsSegmentedControl
                        className="oyiso-accent-mode-control"
                        ariaLabel="强调色模式"
                        value={mode}
                        onValueChange={selectMode}
                        items={[
                            { value: 'follow', label: '跟随全局' },
                            { value: 'custom', label: '自定义' },
                        ]}
                    />
                    <span
                        className="oyiso-accent-follow-chip"
                        data-visible={mode === 'follow' ? 'true' : 'false'}
                        data-oyiso-follow-color={brandColor}
                        aria-hidden={mode !== 'follow' ? 'true' : undefined}
                    >
                        <span className="oyiso-accent-follow-dot" style={{ backgroundColor: brandColor }} aria-hidden="true" />
                        <span>{brandColor}</span>
                    </span>
                </div>
            ) : null}
            {followable ? (
                <div className="oyiso-accent-custom-drawer" data-open={mode === 'custom' ? 'true' : 'false'}>
                    <div className="oyiso-accent-custom-drawer-inner" aria-hidden={mode !== 'custom' ? 'true' : undefined}>
                        {paletteRow}
                    </div>
                </div>
            ) : paletteRow}
        </div>
    );
}

const PREVIEW_SAFE_TAGS = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del',
    'ul', 'ol', 'li', 'blockquote', 'code', 'span', 'a',
]);
const PREVIEW_DROP_SUBTREE_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'noscript', 'template',
]);
const PREVIEW_SAFE_HREF = /^(?:https?:|mailto:|tel:|\/(?!\/)|#)/i;

function convertSafeNode(node, key) {
    if (!node) return null;
    if (node.nodeType === 3) {
        return node.textContent;
    }
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toLowerCase();
    if (PREVIEW_DROP_SUBTREE_TAGS.has(tag)) return null;
    const children = [];
    let index = 0;
    for (const child of node.childNodes) {
        const converted = convertSafeNode(child, `${key}-${index++}`);
        if (converted !== null && converted !== '') children.push(converted);
    }
    if (!PREVIEW_SAFE_TAGS.has(tag)) {
        return children.length ? children : null;
    }
    if (tag === 'br') {
        return createElement('br', { key });
    }
    if (tag === 'a') {
        const href = String(node.getAttribute('href') || '').trim();
        if (!href || !PREVIEW_SAFE_HREF.test(href)) {
            return children.length ? createElement('span', { key }, children) : null;
        }
        return createElement('a', {
            key,
            href,
            target: '_blank',
            rel: 'noopener noreferrer',
        }, children);
    }
    return createElement(tag, { key }, children);
}

export function renderSafePreviewMessage(raw) {
    if (typeof raw !== 'string' || !raw.trim()) {
        return { isHtml: false, content: '' };
    }
    if (!/[<>]/.test(raw)) {
        return { isHtml: false, content: raw };
    }
    const template = document.createElement('template');
    template.innerHTML = raw;
    const nodes = [];
    let index = 0;
    for (const child of template.content.childNodes) {
        const converted = convertSafeNode(child, `n${index++}`);
        if (converted !== null && converted !== '') nodes.push(converted);
    }
    return { isHtml: true, content: nodes };
}

export function CheckoutMaintenancePreviewWidget({ data, revertEpoch = 0 }) {
    const defaults = useMemo(() => ({
        mode: 'block',
        template: 'default',
        theme: 'light',
        accent: DEFAULT_ACCENT,
        title: 'Checkout is under maintenance',
        message: 'Checkout is currently under maintenance. Please try placing your order again later.',
        button: 'Got it',
        confirm_title: 'Confirm your order',
        confirm_message: 'Please review your order details and shipping address before submitting.',
        confirm_button: 'Confirm order',
        confirm_cancel_button: 'Cancel',
        ...(data?.defaults || {}),
    }), [data]);
    const templates = useMemo(
        () => (Array.isArray(data?.templates) && data.templates.length ? data.templates : ['default']),
        [data]
    );
    const settingsRoot = data?.settingsRoot || 'oyiso[oyiso_wc_checkout_maintenance_options]';
    const previewUrl = data?.previewUrl || '';
    const nonce = data?.nonce || '';

    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState(false);
    const [content, setContent] = useState(null);
    const busyRef = useRef(false);
    const containerRef = useRef(null);

    const readLiveSettings = useCallback(() => {
        const result = {};
        const fields = [
            'mode', 'template', 'theme', 'accent',
            'title', 'message', 'button',
            'confirm_title', 'confirm_message', 'confirm_button', 'confirm_cancel_button',
        ];
        for (const fieldName of fields) {
            const input = document.querySelector(`[name="${settingsRoot}[${fieldName}]"]`);
            const editor = (fieldName === 'message' || fieldName === 'confirm_message') && input && window.tinymce && window.tinymce.get(input.id);
            const raw = editor && !editor.isHidden()
                ? editor.getContent()
                : (fieldName === 'accent' && input?.dataset?.oyisoEffectiveAccent ? input.dataset.oyisoEffectiveAccent : input?.value);
            result[fieldName] = (typeof raw === 'string' && raw.trim()) ? raw.trim() : defaults[fieldName];
        }
        return result;
    }, [defaults, settingsRoot]);

    const [live, setLive] = useState(() => defaults);

    const syncLive = useCallback(() => {
        const next = readLiveSettings();
        setLive(prev => (
            prev.mode === next.mode
            && prev.template === next.template
            && prev.theme === next.theme
            && prev.accent === next.accent
            && prev.title === next.title
            && prev.message === next.message
            && prev.button === next.button
            && prev.confirm_title === next.confirm_title
            && prev.confirm_message === next.confirm_message
            && prev.confirm_button === next.confirm_button
            && prev.confirm_cancel_button === next.confirm_cancel_button
                ? prev
                : next
        ));
    }, [readLiveSettings]);

    useEffect(() => {
        syncLive();
        const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncLive) : 0;
        const form = containerRef.current?.closest('form') || document;
        const prefix = `${settingsRoot}[`;
        const onFieldEvent = event => {
            const name = event.target?.name;
            if (typeof name === 'string' && name.startsWith(prefix)) {
                syncLive();
            }
        };
        const onAccentPreview = event => {
            if (typeof event.detail !== 'string') return;
            const accent = normalizeMaintenanceColor(event.detail, defaults.accent);
            setLive(prev => (prev.accent === accent ? prev : { ...prev, accent }));
        };
        const onThemePreview = event => {
            if (event.detail !== 'light' && event.detail !== 'dark') return;
            setLive(prev => (prev.theme === event.detail ? prev : { ...prev, theme: event.detail }));
        };
        const onRestored = () => {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(syncLive);
            else syncLive();
        };

        form.addEventListener('input', onFieldEvent);
        form.addEventListener('change', onFieldEvent);
        document.addEventListener('oyiso-maintenance-accent-preview', onAccentPreview);
        document.addEventListener('oyiso-maintenance-theme-preview', onThemePreview);
        document.addEventListener('oyiso-settings-restored', onRestored);
        return () => {
            if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            form.removeEventListener('input', onFieldEvent);
            form.removeEventListener('change', onFieldEvent);
            document.removeEventListener('oyiso-maintenance-accent-preview', onAccentPreview);
            document.removeEventListener('oyiso-maintenance-theme-preview', onThemePreview);
            document.removeEventListener('oyiso-settings-restored', onRestored);
        };
    }, [defaults.accent, revertEpoch, settingsRoot, syncLive]);

    async function handlePreview() {
        if (busyRef.current || !previewUrl) return;
        busyRef.current = true;
        setBusy(true);
        setFailed(false);
        try {
            const response = await window.fetch(previewUrl, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {
                    'Content-Type': 'application/json',
                    'X-WP-Nonce': nonce,
                },
                body: JSON.stringify(readLiveSettings()),
            });
            if (!response.ok) throw new Error('Preview unavailable');
            const payload = await response.json();
            setContent(payload);
            setOpen(true);
        } catch {
            setFailed(true);
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    const resolvePair = item => {
        let tpl = item.template;
        let th = item.theme === 'dark' ? 'dark' : 'light';
        if (tpl === 'dark' && !templates.includes('dark')) {
            tpl = 'default';
            if (!item.theme) th = 'dark';
        }
        return {
            template: templates.includes(tpl) ? tpl : 'default',
            theme: th,
        };
    };

    const liveIsConfirm = live.mode === 'confirm';
    const livePair = resolvePair(live);
    const liveColorVars = useMemo(() => computeColorVars(live.accent, defaults.accent), [live.accent, defaults.accent]);
    const liveTitle = liveIsConfirm ? (live.confirm_title || defaults.confirm_title) : (live.title || defaults.title);
    const liveRawMessage = liveIsConfirm ? (live.confirm_message || defaults.confirm_message) : (live.message || defaults.message);
    const liveMessage = useMemo(() => renderSafePreviewMessage(liveRawMessage), [liveRawMessage]);
    const liveButton = liveIsConfirm ? (live.confirm_button || defaults.confirm_button) : (live.button || defaults.button);
    const liveCancelButton = live.confirm_cancel_button || defaults.confirm_cancel_button;

    const activeContent = content || defaults;
    const modalIsConfirm = activeContent.mode === 'confirm';
    const modalPair = resolvePair(activeContent);
    const modalTitle = modalIsConfirm ? (activeContent.confirm_title || defaults.confirm_title) : (activeContent.title || defaults.title);
    const modalHtml = modalIsConfirm ? activeContent.confirmMessageHtml : activeContent.messageHtml;
    const modalText = modalIsConfirm ? (activeContent.confirm_message || defaults.confirm_message) : (activeContent.message || defaults.message);
    const modalButton = modalIsConfirm ? (activeContent.confirm_button || defaults.confirm_button) : (activeContent.button || defaults.button);
    const modalCancelButton = activeContent.confirm_cancel_button || defaults.confirm_cancel_button;
    const hasHtml = typeof modalHtml === 'string' && modalHtml.trim() !== '';
    const colorVars = computeColorVars(activeContent.accent, defaults.accent);

    return (
        <div ref={containerRef} className="oyiso-maintenance-preview-widget">
            <div
                className="oyiso-maintenance-live-stage"
                data-mode={liveIsConfirm ? 'confirm' : 'block'}
                data-template={livePair.template}
                data-theme={livePair.theme}
                data-oyiso-maintenance-live-preview=""
            >
                <div
                    className="oyiso-checkout-maintenance-dialog oyiso-checkout-maintenance-live-card"
                    data-mode={liveIsConfirm ? 'confirm' : 'block'}
                    data-template={livePair.template}
                    data-theme={livePair.theme}
                    style={liveColorVars}
                >
                    <div className="oyiso-checkout-maintenance-dialog__content">
                        <button
                            type="button"
                            className="oyiso-checkout-maintenance-dialog__close"
                            tabIndex={-1}
                            aria-hidden="true"
                        >
                            <X size={18} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                        <div className="oyiso-checkout-maintenance-dialog__header">
                            <div className="oyiso-checkout-maintenance-dialog__icon" aria-hidden="true">
                                {liveIsConfirm
                                    ? <HelpCircle size={20} strokeWidth={1.8} aria-hidden="true" />
                                    : <Clock size={20} strokeWidth={1.8} aria-hidden="true" />}
                            </div>
                            <h3 className="oyiso-checkout-maintenance-dialog__title" data-oyiso-live-title="">
                                {liveTitle}
                            </h3>
                        </div>
                        <div
                            className="oyiso-checkout-maintenance-dialog__message"
                            data-format={liveMessage.isHtml ? 'html' : 'text'}
                            data-oyiso-live-message=""
                        >
                            {liveMessage.content}
                        </div>
                        <div className="oyiso-checkout-maintenance-dialog__actions">
                            {liveIsConfirm ? (
                                <button
                                    type="button"
                                    className="oyiso-checkout-maintenance-dialog__cancel"
                                    tabIndex={-1}
                                    data-oyiso-live-cancel=""
                                >
                                    {liveCancelButton}
                                </button>
                            ) : null}
                            <button
                                type="button"
                                className="oyiso-checkout-maintenance-dialog__button"
                                tabIndex={-1}
                                data-oyiso-live-button=""
                            >
                                {liveButton}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="oyiso-maintenance-preview-actions">
                <SettingsButton
                    variant="secondary"
                    data-oyiso-checkout-maintenance-preview=""
                    disabled={busy}
                    aria-busy={busy ? 'true' : undefined}
                    onClick={handlePreview}
                >
                    {busy
                        ? <LoaderCircle size={14} strokeWidth={1.9} className="oyiso-settings-spinner" aria-hidden="true" />
                        : <Eye size={14} strokeWidth={1.8} aria-hidden="true" />}
                    弹窗预览
                </SettingsButton>
            </div>
            <p className="oyiso-setting-error" role="alert" data-oyiso-maintenance-preview-error="" hidden={!failed}>
                预览失败，请刷新页面后重试。
            </p>

            <Dialog.Root open={open} onOpenChange={setOpen}>
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-checkout-maintenance-backdrop" />
                    <Dialog.Popup
                        className="oyiso-checkout-maintenance-dialog oyiso-checkout-maintenance-preview-popup"
                        data-mode={modalIsConfirm ? 'confirm' : 'block'}
                        data-template={modalPair.template}
                        data-theme={modalPair.theme}
                        style={colorVars}
                        aria-labelledby="oyiso-checkout-maintenance-preview-title"
                        aria-describedby="oyiso-checkout-maintenance-preview-message"
                    >
                        <div className="oyiso-checkout-maintenance-dialog__content">
                            <Dialog.Close className="oyiso-checkout-maintenance-dialog__close" aria-label="关闭" data-oyiso-maintenance-close="">
                                <X size={18} strokeWidth={1.8} aria-hidden="true" />
                            </Dialog.Close>
                            <div className="oyiso-checkout-maintenance-dialog__header">
                                <div className="oyiso-checkout-maintenance-dialog__icon" aria-hidden="true">
                                    {modalIsConfirm
                                        ? <HelpCircle size={20} strokeWidth={1.8} aria-hidden="true" />
                                        : <Clock size={20} strokeWidth={1.8} aria-hidden="true" />}
                                </div>
                                <Dialog.Title id="oyiso-checkout-maintenance-preview-title" className="oyiso-checkout-maintenance-dialog__title">
                                    {modalTitle}
                                </Dialog.Title>
                            </div>
                            {hasHtml ? (
                                <div
                                    id="oyiso-checkout-maintenance-preview-message"
                                    className="oyiso-checkout-maintenance-dialog__message"
                                    data-format="html"
                                    dangerouslySetInnerHTML={{ __html: modalHtml }}
                                />
                            ) : (
                                <div
                                    id="oyiso-checkout-maintenance-preview-message"
                                    className="oyiso-checkout-maintenance-dialog__message"
                                    data-format="text"
                                >
                                    {modalText}
                                </div>
                            )}
                            <div className="oyiso-checkout-maintenance-dialog__actions">
                                {modalIsConfirm ? (
                                    <Dialog.Close className="oyiso-checkout-maintenance-dialog__cancel" data-oyiso-maintenance-cancel="">
                                        {modalCancelButton}
                                    </Dialog.Close>
                                ) : null}
                                <Dialog.Close className="oyiso-checkout-maintenance-dialog__button" data-oyiso-maintenance-close="">
                                    {modalButton}
                                </Dialog.Close>
                            </div>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}
