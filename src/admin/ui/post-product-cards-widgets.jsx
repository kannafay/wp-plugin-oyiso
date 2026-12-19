import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { ArrowRight, Check, Moon, Sun } from 'lucide-react';
import { SettingsSegmentedControl, SmoothHeightStage } from './form-controls';
import {
    computeSurfaceColorVars,
    normalizeMaintenanceColor,
    previewEventName,
} from './checkout-maintenance-widgets';

const DEFAULT_ACCENT = '#3858e9';
const DEFAULT_TEMPLATES = [
    { id: 'editorial', label: '横版推荐' },
    { id: 'showcase', label: '橱窗网格' },
    { id: 'minimal', label: '极简线条' },
    { id: 'spotlight', label: '焦点展台' },
    { id: 'compact', label: '紧凑横条' },
    { id: 'glass', label: '质感层卡' },
];

function computeCardColorVars(accentHex) {
    const base = computeSurfaceColorVars(accentHex, DEFAULT_ACCENT, '--oyiso-pc');
    const norm = normalizeMaintenanceColor(accentHex, DEFAULT_ACCENT);
    const r = parseInt(norm.slice(1, 3), 16);
    const g = parseInt(norm.slice(3, 5), 16);
    const b = parseInt(norm.slice(5, 7), 16);
    return {
        ...base,
        '--oyiso-pc-accent-soft': `rgba(${r}, ${g}, ${b}, 0.10)`,
        '--oyiso-pc-accent-border': `rgba(${r}, ${g}, ${b}, 0.24)`,
    };
}

function notifyFormChange(element) {
    element?.dispatchEvent(new Event('change', { bubbles: true }));
}

function broadcastTheme(theme, channel) {
    document.dispatchEvent(new CustomEvent(previewEventName(channel, 'theme'), { detail: theme }));
}

function TemplateMiniWireframe({ id }) {
    if (id === 'showcase') {
        return (
            <span className="oyiso-ppc-wire oyiso-ppc-wire--showcase" aria-hidden="true">
                <span className="oyiso-ppc-wire-col">
                    <span className="oyiso-ppc-wire-img" />
                    <span className="oyiso-ppc-wire-line is-strong" />
                    <span className="oyiso-ppc-wire-foot">
                        <span className="oyiso-ppc-wire-price" />
                        <span className="oyiso-ppc-wire-btn" />
                    </span>
                </span>
                <span className="oyiso-ppc-wire-col">
                    <span className="oyiso-ppc-wire-img" />
                    <span className="oyiso-ppc-wire-line is-strong" />
                    <span className="oyiso-ppc-wire-foot">
                        <span className="oyiso-ppc-wire-price" />
                        <span className="oyiso-ppc-wire-btn" />
                    </span>
                </span>
            </span>
        );
    }

    if (id === 'compact') {
        return (
            <span className="oyiso-ppc-wire oyiso-ppc-wire--compact" aria-hidden="true">
                <span className="oyiso-ppc-wire-strip">
                    <span className="oyiso-ppc-wire-img" />
                    <span className="oyiso-ppc-wire-lines">
                        <span className="oyiso-ppc-wire-line is-strong" />
                    </span>
                    <span className="oyiso-ppc-wire-btn" />
                </span>
                <span className="oyiso-ppc-wire-strip">
                    <span className="oyiso-ppc-wire-img" />
                    <span className="oyiso-ppc-wire-lines">
                        <span className="oyiso-ppc-wire-line is-strong" />
                    </span>
                    <span className="oyiso-ppc-wire-btn" />
                </span>
            </span>
        );
    }

    return (
        <span className={`oyiso-ppc-wire oyiso-ppc-wire--${id}`} aria-hidden="true">
            <span className="oyiso-ppc-wire-card">
                <span className="oyiso-ppc-wire-img" />
                <span className="oyiso-ppc-wire-lines">
                    <span className="oyiso-ppc-wire-line is-strong" />
                    <span className="oyiso-ppc-wire-line is-short" />
                    <span className="oyiso-ppc-wire-line is-muted" />
                </span>
                <span className="oyiso-ppc-wire-side">
                    <span className="oyiso-ppc-wire-price" />
                    <span className="oyiso-ppc-wire-btn" />
                </span>
            </span>
        </span>
    );
}

