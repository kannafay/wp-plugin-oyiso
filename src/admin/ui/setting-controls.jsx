import { useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import { Combobox } from '@base-ui/react/combobox';
import { Input } from '@base-ui/react/input';
import { NumberField } from '@base-ui/react/number-field';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Switch } from '@base-ui/react/switch';
import {
    ArrowDown,
    ArrowUp,
    Bell,
    Check,
    ChevronDown,
    Columns3,
    Cookie,
    Copy,
    Eye,
    EyeOff,
    File,
    FileText,
    Filter,
    Globe,
    Link2,
    List,
    LoaderCircle,
    Lock,
    MessageSquare,
    Minus,
    Package,
    Palette,
    PanelBottom,
    PanelTop,
    Plug,
    Plus,
    RefreshCw,
    Send,
    Settings,
    ShieldCheck,
    ShoppingCart,
    SlidersHorizontal,
    Trash2,
    X,
} from 'lucide-react';
import { SettingsCascader, SettingsCheckbox, SettingsSegmentedTabs, SettingsSelect, SettingsTooltip } from './form-controls';
import { CodeEditor } from './code-editor';
import { RichEditor, TokenTextInput, resolveFieldTokens } from './rich-editor';
import { OverlayScrollBox } from './scrollbar';
import { SettingAfterWidget, SettingWidget } from './settings-widgets';

const SETTINGS_TAB_ICONS = {
    'fas fa-thumbtack': FileText,
    'fas fa-box': Package,
    'fas fa-file': File,
    'fab fa-weixin': MessageSquare,
    'fab fa-telegram-plane': Send,
    'fa fa-bell': Bell,
    'fas fa-bell': Bell,
    'fa fa-shopping-cart': ShoppingCart,
    'fas fa-shopping-cart': ShoppingCart,
    'fas fa-link': Link2,
    'fas fa-columns': Columns3,
    'fas fa-cog': Settings,
    'fas fa-copy': Copy,
    'fas fa-sliders-h': SlidersHorizontal,
    'fas fa-palette': Palette,
    'fas fa-shield-alt': ShieldCheck,
    'fas fa-cookie-bite': Cookie,
    'fas fa-filter': Filter,
    'fas fa-lock': Lock,
    'fas fa-window-maximize': PanelTop,
    'fas fa-window-minimize': PanelBottom,
    'fas fa-globe': Globe,
    'fas fa-plug': Plug,
    'fas fa-list-ul': List,
};

export function renderSettingsTabIcon(icon) {
    if (!icon) return null;
    if (typeof icon !== 'string') return icon;
    const Icon = SETTINGS_TAB_ICONS[icon.trim()];
    return Icon ? <Icon size={13.5} strokeWidth={1.85} aria-hidden="true" /> : null;
}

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

function stopChildrenMotion(container, { applyPendingHide = false } = {}) {
    const prev = childrenMotionState.get(container);
    if (!prev) return null;
    childrenMotionState.delete(container);
    if (applyPendingHide && prev.direction === 'hide') {
        for (const child of prev.pendingHideRows || []) {
            child.classList.add('oyiso-setting-dependent-hidden');
        }
        for (const nested of prev.pendingHideContainers || []) {
            nested.classList.add('oyiso-setting-children-empty');
        }
        container.classList.add('oyiso-setting-children-empty');
    }
    container.style.overflow = '';
    prev.anim.cancel();
    return prev;
}

