import { useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import { Switch } from '@base-ui/react/switch';
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Globe,
    Plus,
    RotateCcw,
    ShieldCheck,
    SlidersHorizontal,
    Trash2,
    Type,
} from 'lucide-react';
import {
    SettingsButton,
    SettingsCheckbox,
    SettingsEmptyState,
    SettingsInput,
    SettingsSegmentedControl,
    SettingsSelect,
    SettingsTooltip,
} from './form-controls';

const MODE_LABELS = {
    default: '默认',
    optional: '可选',
    required: '必填',
    hidden: '隐藏',
};

const ORDER_NOTE_MODE_LABELS = {
    default: '默认',
    optional: '显示',
    hidden: '隐藏',
};

const CUSTOM_TYPE_ITEMS = [
    { value: 'text', label: '文本输入' },
    { value: 'select', label: '下拉选择' },
    { value: 'checkbox', label: '勾选框' },
];

const CUSTOM_LOCATION_ITEMS = [
    { value: 'order', label: '订单附加信息' },
    { value: 'contact', label: '联系信息' },
    { value: 'address', label: '地址信息' },
];

const CUSTOM_TYPE_LABEL = {
    text: '文本',
    select: '下拉',
    checkbox: '勾选',
};

const CUSTOM_LOCATION_LABEL = {
    order: '订单',
    contact: '联系',
    address: '地址',
};

const QUICK_TEMPLATES = [
    {
        id: 'vat',
        chip: '税号 / VAT',
        field: {
            key: 'vat_id',
            label: 'VAT / Tax ID',
            type: 'text',
            location: 'order',
            required: false,
            enabled: true,
            placeholder: 'e.g. PL1234567890',
            options: [],
            show_in_order_confirmation: true,
        },
    },
    {
        id: 'locker',
        chip: '自提柜编号',
        field: {
            key: 'parcel_locker',
            label: 'Parcel Locker Code',
            type: 'text',
            location: 'order',
            required: false,
            enabled: true,
            placeholder: 'e.g. WAW01A',
            options: [],
            show_in_order_confirmation: true,
        },
    },
    {
        id: 'age_confirm',
        chip: '年龄确认勾选',
        field: {
            key: 'age_confirmed',
            label: 'I confirm I am of legal purchasing age',
            type: 'checkbox',
            location: 'order',
            required: true,
            enabled: true,
            placeholder: '',
            options: [],
            show_in_order_confirmation: false,
        },
    },
];

function notifyChange(input) {
    if (!input) return;
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

function parseJsonOrValue(raw, fallback) {
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return fallback;
        try {
            return JSON.parse(trimmed);
        } catch {
            return fallback;
        }
    }
    return raw ?? fallback;
}

function normalizeCoreRules(raw, definitions) {
    const parsed = parseJsonOrValue(raw, {});
    const map = {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return map;
    }
    for (const def of definitions) {
        const entry = parsed[def.key];
        if (!entry || typeof entry !== 'object') continue;
        const allowedModes = Array.isArray(def.modes) ? def.modes : ['default'];
        const mode = typeof entry.mode === 'string' && allowedModes.includes(entry.mode) ? entry.mode : 'default';
        const label = typeof entry.label === 'string' ? entry.label.slice(0, 120) : '';
        const placeholder = typeof entry.placeholder === 'string' ? entry.placeholder.slice(0, 160) : '';
        const supportsValidation = Boolean(def.supportsFormatValidation);
        const validateFormat = supportsValidation && mode !== 'hidden' && Boolean(entry.validate_format);
        if (mode === 'default' && !label.trim() && !placeholder.trim() && !validateFormat) continue;
        map[def.key] = supportsValidation
            ? { mode, label, placeholder, validate_format: validateFormat }
            : { mode, label, placeholder };
    }
    return map;
}

function serializeCoreRules(rules, definitions) {
    const out = {};
    for (const def of definitions) {
        const entry = rules[def.key];
        if (!entry) continue;
        const mode = entry.mode || 'default';
        const label = (entry.label || '').trim();
        const placeholder = (entry.placeholder || '').trim();
        const supportsValidation = Boolean(def.supportsFormatValidation);
        const validateFormat = supportsValidation && mode !== 'hidden' && Boolean(entry.validate_format);
        if (mode === 'default' && !label && !placeholder && !validateFormat) continue;
        const item = { mode, label, placeholder };
        if (supportsValidation && validateFormat) {
            item.validate_format = true;
        }
        out[def.key] = item;
    }
    return JSON.stringify(out);
}