export function PostProductCardsTemplateWidget({ field, revertEpoch = 0 }) {
    const channel = field.widget_data?.channel || 'post-product-cards';
    const fallback = field.widget_data?.default || field.default || 'editorial';
    const initialTheme = field.widget_data?.theme === 'dark' ? 'dark' : 'light';
    const themeName = typeof field.name === 'string'
        ? field.name.replace(/\[template\]$/, '[theme]')
        : 'oyiso[oyiso_wc_post_product_cards_options][theme]';
    const templates = useMemo(
        () => (Array.isArray(field.widget_data?.templates) && field.widget_data.templates.length
            ? field.widget_data.templates
            : DEFAULT_TEMPLATES),
        [field.widget_data]
    );
    const resolveTemplate = useCallback(
        val => (templates.some(item => item.id === val) ? val : fallback),
        [fallback, templates]
    );

    const resolvedTemplate = resolveTemplate(field.value || fallback);
    const resolvedAccent = normalizeMaintenanceColor(field.widget_data?.accent || DEFAULT_ACCENT, DEFAULT_ACCENT);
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

    const previewVars = useMemo(() => computeCardColorVars(previewAccent), [previewAccent]);

    return (
        <div className="oyiso-ppc-template-widget" data-theme={theme} style={previewVars}>
            <input ref={inputRef} type="hidden" id={field.key} name={field.name} value={selected} />
            <input ref={themeInputRef} type="hidden" name={themeName} value={theme} data-oyiso-ppc-theme="" />
            <SettingsSegmentedControl
                className="oyiso-maintenance-theme-bar"
                ariaLabel="产品卡片外观模式"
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
            <div className="oyiso-ppc-template-grid" role="radiogroup" aria-labelledby={field.key + '-label'}>
                {templates.map(item => {
                    const active = selected === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active ? 'true' : 'false'}
                            className="oyiso-ppc-template-card"
                            data-template-option={item.id}
                            data-selected={active ? 'true' : undefined}
                            onClick={() => selectTemplate(item.id)}
                        >
                            <span className="oyiso-ppc-template-thumb">
                                <TemplateMiniWireframe id={item.id} />
                            </span>
                            <span className="oyiso-ppc-template-foot">
                                <span className="oyiso-ppc-template-name">{item.label}</span>
                                <span className="oyiso-ppc-template-check" aria-hidden="true">
                                    {active ? <Check size={11} strokeWidth={2.6} /> : null}
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export function PostProductCardsPreviewWidget({ data, revertEpoch = 0 }) {
    const defaults = useMemo(() => ({
        template: 'editorial',
        theme: 'light',
        accent: DEFAULT_ACCENT,
        section_title: '',
        cta_text: 'Shop Now',
        show_price: true,
        show_attributes: true,
        show_excerpt: true,
        ...(data?.defaults || {}),
    }), [data]);

    const templates = useMemo(
        () => (Array.isArray(data?.templates) && data.templates.length ? data.templates : DEFAULT_TEMPLATES.map(t => t.id)),
        [data]
    );
    const samples = useMemo(() => (Array.isArray(data?.samples) ? data.samples : []), [data]);
    const settingsRoot = data?.settingsRoot || 'oyiso[oyiso_wc_post_product_cards_options]';
    const channel = data?.channel || 'post-product-cards';

    const [mode, setMode] = useState('single'); // single | multi
    const containerRef = useRef(null);

    const readLive = useCallback(() => {
        const next = { ...defaults, ...(data?.initial || {}) };
        const textFields = ['template', 'theme', 'accent', 'section_title', 'cta_text'];
        const allowBlank = new Set(['section_title']);
        for (const name of textFields) {
            const input = document.querySelector(`[name="${settingsRoot}[${name}]"]`);
            if (!input) continue;
            const raw = String((name === 'accent' && input.dataset?.oyisoEffectiveAccent) ? input.dataset.oyisoEffectiveAccent : (input.value ?? '')).trim();
            next[name] = raw !== '' || allowBlank.has(name) ? raw : defaults[name];
        }
        const boolFields = ['show_price', 'show_attributes', 'show_excerpt'];
        for (const name of boolFields) {
            const inputs = Array.from(document.querySelectorAll(`[name="${settingsRoot}[${name}]"]`));
            if (!inputs.length) continue;
            const checkbox = inputs.find(el => el.type === 'checkbox');
            if (checkbox) {
                next[name] = checkbox.checked;
            } else {
                const last = inputs[inputs.length - 1];
                next[name] = !['', '0', 'false', 'off'].includes(String(last.value ?? '').trim().toLowerCase());
            }
        }
        next.template = templates.includes(next.template) ? next.template : 'editorial';
        next.theme = next.theme === 'dark' ? 'dark' : 'light';
        next.accent = normalizeMaintenanceColor(next.accent, defaults.accent);
        return next;
    }, [data?.initial, defaults, settingsRoot, templates]);

    const [live, setLive] = useState(() => ({ ...defaults, ...(data?.initial || {}) }));

    const syncLive = useCallback(() => {
        const next = readLive();
        setLive(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, [readLive]);

    useEffect(() => {
        syncLive();
        const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncLive) : 0;
        const form = containerRef.current?.closest('form') || document;
        const prefix = `${settingsRoot}[`;
        const accentEvent = previewEventName(channel, 'accent');
        const themeEvent = previewEventName(channel, 'theme');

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
        document.addEventListener(accentEvent, onAccentPreview);
        document.addEventListener(themeEvent, onThemePreview);
        document.addEventListener('oyiso-settings-restored', onRestored);
        return () => {
            if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            form.removeEventListener('input', onFieldEvent);
            form.removeEventListener('change', onFieldEvent);
            document.removeEventListener(accentEvent, onAccentPreview);
            document.removeEventListener(themeEvent, onThemePreview);
            document.removeEventListener('oyiso-settings-restored', onRestored);
        };
    }, [channel, defaults.accent, revertEpoch, settingsRoot, syncLive]);

    const visibleCards = mode === 'multi' ? samples.slice(0, 2) : samples.slice(0, 1);
    const layout = visibleCards.length === 1 ? 'single' : (live.template === 'showcase' ? 'grid' : 'stack');
    const colorVars = useMemo(() => computeCardColorVars(live.accent), [live.accent]);

    return (
        <div ref={containerRef} className="oyiso-ppc-preview-wrap" data-oyiso-ppc-preview="">
            <div className="oyiso-ppc-preview-bar">
                <SettingsSegmentedControl
                    ariaLabel="预览卡片数量"
                    size="sm"
                    value={mode}
                    onValueChange={setMode}
                    items={[
                        { value: 'single', label: '单品卡片' },
                        { value: 'multi', label: '多品组合' },
                    ]}
                />
            </div>
            <SmoothHeightStage
                triggerKey={`${mode}:${live.template}:${live.show_attributes ? 1 : 0}:${live.show_excerpt ? 1 : 0}:${live.show_price ? 1 : 0}:${live.section_title ? 1 : 0}`}
            >
                <div className={`oyiso-ppc-preview-stage ${live.theme === 'dark' ? 'is-dark' : 'is-light'}`}>
                <aside
                    className="oyiso-pc-group"
                    data-template={live.template}
                    data-theme={live.theme}
                    data-layout={layout}
                    data-count={visibleCards.length}
                    style={{ ...colorVars, margin: 0 }}
                >
                    {live.section_title ? (
                        <div className="oyiso-pc-group-head">
                            <span className="oyiso-pc-group-title">{live.section_title}</span>
                        </div>
                    ) : null}
                    <div className="oyiso-pc-list">
                        {visibleCards.map((card, idx) => (
                            <article key={idx} className="oyiso-pc-card">
                                <a className="oyiso-pc-media" href="#preview" onClick={e => e.preventDefault()}>
                                    {card.image ? (
                                        <img className="oyiso-pc-img" src={card.image} alt={card.title} />
                                    ) : (
                                        <span className="oyiso-pc-img-placeholder" aria-hidden="true" />
                                    )}
                                    {card.discount_percent > 0 ? (
                                        <span className="oyiso-pc-sale-tag">-{card.discount_percent}%</span>
                                    ) : null}
                                </a>
                                <div className="oyiso-pc-body">
                                    {card.badge ? (
                                        <div className="oyiso-pc-badges">
                                            <span className="oyiso-pc-badge">{card.badge}</span>
                                        </div>
                                    ) : null}
                                    <a className="oyiso-pc-title" href="#preview" onClick={e => e.preventDefault()}>
                                        {card.title}
                                    </a>
                                    {live.show_attributes && ((card.attributes && card.attributes.length > 0) || card.option_count > 0) ? (
                                        <div className="oyiso-pc-attrs">
                                            {card.attributes && card.attributes.length > 0 ? (
                                                card.attributes.map((attr, aIdx) => (
                                                    <span key={aIdx} className="oyiso-pc-attr-chip">
                                                        {attr.label ? <span className="oyiso-pc-attr-key">{attr.label}:</span> : null}{' '}
                                                        {attr.value}
                                                    </span>
                                                ))
                                            ) : (
                                                <span className="oyiso-pc-attr-chip oyiso-pc-attr-chip--muted">
                                                    {String(data?.optionsLabel || '%d Options').replace('%d', String(card.option_count))}
                                                </span>
                                            )}
                                        </div>
                                    ) : null}
                                    {live.show_excerpt && card.excerpt ? (
                                        <p className="oyiso-pc-excerpt">{card.excerpt}</p>
                                    ) : null}
                                </div>
                                <div className="oyiso-pc-footer">
                                    {live.show_price && card.price_html ? (
                                        <div
                                            className="oyiso-pc-price"
                                            dangerouslySetInnerHTML={{ __html: card.price_html }}
                                        />
                                    ) : null}
                                    <a className="oyiso-pc-cta" href="#preview" onClick={e => e.preventDefault()}>
                                        <span>{live.cta_text || defaults.cta_text}</span>
                                        <ArrowRight size={14} strokeWidth={2.1} className="oyiso-pc-cta-arrow" aria-hidden="true" />
                                    </a>
                                </div>
                            </article>
                        ))}
                    </div>
                </aside>
                </div>
            </SmoothHeightStage>
        </div>
    );
}
