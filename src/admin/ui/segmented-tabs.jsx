import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Tabs } from '@base-ui/react/tabs';

const TAB_MOTION_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const TAB_HEIGHT_DURATION = 260;
const TAB_EXIT_DURATION = 200;
const TAB_ENTER_DURATION = 260;

function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ');
}

function escapeAttr(value) {
    return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(value)
        : String(value).replace(/["\\]/g, '\\$&');
}

function clearExitingStyles(panel) {
    if (!panel) return;
    panel.style.position = '';
    panel.style.inset = '';
    panel.style.top = '';
    panel.style.right = '';
    panel.style.bottom = '';
    panel.style.left = '';
    panel.style.width = '';
    panel.style.height = '';
    panel.style.pointerEvents = '';
}

function measureLayoutBox(el) {
    const rect = el.getBoundingClientRect();
    const ow = el.offsetWidth;
    const oh = el.offsetHeight;
    return {
        width: ow > 0 && Math.abs(rect.width - ow) > 1 ? ow : rect.width,
        height: oh > 0 && Math.abs(rect.height - oh) > 1 ? oh : rect.height,
    };
}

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

/**
 * Coordinates outer-container height transitions and directional panel cross-slides
 * for both server-rendered (PHP) and React-rendered tab panels.
 *
 * Panel `.hidden` state is owned imperatively here (never via a JSX `hidden` prop)
 * so React commits and mid-transition re-renders (e.g. sliding thumb updates) never
 * mutate panel visibility before `fromHeight` is measured or abort exit motion.
 */
export function useAnimatedTabPanels({ keyId, active, panelsWrapRef = null, panelCount = 0, resetKey = 0, enabled = true }) {
    const displayedTab = useRef(active);
    const activeRef = useRef(active);
    activeRef.current = active;
    const lastResetKey = useRef(resetKey);
    const lastWrapRef = useRef(null);
    const resolvedWrapRef = useRef(null);
    const animStateRef = useRef({ height: null, enter: null, exit: null, exitingPanel: null });
    const [mountedWrap, setMountedWrap] = useState(null);

    const attachPanelsWrap = useCallback(node => {
        if (panelsWrapRef) panelsWrapRef.current = node;
        if (node) {
            // Synchronously hide inactive panels during commit so delayed portal mounts never flash stacked tabs.
            const panels = Array.from(node.children).filter(
                child => child.dataset?.settingsTab === keyId
            );
            for (const panel of panels) {
                clearExitingStyles(panel);
                panel.hidden = Number(panel.dataset.tabIndex) !== activeRef.current;
            }
            displayedTab.current = activeRef.current;
        }
        setMountedWrap(prev => (prev === node ? prev : node));
    }, [keyId, panelsWrapRef]);

    useLayoutEffect(() => {
        if (!enabled) {
            return undefined;
        }
        const panelsWrap = mountedWrap
            || panelsWrapRef?.current
            || document.querySelector(`[data-settings-tab-panels="${escapeAttr(keyId)}"]`);
        const wrapChanged = lastWrapRef.current !== panelsWrap;
        lastWrapRef.current = panelsWrap;
        resolvedWrapRef.current = panelsWrap;
        const resetChanged = lastResetKey.current !== resetKey;
        lastResetKey.current = resetKey;
        if (!panelsWrap) {
            displayedTab.current = active;
            return undefined;
        }

        const panels = Array.from(panelsWrap.children).filter(
            node => node.dataset?.settingsTab === keyId
        );
        const byIndex = index => panels.find(panel => Number(panel.dataset.tabIndex) === index) || null;
        const state = animStateRef.current;
        const skipTransition = resetChanged || wrapChanged;
        const shownIndex = skipTransition ? active : displayedTab.current;
        const shownPanel = byIndex(shownIndex);
        const nextPanel = byIndex(active);
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const canAnimate = !reducedMotion
            && !skipTransition
            && shownIndex !== active
            && shownPanel !== null
            && nextPanel !== null
            && typeof panelsWrap.animate === 'function'
            && typeof nextPanel.animate === 'function'
            && typeof shownPanel.animate === 'function';

        // Measure live layout dimensions BEFORE cancelling in-flight transitions or swapping hidden state.
        const fromBox = canAnimate ? measureLayoutBox(panelsWrap) : null;
        const fromHeight = fromBox ? fromBox.height : 0;
        const fromWidth = fromBox ? fromBox.width : 0;
        const shownBox = canAnimate ? measureLayoutBox(shownPanel) : null;
        const shownWidth = shownBox ? shownBox.width : 0;
        const shownHeight = shownBox ? shownBox.height : 0;
        const wrapStyle = canAnimate && typeof window.getComputedStyle === 'function'
            ? window.getComputedStyle(panelsWrap)
            : null;
        const padTop = wrapStyle?.paddingTop || '0px';
        const padLeft = wrapStyle?.paddingLeft || '0px';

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

        // Clip BEFORE pinning outgoing panel so a taller exiting panel can never overflow a scrollable
        // ancestor (e.g. modal body) and spawn a transient scrollbar that shrinks toBox.width.
        panelsWrap.style.overflow = 'hidden';

        // Pin outgoing panel out of flow while incoming panel establishes the exact target dimensions.
        for (const panel of panels) {
            clearExitingStyles(panel);
            const idx = Number(panel.dataset.tabIndex);
            panel.hidden = idx !== active && idx !== shownIndex;
        }
        shownPanel.style.position = 'absolute';
        shownPanel.style.top = padTop;
        shownPanel.style.left = padLeft;
        shownPanel.style.right = 'auto';
        shownPanel.style.bottom = 'auto';
        shownPanel.style.width = shownWidth > 0 ? `${shownWidth}px` : (fromWidth > 0 ? `${fromWidth}px` : '100%');
        if (shownHeight > 0) {
            shownPanel.style.height = `${shownHeight}px`;
        }
        shownPanel.style.pointerEvents = 'none';
        state.exitingPanel = shownPanel;
        displayedTab.current = active;

        const toBox = measureLayoutBox(panelsWrap);
        const toHeight = toBox.height;
        const toWidth = toBox.width;
        const animateHeight = (fromHeight > 0 || toHeight > 0) && Math.abs(toHeight - fromHeight) > 0.5;
        const animateWidth = (fromWidth > 0 || toWidth > 0) && Math.abs(toWidth - fromWidth) > 0.5;
        panelsWrap.closest('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));

        const releaseOverflowIfIdle = () => {
            if (!state.height && !state.exit) {
                panelsWrap.style.overflow = '';
            }
        };

        // All 3 motions (segmented pill, outer height/width, and cross-slide panels) run in lockstep.
        if (animateHeight || animateWidth) {
            const fromFrame = {};
            const toFrame = {};
            if (animateHeight) {
                fromFrame.height = `${fromHeight}px`;
                toFrame.height = `${toHeight}px`;
            }
            if (animateWidth) {
                fromFrame.width = `${fromWidth}px`;
                toFrame.width = `${toWidth}px`;
            }
            const sizeAnim = panelsWrap.animate(
                [fromFrame, toFrame],
                { duration: TAB_HEIGHT_DURATION, easing: TAB_MOTION_EASING }
            );
            state.height = sizeAnim;
            const clearSize = () => {
                if (state.height === sizeAnim) {
                    state.height = null;
                    releaseOverflowIfIdle();
                }
            };
            sizeAnim.addEventListener('finish', clearSize, { once: true });
            sizeAnim.addEventListener('cancel', clearSize, { once: true });
        }

        const exitAnim = shownPanel.animate(
            [
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                { opacity: 0, transform: `translate3d(${-dir * 16}px, 0, 0)` },
            ],
            { duration: TAB_EXIT_DURATION, easing: TAB_MOTION_EASING, fill: 'forwards' }
        );
        state.exit = exitAnim;
        const finishExit = () => {
            if (state.exit === exitAnim) {
                state.exit = null;
                clearExitingStyles(shownPanel);
                shownPanel.hidden = true;
                if (state.exitingPanel === shownPanel) state.exitingPanel = null;
                exitAnim.cancel();
                releaseOverflowIfIdle();
            }
        };
        exitAnim.addEventListener('finish', finishExit, { once: true });
        exitAnim.addEventListener('cancel', () => {
            if (state.exit === exitAnim) {
                state.exit = null;
                releaseOverflowIfIdle();
            }
        }, { once: true });

        const enterAnim = nextPanel.animate(
            [
                { opacity: 0, transform: `translate3d(${dir * 16}px, 0, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: TAB_ENTER_DURATION, easing: TAB_MOTION_EASING }
        );
        state.enter = enterAnim;
        const clearEnter = () => {
            if (state.enter === enterAnim) state.enter = null;
        };
        enterAnim.addEventListener('finish', clearEnter, { once: true });
        enterAnim.addEventListener('cancel', clearEnter, { once: true });

        return undefined;
    }, [active, keyId, mountedWrap, panelsWrapRef, panelCount, resetKey, enabled]);

    useEffect(() => () => {
        const state = animStateRef.current;
        if (state.height) {
            state.height.cancel();
            state.height = null;
        }
        if (state.enter) {
            state.enter.cancel();
            state.enter = null;
        }
        if (state.exit) {
            state.exit.cancel();
            state.exit = null;
        }
        if (state.exitingPanel) {
            clearExitingStyles(state.exitingPanel);
            state.exitingPanel = null;
        }
        if (resolvedWrapRef.current) {
            resolvedWrapRef.current.style.overflow = '';
        }
    }, []);

    return attachPanelsWrap;
}

/**
 * Coordinates horizontal smooth wheel scrolling, active-tab auto-centering,
 * and dynamic left/right gradient fade masks on overflowing `.oyiso-segmented` bars.
 */
function useSegmentedScrollBehavior(listRef, activeSelector, dependencyKey) {
    const hasCenteredRef = useRef(false);
    const animRef = useRef({ raf: 0, mode: null, target: 0, current: 0, lastTime: 0 });

    const stopScrollAnim = useCallback(() => {
        const anim = animRef.current;
        if (anim.raf && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(anim.raf);
        }
        anim.raf = 0;
        anim.mode = null;
    }, []);

    const syncFades = useCallback(() => {
        const el = listRef.current;
        if (!el) return;
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        const canLeft = maxScroll > 1 && el.scrollLeft > 1;
        const canRight = maxScroll > 1 && el.scrollLeft < maxScroll - 1;
        if (canLeft) el.setAttribute('data-fade-left', 'true');
        else el.removeAttribute('data-fade-left');
        if (canRight) el.setAttribute('data-fade-right', 'true');
        else el.removeAttribute('data-fade-right');
    }, [listRef]);

    const animateScrollTo = useCallback((targetLeft, durationMs) => {
        const el = listRef.current;
        if (!el) return;
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        const clamped = Math.max(0, Math.min(maxScroll, targetLeft));
        stopScrollAnim();

        const reducedMotion = typeof window !== 'undefined'
            && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (
            durationMs <= 0
            || reducedMotion
            || typeof requestAnimationFrame !== 'function'
            || Math.abs(clamped - el.scrollLeft) <= 1
        ) {
            el.scrollLeft = clamped;
            syncFades();
            return;
        }

        const startLeft = el.scrollLeft;
        const delta = clamped - startLeft;
        const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const anim = animRef.current;
        anim.mode = 'center';
        anim.target = clamped;

        const step = now => {
            if (anim.mode !== 'center') return;
            const currentTime = typeof now === 'number' ? now : Date.now();
            const progress = Math.min(1, Math.max(0, (currentTime - startTime) / durationMs));
            const eased = 1 - Math.pow(1 - progress, 3);
            el.scrollLeft = startLeft + delta * eased;
            syncFades();
            if (progress < 1) {
                anim.raf = requestAnimationFrame(step);
            } else {
                anim.raf = 0;
                anim.mode = null;
                el.scrollLeft = clamped;
                syncFades();
            }
        };
        anim.raf = requestAnimationFrame(step);
    }, [listRef, stopScrollAnim, syncFades]);

    const centerActiveTab = useCallback(animate => {
        const el = listRef.current;
        if (!el) return;
        syncFades();
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        if (maxScroll <= 1) return;
        const active = el.querySelector(activeSelector);
        if (!active) return;
        const target = active.offsetLeft + active.offsetWidth / 2 - el.clientWidth / 2;
        animateScrollTo(target, animate ? 260 : 0);
    }, [listRef, activeSelector, animateScrollTo, syncFades]);

    useLayoutEffect(() => {
        const shouldAnimate = hasCenteredRef.current;
        hasCenteredRef.current = true;
        centerActiveTab(shouldAnimate);
    }, [dependencyKey, centerActiveTab]);

    useEffect(() => {
        const el = listRef.current;
        if (!el) return undefined;

        const onScroll = () => syncFades();
        const onUserInteract = () => stopScrollAnim();

        const onWheel = event => {
            const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
            if (maxScroll <= 1) return;
            // Let native trackpad horizontal scroll pass through undisturbed.
            if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.deltaY === 0) return;

            const unit = event.deltaMode === 1 ? 32 : (event.deltaMode === 2 ? el.clientWidth : 1);
            const delta = event.deltaY * unit;
            const anim = animRef.current;
            const base = anim.mode === 'wheel' ? anim.target : el.scrollLeft;

            // At horizontal boundaries, let vertical wheel pass through to scroll the page.
            if ((delta < 0 && base <= 0.5) || (delta > 0 && base >= maxScroll - 0.5)) {
                return;
            }

            event.preventDefault();
            const nextTarget = Math.max(0, Math.min(maxScroll, base + delta));
            const reducedMotion = typeof window !== 'undefined'
                && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

            if (reducedMotion || typeof requestAnimationFrame !== 'function') {
                stopScrollAnim();
                el.scrollLeft = nextTarget;
                syncFades();
                return;
            }

            if (anim.mode !== 'wheel') {
                stopScrollAnim();
                anim.mode = 'wheel';
                anim.current = el.scrollLeft;
                anim.lastTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
            }
            anim.target = nextTarget;

            if (!anim.raf) {
                const tick = now => {
                    if (anim.mode !== 'wheel') return;
                    const currentTime = typeof now === 'number' ? now : Date.now();
                    const dt = Math.min(48, Math.max(4, currentTime - anim.lastTime || 16));
                    anim.lastTime = currentTime;
                    const diff = anim.target - anim.current;
                    if (Math.abs(diff) <= 0.5) {
                        anim.current = anim.target;
                        el.scrollLeft = anim.target;
                        anim.raf = 0;
                        anim.mode = null;
                        syncFades();
                        return;
                    }
                    const factor = 1 - Math.exp(-dt / 75);
                    anim.current += diff * factor;
                    el.scrollLeft = anim.current;
                    syncFades();
                    anim.raf = requestAnimationFrame(tick);
                };
                anim.raf = requestAnimationFrame(tick);
            }
        };

        el.addEventListener('scroll', onScroll, { passive: true });
        el.addEventListener('wheel', onWheel, { passive: false });
        el.addEventListener('pointerdown', onUserInteract, { passive: true });
        el.addEventListener('touchstart', onUserInteract, { passive: true });

        let observer = null;
        if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(() => syncFades());
            observer.observe(el);
        }

        syncFades();

        return () => {
            stopScrollAnim();
            el.removeEventListener('scroll', onScroll);
            el.removeEventListener('wheel', onWheel);
            el.removeEventListener('pointerdown', onUserInteract);
            el.removeEventListener('touchstart', onUserInteract);
            if (observer) observer.disconnect();
        };
    }, [listRef, syncFades, stopScrollAnim]);

    return centerActiveTab;
}

/**
 * Base sliding-pill segmented control primitive shared across the entire settings UI.
 * All segmented switchers (section tabs, value-bound tabs, theme toggles, editor mode bars,
 * preview switchers) should compose this component so pill geometry, sliding motion,
 * ResizeObserver sync, horizontal smooth scrolling, auto-centering, and edge fades remain 100% consistent.
 */
export function SettingsSegmentedControl({
    items = [],
    value,
    onValueChange,
    ariaLabel = '选项切换',
    size = 'md',
    className,
    listClassName,
    children = null,
}) {
    const listRef = useRef(null);
    const thumbKey = `${String(value ?? '')}:${items.map(item => (item?.disabled ? '0' : '1')).join('')}`;
    const thumb = useSlidingThumb(listRef, '[aria-selected="true"]', thumbKey);
    const centerActiveTab = useSegmentedScrollBehavior(listRef, '[aria-selected="true"]', thumbKey);

    return (
        <Tabs.Root
            value={value}
            className={joinClasses('oyiso-segmented-root', className)}
            onValueChange={next => {
                if (next === value) return;
                onValueChange?.(next);
            }}
        >
            {children}
            <div className={joinClasses('oyiso-segmented-shell', size === 'sm' && 'oyiso-segmented-shell--sm')}>
                <Tabs.List
                    ref={listRef}
                    className={joinClasses('oyiso-segmented', size === 'sm' && 'oyiso-segmented--sm', listClassName)}
                    aria-label={ariaLabel}
                    activateOnFocus
                    loopFocus
                >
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
                    {items.map((item, index) => {
                        const {
                            key: itemKey,
                            value: itemValue,
                            label,
                            icon,
                            disabled,
                            id,
                            controls,
                            itemProps,
                        } = item;
                        const originalOnClick = itemProps?.onClick;
                        return (
                            <Tabs.Tab
                                key={itemKey ?? `${String(itemValue)}-${index}`}
                                id={id}
                                value={itemValue}
                                disabled={disabled}
                                aria-controls={controls}
                                {...itemProps}
                                onClick={event => {
                                    originalOnClick?.(event);
                                    if (!disabled && itemValue === value) {
                                        centerActiveTab(true);
                                    }
                                }}
                                className={joinClasses('oyiso-segmented-item', itemProps?.className)}
                            >
                                {icon}
                                {label}
                            </Tabs.Tab>
                        );
                    })}
                </Tabs.List>
            </div>
        </Tabs.Root>
    );
}

/**
 * Self-contained animated tab panels container backed by `useAnimatedTabPanels`.
 * Coordinates directional cross-slide (translate3d ±16px + opacity) and lockstep
 * outer height/width transitions, while imperatively owning panel `.hidden` state.
 */
export function AnimatedTabPanels({
    keyId,
    active = 0,
    panels = [],
    resetKey = 0,
    className = '',
    panelClassName = '',
    renderPanel = null,
}) {
    const panelsWrapRef = useRef(null);
    const list = Array.isArray(panels) ? panels : [];
    const attachPanelsWrap = useAnimatedTabPanels({
        keyId,
        active,
        panelsWrapRef,
        panelCount: list.length,
        resetKey,
    });

    return (
        <div
            ref={attachPanelsWrap}
            className={joinClasses('oyiso-settings-tab-panels', className)}
            data-settings-tab-panels={keyId}
        >
            {list.map((panel, index) => (
                <div
                    key={panel?.key ?? `${String(panel?.value ?? panel?.title ?? index)}-${index}`}
                    className={joinClasses('oyiso-settings-tab-content', panelClassName, panel?.panelClassName)}
                    id={`${keyId}-panel-${index}`}
                    role="tabpanel"
                    aria-labelledby={`${keyId}-tab-${index}`}
                    data-settings-tab={keyId}
                    data-tab-index={index}
                >
                    {typeof renderPanel === 'function' ? renderPanel(panel, index) : (panel?.content ?? null)}
                </div>
            ))}
        </div>
    );
}

/**
 * Unified segmented tabs component supporting:
 * - External server-rendered panels (omit `renderPanel`)
 * - Inline React-rendered animated panels (pass `renderPanel` or `tabs[].content`)
 * - Uncontrolled mode (default, with `revertEpoch` reset) or Controlled mode (`activeValue`)
 * - Modal reopen reset (`resetKey`), per-tab icons, `disabled`, and `itemProps`
 */
export function SettingsSegmentedTabs({
    keyId,
    tabs = null,
    titles = null,
    values = null,
    name = '',
    value = '',
    activeValue = undefined,
    resetKey = 0,
    revertEpoch = 0,
    ariaLabel = '设置分组',
    size = 'md',
    onValueChange = null,
    renderPanel = null,
    renderBar = null,
    barClassName = '',
    panelsClassName = '',
    panelClassName = '',
    controlClassName = '',
    listClassName = '',
}) {
    const resolvedTitles = useMemo(() => (
        Array.isArray(tabs)
            ? tabs.map(tab => String(tab?.title ?? tab?.value ?? ''))
            : (Array.isArray(titles) ? titles : [])
    ), [tabs, titles]);
    const resolvedValues = useMemo(() => (
        Array.isArray(values) && values.length > 0
            ? values.map(v => String(v ?? ''))
            : (Array.isArray(tabs) && tabs.length > 0 && tabs.every(tab => tab && tab.value !== undefined && tab.value !== null && String(tab.value) !== '')
                ? tabs.map(tab => String(tab.value))
                : null)
    ), [tabs, values]);
    const selectable = Array.isArray(resolvedValues) && resolvedValues.length > 0;
    const isControlled = activeValue !== undefined;

    const resolveIndex = useCallback(val => {
        if (selectable) {
            const found = resolvedValues.indexOf(String(val ?? ''));
            return found >= 0 ? found : 0;
        }
        const numeric = Number(val);
        return Number.isInteger(numeric) && numeric >= 0 && numeric < resolvedTitles.length ? numeric : 0;
    }, [selectable, resolvedValues, resolvedTitles.length]);

    const [internalActive, setInternalActive] = useState(() => resolveIndex(isControlled ? activeValue : value));
    const active = isControlled ? resolveIndex(activeValue) : internalActive;
    const inputRef = useRef(null);
    const revertRef = useRef(revertEpoch);

    useLayoutEffect(() => {
        if (isControlled || !selectable || revertRef.current === revertEpoch) return;
        revertRef.current = revertEpoch;
        const nextIndex = resolveIndex(value);
        setInternalActive(nextIndex);
        if (inputRef.current) {
            inputRef.current.value = resolvedValues[nextIndex] ?? '';
        }
    }, [isControlled, revertEpoch, selectable, value, resolvedValues, resolveIndex]);

    const hasInlinePanels = typeof renderPanel === 'function'
        || (Array.isArray(tabs) && tabs.some(tab => tab && tab.content !== undefined));

    useAnimatedTabPanels({
        keyId,
        active,
        panelsWrapRef: null,
        panelCount: hasInlinePanels ? 0 : resolvedTitles.length,
        resetKey,
        enabled: !hasInlinePanels,
    });

    const handleChange = nextIndex => {
        if (nextIndex === active) return;
        if (!isControlled) {
            setInternalActive(nextIndex);
        }
        const nextValue = selectable ? (resolvedValues[nextIndex] ?? '') : nextIndex;
        if (selectable && inputRef.current) {
            inputRef.current.value = nextValue;
            inputRef.current.dispatchEvent(new Event('change', { bubbles: true }));
        }
        onValueChange?.(nextValue, nextIndex);
    };

    const controlItems = useMemo(() => resolvedTitles.map((title, index) => {
        const tab = Array.isArray(tabs) ? tabs[index] : null;
        return {
            key: tab?.key ?? (selectable ? `${resolvedValues[index]}-${index}` : `${title}-${index}`),
            id: tab?.id ?? `${keyId}-tab-${index}`,
            value: index,
            label: tab?.label ?? title,
            icon: tab?.icon ?? null,
            disabled: Boolean(tab?.disabled),
            controls: `${keyId}-panel-${index}`,
            itemProps: tab?.itemProps,
        };
    }), [keyId, tabs, resolvedTitles, resolvedValues, selectable]);

    const tabBar = (
        <SettingsSegmentedControl
            items={controlItems}
            value={active}
            onValueChange={handleChange}
            ariaLabel={ariaLabel}
            size={size}
            className={controlClassName}
            listClassName={listClassName}
        >
            {selectable && name ? (
                <input ref={inputRef} type="hidden" name={name} defaultValue={resolvedValues[active] ?? ''} />
            ) : null}
        </SettingsSegmentedControl>
    );

    if (!hasInlinePanels) {
        return tabBar;
    }

    const panelItems = Array.isArray(tabs)
        ? tabs
        : resolvedTitles.map((title, index) => ({
            title,
            value: selectable ? resolvedValues[index] : String(index),
        }));

    return (
        <>
            {typeof renderBar === 'function'
                ? renderBar(tabBar, active)
                : <div className={joinClasses('oyiso-settings-tabbar', barClassName)}>{tabBar}</div>}
            <AnimatedTabPanels
                keyId={keyId}
                active={active}
                resetKey={resetKey}
                panels={panelItems}
                renderPanel={renderPanel}
                className={panelsClassName}
                panelClassName={panelClassName}
            />
        </>
    );
}