function optionsToText(options) {
    if (typeof options === 'string') return options;
    if (!Array.isArray(options)) return '';
    return options
        .map(item => {
            if (!item) return '';
            if (typeof item === 'string') return item;
            const value = String(item.value ?? '').trim();
            const label = String(item.label ?? '').trim();
            if (!value && !label) return '';
            return value && label && value !== label ? `${value}|${label}` : (label || value);
        })
        .filter(Boolean)
        .join('\n');
}

function textToOptions(text) {
    const lines = String(text || '').split(/\r?\n/);
    const seen = new Set();
    const out = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let value = trimmed;
        let label = trimmed;
        if (trimmed.includes('|')) {
            const idx = trimmed.indexOf('|');
            value = trimmed.slice(0, idx).trim();
            label = trimmed.slice(idx + 1).trim();
        }
        if (!value && !label) continue;
        if (!value) value = label;
        if (!label) label = value;
        if (seen.has(value)) continue;
        seen.add(value);
        out.push({ value, label });
    }
    return out;
}

function slugifyFieldKey(text, fallback = '') {
    const slug = String(text || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^[_-]+|[_-]+$/g, '')
        .slice(0, 32);
    if (!slug || !/^[a-z0-9]/.test(slug)) return fallback;
    return slug;
}

function nextUniqueKey(base, existingKeys, reservedKeys = []) {
    const reserved = new Set(reservedKeys);
    const used = new Set(existingKeys);
    const seed = slugifyFieldKey(base, 'field');
    if (!used.has(seed) && !reserved.has(seed)) return seed;
    let index = 2;
    while (index < 1000) {
        const suffix = `_${index}`;
        const candidate = seed.slice(0, Math.max(1, 32 - suffix.length)) + suffix;
        if (!used.has(candidate) && !reserved.has(candidate)) return candidate;
        index += 1;
    }
    return `field_${Date.now() % 10000}`;
}

function normalizeCustomFields(raw) {
    const parsed = parseJsonOrValue(raw, []);
    if (!Array.isArray(parsed)) return [];
    return parsed
        .filter(item => item && typeof item === 'object')
        .map((item, idx) => ({
            _uid: item._uid || `cf_${idx}_${String(item.key || 'item')}`,
            key: typeof item.key === 'string' ? item.key : '',
            label: typeof item.label === 'string' ? item.label : '',
            type: ['text', 'select', 'checkbox'].includes(item.type) ? item.type : 'text',
            location: ['order', 'contact', 'address'].includes(item.location) ? item.location : 'order',
            required: Boolean(item.required),
            enabled: item.enabled === undefined ? true : Boolean(item.enabled),
            placeholder: typeof item.placeholder === 'string' ? item.placeholder : '',
            optionsText: optionsToText(item.options),
            show_in_order_confirmation: item.show_in_order_confirmation === undefined
                ? true
                : Boolean(item.show_in_order_confirmation),
            _keyTouched: Boolean(item.key),
        }));
}

function serializeCustomFields(items) {
    return JSON.stringify(items.map(item => ({
        key: String(item.key || '').trim().toLowerCase(),
        label: String(item.label || '').trim(),
        type: item.type || 'text',
        location: item.location || 'order',
        required: Boolean(item.required),
        enabled: Boolean(item.enabled),
        placeholder: item.type === 'checkbox' ? '' : String(item.placeholder || '').trim(),
        options: item.type === 'select' ? textToOptions(item.optionsText) : [],
        show_in_order_confirmation: Boolean(item.show_in_order_confirmation),
    })));
}

function normalizeCountries(raw, presets) {
    const parsed = parseJsonOrValue(raw, []);
    if (!Array.isArray(parsed)) return [];
    const allowed = new Set(presets.map(p => p.code));
    const seen = new Set();
    const out = [];
    for (const code of parsed) {
        if (typeof code !== 'string') continue;
        const upper = code.trim().toUpperCase();
        if (allowed.has(upper) && !seen.has(upper)) {
            seen.add(upper);
            out.push(upper);
        }
    }
    return out;
}

