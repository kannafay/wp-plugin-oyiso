import { useCallback, useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import { Combobox } from '@base-ui/react/combobox';
import { Input } from '@base-ui/react/input';
import { NumberField } from '@base-ui/react/number-field';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Switch } from '@base-ui/react/switch';
import { Tabs } from '@base-ui/react/tabs';
import { ArrowDown, ArrowUp, Check, ChevronDown, Eye, EyeOff, Minus, Plus, Trash2, X } from 'lucide-react';
import { SettingsCascader, SettingsCheckbox, SettingsSelect } from './form-controls';
import { RichEditor } from './rich-editor';
import { OverlayScrollBox } from './scrollbar';
import { SettingAfterWidget, SettingWidget } from './settings-widgets';

const text = value => value === true ? '1' : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const checked = value => value === true || value === 'true' || value === '1' || value === 1;
const notifyChange = element => element?.dispatchEvent(new Event('change', { bubbles: true }));

function readDependencyValue(form, name) {
    if (!form || !name) return '';
    if (form.elements && typeof form.elements.namedItem === 'function') {
        const item = form.elements.namedItem(name);
        if (item && 'value' in item) return item.value ?? '';
    }
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(name)
        : name.replace(/["\\]/g, '\\$&');
    const checkedRadio = form.querySelector?.(`input[type="radio"][name="${escaped}"]:checked`);
    if (checkedRadio) return checkedRadio.value ?? '';
    return form.querySelector?.(`[name="${escaped}"]`)?.value ?? '';
}

const rowMotionState = new WeakMap();
const childrenMotionState = new WeakMap();

function readPx(value) {
    const num = Number.parseFloat(value);
    return Number.isFinite(num) ? num : 0;
}

function stopRowMotion(row) {
    const prev = rowMotionState.get(row);
    if (!prev) return null;
    rowMotionState.delete(row);
    prev.anim.cancel();
    row.style.overflow = '';
    return prev;
}

function animateDependentRow(row, visible, form) {
    const existing = rowMotionState.get(row);
    const computed = window.getComputedStyle?.(row);
    const curHeight = existing ? row.getBoundingClientRect().height : 0;
    const curPadTop = existing && computed ? readPx(computed.paddingTop) : 0;
    const curPadBottom = existing && computed ? readPx(computed.paddingBottom) : 0;
    const curMarginTop = existing && computed ? readPx(computed.marginTop) : 0;
    const curMarginBottom = existing && computed ? readPx(computed.marginBottom) : 0;
    const curBorderTop = existing && computed ? readPx(computed.borderTopWidth) : 0;
    const curBorderBottom = existing && computed ? readPx(computed.borderBottomWidth) : 0;
    const curOpacity = existing && computed ? Number.parseFloat(computed.opacity || '1') : (visible ? 0 : 1);

    if (existing) {
        rowMotionState.delete(row);
        existing.anim.cancel();
    }

    if (visible) {
        row.classList.remove('oyiso-setting-dependent-hidden');
        row.style.overflow = '';
        const naturalStyle = window.getComputedStyle?.(row);
        const targetHeight = row.getBoundingClientRect().height;
        if (targetHeight <= 0) return;
        const targetPadTop = naturalStyle ? readPx(naturalStyle.paddingTop) : 0;
        const targetPadBottom = naturalStyle ? readPx(naturalStyle.paddingBottom) : 0;
        const targetMarginTop = naturalStyle ? readPx(naturalStyle.marginTop) : 0;
        const targetMarginBottom = naturalStyle ? readPx(naturalStyle.marginBottom) : 0;
        const targetBorderTop = naturalStyle ? readPx(naturalStyle.borderTopWidth) : 0;
        const targetBorderBottom = naturalStyle ? readPx(naturalStyle.borderBottomWidth) : 0;
        const startHeight = existing ? curHeight : 0;
        const startPadTop = existing ? curPadTop : 0;
        const startPadBottom = existing ? curPadBottom : 0;
        const startMarginTop = existing ? curMarginTop : 0;
        const startMarginBottom = existing ? curMarginBottom : 0;
        const startBorderTop = existing ? curBorderTop : 0;
        const startBorderBottom = existing ? curBorderBottom : 0;
        const startOpacity = existing && Number.isFinite(curOpacity) ? curOpacity : 0;

        row.style.overflow = 'hidden';
        const anim = row.animate(
            [
                {
                    height: `${startHeight}px`,
                    paddingTop: `${startPadTop}px`,
                    paddingBottom: `${startPadBottom}px`,
                    marginTop: `${startMarginTop}px`,
                    marginBottom: `${startMarginBottom}px`,
                    borderTopWidth: `${startBorderTop}px`,
                    borderBottomWidth: `${startBorderBottom}px`,
                    opacity: startOpacity,
                },
                {
                    height: `${targetHeight}px`,
                    paddingTop: `${targetPadTop}px`,
                    paddingBottom: `${targetPadBottom}px`,
                    marginTop: `${targetMarginTop}px`,
                    marginBottom: `${targetMarginBottom}px`,
                    borderTopWidth: `${targetBorderTop}px`,
                    borderBottomWidth: `${targetBorderBottom}px`,
                    opacity: 1,
                },
            ],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        const entry = { anim, direction: 'show' };
        rowMotionState.set(row, entry);
        const cleanup = () => {
            if (rowMotionState.get(row) === entry) {
                rowMotionState.delete(row);
                row.style.overflow = '';
            }
        };
        anim.addEventListener('finish', cleanup, { once: true });
        anim.addEventListener('cancel', cleanup, { once: true });
        form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
        return;
    }

    const startHeight = existing ? curHeight : row.getBoundingClientRect().height;
    if (startHeight <= 0) {
        row.classList.add('oyiso-setting-dependent-hidden');
        row.style.overflow = '';
        return;
    }
    const startPadTop = existing ? curPadTop : (computed ? readPx(computed.paddingTop) : 0);
    const startPadBottom = existing ? curPadBottom : (computed ? readPx(computed.paddingBottom) : 0);
    const startMarginTop = existing ? curMarginTop : (computed ? readPx(computed.marginTop) : 0);
    const startMarginBottom = existing ? curMarginBottom : (computed ? readPx(computed.marginBottom) : 0);
    const startBorderTop = existing ? curBorderTop : (computed ? readPx(computed.borderTopWidth) : 0);
    const startBorderBottom = existing ? curBorderBottom : (computed ? readPx(computed.borderBottomWidth) : 0);
    const startOpacity = existing && Number.isFinite(curOpacity) ? curOpacity : 1;

    row.style.overflow = 'hidden';
    const anim = row.animate(
        [
            {
                height: `${startHeight}px`,
                paddingTop: `${startPadTop}px`,
                paddingBottom: `${startPadBottom}px`,
                marginTop: `${startMarginTop}px`,
                marginBottom: `${startMarginBottom}px`,
                borderTopWidth: `${startBorderTop}px`,
                borderBottomWidth: `${startBorderBottom}px`,
                opacity: startOpacity,
            },
            {
                height: '0px',
                paddingTop: '0px',
                paddingBottom: '0px',
                marginTop: '0px',
                marginBottom: '0px',
                borderTopWidth: '0px',
                borderBottomWidth: '0px',
                opacity: 0,
            },
        ],
        { duration: 190, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
    );
    const entry = { anim, direction: 'hide' };
    rowMotionState.set(row, entry);
    anim.addEventListener('finish', () => {
        if (rowMotionState.get(row) === entry) {
            rowMotionState.delete(row);
            row.classList.add('oyiso-setting-dependent-hidden');
            row.style.overflow = '';
        }
    }, { once: true });
    anim.addEventListener('cancel', () => {
        if (rowMotionState.get(row) === entry) {
            rowMotionState.delete(row);
            row.style.overflow = '';
        }
    }, { once: true });
    form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
}

function stopChildrenMotion(container) {
    const prev = childrenMotionState.get(container);
    if (!prev) return;
    childrenMotionState.delete(container);
    prev.anim.cancel();
}

function animateChildrenMargin(container, hasVisible, form) {
    const existing = childrenMotionState.get(container);
    const computed = window.getComputedStyle?.(container);
    const curMarginTop = existing && computed ? readPx(computed.marginTop) : (hasVisible ? 0 : null);

    if (existing) {
        childrenMotionState.delete(container);
        existing.anim.cancel();
    }

    if (hasVisible) {
        container.classList.remove('oyiso-setting-children-empty');
        const naturalStyle = window.getComputedStyle?.(container);
        const targetMarginTop = naturalStyle ? readPx(naturalStyle.marginTop) : 0;
        if (targetMarginTop <= 0) return;
        const startMarginTop = existing ? curMarginTop : 0;
        const anim = container.animate(
            [
                { marginTop: `${startMarginTop}px` },
                { marginTop: `${targetMarginTop}px` },
            ],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        const entry = { anim, direction: 'show' };
        childrenMotionState.set(container, entry);
        const cleanup = () => {
            if (childrenMotionState.get(container) === entry) {
                childrenMotionState.delete(container);
            }
        };
        anim.addEventListener('finish', cleanup, { once: true });
        anim.addEventListener('cancel', cleanup, { once: true });
        form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
        return;
    }

    const startMarginTop = existing ? curMarginTop : (computed ? readPx(computed.marginTop) : 0);
    if (startMarginTop <= 0) {
        container.classList.add('oyiso-setting-children-empty');
        return;
    }
    const anim = container.animate(
        [
            { marginTop: `${startMarginTop}px` },
            { marginTop: '0px' },
        ],
        { duration: 190, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }
    );
    const entry = { anim, direction: 'hide' };
    childrenMotionState.set(container, entry);
    anim.addEventListener('finish', () => {
        if (childrenMotionState.get(container) === entry) {
            childrenMotionState.delete(container);
            container.classList.add('oyiso-setting-children-empty');
        }
    }, { once: true });
    anim.addEventListener('cancel', () => {
        if (childrenMotionState.get(container) === entry) {
            childrenMotionState.delete(container);
        }
    }, { once: true });
    form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
}

export function syncSettingDependencies(scope, form = scope?.closest?.('form') || scope, options = null) {
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    const onReveal = typeof options === 'function' ? options : options?.onReveal || null;
    const shouldAnimate = typeof options === 'object' && options !== null ? !!options.animate : false;
    const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const rows = [...scope.querySelectorAll('[data-setting-when]')];
    const evaluations = rows.map(row => {
        const rules = JSON.parse(row.dataset.settingWhen);
        const motion = rowMotionState.get(row);
        const wasHidden = row.classList.contains('oyiso-setting-dependent-hidden') || motion?.direction === 'hide';
        const visible = rules.every(([name, operator, expected]) => {
            const value = readDependencyValue(form, name);
            let equal = String(value) === String(expected);
            if (expected === true || expected === 'true') equal = ['true', '1'].includes(String(value));
            if (expected === false || expected === 'false') equal = ['', '0', 'false'].includes(String(value));
            return operator === '!=' ? !equal : equal;
        });
        return { row, wasHidden, visible, changed: visible !== !wasHidden };
    });

    const changingRows = new Set(evaluations.filter(item => item.changed).map(item => item.row));
    const evalByRow = new Map(evaluations.map(item => [item.row, item]));

    const hasBlockedAncestor = row => {
        let ancestor = row.parentElement?.closest?.('[data-setting-when]');
        while (ancestor) {
            if (changingRows.has(ancestor)) return true;
            const ancestorEval = evalByRow.get(ancestor);
            if (ancestorEval && !ancestorEval.visible) return true;
            if (!ancestorEval && ancestor.classList.contains('oyiso-setting-dependent-hidden')) return true;
            ancestor = ancestor.parentElement?.closest?.('[data-setting-when]');
        }
        return false;
    };

    const deferredAnimate = [];

    // Pass 1: apply instant changes first (including nested children inside a changing/hidden ancestor)
    // so outer ancestors measure their exact final height before animating.
    for (const item of evaluations) {
        if (!item.changed) continue;
        const { row, visible, wasHidden } = item;
        const inVisibleSection = !row.closest?.('[data-section-id][hidden]') && !row.closest?.('.oyiso-settings-tab-content[hidden]');
        const canAnimate = shouldAnimate && !reducedMotion && inVisibleSection && !hasBlockedAncestor(row) && typeof row.animate === 'function';
        if (canAnimate) {
            deferredAnimate.push(item);
            continue;
        }
        stopRowMotion(row);
        row.classList.toggle('oyiso-setting-dependent-hidden', !visible);
        if (onReveal && visible && wasHidden) onReveal(row);
    }

    const childContainers = [...scope.querySelectorAll('.oyiso-setting-children')];
    const showContainers = [];
    const hideContainers = [];
    for (const container of childContainers) {
        const directChildren = [...container.children].filter(el => el.classList?.contains('oyiso-setting'));
        const hasVisible = directChildren.some(child => {
            if (child.classList.contains('hidden') || child.hasAttribute('hidden')) return false;
            const ev = evalByRow.get(child);
            if (ev) return ev.visible;
            const motion = rowMotionState.get(child);
            if (motion) return motion.direction === 'show';
            return !child.classList.contains('oyiso-setting-dependent-hidden');
        });
        const containerMotion = childrenMotionState.get(container);
        const wasEmpty = container.classList.contains('oyiso-setting-children-empty') || containerMotion?.direction === 'hide';
        if (hasVisible === !wasEmpty) continue;

        const parentSetting = container.closest?.('[data-setting-when]');
        const parentBlocked = parentSetting && (
            changingRows.has(parentSetting)
            || hasBlockedAncestor(parentSetting)
            || parentSetting.classList.contains('oyiso-setting-dependent-hidden')
        );
        const inVisibleSection = !container.closest?.('[data-section-id][hidden]') && !container.closest?.('.oyiso-settings-tab-content[hidden]');
        const canAnimate = shouldAnimate && !reducedMotion && inVisibleSection && !parentBlocked && typeof container.animate === 'function';
        if (canAnimate) {
            if (hasVisible) showContainers.push(container);
            else hideContainers.push(container);
        } else {
            stopChildrenMotion(container);
            container.classList.toggle('oyiso-setting-children-empty', !hasVisible);
        }
    }

    // Pass 2: reveal expanding child containers first so nested rows can measure natural heights,
    // animate rows, then collapse emptying child containers.
    for (const container of showContainers) {
        animateChildrenMargin(container, true, form);
    }
    for (const { row, visible, wasHidden } of deferredAnimate) {
        animateDependentRow(row, visible, form);
        if (onReveal && visible && wasHidden) onReveal(row);
    }
    for (const container of hideContainers) {
        animateChildrenMargin(container, false, form);
    }
}

const WARNING_SWITCH_IDS = new Set([
    'oyiso_wc_checkout_maintenance_enabled',
    'oyiso_wc_shipping_maintenance_enabled',
    'agent_write_tools',
]);

export function useSlidingThumb(rootRef, activeSelector, dependencyKey) {
    const measuredRef = useRef({ ready: false, left: 0, width: 0 });
    const armFramesRef = useRef({ first: 0, second: 0 });
    const [thumb, setThumb] = useState({ left: 0, width: 0, ready: false, animate: false });

    const cancelArm = useCallback(() => {
        if (armFramesRef.current.first) {
            cancelAnimationFrame(armFramesRef.current.first);
            armFramesRef.current.first = 0;
        }
        if (armFramesRef.current.second) {
            cancelAnimationFrame(armFramesRef.current.second);
            armFramesRef.current.second = 0;
        }
    }, []);

    const armTransition = useCallback(() => {
        cancelArm();
        if (typeof requestAnimationFrame !== 'function') {
            setThumb(prev => (prev.ready && !prev.animate ? { ...prev, animate: true } : prev));
            return;
        }
        armFramesRef.current.first = requestAnimationFrame(() => {
            armFramesRef.current.first = 0;
            armFramesRef.current.second = requestAnimationFrame(() => {
                armFramesRef.current.second = 0;
                setThumb(prev => (prev.ready && !prev.animate ? { ...prev, animate: true } : prev));
            });
        });
    }, [cancelArm]);

    const syncThumb = useCallback(allowAnimate => {
        const root = rootRef.current;
        if (!root) return;
        const active = root.querySelector(activeSelector);
        if (!active) {
            measuredRef.current = { ready: false, left: 0, width: 0 };
            cancelArm();
            setThumb(prev => (prev.ready ? { ...prev, ready: false, animate: false } : prev));
            return;
        }
        const left = active.offsetLeft;
        const width = active.offsetWidth;
        if (width <= 0) return;

        const last = measuredRef.current;
        const unchanged = last.ready && last.left === left && last.width === width;
        const shouldAnimate = allowAnimate && last.ready;
        measuredRef.current = { ready: true, left, width };

        if (unchanged) {
            if (shouldAnimate) {
                cancelArm();
                setThumb(prev => (prev.ready && !prev.animate ? { ...prev, animate: true } : prev));
            }
            return;
        }

        setThumb({ left, width, ready: true, animate: shouldAnimate });
        if (shouldAnimate) {
            cancelArm();
        } else {
            armTransition();
        }
    }, [rootRef, activeSelector, armTransition, cancelArm]);

    useLayoutEffect(() => {
        syncThumb(true);
    }, [dependencyKey, syncThumb]);

    useEffect(() => {
        const root = rootRef.current;
        if (!root || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(() => syncThumb(false));
        observer.observe(root);
        return () => observer.disconnect();
    }, [rootRef, syncThumb]);

    useEffect(() => cancelArm, [cancelArm]);

    return thumb;
}

function propsFor(field) {
    const attrs = field.attributes || {};
    return {
        id: field.key,
        name: field.name,
        autoComplete: attrs.autocomplete,
        spellCheck: attrs.spellcheck === undefined ? undefined : attrs.spellcheck !== 'false',
        placeholder: attrs.placeholder ?? field.placeholder,
        maxLength: attrs.maxlength,
        min: attrs.min ?? field.min,
        max: attrs.max ?? field.max,
        step: attrs.step ?? field.step,
        rows: attrs.rows,
        disabled: attrs.disabled !== undefined,
        'aria-describedby': field.desc ? field.key + '-desc' : undefined,
        'aria-labelledby': field.title ? field.key + '-label' : undefined,
    };
}

function Toggle({ field, onToggleChange, revertEpoch = 0 }) {
    const preference = Object.hasOwn(field.attributes || {}, 'data-agent-launcher-preference');
    const [on, setOn] = useState(() => checked(field.value));
    const [available, setAvailable] = useState(!preference);
    const input = useRef(null);
    const lastRevert = useRef(revertEpoch);
    const tone = WARNING_SWITCH_IDS.has(field.id) ? 'warning' : 'default';

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        if (!preference) {
            const next = checked(field.value);
            if (on !== next) setOn(next);
        }
    }

    useEffect(() => {
        if (!preference) return;
        function sync(detail) {
            if (!detail) return;
            setOn(detail.showLauncher);
            setAvailable(detail.enabled);
        }
        const listener = event => sync(event.detail);
        document.addEventListener('oyiso-launcher-preference', listener);
        sync(window.oyisoAgentShell?.getSnapshot());
        return () => document.removeEventListener('oyiso-launcher-preference', listener);
    }, [preference]);

    function toggle(next) {
        if (preference) {
            document.dispatchEvent(new CustomEvent('oyiso-launcher-preference-change', { detail: next }));
            return;
        }
        setOn(next);
        input.current.value = next ? '1' : '0';
        notifyChange(input.current);
        onToggleChange?.(next);
    }

    return (
        <div className="oyiso-setting-toggle">
            <Switch.Root
                id={field.key}
                className="oyiso-switch"
                data-tone={tone}
                checked={on}
                disabled={!available}
                aria-labelledby={field.key + '-label'}
                aria-describedby={[field.label && field.key + '-note', field.desc && field.key + '-desc'].filter(Boolean).join(' ') || undefined}
                data-agent-launcher-preference={preference ? '' : undefined}
                onCheckedChange={toggle}
            >
                <Switch.Thumb className="oyiso-switch-thumb" />
            </Switch.Root>
            {!preference ? <input ref={input} type="hidden" name={field.name} value={on ? '1' : '0'} readOnly /> : null}
            {field.label ? <span className="oyiso-switch-label" id={field.key + '-note'}>{field.label}</span> : null}
        </div>
    );
}

function choicesFor(field) {
    return Object.entries(field.options || {}).flatMap(([value, label]) => {
        if (label && typeof label === 'object') {
            if (Object.hasOwn(label, 'label')) {
                return [{ value, label: String(label.label), desc: label.desc ? String(label.desc) : '' }];
            }
            return Object.entries(label).map(([key, name]) => ({ value: key, label: String(name), desc: '' }));
        }
        return [{ value, label: String(label), desc: '' }];
    });
}

function SingleSelect({ field, revertEpoch = 0 }) {
    const items = choicesFor(field);
    const initial = text(field.value);
    if (initial && !items.some(item => item.value === initial)) {
        items.unshift({ value: initial, label: initial });
    }
    if (field.placeholder && !items.some(item => item.value === '')) {
        items.unshift({ value: '', label: field.placeholder });
    }

    const props = propsFor(field);
    const resolvedInitial = items.some(item => item.value === initial) ? initial : items[0]?.value;
    const [value, setValue] = useState(() => resolvedInitial);
    const input = useRef(null);
    const lastRevert = useRef(revertEpoch);
    const disabled = props.disabled || !items.length;

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        if (value !== resolvedInitial) setValue(resolvedInitial);
    }

    return (
        <>
            <SettingsSelect
                id={props.id}
                items={items}
                value={value ?? null}
                disabled={disabled}
                searchable={items.length > 10}
                searchPlaceholder={field.settings?.search_placeholder || '搜索选项…'}
                emptyLabel={field.settings?.no_results_text || '没有匹配的选项'}
                aria-labelledby={props['aria-labelledby']}
                aria-describedby={props['aria-describedby']}
                onValueChange={next => {
                    setValue(next);
                    input.current.value = next ?? '';
                    notifyChange(input.current);
                }}
            />
            <input ref={input} type="hidden" name={field.name} value={value ?? ''} disabled={disabled} readOnly />
        </>
    );
}

function normalizeCascaderGroups(options) {
    if (!options || typeof options !== 'object') return [];
    if (Array.isArray(options)) {
        return options
            .filter(group => group && typeof group === 'object' && Array.isArray(group.children) && group.children.length > 0)
            .map(group => ({
                value: String(group.value ?? group.label ?? ''),
                label: String(group.label ?? group.value ?? ''),
                children: group.children
                    .filter(child => child && typeof child === 'object')
                    .map(child => ({
                        value: String(child.value ?? ''),
                        label: String(child.label ?? child.value ?? ''),
                        meta: child.meta ? String(child.meta) : '',
                    })),
            }))
            .filter(group => group.children.length > 0);
    }
    return Object.entries(options)
        .filter(([, children]) => children && typeof children === 'object')
        .map(([groupLabel, children]) => ({
            value: groupLabel,
            label: groupLabel,
            children: Object.entries(children).map(([value, label]) => ({
                value,
                label: String(label),
                meta: '',
            })),
        }))
        .filter(group => group.children.length > 0);
}

function CascaderField({ field, revertEpoch = 0 }) {
    const groups = normalizeCascaderGroups(field.options);
    const props = propsFor(field);
    const initial = text(field.value);
    const [value, setValue] = useState(() => initial);
    const input = useRef(null);
    const lastRevert = useRef(revertEpoch);

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        if (value !== initial) setValue(initial);
    }

    return (
        <>
            <SettingsCascader
                id={props.id}
                groups={groups}
                value={value}
                placeholder={field.placeholder || '请选择'}
                emptyLabel={field.settings?.no_results_text || '暂无可选项'}
                disabled={props.disabled}
                aria-labelledby={props['aria-labelledby']}
                aria-describedby={props['aria-describedby']}
                onValueChange={next => {
                    const resolved = next ?? '';
                    setValue(resolved);
                    input.current.value = resolved;
                    notifyChange(input.current);
                }}
            />
            <input ref={input} type="hidden" name={field.name} value={value} disabled={props.disabled} readOnly />
        </>
    );
}

function ChoiceField({ field, revertEpoch = 0 }) {
    const multiple = field.type === 'checkbox';
    const disabled = propsFor(field).disabled;
    const options = choicesFor(field);
    const rawInitialList = Array.isArray(field.value) ? field.value.map(text) : [text(field.value)];
    const initialList = !multiple && options.length && !options.some(option => option.value === (rawInitialList[0] ?? ''))
        ? [options[0].value]
        : rawInitialList;
    const [selected, setSelected] = useState(() => initialList);
    const lastRevert = useRef(revertEpoch);

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        setSelected(initialList);
    }

    const cardMode = !multiple && options.some(option => option.desc);
    const inline = field.inline ?? (field.type === 'button_set' && !cardMode);
    const className = cardMode
        ? 'oyiso-radio-cards' + (inline ? ' is-inline' : '')
        : 'oyiso-choice-list' + (inline ? ' is-inline' : '');
    const groupLabel = field.key + '-label';
    const choices = options.map(({ value, label, desc }, index) => {
        const id = index === 0 ? field.key : field.key + '-option-' + index;
        const isChecked = multiple ? selected.includes(value) : (selected[0] ?? '') === value;
        if (cardMode) {
            return (
                <label
                    className="oyiso-radio-card"
                    data-checked={isChecked ? 'true' : undefined}
                    data-disabled={disabled ? 'true' : undefined}
                    key={value}
                    htmlFor={id}
                >
                    <Radio.Root id={id} className="oyiso-choice-radio" value={value} aria-label={label}>
                        <Radio.Indicator className="oyiso-choice-radio-indicator" />
                    </Radio.Root>
                    <span className="oyiso-radio-card-content">
                        <span className="oyiso-radio-card-title">{label}</span>
                        {desc ? <span className="oyiso-radio-card-desc">{desc}</span> : null}
                    </span>
                </label>
            );
        }
        return (
            <label className="oyiso-setting-choice" key={value} htmlFor={id}>
                {multiple ? (
                    <SettingsCheckbox
                        id={id}
                        name={field.name + '[]'}
                        value={value}
                        checked={isChecked}
                        onCheckedChange={next => {
                            setSelected(prev => (next
                                ? (prev.includes(value) ? prev : [...prev, value])
                                : prev.filter(item => item !== value)));
                        }}
                        disabled={disabled}
                        aria-label={label}
                    />
                ) : (
                    <Radio.Root id={id} className="oyiso-choice-radio" value={value} aria-label={label}>
                        <Radio.Indicator className="oyiso-choice-radio-indicator" />
                    </Radio.Root>
                )}
                <span>{label}</span>
            </label>
        );
    });
    return multiple ? (
        <div className={className} role="group" aria-labelledby={groupLabel}>
            <input type="hidden" name={field.name} value="" disabled={disabled} />
            {choices}
        </div>
    ) : (
        <RadioGroup
            className={className}
            name={field.name}
            aria-labelledby={groupLabel}
            value={selected[0] ?? ''}
            onValueChange={next => setSelected([text(next)])}
            disabled={disabled}
        >
            {choices}
        </RadioGroup>
    );
}

function NumericField({ field, props }) {
    const input = useRef(null);
    const stored = text(field.value);
    const number = stored === '' ? undefined : Number(stored);
    return (
        <div className="oyiso-setting-input">
            <NumberField.Root
                id={props.id}
                name={props.name}
                defaultValue={Number.isFinite(number) ? number : undefined}
                min={props.min === undefined ? undefined : Number(props.min)}
                max={props.max === undefined ? undefined : Number(props.max)}
                step={props.step === 'any' ? 'any' : Number(props.step) || 1}
                disabled={props.disabled}
                inputRef={input}
                allowOutOfRange
                onValueChange={() => queueMicrotask(() => notifyChange(input.current))}
            >
                <NumberField.Group className="oyiso-settings-number">
                    <NumberField.Decrement aria-label="减小数值"><Minus size={14} strokeWidth={2} aria-hidden="true" /></NumberField.Decrement>
                    <NumberField.Input aria-labelledby={props['aria-labelledby']} aria-describedby={props['aria-describedby']} />
                    <NumberField.Increment aria-label="增大数值"><Plus size={14} strokeWidth={2} aria-hidden="true" /></NumberField.Increment>
                </NumberField.Group>
            </NumberField.Root>
            {field.unit ? <span className="oyiso-setting-unit">{field.unit}</span> : null}
        </div>
    );
}

function MultiSelect({ field }) {
    const items = choicesFor(field);
    const initial = Array.isArray(field.value) ? field.value.map(text) : [text(field.value)];
    const values = new Set(initial.filter(Boolean));
    const [selected, setSelected] = useState(() => [...values].map(value => items.find(item => item.value === value) || { value, label: value }));
    const hidden = useRef(null);
    const chipsRef = useRef(null);
    return (
        <Combobox.Root
            items={items}
            value={selected}
            multiple
            itemToStringLabel={item => item.label}
            isItemEqualToValue={(a, b) => a.value === b.value}
            onValueChange={next => {
                setSelected(next);
                notifyChange(hidden.current);
            }}
        >
            <input ref={hidden} type="hidden" name={field.name} value="" />
            {selected.map(item => <input key={item.value} type="hidden" name={field.name + '[]'} value={item.value} />)}
            <Combobox.Chips ref={chipsRef} className="oyiso-combobox">
                {selected.map(item => (
                    <Combobox.Chip key={item.value} className="oyiso-combobox-chip" aria-label={item.label}>
                        <span>{item.label}</span>
                        <Combobox.ChipRemove aria-label={'移除' + item.label}><X size={13} strokeWidth={2} aria-hidden="true" /></Combobox.ChipRemove>
                    </Combobox.Chip>
                ))}
                <Combobox.Input
                    id={field.key}
                    className="oyiso-combobox-input"
                    aria-labelledby={field.key + '-label'}
                    placeholder={selected.length ? undefined : field.placeholder || '搜索并选择'}
                />
                <Combobox.Trigger className="oyiso-combobox-trigger" aria-label="显示选项">
                    <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
                </Combobox.Trigger>
            </Combobox.Chips>
            <Combobox.Portal>
                <Combobox.Positioner anchor={chipsRef} align="start" className="oyiso-settings-popup-positioner" sideOffset={6} collisionPadding={8}>
                    <Combobox.Popup className="oyiso-settings-options oyiso-settings-options-scroll">
                        <OverlayScrollBox className="oyiso-select-scroll" viewportClassName="oyiso-select-scroll-viewport" contentClassName="oyiso-select-scroll-content">
                            <Combobox.Empty className="oyiso-settings-empty">{field.settings?.no_results_text || '没有匹配的选项'}</Combobox.Empty>
                            <Combobox.List>
                                {item => (
                                    <Combobox.Item key={item.value} value={item} className="oyiso-combobox-option">
                                        <span>{item.label}</span>
                                        <Combobox.ItemIndicator><Check size={14} strokeWidth={2.2} aria-hidden="true" /></Combobox.ItemIndicator>
                                    </Combobox.Item>
                                )}
                            </Combobox.List>
                        </OverlayScrollBox>
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
    );
}

function CodeEditor({ field, config }) {
    const element = useRef(null);
    const settingsRef = useRef({ fieldSettings: field.settings, codeEditor: config.codeEditor });
    settingsRef.current = { fieldSettings: field.settings, codeEditor: config.codeEditor };
    useLayoutEffect(() => {
        const textarea = element.current;
        const { codeEditor, fieldSettings } = settingsRef.current;
        if (!codeEditor || !window.wp?.codeEditor || !textarea) return;
        const editor = window.wp.codeEditor.initialize(textarea, {
            ...codeEditor,
            codemirror: {
                ...codeEditor.codemirror,
                lineWrapping: true,
                ...fieldSettings,
            },
        }).codemirror;
        function update() {
            editor.save();
            notifyChange(textarea);
        }
        function refresh() {
            if (textarea.closest('[data-section-id]:not([hidden])')) requestAnimationFrame(() => editor.refresh());
        }
        editor.on('change', update);
        document.addEventListener('oyiso-settings-section', refresh);
        refresh();
        return () => {
            document.removeEventListener('oyiso-settings-section', refresh);
            editor.off('change', update);
            if (textarea.parentNode) {
                editor.toTextArea();
            } else {
                editor.getWrapperElement?.()?.remove();
            }
        };
    }, [field.key]);
    return (
        <div className="oyiso-code-editor-wrap">
            <textarea ref={element} {...propsFor(field)} className="oyiso-code-textarea" defaultValue={text(field.value)} rows={12} />
        </div>
    );
}

export function conditions(dependency, scope) {
    if (!dependency?.length) return [];
    if (Array.isArray(dependency[0])) return dependency.map(([id, operator, value]) => [scope + '[' + id + ']', operator, value]);
    const [id, operator, value] = dependency;
    return [[scope + '[' + id + ']', operator, value]];
}

function isSelectableTabbedSchema(source) {
    return source?.type === 'tabbed'
        && Boolean(source.id)
        && Array.isArray(source.tabs)
        && source.tabs.length > 0
        && source.tabs.every(tab => tab && tab.value !== undefined && tab.value !== null && String(tab.value) !== '');
}

function GroupTabbedField({ keyId, name, tabs, value, renderTabFields }) {
    const values = tabs.map(tab => String(tab.value));
    const resolveIndex = val => {
        const found = values.indexOf(String(val ?? ''));
        return found >= 0 ? found : 0;
    };
    const [active, setActive] = useState(() => resolveIndex(value));
    const displayedTab = useRef(active);
    const listRef = useRef(null);
    const inputRef = useRef(null);
    const panelsWrapRef = useRef(null);
    const animStateRef = useRef({ height: null, enter: null, exit: null, exitingPanel: null });
    const thumb = useSlidingThumb(listRef, '[aria-selected="true"]', active);

    const handleChange = nextIndex => {
        setActive(nextIndex);
        if (inputRef.current) {
            inputRef.current.value = values[nextIndex] ?? '';
            notifyChange(inputRef.current);
        }
    };

    useLayoutEffect(() => {
        const panelsWrap = panelsWrapRef.current;
        if (!panelsWrap) return undefined;
        const panels = [...panelsWrap.querySelectorAll(':scope > [data-settings-tab="' + keyId + '"]')];
        const byIndex = index => panels.find(panel => Number(panel.dataset.tabIndex) === index) || null;
        const state = animStateRef.current;
        const shownIndex = displayedTab.current;
        const shownPanel = byIndex(shownIndex);
        const nextPanel = byIndex(active);
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const canAnimate = !reducedMotion
            && shownIndex !== active
            && shownPanel !== null
            && nextPanel !== null
            && typeof panelsWrap.animate === 'function'
            && typeof nextPanel.animate === 'function'
            && typeof shownPanel.animate === 'function';

        const clearExitingStyles = panel => {
            if (!panel) return;
            panel.style.position = '';
            panel.style.inset = '';
            panel.style.width = '';
            panel.style.pointerEvents = '';
        };

        const fromHeight = canAnimate ? panelsWrap.getBoundingClientRect().height : 0;

        if (state.height) {
            const anim = state.height;
            state.height = null;
            anim.cancel();
        }
        if (state.exit) {
            const anim = state.exit;
            state.exit = null;
            anim.cancel();
        }
        if (state.enter) {
            const anim = state.enter;
            state.enter = null;
            anim.cancel();
        }
        if (state.exitingPanel) {
            clearExitingStyles(state.exitingPanel);
            state.exitingPanel.hidden = true;
            state.exitingPanel = null;
        }
        panelsWrap.style.overflow = '';

        if (!canAnimate) {
            for (const panel of panels) {
                clearExitingStyles(panel);
                panel.hidden = Number(panel.dataset.tabIndex) !== active;
            }
            displayedTab.current = active;
            return undefined;
        }

        const dir = active > shownIndex ? 1 : -1;
        const easing = 'cubic-bezier(0.32, 0.72, 0, 1)';

        for (const panel of panels) {
            clearExitingStyles(panel);
            const idx = Number(panel.dataset.tabIndex);
            panel.hidden = idx !== active && idx !== shownIndex;
        }
        shownPanel.style.position = 'absolute';
        shownPanel.style.inset = '0 0 auto 0';
        shownPanel.style.width = '100%';
        shownPanel.style.pointerEvents = 'none';
        state.exitingPanel = shownPanel;
        displayedTab.current = active;

        const toHeight = panelsWrap.getBoundingClientRect().height;
        panelsWrap.closest('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));

        if ((fromHeight > 0 || toHeight > 0) && Math.abs(toHeight - fromHeight) > 0.5) {
            panelsWrap.style.overflow = 'hidden';
            const heightAnim = panelsWrap.animate(
                [
                    { height: `${fromHeight}px` },
                    { height: `${toHeight}px` },
                ],
                { duration: 260, easing }
            );
            state.height = heightAnim;
            const clearHeight = () => {
                if (state.height === heightAnim) {
                    state.height = null;
                    panelsWrap.style.overflow = '';
                }
            };
            heightAnim.addEventListener('finish', clearHeight, { once: true });
            heightAnim.addEventListener('cancel', clearHeight, { once: true });
        }

        const exitAnim = shownPanel.animate(
            [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: `translate3d(${-dir * 16}px, 0, 0)` },
            ],
            { duration: 200, easing, fill: 'forwards' }
        );
        state.exit = exitAnim;
        const finishExit = () => {
            if (state.exit === exitAnim) {
                state.exit = null;
                clearExitingStyles(shownPanel);
                shownPanel.hidden = true;
                if (state.exitingPanel === shownPanel) state.exitingPanel = null;
                exitAnim.cancel();
            }
        };
        exitAnim.addEventListener('finish', finishExit, { once: true });

        const enterAnim = nextPanel.animate(
            [
                { opacity: 0, transform: `translate3d(${dir * 16}px, 0, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: 260, easing }
        );
        state.enter = enterAnim;
        const clearEnter = () => {
            if (state.enter === enterAnim) state.enter = null;
        };
        enterAnim.addEventListener('finish', clearEnter, { once: true });
        enterAnim.addEventListener('cancel', clearEnter, { once: true });

        return undefined;
    }, [active, keyId]);

    useEffect(() => () => {
        const state = animStateRef.current;
        if (state.height) { state.height.cancel(); state.height = null; }
        if (state.enter) { state.enter.cancel(); state.enter = null; }
        if (state.exit) { state.exit.cancel(); state.exit = null; }
        if (state.exitingPanel) {
            state.exitingPanel.style.position = '';
            state.exitingPanel.style.inset = '';
            state.exitingPanel.style.width = '';
            state.exitingPanel.style.pointerEvents = '';
            state.exitingPanel = null;
        }
        if (panelsWrapRef.current) panelsWrapRef.current.style.overflow = '';
    }, []);

    return (
        <>
            <div className="oyiso-settings-tabbar">
                <Tabs.Root value={active} onValueChange={handleChange}>
                    <input ref={inputRef} type="hidden" name={name} value={values[active] ?? ''} readOnly />
                    <Tabs.List ref={listRef} className="oyiso-segmented" aria-label="设置分组" activateOnFocus loopFocus>
                        {thumb.ready ? (
                            <span
                                aria-hidden="true"
                                className={'oyiso-segmented-slider' + (thumb.animate ? '' : ' is-instant')}
                                style={{
                                    width: `${thumb.width}px`,
                                    transform: `translate3d(${thumb.left}px, 0, 0)`,
                                }}
                            />
                        ) : null}
                        {tabs.map((tab, index) => (
                            <Tabs.Tab
                                key={tab.value}
                                id={keyId + '-tab-' + index}
                                value={index}
                                className="oyiso-segmented-item"
                                aria-controls={keyId + '-panel-' + index}
                            >
                                {tab.title ?? tab.value}
                            </Tabs.Tab>
                        ))}
                    </Tabs.List>
                </Tabs.Root>
            </div>
            <div ref={panelsWrapRef} className="oyiso-settings-tab-panels" data-settings-tab-panels={keyId}>
                {tabs.map((tab, index) => (
                    <div
                        key={tab.value}
                        className="oyiso-settings-tab-content"
                        id={keyId + '-panel-' + index}
                        role="tabpanel"
                        aria-labelledby={keyId + '-tab-' + index}
                        data-settings-tab={keyId}
                        data-tab-index={index}
                        hidden={index !== active}
                    >
                        {tab.desc ? <p className="oyiso-setting-description">{tab.desc}</p> : null}
                        {Array.isArray(tab.fields) && tab.fields.length ? (
                            <div className="oyiso-settings-nested-panel">
                                {renderTabFields(tab.fields)}
                            </div>
                        ) : null}
                    </div>
                ))}
            </div>
        </>
    );
}

function groupDependentFields(fields, scope) {
    const result = [];
    for (let i = 0; i < fields.length; i++) {
        const source = fields[i];
        const children = [];
        const canCollect = source?.id && (
            !['heading', 'callback', 'fieldset', 'tabbed', 'group'].includes(source.type)
            || isSelectableTabbedSchema(source)
        );
        if (canCollect) {
            const tracked = new Set([scope + '[' + source.id + ']']);
            for (let j = i + 1; j < fields.length; j++) {
                const candidate = fields[j];
                const conds = conditions(candidate?.dependency, scope);
                if (!conds.length || !conds.some(([name]) => tracked.has(name))) break;
                children.push(candidate);
                if (candidate.id) tracked.add(scope + '[' + candidate.id + ']');
            }
            i += children.length;
        }
        result.push({
            source,
            children: children.length ? groupDependentFields(children, scope) : [],
        });
    }
    return result;
}

function SecretInput({ field, props }) {
    const [visible, setVisible] = useState(false);
    const label = visible ? '隐藏密钥' : '显示密钥';
    return (
        <span className="oyiso-secret-input">
            <Input {...props} type={visible ? 'text' : 'password'} defaultValue={text(field.value)} />
            <button
                type="button"
                className="oyiso-secret-toggle"
                aria-label={label}
                aria-pressed={visible}
                title={label}
                onClick={() => setVisible(v => !v)}
            >
                {visible
                    ? <EyeOff size={16} strokeWidth={1.8} aria-hidden="true" />
                    : <Eye size={16} strokeWidth={1.8} aria-hidden="true" />}
            </button>
        </span>
    );
}

function GroupField({ field, config }) {
    const rows = field.value && typeof field.value === 'object' ? Object.values(field.value).filter(value => value && typeof value === 'object') : [];
    const sequence = useRef(rows.length);
    const marker = useRef(null);
    const itemRefs = useRef(new Map());
    const enteringKeysRef = useRef(new Set());
    const removingKeysRef = useRef(new Set());
    const removeTimersRef = useRef(new Map());
    const enterFrameRef = useRef(0);
    const flipRectsRef = useRef(null);
    const activeAnimsRef = useRef(new Set());
    const [items, setItems] = useState(() => rows.map((value, index) => ({ key: index, value })));
    const [titles, setTitles] = useState({});
    const [enabledMap, setEnabledMap] = useState({});
    const minimum = Number(field.min) || 0;
    const maximum = Number(field.max) || Infinity;
    const sectionTitle = field.accordion_title_prefix || field.title || '规则';
    const titleField = field.accordion_title_by?.[0];
    const enabledField = field.fields.find(source => source.id === 'enabled' && source.type === 'switcher');

    const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const trackAnim = anim => {
        if (!anim) return anim;
        activeAnimsRef.current.add(anim);
        const cleanup = () => activeAnimsRef.current.delete(anim);
        anim.addEventListener?.('finish', cleanup, { once: true });
        anim.addEventListener?.('cancel', cleanup, { once: true });
        return anim;
    };

    useEffect(() => () => {
        if (enterFrameRef.current && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(enterFrameRef.current);
            enterFrameRef.current = 0;
        }
        for (const timer of removeTimersRef.current.values()) clearTimeout(timer);
        removeTimersRef.current.clear();
        for (const anim of activeAnimsRef.current) anim.cancel?.();
        activeAnimsRef.current.clear();
        removingKeysRef.current.clear();
    }, []);

    useLayoutEffect(() => {
        const skipMotion = reducedMotion();

        // 1. FLIP glide for reordered items
        if (flipRectsRef.current) {
            const before = flipRectsRef.current;
            flipRectsRef.current = null;
            if (!skipMotion) {
                for (const [key, prevTop] of before.entries()) {
                    const el = itemRefs.current.get(key);
                    if (!el || typeof el.animate !== 'function') continue;
                    const deltaY = prevTop - el.getBoundingClientRect().top;
                    if (Math.abs(deltaY) > 0.5) {
                        trackAnim(el.animate(
                            [
                                { transform: `translate3d(0, ${deltaY}px, 0)` },
                                { transform: 'translate3d(0, 0, 0)' },
                            ],
                            { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                        ));
                    }
                }
            }
        }

        // 2. Sync dependencies and release grid-row enter state on next frame (0fr -> 1fr, zero height snap)
        if (enteringKeysRef.current.size > 0) {
            const addedKeys = [...enteringKeysRef.current];
            enteringKeysRef.current.clear();
            const ownerForm = marker.current?.closest?.('form') || null;
            let hasAnimatedEnter = false;
            for (const key of addedKeys) {
                const slot = itemRefs.current.get(key);
                if (!slot) continue;
                syncSettingDependencies(slot, ownerForm || slot);
                if (!skipMotion && slot.dataset.motion === 'enter') {
                    void slot.offsetHeight;
                    hasAnimatedEnter = true;
                }
            }
            if (hasAnimatedEnter) {
                ownerForm?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
                const releaseEnter = () => {
                    enterFrameRef.current = 0;
                    setItems(previous => (previous.some(item => item.entering)
                        ? previous.map(item => (item.entering ? { ...item, entering: false } : item))
                        : previous));
                };
                if (typeof requestAnimationFrame === 'function') {
                    if (enterFrameRef.current) cancelAnimationFrame(enterFrameRef.current);
                    enterFrameRef.current = requestAnimationFrame(releaseEnter);
                } else {
                    releaseEnter();
                }
            }
        }
    }, [items]);

    function add() {
        if (items.length >= maximum) return;
        const key = sequence.current++;
        enteringKeysRef.current.add(key);
        setItems(previous => [...previous, { key, value: {}, added: true, entering: !reducedMotion() }]);
        queueMicrotask(() => notifyChange(marker.current));
    }

    function remove(key) {
        if (removingKeysRef.current.has(key)) return;
        if (items.length - removingKeysRef.current.size <= minimum) return;

        const slot = itemRefs.current.get(key);
        if (!slot || reducedMotion()) {
            setItems(previous => (previous.length > minimum ? previous.filter(item => item.key !== key) : previous));
            queueMicrotask(() => notifyChange(marker.current));
            return;
        }

        removingKeysRef.current.add(key);
        marker.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));

        let finished = false;
        const complete = () => {
            if (finished) return;
            finished = true;
            slot.removeEventListener('transitionend', onEnd);
            slot.removeEventListener('transitioncancel', onEnd);
            const timer = removeTimersRef.current.get(key);
            if (timer) {
                clearTimeout(timer);
                removeTimersRef.current.delete(key);
            }
            removingKeysRef.current.delete(key);
            setItems(previous => (previous.length > minimum ? previous.filter(item => item.key !== key) : previous));
            queueMicrotask(() => notifyChange(marker.current));
        };
        const onEnd = event => {
            if (event.target === slot && event.propertyName === 'grid-template-rows') {
                complete();
            }
        };

        slot.addEventListener('transitionend', onEnd);
        slot.addEventListener('transitioncancel', onEnd);
        removeTimersRef.current.set(key, window.setTimeout(complete, 280));
        setItems(previous => previous.map(item => (item.key === key ? { ...item, exiting: true } : item)));
    }

    function move(index, offset) {
        const shifted = index + offset;
        if (shifted < 0 || shifted >= items.length) return;
        if (!reducedMotion()) {
            const snapshot = new Map();
            for (const [key, el] of itemRefs.current.entries()) {
                snapshot.set(key, el.getBoundingClientRect().top);
            }
            flipRectsRef.current = snapshot;
        }
        setItems(previous => {
            if (shifted < 0 || shifted >= previous.length) return previous;
            const next = [...previous];
            [next[index], next[shifted]] = [next[shifted], next[index]];
            return next;
        });
        queueMicrotask(() => notifyChange(marker.current));
    }

    return (
        <div className="oyiso-setting-group-list" data-setting-group={field.id}>
            <input type="hidden" ref={marker} name={field.name} value="" />
            {items.map((item, index) => {
                const scope = field.name + '[' + index + ']';
                const title = titles[item.key] ?? text(item.value[titleField]);
                const isEnabled = enabledField
                    ? (Object.hasOwn(enabledMap, item.key) ? enabledMap[item.key] : checked(item.value.enabled ?? enabledField.default))
                    : null;
                const motion = item.exiting ? 'exit' : item.entering ? 'enter' : undefined;
                return (
                    <div
                        className="oyiso-setting-group-slot"
                        data-motion={motion}
                        key={item.key}
                        ref={node => {
                            if (node) itemRefs.current.set(item.key, node);
                            else itemRefs.current.delete(item.key);
                        }}
                    >
                        <div className="oyiso-setting-group-slot-inner">
                            <div className="oyiso-setting-group-item">
                                <Collapsible.Root
                                    defaultOpen={!!item.added}
                                    onOpenChange={() => {
                                        marker.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
                                    }}
                                >
                                    <Collapsible.Trigger className="oyiso-setting-group-trigger">
                                        <ChevronDown size={14} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                        {enabledField ? (
                                            <span
                                                className="oyiso-badge"
                                                data-tone={isEnabled ? 'success' : 'neutral'}
                                                data-oyiso-channel-status=""
                                                aria-live="polite"
                                            >
                                                <span className="oyiso-badge-dot" aria-hidden="true" />
                                                {isEnabled ? '已启用' : '未启用'}
                                            </span>
                                        ) : null}
                                        <span>{title || sectionTitle + ' ' + (index + 1)}</span>
                                    </Collapsible.Trigger>
                                    <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                                        <div className="oyiso-settings-collapsible-clip">
                                            <div
                                                className="oyiso-setting-group-body"
                                                onInput={event => {
                                                    if (titleField && event.target.name === scope + '[' + titleField + ']') {
                                                        const value = event.target.value;
                                                        setTitles(previous => ({ ...previous, [item.key]: value }));
                                                    }
                                                }}
                                                onChange={event => {
                                                    if (enabledField && event.target.name === scope + '[enabled]') {
                                                        const next = checked(event.target.value);
                                                        setEnabledMap(previous => ({ ...previous, [item.key]: next }));
                                                    }
                                                }}
                                            >
                                                {(() => {
                                                    const renderNestedFields = nodes => nodes.map(({ source, children }) => {
                                                        const key = field.key + '-' + item.key + '-' + source.id;
                                                        const child = { ...source, key, name: scope + '[' + source.id + ']', value: item.value[source.id] ?? source.default };
                                                        const when = conditions(source.dependency, scope);
                                                        return (
                                                            <div
                                                                key={key}
                                                                className={'oyiso-setting oyiso-setting-' + child.type + ' ' + (child.class || '')}
                                                                data-setting-id={child.id}
                                                                data-setting-when={when.length ? JSON.stringify(when) : undefined}
                                                            >
                                                                <div className="oyiso-setting-title">
                                                                    <span id={key + '-label'} className="oyiso-setting-label">{child.title}</span>
                                                                </div>
                                                                <div className="oyiso-setting-body">
                                                                    {isSelectableTabbedSchema(source) ? (
                                                                        <GroupTabbedField
                                                                            keyId={key}
                                                                            name={child.name}
                                                                            tabs={source.tabs}
                                                                            value={child.value}
                                                                            renderTabFields={tabFields => renderNestedFields(groupDependentFields(tabFields, scope))}
                                                                        />
                                                                    ) : (
                                                                        <SettingControl
                                                                            field={child}
                                                                            config={config}
                                                                            scope={scope}
                                                                            onToggleChange={source.id === 'enabled'
                                                                                ? next => setEnabledMap(previous => ({ ...previous, [item.key]: next }))
                                                                                : undefined}
                                                                        />
                                                                    )}
                                                                    {child.after ? <div className="oyiso-setting-after" dangerouslySetInnerHTML={{ __html: child.after }} /> : null}
                                                                    {child.desc ? <p className="oyiso-setting-description" id={key + '-desc'}>{child.desc}</p> : null}
                                                                    {children.length ? (
                                                                        <div className="oyiso-setting-children">
                                                                            {renderNestedFields(children)}
                                                                        </div>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                        );
                                                    });
                                                    return renderNestedFields(groupDependentFields(field.fields, scope));
                                                })()}
                                            </div>
                                        </div>
                                    </Collapsible.Panel>
                                </Collapsible.Root>
                                <div className="oyiso-setting-group-actions">
                                    <button className="oyiso-settings-icon" type="button" aria-label="上移" title="上移" disabled={!index} onClick={() => move(index, -1)}>
                                        <ArrowUp size={15} strokeWidth={1.8} aria-hidden="true" />
                                    </button>
                                    <button className="oyiso-settings-icon" type="button" aria-label="下移" title="下移" disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                                        <ArrowDown size={15} strokeWidth={1.8} aria-hidden="true" />
                                    </button>
                                    <button className="oyiso-settings-icon" type="button" aria-label="删除规则" title="删除规则" disabled={items.length <= minimum} onClick={() => remove(item.key)}>
                                        <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })}
            <button className="button oyiso-setting-add" type="button" disabled={items.length >= maximum} onClick={add}>
                <Plus size={14} strokeWidth={2} aria-hidden="true" />{field.button_title || '新增规则'}
            </button>
        </div>
    );
}

function VariableChips({ variables, targetId, disabled = false }) {
    const entries = variables && typeof variables === 'object' ? Object.entries(variables) : [];
    if (!entries.length) return null;

    function insert(token) {
        if (disabled) return;
        const input = document.getElementById(targetId);
        if (!input || input.disabled || input.readOnly) return;
        const value = input.value ?? '';
        const start = typeof input.selectionStart === 'number' ? input.selectionStart : value.length;
        const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : value.length;
        const next = value.slice(0, start) + token + value.slice(end);
        const proto = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
        const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
        if (setter) setter.call(input, next);
        else input.value = next;
        const caret = start + token.length;
        input.focus();
        if (typeof input.setSelectionRange === 'function') {
            input.setSelectionRange(caret, caret);
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
        notifyChange(input);
    }

    return (
        <div className="oyiso-var-chips" role="group" aria-label="可用变量">
            <span className="oyiso-var-chips-label">可用变量：</span>
            {entries.map(([token, label]) => (
                <button
                    key={token}
                    type="button"
                    className="oyiso-var-chip"
                    disabled={disabled}
                    title={`点击插入 ${token}`}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => insert(token)}
                >
                    <code>{token}</code>
                    {label ? <span>{label}</span> : null}
                </button>
            ))}
        </div>
    );
}

export function SettingControl({ field, config, scope, onToggleChange, revertEpoch = 0 }) {
    const props = propsFor(field);
    let control;
    if (field.type === 'widget') {
        control = <SettingWidget field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'switcher') {
        control = <Toggle field={field} onToggleChange={onToggleChange} revertEpoch={revertEpoch} />;
    } else if (['checkbox', 'radio', 'button_set'].includes(field.type)) {
        control = <ChoiceField field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'group') {
        control = <GroupField field={field} config={config} />;
    } else if (field.type === 'wp_editor' || field.type === 'rich_editor') {
        control = <RichEditor field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'code_editor') {
        control = <CodeEditor field={field} config={config} />;
    } else if (field.type === 'textarea') {
        control = <textarea {...props} defaultValue={text(field.value)} rows={props.rows ?? 4} />;
    } else if (field.type === 'cascader') {
        control = <CascaderField field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'select') {
        control = field.multiple ? <MultiSelect field={field} /> : <SingleSelect field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'number') {
        control = <NumericField field={field} props={props} />;
    } else if (field.attributes?.type === 'password' || (field.class || '').includes('oyiso-secret-field')) {
        control = <SecretInput field={field} props={props} />;
    } else {
        control = (
            <span className="oyiso-setting-input">
                <Input {...props} type={field.attributes?.type || 'text'} defaultValue={text(field.value)} />
                {field.unit ? <span className="oyiso-setting-unit">{field.unit}</span> : null}
            </span>
        );
    }

    const hasVariables = field.variables && typeof field.variables === 'object' && Object.keys(field.variables).length > 0;
    if (!field.after_widget && !hasVariables) return control;
    return (
        <>
            {control}
            {hasVariables ? <VariableChips variables={field.variables} targetId={field.key} disabled={props.disabled} /> : null}
            {field.after_widget ? (
                <div className="oyiso-setting-after">
                    <SettingAfterWidget name={field.after_widget} scope={scope} />
                </div>
            ) : null}
        </>
    );
}