function animateDependentRowsBatch(items, form, onReveal) {
    if (!items.length) return;
    const showItems = [];
    const hideItems = [];
    for (const item of items) {
        if (item.visible) showItems.push(item);
        else hideItems.push(item);
    }

    let dispatched = false;

    // Show in two phases: reveal all newly-visible rows first so :nth-child / :nth-last-child
    // selectors settle on the true final visible set before measuring natural target heights.
    if (showItems.length) {
        const prepared = showItems.map(({ row, wasHidden }) => {
            const existing = rowMotionState.get(row);
            const computed = existing ? window.getComputedStyle?.(row) : null;
            const curHeight = existing ? row.getBoundingClientRect().height : 0;
            const curPadTop = existing && computed ? readPx(computed.paddingTop) : 0;
            const curPadBottom = existing && computed ? readPx(computed.paddingBottom) : 0;
            const curMarginTop = existing && computed ? readPx(computed.marginTop) : 0;
            const curMarginBottom = existing && computed ? readPx(computed.marginBottom) : 0;
            const curBorderTop = existing && computed ? readPx(computed.borderTopWidth) : 0;
            const curBorderBottom = existing && computed ? readPx(computed.borderBottomWidth) : 0;
            const curOpacity = existing && computed ? Number.parseFloat(computed.opacity || '1') : 0;
            if (existing) {
                rowMotionState.delete(row);
                existing.anim.cancel();
            }
            row.classList.remove('oyiso-setting-dependent-hidden');
            row.style.overflow = '';
            return {
                row,
                wasHidden,
                existing: Boolean(existing),
                curHeight,
                curPadTop,
                curPadBottom,
                curMarginTop,
                curMarginBottom,
                curBorderTop,
                curBorderBottom,
                curOpacity,
            };
        });

        const measured = prepared.map(item => {
            const naturalStyle = window.getComputedStyle?.(item.row);
            return {
                ...item,
                targetHeight: item.row.getBoundingClientRect().height,
                targetPadTop: naturalStyle ? readPx(naturalStyle.paddingTop) : 0,
                targetPadBottom: naturalStyle ? readPx(naturalStyle.paddingBottom) : 0,
                targetMarginTop: naturalStyle ? readPx(naturalStyle.marginTop) : 0,
                targetMarginBottom: naturalStyle ? readPx(naturalStyle.marginBottom) : 0,
                targetBorderTop: naturalStyle ? readPx(naturalStyle.borderTopWidth) : 0,
                targetBorderBottom: naturalStyle ? readPx(naturalStyle.borderBottomWidth) : 0,
            };
        });

        for (const item of measured) {
            if (item.targetHeight > 0) {
                const startHeight = item.existing ? item.curHeight : 0;
                const startPadTop = item.existing ? item.curPadTop : 0;
                const startPadBottom = item.existing ? item.curPadBottom : 0;
                const startMarginTop = item.existing ? item.curMarginTop : 0;
                const startMarginBottom = item.existing ? item.curMarginBottom : 0;
                const startBorderTop = item.existing ? item.curBorderTop : 0;
                const startBorderBottom = item.existing ? item.curBorderBottom : 0;
                const startOpacity = item.existing && Number.isFinite(item.curOpacity) ? item.curOpacity : 0;

                item.row.style.overflow = 'hidden';
                const anim = item.row.animate(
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
                            height: `${item.targetHeight}px`,
                            paddingTop: `${item.targetPadTop}px`,
                            paddingBottom: `${item.targetPadBottom}px`,
                            marginTop: `${item.targetMarginTop}px`,
                            marginBottom: `${item.targetMarginBottom}px`,
                            borderTopWidth: `${item.targetBorderTop}px`,
                            borderBottomWidth: `${item.targetBorderBottom}px`,
                            opacity: 1,
                        },
                    ],
                    { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                );
                const entry = { anim, direction: 'show' };
                rowMotionState.set(item.row, entry);
                const cleanup = () => {
                    if (rowMotionState.get(item.row) === entry) {
                        rowMotionState.delete(item.row);
                        item.row.style.overflow = '';
                    }
                };
                anim.addEventListener('finish', cleanup, { once: true });
                anim.addEventListener('cancel', cleanup, { once: true });
                dispatched = true;
            }
            if (onReveal && item.wasHidden) onReveal(item.row);
        }
    }

    if (hideItems.length) {
        const prepared = hideItems.map(({ row }) => {
            const existing = rowMotionState.get(row);
            const computed = window.getComputedStyle?.(row);
            const startHeight = row.getBoundingClientRect().height;
            const startPadTop = computed ? readPx(computed.paddingTop) : 0;
            const startPadBottom = computed ? readPx(computed.paddingBottom) : 0;
            const startMarginTop = computed ? readPx(computed.marginTop) : 0;
            const startMarginBottom = computed ? readPx(computed.marginBottom) : 0;
            const startBorderTop = computed ? readPx(computed.borderTopWidth) : 0;
            const startBorderBottom = computed ? readPx(computed.borderBottomWidth) : 0;
            const rawOpacity = computed ? Number.parseFloat(computed.opacity || '1') : 1;
            const startOpacity = existing && Number.isFinite(rawOpacity) ? rawOpacity : 1;
            return {
                row,
                existing,
                startHeight,
                startPadTop,
                startPadBottom,
                startMarginTop,
                startMarginBottom,
                startBorderTop,
                startBorderBottom,
                startOpacity,
            };
        });

        for (const item of prepared) {
            if (item.existing) {
                rowMotionState.delete(item.row);
                item.existing.anim.cancel();
            }
            if (item.startHeight <= 0) {
                item.row.classList.add('oyiso-setting-dependent-hidden');
                item.row.style.overflow = '';
                continue;
            }

            item.row.style.overflow = 'hidden';
            const anim = item.row.animate(
                [
                    {
                        height: `${item.startHeight}px`,
                        paddingTop: `${item.startPadTop}px`,
                        paddingBottom: `${item.startPadBottom}px`,
                        marginTop: `${item.startMarginTop}px`,
                        marginBottom: `${item.startMarginBottom}px`,
                        borderTopWidth: `${item.startBorderTop}px`,
                        borderBottomWidth: `${item.startBorderBottom}px`,
                        opacity: item.startOpacity,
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
                { duration: 190, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }
            );
            const entry = { anim, direction: 'hide' };
            rowMotionState.set(item.row, entry);
            anim.addEventListener('finish', () => {
                if (rowMotionState.get(item.row) === entry) {
                    rowMotionState.delete(item.row);
                    item.row.classList.add('oyiso-setting-dependent-hidden');
                    item.row.style.overflow = '';
                    anim.cancel();
                }
            }, { once: true });
            anim.addEventListener('cancel', () => {
                if (rowMotionState.get(item.row) === entry) {
                    rowMotionState.delete(item.row);
                    item.row.style.overflow = '';
                }
            }, { once: true });
            dispatched = true;
        }
    }

    if (dispatched) {
        form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
    }
}

function animateChildrenContainer(container, hasVisible, pendingHideRows, pendingHideContainers, form) {
    const existing = childrenMotionState.get(container);
    const computed = window.getComputedStyle?.(container);
    const curHeight = existing ? container.getBoundingClientRect().height : 0;
    const curMarginTop = existing && computed ? readPx(computed.marginTop) : 0;
    const rawCurOpacity = existing && computed ? Number.parseFloat(computed.opacity || '1') : (hasVisible ? 0 : 1);

    if (existing) {
        childrenMotionState.delete(container);
        existing.anim.cancel();
    }

    if (hasVisible) {
        container.classList.remove('oyiso-setting-children-empty');
        container.style.overflow = '';
        const naturalStyle = window.getComputedStyle?.(container);
        const targetHeight = container.getBoundingClientRect().height;
        const targetMarginTop = naturalStyle ? readPx(naturalStyle.marginTop) : 0;
        if (targetHeight <= 0 && targetMarginTop <= 0) return;

        const startHeight = existing ? curHeight : 0;
        const startMarginTop = existing ? curMarginTop : 0;
        const startOpacity = existing && Number.isFinite(rawCurOpacity) ? rawCurOpacity : 0;
        const duration = targetHeight > 320
            ? Math.round(Math.min(300, Math.max(220, 180 + targetHeight * 0.12)))
            : 220;

        container.style.overflow = 'hidden';
        const anim = container.animate(
            [
                {
                    height: `${startHeight}px`,
                    marginTop: `${startMarginTop}px`,
                    opacity: startOpacity,
                },
                {
                    height: `${targetHeight}px`,
                    marginTop: `${targetMarginTop}px`,
                    opacity: 1,
                },
            ],
            { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        const entry = { anim, direction: 'show', pendingHideRows: [], pendingHideContainers: [] };
        childrenMotionState.set(container, entry);
        const cleanup = () => {
            if (childrenMotionState.get(container) === entry) {
                childrenMotionState.delete(container);
                container.style.overflow = '';
            }
        };
        anim.addEventListener('finish', cleanup, { once: true });
        anim.addEventListener('cancel', cleanup, { once: true });
        form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
        return;
    }

    const startHeight = existing ? curHeight : container.getBoundingClientRect().height;
    const startMarginTop = existing ? curMarginTop : (computed ? readPx(computed.marginTop) : 0);
    const startOpacity = existing && Number.isFinite(rawCurOpacity) ? rawCurOpacity : 1;
    if (startHeight <= 0 && startMarginTop <= 0) {
        for (const child of pendingHideRows) {
            child.classList.add('oyiso-setting-dependent-hidden');
        }
        for (const nested of pendingHideContainers) {
            nested.classList.add('oyiso-setting-children-empty');
        }
        container.classList.add('oyiso-setting-children-empty');
        container.style.overflow = '';
        return;
    }

    const duration = startHeight > 320
        ? Math.round(Math.min(260, Math.max(190, 160 + startHeight * 0.1)))
        : 190;
    container.style.overflow = 'hidden';
    const anim = container.animate(
        [
            {
                height: `${startHeight}px`,
                marginTop: `${startMarginTop}px`,
                opacity: startOpacity,
            },
            {
                height: '0px',
                marginTop: '0px',
                opacity: 0,
            },
        ],
        { duration, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }
    );
    const entry = { anim, direction: 'hide', pendingHideRows, pendingHideContainers };
    childrenMotionState.set(container, entry);
    anim.addEventListener('finish', () => {
        if (childrenMotionState.get(container) === entry) {
            childrenMotionState.delete(container);
            for (const child of pendingHideRows) {
                child.classList.add('oyiso-setting-dependent-hidden');
            }
            for (const nested of pendingHideContainers) {
                nested.classList.add('oyiso-setting-children-empty');
            }
            container.classList.add('oyiso-setting-children-empty');
            container.style.overflow = '';
            anim.cancel();
        }
    }, { once: true });
    anim.addEventListener('cancel', () => {
        if (childrenMotionState.get(container) === entry) {
            childrenMotionState.delete(container);
            container.style.overflow = '';
        }
    }, { once: true });
    form?.dispatchEvent?.(new CustomEvent('oyiso-layout-transition'));
}

export function syncSettingDependencies(scope, form = scope?.closest?.('form') || scope, options = null) {
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    const onReveal = typeof options === 'function' ? options : options?.onReveal || null;
    const shouldAnimate = typeof options === 'object' && options !== null ? !!options.animate : false;
    const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isInVisibleSection = el => !el.closest?.('[data-section-id][hidden]') && !el.closest?.('.oyiso-settings-tab-content[hidden]');

    const childContainers = [...scope.querySelectorAll('.oyiso-setting-children')];
    for (const container of childContainers) {
        if (!isInVisibleSection(container) && childrenMotionState.get(container)) {
            stopChildrenMotion(container, { applyPendingHide: true });
        }
    }

    const isInsideHidingContainer = el => {
        let cur = el.parentElement?.closest?.('.oyiso-setting-children');
        while (cur) {
            if (childrenMotionState.get(cur)?.direction === 'hide') return true;
            cur = cur.parentElement?.closest?.('.oyiso-setting-children');
        }
        return false;
    };

    const rows = [...scope.querySelectorAll('[data-setting-when]')];
    const evaluations = rows.map(row => {
        const rules = JSON.parse(row.dataset.settingWhen);
        const motion = rowMotionState.get(row);
        const wasHidden = row.classList.contains('oyiso-setting-dependent-hidden')
            || motion?.direction === 'hide'
            || isInsideHidingContainer(row);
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

    // Determine which .oyiso-setting-children containers transition between empty <-> non-empty
    // so the entire dependent block animates smoothly as a single clipped drawer.
    const containerStates = childContainers.map(container => {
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
        const changed = hasVisible !== !wasEmpty;
        return { container, hasVisible, wasEmpty, changed, containerMotion };
    });

    const showContainerSet = new Set();
    const hideContainerSet = new Set();
    const instantContainers = [];
    const activeHideContainerSet = new Set();

    const findAncestorInSet = (el, set) => {
        let cur = el.parentElement?.closest?.('.oyiso-setting-children');
        let found = null;
        while (cur) {
            if (set.has(cur)) found = cur;
            cur = cur.parentElement?.closest?.('.oyiso-setting-children');
        }
        return found;
    };

    for (const state of containerStates) {
        const { container, hasVisible, changed, containerMotion } = state;
        if (!changed) {
            if (containerMotion?.direction === 'hide' && !hasVisible) {
                activeHideContainerSet.add(container);
            }
            continue;
        }
        const parentSetting = container.closest?.('[data-setting-when]');
        const parentBlocked = parentSetting && (
            changingRows.has(parentSetting)
            || hasBlockedAncestor(parentSetting)
            || parentSetting.classList.contains('oyiso-setting-dependent-hidden')
        );
        const nestedUnderAnimating = Boolean(
            findAncestorInSet(container, showContainerSet) || findAncestorInSet(container, hideContainerSet)
        );
        const canAnimate = shouldAnimate
            && !reducedMotion
            && isInVisibleSection(container)
            && !parentBlocked
            && !nestedUnderAnimating
            && typeof container.animate === 'function';
        if (canAnimate) {
            if (hasVisible) showContainerSet.add(container);
            else {
                hideContainerSet.add(container);
                activeHideContainerSet.add(container);
            }
        } else {
            instantContainers.push(state);
        }
    }

    const pendingHideRowsByContainer = new Map([...hideContainerSet].map(c => [c, []]));
    const pendingHideNestedContainers = new Map([...hideContainerSet].map(c => [c, []]));
    const pendingRevealByContainer = new Map([...showContainerSet].map(c => [c, []]));
    const deferredAnimateRows = [];

    for (const item of evaluations) {
        const { row, visible, wasHidden, changed } = item;
        const hideOwner = findAncestorInSet(row, hideContainerSet);
        if (hideOwner) {
            stopRowMotion(row);
            if (!visible) pendingHideRowsByContainer.get(hideOwner).push(row);
            continue;
        }
        const activeHideOwner = findAncestorInSet(row, activeHideContainerSet);
        if (activeHideOwner && !visible) {
            continue;
        }
        const showOwner = findAncestorInSet(row, showContainerSet);
        if (showOwner) {
            stopRowMotion(row);
            row.classList.toggle('oyiso-setting-dependent-hidden', !visible);
            if (onReveal && visible && wasHidden) {
                pendingRevealByContainer.get(showOwner).push(row);
            }
            continue;
        }
        if (!changed) continue;
        const canAnimate = shouldAnimate
            && !reducedMotion
            && isInVisibleSection(row)
            && !hasBlockedAncestor(row)
            && typeof row.animate === 'function';
        if (canAnimate) {
            deferredAnimateRows.push(item);
            continue;
        }
        stopRowMotion(row);
        row.classList.toggle('oyiso-setting-dependent-hidden', !visible);
        if (onReveal && visible && wasHidden) onReveal(row);
    }

    for (const { container, hasVisible } of instantContainers) {
        const hideOwner = findAncestorInSet(container, hideContainerSet);
        if (hideOwner && !hasVisible) {
            stopChildrenMotion(container);
            pendingHideNestedContainers.get(hideOwner).push(container);
            continue;
        }
        stopChildrenMotion(container);
        container.classList.toggle('oyiso-setting-children-empty', !hasVisible);
    }

    for (const container of showContainerSet) {
        animateChildrenContainer(container, true, [], [], form);
        if (onReveal) {
            for (const row of pendingRevealByContainer.get(container) || []) {
                onReveal(row);
            }
        }
    }

    animateDependentRowsBatch(deferredAnimateRows, form, onReveal);

    for (const container of hideContainerSet) {
        animateChildrenContainer(
            container,
            false,
            pendingHideRowsByContainer.get(container) || [],
            pendingHideNestedContainers.get(container) || [],
            form
        );
    }
}

const WARNING_SWITCH_IDS = new Set([
    'oyiso_wc_checkout_maintenance_enabled',
    'oyiso_wc_shipping_maintenance_enabled',
    'agent_write_tools',
]);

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

function choicesFromOptions(rawOptions) {
    return Object.entries(rawOptions || {}).flatMap(([value, label]) => {
        if (label && typeof label === 'object') {
            if (Object.hasOwn(label, 'label')) {
                return [{ value, label: String(label.label), desc: label.desc ? String(label.desc) : '' }];
            }
            return Object.entries(label).map(([key, name]) => ({ value: key, label: String(name), desc: '' }));
        }
        return [{ value, label: String(label), desc: '' }];
    });
}

function choicesFor(field) {
    return choicesFromOptions(field.options);
}

async function fetchFreshFieldOptions(fieldId, config) {
    const body = new URLSearchParams();
    body.set('action', config.refreshOptionsAction || 'oyiso_refresh_field_options');
    body.set('nonce', config.nonce);
    body.set('field_id', fieldId);
    const response = await fetch(config.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        body,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success || !payload.data || typeof payload.data.options !== 'object') {
        throw new Error(payload?.data?.error || '刷新可选项失败，请稍后重试。');
    }
    return payload.data.options;
}

function RefreshOptionsButton({ fieldId, refreshing, disabled, onClick }) {
    return (
        <SettingsTooltip content={refreshing ? '正在获取最新选项…' : '刷新可选项'} allowWhenDisabled>
            <button
                type="button"
                className="oyiso-combobox-refresh"
                data-setting-refresh-options={fieldId}
                aria-label="刷新可选项"
                aria-busy={refreshing ? 'true' : undefined}
                disabled={disabled || refreshing}
                onClick={onClick}
            >
                <RefreshCw size={14} strokeWidth={1.9} className={refreshing ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
            </button>
        </SettingsTooltip>
    );
}

function buildSingleSelectItems(rawOptions, initialValue, placeholder) {
    const items = choicesFromOptions(rawOptions);
    if (initialValue && !items.some(item => item.value === initialValue)) {
        items.unshift({ value: initialValue, label: initialValue });
    }
    if (placeholder && !items.some(item => item.value === '')) {
        items.unshift({ value: '', label: placeholder });
    }
    return items;
}

function SingleSelect({ field, config, revertEpoch = 0, onOptionsRefreshed, onNotify }) {
    const initial = text(field.value);
    const [rawOptions, setRawOptions] = useState(() => field.options);
    const [refreshing, setRefreshing] = useState(false);
    const mountedRef = useRef(true);

    useEffect(() => () => {
        mountedRef.current = false;
    }, []);

    useEffect(() => {
        setRawOptions(field.options);
    }, [field.options]);

    const props = propsFor(field);
    const baseItems = buildSingleSelectItems(rawOptions, initial, field.placeholder);
    const resolvedInitial = baseItems.some(item => item.value === initial) ? initial : baseItems[0]?.value;
    const [value, setValue] = useState(() => resolvedInitial);
    const items = value && !baseItems.some(item => item.value === value)
        ? [{ value, label: value }, ...baseItems]
        : baseItems;
    const input = useRef(null);
    const lastRevert = useRef(revertEpoch);
    const disabled = props.disabled || !items.length;
    const canRefresh = Boolean(field.refreshable && field.id && config?.endpoint && config?.nonce);

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        if (value !== resolvedInitial) setValue(resolvedInitial);
    }

    async function handleRefresh() {
        if (!canRefresh || refreshing || props.disabled) return;
        setRefreshing(true);
        try {
            const freshOptions = await fetchFreshFieldOptions(field.id, config);
            if (!mountedRef.current) return;
            setRawOptions(freshOptions);
            onOptionsRefreshed?.(field.key, freshOptions);
            const count = choicesFromOptions(freshOptions).length;
            onNotify?.(count > 0 ? `已刷新可选项（共 ${count} 项）` : '已刷新可选项（暂无可选项）', 'success');
        } catch (error) {
            if (!mountedRef.current) return;
            onNotify?.(error instanceof Error ? error.message : '刷新可选项失败，请稍后重试。', 'error');
        } finally {
            if (mountedRef.current) setRefreshing(false);
        }
    }

    const selectEl = (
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
    );

    return (
        <>
            {canRefresh ? (
                <div className="oyiso-select-refresh-row">
                    {selectEl}
                    <RefreshOptionsButton
                        fieldId={field.id}
                        refreshing={refreshing}
                        disabled={props.disabled}
                        onClick={handleRefresh}
                    />
                </div>
            ) : selectEl}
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

function CascaderField({ field, config, revertEpoch = 0, onOptionsRefreshed, onNotify }) {
    const [rawOptions, setRawOptions] = useState(() => field.options);
    const [refreshing, setRefreshing] = useState(false);
    const mountedRef = useRef(true);

    useEffect(() => () => {
        mountedRef.current = false;
    }, []);

    useEffect(() => {
        setRawOptions(field.options);
    }, [field.options]);

    const groups = normalizeCascaderGroups(rawOptions);
    const props = propsFor(field);
    const initial = text(field.value);
    const [value, setValue] = useState(() => initial);
    const input = useRef(null);
    const lastRevert = useRef(revertEpoch);
    const canRefresh = Boolean(field.refreshable && field.id && config?.endpoint && config?.nonce);

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        if (value !== initial) setValue(initial);
    }

    async function handleRefresh() {
        if (!canRefresh || refreshing || props.disabled) return;
        setRefreshing(true);
        try {
            const freshOptions = await fetchFreshFieldOptions(field.id, config);
            if (!mountedRef.current) return;
            setRawOptions(freshOptions);
            onOptionsRefreshed?.(field.key, freshOptions);
            const freshGroups = normalizeCascaderGroups(freshOptions);
            const count = freshGroups.reduce((sum, group) => sum + group.children.length, 0);
            onNotify?.(count > 0 ? `已刷新可选项（共 ${count} 项）` : '已刷新可选项（暂无可选项）', 'success');
        } catch (error) {
            if (!mountedRef.current) return;
            onNotify?.(error instanceof Error ? error.message : '刷新可选项失败，请稍后重试。', 'error');
        } finally {
            if (mountedRef.current) setRefreshing(false);
        }
    }

    const cascaderEl = (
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
    );

    return (
        <>
            {canRefresh ? (
                <div className="oyiso-select-refresh-row">
                    {cascaderEl}
                    <RefreshOptionsButton
                        fieldId={field.id}
                        refreshing={refreshing}
                        disabled={props.disabled}
                        onClick={handleRefresh}
                    />
                </div>
            ) : cascaderEl}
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

function resolveMultiSelected(rawValue, optionItems) {
    const initial = Array.isArray(rawValue) ? rawValue.map(text) : [text(rawValue)];
    const values = [...new Set(initial.filter(Boolean))];
    return values.map(value => optionItems.find(item => item.value === value) || { value, label: value });
}

function groupedChoicesFromOptions(rawOptions) {
    const entries = Object.entries(rawOptions || {});
    const hasGroups = entries.some(([, value]) => (
        value && typeof value === 'object' && !Array.isArray(value) && !Object.hasOwn(value, 'label')
    ));
    if (!hasGroups) {
        const flat = choicesFromOptions(rawOptions);
        return { grouped: false, groups: [], flat };
    }
    const groups = [];
    const flat = [];
    let ungrouped = [];
    const flushUngrouped = () => {
        if (!ungrouped.length) return;
        groups.push({ value: '其他', items: ungrouped });
        ungrouped = [];
    };
    for (const [key, val] of entries) {
        if (val && typeof val === 'object' && !Array.isArray(val) && !Object.hasOwn(val, 'label')) {
            flushUngrouped();
            const groupItems = Object.entries(val).map(([childKey, childLabel]) => {
                if (childLabel && typeof childLabel === 'object' && Object.hasOwn(childLabel, 'label')) {
                    return { value: childKey, label: String(childLabel.label), desc: childLabel.desc ? String(childLabel.desc) : '' };
                }
                return { value: childKey, label: String(childLabel), desc: '' };
            });
            if (groupItems.length) {
                groups.push({ value: String(key), items: groupItems });
                flat.push(...groupItems);
            }
        } else {
            const item = val && typeof val === 'object' && Object.hasOwn(val, 'label')
                ? { value: key, label: String(val.label), desc: val.desc ? String(val.desc) : '' }
                : { value: key, label: String(val), desc: '' };
            ungrouped.push(item);
            flat.push(item);
        }
    }
    flushUngrouped();
    return { grouped: groups.length > 0, groups, flat };
}

function MultiSelect({ field, config, revertEpoch = 0, onOptionsRefreshed, onNotify }) {
    const [optionState, setOptionState] = useState(() => groupedChoicesFromOptions(field.options));
    const [selected, setSelected] = useState(() => resolveMultiSelected(field.value, optionState.flat));
    const [refreshing, setRefreshing] = useState(false);
    const hidden = useRef(null);
    const chipsRef = useRef(null);
    const lastRevert = useRef(revertEpoch);
    const pendingNotify = useRef(false);
    const mountedRef = useRef(true);
    const disabled = propsFor(field).disabled;
    const canRefresh = Boolean(field.refreshable && field.id && config?.endpoint && config?.nonce);

    useEffect(() => () => {
        mountedRef.current = false;
    }, []);

    useEffect(() => {
        const nextState = groupedChoicesFromOptions(field.options);
        setOptionState(nextState);
        setSelected(prev => prev.map(item => nextState.flat.find(opt => opt.value === item.value) || item));
    }, [field.options]);

    if (lastRevert.current !== revertEpoch) {
        lastRevert.current = revertEpoch;
        setSelected(resolveMultiSelected(field.value, optionState.flat));
    }

    useLayoutEffect(() => {
        if (!pendingNotify.current) return;
        pendingNotify.current = false;
        notifyChange(hidden.current);
    }, [selected]);

    async function handleRefresh() {
        if (!canRefresh || refreshing || disabled) return;
        setRefreshing(true);
        try {
            const freshOptions = await fetchFreshFieldOptions(field.id, config);
            if (!mountedRef.current) return;
            const freshState = groupedChoicesFromOptions(freshOptions);
            setOptionState(freshState);
            setSelected(prev => prev.map(item => freshState.flat.find(opt => opt.value === item.value) || item));
            onOptionsRefreshed?.(field.key, freshOptions);
            onNotify?.(freshState.flat.length > 0 ? `已刷新可选项（共 ${freshState.flat.length} 项）` : '已刷新可选项（暂无可选项）', 'success');
        } catch (error) {
            if (!mountedRef.current) return;
            onNotify?.(error instanceof Error ? error.message : '刷新可选项失败，请稍后重试。', 'error');
        } finally {
            if (mountedRef.current) setRefreshing(false);
        }
    }

    const combobox = (
        <Combobox.Root
            items={optionState.grouped ? optionState.groups : optionState.flat}
            value={selected}
            multiple
            disabled={disabled}
            itemToStringLabel={item => item.label}
            isItemEqualToValue={(a, b) => a.value === b.value}
            onValueChange={next => {
                pendingNotify.current = true;
                setSelected(next);
            }}
        >
            <input ref={hidden} type="hidden" name={field.name} value="" disabled={disabled} />
            {selected.map(item => <input key={item.value} type="hidden" name={field.name + '[]'} value={item.value} disabled={disabled} />)}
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
                    aria-labelledby={field.title ? field.key + '-label' : undefined}
                    aria-label={!field.title && field.label ? field.label : undefined}
                    placeholder={selected.length ? undefined : field.placeholder || '搜索并选择'}
                />
                <Combobox.Trigger className="oyiso-combobox-trigger" aria-label="显示选项">
                    <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
                </Combobox.Trigger>
            </Combobox.Chips>
            <Combobox.Portal>
                <Combobox.Positioner anchor={chipsRef} align="start" className="oyiso-settings-popup-positioner" sideOffset={6} collisionPadding={8} positionMethod="fixed">
                    <Combobox.Popup className="oyiso-settings-options oyiso-settings-options-scroll">
                        <OverlayScrollBox className="oyiso-select-scroll" viewportClassName="oyiso-select-scroll-viewport" contentClassName="oyiso-select-scroll-content">
                            <Combobox.Empty className="oyiso-settings-empty">{field.settings?.no_results_text || '没有匹配的选项'}</Combobox.Empty>
                            <Combobox.List>
                                {optionState.grouped
                                    ? group => (
                                        <Combobox.Group key={group.value} items={group.items} className="oyiso-combobox-group">
                                            <Combobox.GroupLabel className="oyiso-combobox-group-label">{group.value}</Combobox.GroupLabel>
                                            <Combobox.Collection>
                                                {item => (
                                                    <Combobox.Item key={item.value} value={item} className="oyiso-combobox-option">
                                                        <span>{item.label}</span>
                                                        <Combobox.ItemIndicator><Check size={14} strokeWidth={2.2} aria-hidden="true" /></Combobox.ItemIndicator>
                                                    </Combobox.Item>
                                                )}
                                            </Combobox.Collection>
                                        </Combobox.Group>
                                    )
                                    : item => (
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

    if (!canRefresh) return combobox;

    return (
        <div className="oyiso-combobox-row">
            {combobox}
            <RefreshOptionsButton
                fieldId={field.id}
                refreshing={refreshing}
                disabled={disabled}
                onClick={handleRefresh}
            />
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

const SECRET_CLEAR_SENTINEL = '__oyiso_secret_clear__';

function secretFieldPathFromName(name) {
    if (typeof name !== 'string' || !name.startsWith('oyiso[')) return '';
    return [...name.matchAll(/\[([^\]]+)\]/g)]
        .map(match => match[1])
        .filter(part => part !== '' && !/^\d+$/.test(part))
        .join('.');
}

function SecretInput({ field, props, config, onNotify, revertEpoch = 0 }) {
    const [visible, setVisible] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [revealing, setRevealing] = useState(false);
    const [revealedSecret, setRevealedSecret] = useState(null);
    const inputRef = useRef(null);
    const savedDraftRef = useRef('');
    const pendingEditNotifyRef = useRef(false);
    const mountedRef = useRef(true);
    const hasSecret = Boolean(field.has_secret);
    const isMultiline = field.type === 'textarea';
    const maskedHint = typeof field.masked_hint === 'string' ? field.masked_hint : '';
    const secretRef = typeof field.secret_ref === 'string' ? field.secret_ref : '';
    const showingRevealed = Boolean(visible && hasSecret && !clearing && revealedSecret !== null);
    const label = revealing ? '读取密钥中…' : (visible ? '隐藏密钥' : '显示密钥');
    const placeholder = clearing
        ? '保存后将清空已保存的密钥'
        : hasSecret
            ? (maskedHint ? `已保存（${maskedHint}），留空保持不变` : '已保存，留空保持不变')
            : (props.placeholder || undefined);

    const refName = secretRef && typeof props.name === 'string' && /\[([^\]]+)\]$/.test(props.name)
        ? props.name.replace(/\[([^\]]+)\]$/, '[__secret_ref_$1]')
        : '';

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        if (revertEpoch === 0) return;
        setVisible(false);
        setClearing(false);
        setRevealing(false);
        setRevealedSecret(null);
        savedDraftRef.current = '';
        if (inputRef.current) {
            inputRef.current.value = text(field.value);
        }
    }, [revertEpoch]);

    useLayoutEffect(() => {
        if (showingRevealed && inputRef.current) {
            inputRef.current.value = revealedSecret;
        }
        if (pendingEditNotifyRef.current && !showingRevealed && inputRef.current) {
            pendingEditNotifyRef.current = false;
            notifyChange(inputRef.current);
        }
    }, [showingRevealed, revealedSecret]);

    function toggleClear() {
        if (showingRevealed && inputRef.current) {
            inputRef.current.value = '';
        }
        setRevealedSecret(null);
        setVisible(false);
        setClearing(prev => {
            const next = !prev;
            window.requestAnimationFrame(() => {
                const target = inputRef.current;
                if (target) {
                    if (next) {
                        savedDraftRef.current = target.value;
                        target.value = '';
                    } else if (!target.value && savedDraftRef.current) {
                        target.value = savedDraftRef.current;
                    }
                    target.dispatchEvent(new Event('change', { bubbles: true }));
                }
            });
            return next;
        });
    }

    async function toggleVisible() {
        if (clearing || revealing) return;
        if (visible) {
            if (revealedSecret !== null && inputRef.current) {
                inputRef.current.value = '';
            }
            setRevealedSecret(null);
            setVisible(false);
            return;
        }

        const currentValue = String(inputRef.current?.value || '');
        if (!hasSecret || currentValue !== '' || !config?.endpoint) {
            setVisible(true);
            return;
        }

        const fieldPath = secretFieldPathFromName(props.name);
        if (!fieldPath) {
            setVisible(true);
            return;
        }

        setRevealing(true);
        try {
            const body = new URLSearchParams({
                action: config.revealSecretAction || 'oyiso_reveal_secret',
                nonce: config.nonce || '',
                field_path: fieldPath,
                secret_ref: secretRef,
            });
            const response = await fetch(config.endpoint, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                body,
            });
            let json = null;
            try { json = await response.json(); } catch { /* Non-JSON response */ }
            if (!mountedRef.current) return;
            if (response.ok && json?.success && typeof json.data?.value === 'string') {
                setRevealedSecret(json.data.value);
                setVisible(true);
                return;
            }
            onNotify?.(json?.data?.error || '无法读取已保存的密钥，请刷新页面后重试。', 'error');
        } catch {
            if (mountedRef.current) {
                onNotify?.('无法读取已保存的密钥，请检查网络后重试。', 'error');
            }
        } finally {
            if (mountedRef.current) {
                setRevealing(false);
            }
        }
    }

    function handleRevealedEdit() {
        if (!showingRevealed) return;
        pendingEditNotifyRef.current = true;
        setRevealedSecret(null);
    }

    return (
        <span className={'oyiso-secret-input' + (isMultiline ? ' is-multiline' : '') + (hasSecret ? ' has-secret' : '') + (clearing ? ' is-clearing' : '')}>
            {clearing ? (
                <input type="hidden" name={props.name} value={SECRET_CLEAR_SENTINEL} />
            ) : showingRevealed ? (
                <input type="hidden" name={props.name} value="" data-has-secret="1" />
            ) : null}
            {!clearing && refName ? (
                <input type="hidden" name={refName} value={secretRef} data-oyiso-secret-ref={field.id || ''} />
            ) : null}
            {isMultiline ? (
                <textarea
                    {...props}
                    ref={inputRef}
                    rows={props.rows ?? 3}
                    name={clearing || showingRevealed ? undefined : props.name}
                    disabled={Boolean(props.disabled || clearing)}
                    className={[props.className, !visible ? 'is-secret-masked' : ''].filter(Boolean).join(' ') || undefined}
                    defaultValue={text(field.value)}
                    placeholder={placeholder}
                    data-has-secret={hasSecret && !clearing ? '1' : undefined}
                    onInput={handleRevealedEdit}
                />
            ) : (
                <Input
                    {...props}
                    ref={inputRef}
                    name={clearing || showingRevealed ? undefined : props.name}
                    disabled={Boolean(props.disabled || clearing)}
                    type={visible ? 'text' : 'password'}
                    defaultValue={text(field.value)}
                    placeholder={placeholder}
                    data-has-secret={hasSecret && !clearing ? '1' : undefined}
                    onInput={handleRevealedEdit}
                />
            )}
            {hasSecret ? (
                <SettingsTooltip content={clearing ? '撤销清空' : '清空已保存密钥'}>
                    <button
                        type="button"
                        className="oyiso-secret-clear"
                        aria-label={clearing ? '撤销清空' : '清空已保存密钥'}
                        aria-pressed={clearing}
                        onClick={toggleClear}
                    >
                        {clearing
                            ? <RefreshCw size={13} strokeWidth={1.9} aria-hidden="true" />
                            : <X size={14} strokeWidth={1.9} aria-hidden="true" />}
                    </button>
                </SettingsTooltip>
            ) : null}
            <SettingsTooltip content={label}>
                <button
                    type="button"
                    className="oyiso-secret-toggle"
                    aria-label={label}
                    aria-pressed={visible}
                    disabled={clearing || revealing}
                    onClick={toggleVisible}
                >
                    {revealing
                        ? <LoaderCircle size={15} className="oyiso-settings-spinner" aria-hidden="true" />
                        : visible
                            ? <EyeOff size={16} strokeWidth={1.8} aria-hidden="true" />
                            : <Eye size={16} strokeWidth={1.8} aria-hidden="true" />}
                </button>
            </SettingsTooltip>
        </span>
    );
}

function GroupField({ field, config, onNotify }) {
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
    const pendingNotifyRef = useRef(false);
    const [items, setItems] = useState(() => rows.map((value, index) => ({ key: index, value })));
    const [titles, setTitles] = useState({});
    const [enabledMap, setEnabledMap] = useState({});
    const [refreshedOptionsMap, setRefreshedOptionsMap] = useState({});
    const minimum = Number(field.min) || 0;
    const maximum = Number(field.max) || Infinity;
    const sectionTitle = field.accordion_title_prefix || field.title || '规则';
    const titleField = field.accordion_title_by?.[0];
    const titleSource = titleField ? field.fields.find(source => source.id === titleField) : null;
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

        // 3. Fire form change notification strictly after React commits DOM additions/removals/reorders.
        if (pendingNotifyRef.current) {
            pendingNotifyRef.current = false;
            notifyChange(marker.current);
        }
    }, [items]);

    function generateChannelId(prefix) {
        const cleanPrefix = typeof prefix === 'string' && /^[a-z]{2}$/.test(prefix) ? prefix : 'ch';
        let hex = '';
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(6);
            crypto.getRandomValues(bytes);
            hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
        } else {
            hex = (Date.now().toString(16) + Math.random().toString(16).slice(2)).slice(0, 12).padEnd(12, '0');
        }
        return `${cleanPrefix}_${hex}`;
    }

    function add() {
        if (items.length >= maximum) return;
        const key = sequence.current++;
        enteringKeysRef.current.add(key);
        pendingNotifyRef.current = true;
        const initialValue = {};
        for (const source of field.fields || []) {
            if (source.type === 'hidden' && source.id && source.default_id_prefix) {
                initialValue[source.id] = generateChannelId(source.default_id_prefix);
            }
        }
        if (titleField && titleSource && typeof titleSource.default === 'string' && titleSource.default.trim() !== '') {
            const baseTitle = titleSource.default.trim();
            const usedTitles = new Set(
                items.map(item => String(titles[item.key] ?? item.value[titleField] ?? '').trim()).filter(Boolean)
            );
            let seq = 1;
            while (usedTitles.has(`${baseTitle} ${seq}`)) {
                seq++;
            }
            initialValue[titleField] = `${baseTitle} ${seq}`;
        }
        setItems(previous => [...previous, { key, value: initialValue, added: true, entering: !reducedMotion() }]);
    }

    function remove(key) {
        if (removingKeysRef.current.has(key)) return;
        if (items.length - removingKeysRef.current.size <= minimum) return;

        const slot = itemRefs.current.get(key);
        if (!slot || reducedMotion()) {
            pendingNotifyRef.current = true;
            setItems(previous => (previous.length > minimum ? previous.filter(item => item.key !== key) : previous));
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
            pendingNotifyRef.current = true;
            setItems(previous => (previous.length > minimum ? previous.filter(item => item.key !== key) : previous));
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
        pendingNotifyRef.current = true;
        setItems(previous => {
            if (shifted < 0 || shifted >= previous.length) return previous;
            const next = [...previous];
            [next[index], next[shifted]] = [next[shifted], next[index]];
            return next;
        });
    }

    return (
        <div className="oyiso-setting-group-list" data-setting-group={field.id}>
            <input type="hidden" ref={marker} name={field.name} value="" />
            {items.map((item, index) => {
                const scope = field.name + '[' + index + ']';
                const title = titles[item.key] ?? text(item.value[titleField] ?? titleSource?.default);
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
                                                        if (source.type === 'hidden') {
                                                            return (
                                                                <input
                                                                    key={key}
                                                                    type="hidden"
                                                                    name={scope + '[' + source.id + ']'}
                                                                    value={text(item.value[source.id] ?? source.default ?? '')}
                                                                />
                                                            );
                                                        }
                                                        const child = {
                                                            ...source,
                                                            key,
                                                            name: scope + '[' + source.id + ']',
                                                            value: item.value[source.id] ?? source.default,
                                                            options: Object.hasOwn(refreshedOptionsMap, source.id) ? refreshedOptionsMap[source.id] : source.options,
                                                            has_secret: Boolean(item.value['__has_secret_' + source.id]),
                                                            masked_hint: item.value['__masked_' + source.id] || '',
                                                            secret_ref: item.value['__secret_ref_' + source.id] || '',
                                                        };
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
                                                                        <SettingsSegmentedTabs
                                                                            keyId={key}
                                                                            tabs={source.tabs.map(tab => ({
                                                                                ...tab,
                                                                                icon: renderSettingsTabIcon(tab.icon),
                                                                            }))}
                                                                            name={child.name}
                                                                            value={child.value}
                                                                            renderPanel={tab => (
                                                                                <>
                                                                                    {tab.desc ? <p className="oyiso-setting-description">{tab.desc}</p> : null}
                                                                                    {Array.isArray(tab.fields) && tab.fields.length ? (
                                                                                        <div className="oyiso-settings-nested-panel">
                                                                                            {renderNestedFields(groupDependentFields(tab.fields, scope))}
                                                                                        </div>
                                                                                    ) : null}
                                                                                </>
                                                                            )}
                                                                        />
                                                                    ) : (
                                                                        <SettingControl
                                                                            field={child}
                                                                            config={config}
                                                                            scope={scope}
                                                                            onOptionsRefreshed={(_childKey, freshOptions) => {
                                                                                setRefreshedOptionsMap(previous => ({ ...previous, [source.id]: freshOptions }));
                                                                            }}
                                                                            onNotify={onNotify}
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
                                    <SettingsTooltip content="上移">
                                        <button className="oyiso-settings-icon" type="button" aria-label="上移" disabled={!index} onClick={() => move(index, -1)}>
                                            <ArrowUp size={15} strokeWidth={1.8} aria-hidden="true" />
                                        </button>
                                    </SettingsTooltip>
                                    <SettingsTooltip content="下移">
                                        <button className="oyiso-settings-icon" type="button" aria-label="下移" disabled={index === items.length - 1} onClick={() => move(index, 1)}>
                                            <ArrowDown size={15} strokeWidth={1.8} aria-hidden="true" />
                                        </button>
                                    </SettingsTooltip>
                                    <SettingsTooltip content="删除规则">
                                        <button className="oyiso-settings-icon" type="button" aria-label="删除规则" disabled={items.length <= minimum} onClick={() => remove(item.key)}>
                                            <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />
                                        </button>
                                    </SettingsTooltip>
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
        if (typeof input.__oyisoInsertToken === 'function' && input.__oyisoInsertToken(token)) {
            return;
        }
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
                <SettingsTooltip key={token} content={`点击插入 ${token}`}>
                    <button
                        type="button"
                        className="oyiso-var-chip"
                        disabled={disabled}
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => insert(token)}
                    >
                        <code>{token}</code>
                        {label ? <span>{label}</span> : null}
                    </button>
                </SettingsTooltip>
            ))}
        </div>
    );
}

function formatVariablePreview(template, preview) {
    const samples = preview?.samples && typeof preview.samples === 'object' ? preview.samples : {};
    let result = String(template ?? '');
    Object.entries(samples).forEach(([token, sample]) => {
        result = result.split(token).join(String(sample ?? ''));
    });
    if (preview?.clean_dashes) {
        result = result
            .replace(/\s*-\s*-\s*/g, ' - ')
            .replace(/\s*-\s*$/, '')
            .replace(/^\s*-\s*/, '');
    }
    result = result.trim();
    return result || String(preview?.fallback ?? '');
}

function VariablePreview({ preview, targetId, initialValue = '', revertEpoch = 0 }) {
    const [template, setTemplate] = useState(() => initialValue);

    useEffect(() => {
        const input = document.getElementById(targetId);
        if (!input) {
            setTemplate(initialValue);
            return undefined;
        }
        const sync = () => setTemplate(input.value ?? '');
        sync();
        input.addEventListener('input', sync);
        input.addEventListener('change', sync);
        const form = input.form;
        const onReset = () => window.requestAnimationFrame(sync);
        form?.addEventListener('reset', onReset);
        return () => {
            input.removeEventListener('input', sync);
            input.removeEventListener('change', sync);
            form?.removeEventListener('reset', onReset);
        };
    }, [targetId, initialValue, revertEpoch]);

    const rendered = formatVariablePreview(template, preview);
    if (!rendered) return null;

    return (
        <div className="oyiso-var-preview" aria-live="polite">
            <span className="oyiso-var-preview-label">{preview?.label || '预览：'}</span>
            <span className="oyiso-var-preview-value">{rendered}</span>
        </div>
    );
}

export function SettingControl({ field, config, scope, onToggleChange, revertEpoch = 0, onOptionsRefreshed, onWidgetDataRefreshed, onNotify }) {
    const props = propsFor(field);
    let control;
    if (field.type === 'widget') {
        control = (
            <SettingWidget
                field={field}
                config={config}
                revertEpoch={revertEpoch}
                onWidgetDataRefreshed={onWidgetDataRefreshed}
                onNotify={onNotify}
            />
        );
    } else if (field.type === 'switcher') {
        control = <Toggle field={field} onToggleChange={onToggleChange} revertEpoch={revertEpoch} />;
    } else if (['checkbox', 'radio', 'button_set'].includes(field.type)) {
        control = <ChoiceField field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'group') {
        control = <GroupField field={field} config={config} onNotify={onNotify} />;
    } else if (field.type === 'wp_editor' || field.type === 'rich_editor') {
        control = <RichEditor field={field} revertEpoch={revertEpoch} />;
    } else if (field.type === 'code_editor') {
        control = <CodeEditor field={field} config={config} inputProps={props} revertEpoch={revertEpoch} />;
    } else if (field.attributes?.type === 'password' || (field.class || '').includes('oyiso-secret-field')) {
        control = <SecretInput field={field} props={props} config={config} onNotify={onNotify} revertEpoch={revertEpoch} />;
    } else if (field.type === 'textarea') {
        control = <textarea {...props} defaultValue={text(field.value)} rows={props.rows ?? 4} />;
    } else if (field.type === 'cascader') {
        control = (
            <CascaderField
                field={field}
                config={config}
                revertEpoch={revertEpoch}
                onOptionsRefreshed={onOptionsRefreshed}
                onNotify={onNotify}
            />
        );
    } else if (field.type === 'select') {
        control = field.multiple
            ? (
                <MultiSelect
                    field={field}
                    config={config}
                    revertEpoch={revertEpoch}
                    onOptionsRefreshed={onOptionsRefreshed}
                    onNotify={onNotify}
                />
            )
            : (
                <SingleSelect
                    field={field}
                    config={config}
                    revertEpoch={revertEpoch}
                    onOptionsRefreshed={onOptionsRefreshed}
                    onNotify={onNotify}
                />
            );
    } else if (field.type === 'number') {
        control = <NumericField field={field} props={props} />;
    } else {
        const highlightTokens = resolveFieldTokens(field);
        control = highlightTokens.length ? (
            <TokenTextInput field={field} props={props} tokens={highlightTokens} revertEpoch={revertEpoch} />
        ) : (
            <span className="oyiso-setting-input">
                <Input {...props} type={field.attributes?.type || 'text'} defaultValue={text(field.value)} />
                {field.unit ? <span className="oyiso-setting-unit">{field.unit}</span> : null}
            </span>
        );
    }

    const hasVariables = field.variables && typeof field.variables === 'object' && Object.keys(field.variables).length > 0;
    const hasPreview = Boolean(field.preview && typeof field.preview === 'object' && field.preview.samples);
    if (!field.after_widget && !hasVariables && !hasPreview) return control;
    return (
        <>
            {control}
            {hasVariables ? <VariableChips variables={field.variables} targetId={field.key} disabled={props.disabled} /> : null}
            {hasPreview ? (
                <VariablePreview
                    preview={field.preview}
                    targetId={field.key}
                    initialValue={text(field.value)}
                    revertEpoch={revertEpoch}
                />
            ) : null}
            {field.after_widget ? (
                <div className="oyiso-setting-after">
                    <SettingAfterWidget name={field.after_widget} scope={scope} />
                </div>
            ) : null}
        </>
    );
}