export function CheckoutFormCoreFieldsWidget({ field, revertEpoch = 0 }) {
    const definitions = useMemo(
        () => (Array.isArray(field.widget_data?.fields) ? field.widget_data.fields : []),
        [field.widget_data]
    );
    const [rules, setRules] = useState(() => normalizeCoreRules(field.value, definitions));
    const [expandedKeys, setExpandedKeys] = useState(() => {
        const initial = normalizeCoreRules(field.value, definitions);
        const open = {};
        for (const [k, v] of Object.entries(initial)) {
            if (v.label || v.placeholder) open[k] = true;
        }
        return open;
    });
    const inputRef = useRef(null);
    const serialized = useMemo(() => serializeCoreRules(rules, definitions), [rules, definitions]);

    useEffect(() => {
        const next = normalizeCoreRules(field.value, definitions);
        setRules(next);
        const open = {};
        for (const [k, v] of Object.entries(next)) {
            if (v.label || v.placeholder) open[k] = true;
        }
        setExpandedKeys(open);
    }, [revertEpoch, field.value, definitions]);

    const customizedCount = Object.keys(rules).length;

    function commit(nextRules) {
        setRules(nextRules);
        const nextSerialized = serializeCoreRules(nextRules, definitions);
        if (inputRef.current) {
            inputRef.current.value = nextSerialized;
            notifyChange(inputRef.current);
        }
    }

    function updateField(key, patch) {
        const def = definitions.find(item => item.key === key);
        const supportsValidation = Boolean(def?.supportsFormatValidation);
        const current = rules[key] || { mode: 'default', label: '', placeholder: '', validate_format: false };
        const updated = { ...current, ...patch };
        if (!supportsValidation || updated.mode === 'hidden') {
            updated.validate_format = false;
        }
        const next = { ...rules };
        if (updated.mode === 'default' && !updated.label.trim() && !updated.placeholder.trim() && !updated.validate_format) {
            delete next[key];
        } else {
            next[key] = updated;
        }
        if (updated.mode === 'hidden') {
            setExpandedKeys(prev => (prev[key] ? { ...prev, [key]: false } : prev));
        }
        commit(next);
    }

    function toggleCopyEditor(key) {
        setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
        inputRef.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
    }

    function resetAll() {
        setExpandedKeys({});
        commit({});
    }

    return (
        <div className="oyiso-cf-widget oyiso-cf-core-widget">
            <input ref={inputRef} type="hidden" name={field.name} value={serialized} />
            <div className="oyiso-cf-toolbar">
                <span className="oyiso-cf-summary-badge" data-active={customizedCount > 0 ? 'true' : undefined}>
                    <SlidersHorizontal size={12.5} strokeWidth={2} aria-hidden="true" />
                    {customizedCount > 0 ? `已自定义 ${customizedCount} 项` : '全部沿用 WooCommerce 默认'}
                </span>
                {customizedCount > 0 ? (
                    <button type="button" className="oyiso-cf-reset-link" onClick={resetAll}>
                        <RotateCcw size={12.5} strokeWidth={2} aria-hidden="true" />
                        恢复默认
                    </button>
                ) : null}
            </div>

            <div className="oyiso-cf-core-list" role="list">
                {definitions.map(def => {
                    const entry = rules[def.key] || { mode: 'default', label: '', placeholder: '', validate_format: false };
                    const isHidden = entry.mode === 'hidden';
                    const hasCopy = Boolean(entry.label.trim() || entry.placeholder.trim());
                    const hasFormatValidation = Boolean(def.supportsFormatValidation && !isHidden && entry.validate_format);
                    const isCustomized = entry.mode !== 'default' || hasCopy || hasFormatValidation;
                    const copyOpen = !isHidden && Boolean(expandedKeys[def.key]);
                    const modeLabels = def.key === 'order_comments' ? ORDER_NOTE_MODE_LABELS : MODE_LABELS;

                    return (
                        <Collapsible.Root
                            key={def.key}
                            open={copyOpen}
                            role="listitem"
                            className="oyiso-cf-core-row"
                            data-customized={isCustomized ? 'true' : undefined}
                            data-hidden={isHidden ? 'true' : undefined}
                        >
                            <div className="oyiso-cf-core-main">
                                <div className="oyiso-cf-core-identity">
                                    <span className="oyiso-cf-core-name">{def.label}</span>
                                    <code className="oyiso-cf-key-chip">{def.key}</code>
                                </div>
                                <div className="oyiso-cf-core-controls">
                                    {def.supportsFormatValidation ? (
                                        <SettingsTooltip content={isHidden ? '隐藏状态无需校验格式' : '按所选国家自动补区号并校验国际手机号格式'}>
                                            <button
                                                type="button"
                                                className="oyiso-cf-copy-toggle oyiso-cf-validate-toggle"
                                                disabled={isHidden}
                                                data-active={hasFormatValidation ? 'true' : undefined}
                                                aria-pressed={hasFormatValidation}
                                                aria-label={`切换${def.label}格式校验`}
                                                onClick={() => updateField(def.key, { validate_format: !hasFormatValidation })}
                                            >
                                                <ShieldCheck size={13.5} strokeWidth={1.95} aria-hidden="true" />
                                                <span>格式校验</span>
                                                {hasFormatValidation ? <span className="oyiso-cf-dot" aria-hidden="true" /> : null}
                                            </button>
                                        </SettingsTooltip>
                                    ) : null}
                                    <SettingsSegmentedControl
                                        size="sm"
                                        className="oyiso-cf-mode-segmented"
                                        ariaLabel={`${def.label}显示状态`}
                                        value={entry.mode}
                                        onValueChange={nextMode => updateField(def.key, { mode: nextMode })}
                                        items={def.modes.map(mode => ({
                                            value: mode,
                                            label: modeLabels[mode] || mode,
                                            itemProps: { 'data-mode': mode },
                                        }))}
                                    />
                                    <SettingsTooltip content={isHidden ? '隐藏状态无需设置文案' : '自定义标签与占位提示'}>
                                        <button
                                            type="button"
                                            className="oyiso-cf-copy-toggle"
                                            disabled={isHidden}
                                            data-open={copyOpen ? 'true' : undefined}
                                            data-has-copy={hasCopy ? 'true' : undefined}
                                            aria-expanded={copyOpen}
                                            aria-label={`编辑${def.label}文案`}
                                            onClick={() => toggleCopyEditor(def.key)}
                                        >
                                            <Type size={13.5} strokeWidth={1.95} aria-hidden="true" />
                                            <span>文案</span>
                                            {hasCopy ? <span className="oyiso-cf-dot" aria-hidden="true" /> : null}
                                        </button>
                                    </SettingsTooltip>
                                </div>
                            </div>
                            <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                                <div className="oyiso-settings-collapsible-clip">
                                    <div className="oyiso-cf-core-copy">
                                        <label className="oyiso-cf-inline-field">
                                            <span>自定义标签</span>
                                            <SettingsInput
                                                type="text"
                                                value={entry.label}
                                                maxLength={120}
                                                placeholder="留空使用默认标签"
                                                disabled={isHidden}
                                                onChange={event => updateField(def.key, { label: event.target.value })}
                                            />
                                        </label>
                                        <label className="oyiso-cf-inline-field">
                                            <span>占位提示</span>
                                            <SettingsInput
                                                type="text"
                                                value={entry.placeholder}
                                                maxLength={160}
                                                placeholder="留空使用默认提示"
                                                disabled={isHidden}
                                                onChange={event => updateField(def.key, { placeholder: event.target.value })}
                                            />
                                        </label>
                                    </div>
                                </div>
                            </Collapsible.Panel>
                        </Collapsible.Root>
                    );
                })}
            </div>
        </div>
    );
}

export function CheckoutFormCustomFieldsWidget({ field, revertEpoch = 0 }) {
    const namespace = field.widget_data?.namespace || 'oyiso-checkout';
    const maxFields = Number(field.widget_data?.maxFields) || 20;
    const reservedKeys = useMemo(
        () => (Array.isArray(field.widget_data?.reservedKeys) ? field.widget_data.reservedKeys : ['street', 'house-number']),
        [field.widget_data]
    );

    const [items, setItems] = useState(() => normalizeCustomFields(field.value));
    const [openIds, setOpenIds] = useState(() => ({}));
    const inputRef = useRef(null);
    const uidSeqRef = useRef(1);
    const serialized = useMemo(() => serializeCustomFields(items), [items]);

    useEffect(() => {
        setItems(normalizeCustomFields(field.value));
        setOpenIds({});
    }, [revertEpoch, field.value]);

    function commit(nextItems) {
        setItems(nextItems);
        const nextSerialized = serializeCustomFields(nextItems);
        if (inputRef.current) {
            inputRef.current.value = nextSerialized;
            notifyChange(inputRef.current);
        }
    }

    function createField(preset = null) {
        if (items.length >= maxFields) return;
        const uid = `cf_new_${++uidSeqRef.current}_${Date.now()}`;
        const existingKeys = items.map(item => item.key);
        const key = nextUniqueKey(preset?.key || `custom_${items.length + 1}`, existingKeys, reservedKeys);
        const nextItem = {
            _uid: uid,
            key,
            label: preset?.label || '',
            type: preset?.type || 'text',
            location: preset?.location || 'order',
            required: Boolean(preset?.required),
            enabled: true,
            placeholder: preset?.placeholder || '',
            optionsText: optionsToText(preset?.options || []),
            show_in_order_confirmation: preset?.show_in_order_confirmation === undefined
                ? true
                : Boolean(preset.show_in_order_confirmation),
            _keyTouched: Boolean(preset?.key),
        };
        commit([...items, nextItem]);
        setOpenIds(prev => ({ ...prev, [uid]: true }));
    }

    function updateItem(uid, patch) {
        const next = items.map(item => {
            if (item._uid !== uid) return item;
            const updated = { ...item, ...patch };
            if (Object.hasOwn(patch, 'label') && !item._keyTouched) {
                const others = items.filter(other => other._uid !== uid).map(other => other.key);
                const derived = slugifyFieldKey(patch.label, '');
                if (derived) {
                    updated.key = nextUniqueKey(derived, others, reservedKeys);
                }
            }
            return updated;
        });
        commit(next);
    }

    function moveItem(index, delta) {
        const target = index + delta;
        if (target < 0 || target >= items.length) return;
        const next = [...items];
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved);
        commit(next);
    }

    function removeItem(uid) {
        commit(items.filter(item => item._uid !== uid));
        setOpenIds(prev => {
            if (!prev[uid]) return prev;
            const copy = { ...prev };
            delete copy[uid];
            return copy;
        });
    }

    const canAddMore = items.length < maxFields;

    return (
        <div className="oyiso-cf-widget oyiso-cf-custom-widget">
            <input ref={inputRef} type="hidden" name={field.name} value={serialized} />

            <div className="oyiso-cf-toolbar oyiso-cf-custom-toolbar">
                <div className="oyiso-cf-quick-actions">
                    <SettingsButton
                        variant="secondary"
                        size="sm"
                        disabled={!canAddMore}
                        onClick={() => createField()}
                    >
                        <Plus size={13.5} strokeWidth={2.2} aria-hidden="true" />
                        添加字段
                    </SettingsButton>
                    {canAddMore ? (
                        <div className="oyiso-cf-preset-chips" aria-label="常用字段模板">
                            {QUICK_TEMPLATES.map(tpl => (
                                <button
                                    key={tpl.id}
                                    type="button"
                                    className="oyiso-cf-preset-chip"
                                    onClick={() => createField(tpl.field)}
                                >
                                    + {tpl.chip}
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
                <span className="oyiso-cf-count-text">{items.length} / {maxFields}</span>
            </div>

            {items.length === 0 ? (
                <SettingsEmptyState
                    compact
                    title="暂无额外字段"
                    description="可添加文本、下拉或勾选字段，自动同步至订单详情、确认页与邮件。"
                />
            ) : (
                <div className="oyiso-cf-custom-list">
                    {items.map((item, index) => {
                        const isOpen = Boolean(openIds[item._uid]);
                        const titleText = item.label.trim() || `未命名字段 ${index + 1}`;
                        const metaPrefix = item.location === 'address' ? '_wc_billing / _wc_shipping' : '_wc_other';
                        const hasSelectError = item.type === 'select' && textToOptions(item.optionsText).length === 0;

                        return (
                            <Collapsible.Root
                                key={item._uid}
                                open={isOpen}
                                onOpenChange={nextOpen => {
                                    setOpenIds(prev => ({ ...prev, [item._uid]: nextOpen }));
                                    inputRef.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
                                }}
                                className="oyiso-cf-custom-card"
                                data-open={isOpen ? 'true' : undefined}
                                data-disabled={!item.enabled ? 'true' : undefined}
                            >
                                <div className="oyiso-cf-custom-head">
                                    <Switch.Root
                                        className="oyiso-switch oyiso-cf-mini-switch"
                                        checked={item.enabled}
                                        aria-label={`启用字段 ${titleText}`}
                                        onCheckedChange={next => updateItem(item._uid, { enabled: next })}
                                    >
                                        <Switch.Thumb className="oyiso-switch-thumb" />
                                    </Switch.Root>

                                    <Collapsible.Trigger
                                        type="button"
                                        className="oyiso-cf-custom-trigger"
                                    >
                                        <span className="oyiso-cf-custom-title">{titleText}</span>
                                        <span className="oyiso-cf-custom-tags">
                                            <span className="oyiso-cf-tag">{CUSTOM_TYPE_LABEL[item.type] || item.type}</span>
                                            <span className="oyiso-cf-tag">{CUSTOM_LOCATION_LABEL[item.location] || item.location}</span>
                                            {item.required ? <span className="oyiso-cf-tag is-required">必填</span> : null}
                                            {hasSelectError ? <span className="oyiso-cf-tag is-warn">待填选项</span> : null}
                                        </span>
                                        <ChevronDown size={14} strokeWidth={2} className="oyiso-cf-chevron" aria-hidden="true" />
                                    </Collapsible.Trigger>

                                    <div className="oyiso-cf-custom-actions">
                                        <SettingsTooltip content="上移">
                                            <SettingsButton
                                                variant="secondary"
                                                size="sm"
                                                iconOnly
                                                disabled={index === 0}
                                                aria-label="上移字段"
                                                onClick={() => moveItem(index, -1)}
                                            >
                                                <ArrowUp size={13} strokeWidth={2} aria-hidden="true" />
                                            </SettingsButton>
                                        </SettingsTooltip>
                                        <SettingsTooltip content="下移">
                                            <SettingsButton
                                                variant="secondary"
                                                size="sm"
                                                iconOnly
                                                disabled={index === items.length - 1}
                                                aria-label="下移字段"
                                                onClick={() => moveItem(index, 1)}
                                            >
                                                <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
                                            </SettingsButton>
                                        </SettingsTooltip>
                                        <SettingsTooltip content="删除">
                                            <SettingsButton
                                                variant="danger"
                                                size="sm"
                                                iconOnly
                                                aria-label="删除字段"
                                                onClick={() => removeItem(item._uid)}
                                            >
                                                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                                            </SettingsButton>
                                        </SettingsTooltip>
                                    </div>
                                </div>

                                <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                                    <div className="oyiso-settings-collapsible-clip">
                                        <div className="oyiso-cf-custom-body">
                                            <div className="oyiso-cf-grid-2">
                                                <label className="oyiso-cf-inline-field">
                                                    <span>显示标签</span>
                                                    <SettingsInput
                                                        type="text"
                                                        value={item.label}
                                                        maxLength={120}
                                                        placeholder="如：VAT / Tax ID"
                                                        onChange={event => updateItem(item._uid, { label: event.target.value })}
                                                    />
                                                </label>
                                                <label className="oyiso-cf-inline-field">
                                                    <span>字段标识</span>
                                                    <div className="oyiso-cf-slug-input">
                                                        <span className="oyiso-cf-slug-prefix">{namespace}/</span>
                                                        <SettingsInput
                                                            type="text"
                                                            value={item.key}
                                                            maxLength={32}
                                                            spellCheck={false}
                                                            placeholder="vat_id"
                                                            onChange={event => {
                                                                const clean = event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '');
                                                                updateItem(item._uid, { key: clean, _keyTouched: true });
                                                            }}
                                                        />
                                                    </div>
                                                </label>
                                            </div>

                                            <div className="oyiso-cf-grid-2">
                                                <div className="oyiso-cf-inline-field">
                                                    <span>字段类型</span>
                                                    <SettingsSelect
                                                        items={CUSTOM_TYPE_ITEMS}
                                                        value={item.type}
                                                        aria-label="字段类型"
                                                        onValueChange={nextType => updateItem(item._uid, { type: nextType })}
                                                    />
                                                </div>
                                                <div className="oyiso-cf-inline-field">
                                                    <span>显示位置</span>
                                                    <SettingsSelect
                                                        items={CUSTOM_LOCATION_ITEMS}
                                                        value={item.location}
                                                        aria-label="显示位置"
                                                        onValueChange={nextLoc => updateItem(item._uid, { location: nextLoc })}
                                                    />
                                                </div>
                                            </div>

                                            {item.type !== 'checkbox' ? (
                                                <label className="oyiso-cf-inline-field">
                                                    <span>占位提示</span>
                                                    <SettingsInput
                                                        type="text"
                                                        value={item.placeholder}
                                                        maxLength={160}
                                                        placeholder={item.type === 'select' ? '如：请选择…' : '输入提示文案（选填）'}
                                                        onChange={event => updateItem(item._uid, { placeholder: event.target.value })}
                                                    />
                                                </label>
                                            ) : null}

                                            {item.type === 'select' ? (
                                                <label className="oyiso-cf-inline-field">
                                                    <span>下拉选项（每行一项，支持 值|显示文案）</span>
                                                    <textarea
                                                        className="oyiso-cf-textarea"
                                                        rows={3}
                                                        value={item.optionsText}
                                                        placeholder={'standard|标准包装\ngift|礼品包装'}
                                                        onChange={event => updateItem(item._uid, { optionsText: event.target.value })}
                                                    />
                                                </label>
                                            ) : null}

                                            <div className="oyiso-cf-custom-footer">
                                                <div className="oyiso-cf-checkbox-row">
                                                    <label className="oyiso-cf-check-label">
                                                        <SettingsCheckbox
                                                            checked={item.required}
                                                            onCheckedChange={next => updateItem(item._uid, { required: Boolean(next) })}
                                                        />
                                                        <span>设为必填</span>
                                                    </label>
                                                    <label className="oyiso-cf-check-label">
                                                        <SettingsCheckbox
                                                            checked={item.show_in_order_confirmation}
                                                            onCheckedChange={next => updateItem(item._uid, { show_in_order_confirmation: Boolean(next) })}
                                                        />
                                                        <span>订单确认与邮件中展示</span>
                                                    </label>
                                                </div>
                                                <code className="oyiso-cf-meta-hint">
                                                    {metaPrefix}/{namespace}/{item.key || '…'}
                                                </code>
                                            </div>
                                        </div>
                                    </div>
                                </Collapsible.Panel>
                            </Collapsible.Root>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export function CheckoutFormCountriesWidget({ field, revertEpoch = 0 }) {
    const presets = useMemo(
        () => (Array.isArray(field.widget_data?.presets) ? field.widget_data.presets : []),
        [field.widget_data]
    );
    const [selected, setSelected] = useState(() => normalizeCountries(field.value, presets));
    const inputRef = useRef(null);
    const serialized = useMemo(() => JSON.stringify(selected), [selected]);

    useEffect(() => {
        setSelected(normalizeCountries(field.value, presets));
    }, [revertEpoch, field.value, presets]);

    function toggleCountry(code, nextChecked) {
        const set = new Set(selected);
        if (nextChecked) set.add(code);
        else set.delete(code);
        const ordered = presets.map(p => p.code).filter(c => set.has(c));
        setSelected(ordered);
        if (inputRef.current) {
            inputRef.current.value = JSON.stringify(ordered);
            notifyChange(inputRef.current);
        }
    }

    return (
        <div className="oyiso-cf-widget oyiso-cf-countries-widget">
            <input ref={inputRef} type="hidden" name={field.name} value={serialized} />
            <div className="oyiso-cf-country-list">
                {presets.map(preset => {
                    const active = selected.includes(preset.code);
                    return (
                        <div
                            key={preset.code}
                            className="oyiso-cf-country-card"
                            data-active={active ? 'true' : undefined}
                        >
                            <div className="oyiso-cf-country-badge" aria-hidden="true">
                                <Globe size={13.5} strokeWidth={1.9} />
                                <span>{preset.code}</span>
                            </div>
                            <div className="oyiso-cf-country-info">
                                <div className="oyiso-cf-country-name">{preset.name}</div>
                                {Array.isArray(preset.tags) && preset.tags.length > 0 ? (
                                    <div className="oyiso-cf-country-tags">
                                        {preset.tags.map(tag => (
                                            <span key={tag} className="oyiso-cf-tag">{tag}</span>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                            <Switch.Root
                                className="oyiso-switch"
                                checked={active}
                                aria-label={`启用${preset.name}结账预设`}
                                onCheckedChange={next => toggleCountry(preset.code, next)}
                            >
                                <Switch.Thumb className="oyiso-switch-thumb" />
                            </Switch.Root>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
