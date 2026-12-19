import { useEffect, useRef, useState } from '@wordpress/element';
import { ClickScrollPlugin, OverlayScrollbars } from 'overlayscrollbars';

let pluginsRegistered = false;
const NATIVE_SCROLL_QUERY = '(max-width: 782px), (pointer: coarse)';

function ensurePlugins() {
    if (pluginsRegistered) return;
    pluginsRegistered = true;
    OverlayScrollbars.plugin(ClickScrollPlugin);
}

function prefersNativeScroll() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia(NATIVE_SCROLL_QUERY).matches;
}

function usePrefersNativeScroll() {
    const [nativeScroll, setNativeScroll] = useState(prefersNativeScroll);

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return undefined;
        }
        const mq = window.matchMedia(NATIVE_SCROLL_QUERY);
        const sync = () => setNativeScroll(mq.matches);
        sync();
        mq.addEventListener?.('change', sync);
        return () => mq.removeEventListener?.('change', sync);
    }, []);

    return nativeScroll;
}

function toNativeOverflow(mode, fallback) {
    if (mode === 'scroll' || mode === 'visible-scroll') return 'auto';
    if (mode === 'hidden' || mode === 'visible-hidden') return 'hidden';
    if (mode === 'visible') return 'visible';
    return fallback;
}

const DEFAULT_OPTIONS = {
    overflow: {
        x: 'hidden',
        y: 'scroll',
    },
    scrollbars: {
        theme: 'os-theme-oyiso',
        visibility: 'auto',
        autoHide: 'leave',
        autoHideDelay: 500,
        dragScroll: true,
        clickScroll: true,
    },
};

function mergeOptions(overrides) {
    if (!overrides) return DEFAULT_OPTIONS;
    return {
        ...DEFAULT_OPTIONS,
        ...overrides,
        overflow: {
            ...DEFAULT_OPTIONS.overflow,
            ...(overrides.overflow || {}),
        },
        scrollbars: {
            ...DEFAULT_OPTIONS.scrollbars,
            ...(overrides.scrollbars || {}),
        },
    };
}

function supportsOverlayScrollbars() {
    return typeof ResizeObserver === 'function' && typeof ResizeObserver.prototype?.disconnect === 'function';
}

export function useBodyScrollbar() {
    useEffect(() => {
        if (typeof document === 'undefined' || !document.body || !supportsOverlayScrollbars()) {
            return undefined;
        }
        ensurePlugins();
        const mq = typeof window.matchMedia === 'function' ? window.matchMedia(NATIVE_SCROLL_QUERY) : null;
        let instance = null;

        const sync = () => {
            if (mq?.matches) {
                if (instance) {
                    instance.destroy();
                    instance = null;
                }
                return;
            }
            if (!instance) {
                instance = OverlayScrollbars(
                    { target: document.body, cancel: { body: null } },
                    mergeOptions({
                        overflow: { x: 'scroll', y: 'scroll' },
                        scrollbars: { autoHide: 'scroll', autoHideDelay: 800 },
                    })
                );
            }
        };

        sync();
        mq?.addEventListener?.('change', sync);
        return () => {
            mq?.removeEventListener?.('change', sync);
            instance?.destroy();
        };
    }, []);
}

export function useWorkspaceScrollbar(form) {
    useEffect(() => {
        if (typeof document === 'undefined' || !form || !supportsOverlayScrollbars()) {
            return undefined;
        }
        const host = form.querySelector('.oyiso-settings-scroll');
        const viewport = form.querySelector('.oyiso-settings-scroll-viewport');
        if (!host || !viewport) {
            return undefined;
        }
        ensurePlugins();
        const mq = typeof window.matchMedia === 'function' ? window.matchMedia(NATIVE_SCROLL_QUERY) : null;
        let instance = null;

        const sync = () => {
            if (mq?.matches) {
                if (instance) {
                    instance.destroy();
                    instance = null;
                }
                return;
            }
            if (!instance) {
                instance = OverlayScrollbars(
                    { target: host, elements: { viewport } },
                    mergeOptions({
                        overflow: { x: 'hidden', y: 'scroll' },
                        scrollbars: { autoHide: 'leave', autoHideDelay: 500 },
                    })
                );
            }
        };

        sync();
        mq?.addEventListener?.('change', sync);
        return () => {
            mq?.removeEventListener?.('change', sync);
            instance?.destroy();
        };
    }, [form]);
}

function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ') || undefined;
}

function setBoolAttr(node, name, active) {
    const has = node.hasAttribute(name);
    if (active === has) return;
    if (active) node.setAttribute(name, 'true');
    else node.removeAttribute(name);
}

export function OverlayScrollBox({
    as: Tag = 'div',
    className,
    viewportClassName,
    contentClassName,
    options,
    fade = false,
    viewportRef,
    children,
    ...props
}) {
    const hostRef = useRef(null);
    const innerViewportRef = useRef(null);
    const instanceRef = useRef(null);
    const optionsRef = useRef(options);
    optionsRef.current = options;
    const nativeScroll = usePrefersNativeScroll();

    useEffect(() => {
        if (nativeScroll) return undefined;
        const target = hostRef.current;
        const viewport = innerViewportRef.current;
        if (!target || !viewport || !supportsOverlayScrollbars()) return undefined;
        ensurePlugins();
        const instance = OverlayScrollbars(
            { target, elements: { viewport } },
            mergeOptions(optionsRef.current)
        );
        instanceRef.current = instance;
        return () => {
            instanceRef.current = null;
            instance.destroy();
        };
    }, [nativeScroll]);

    useEffect(() => {
        const viewport = innerViewportRef.current;
        if (!viewport) return undefined;

        if (!fade) {
            setBoolAttr(viewport, 'data-fade-top', false);
            setBoolAttr(viewport, 'data-fade-bottom', false);
            return undefined;
        }

        const syncFade = () => {
            const scrollTop = viewport.scrollTop;
            const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
            setBoolAttr(viewport, 'data-fade-top', scrollTop > 1);
            setBoolAttr(viewport, 'data-fade-bottom', viewport.clientHeight > 0 && maxScroll - scrollTop > 1);
        };

        syncFade();
        viewport.addEventListener('scroll', syncFade, { passive: true });
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', syncFade, { passive: true });
        }

        let ro = null;
        if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(syncFade);
            ro.observe(viewport);
            if (viewport.firstElementChild) {
                ro.observe(viewport.firstElementChild);
            }
        }

        const instance = instanceRef.current;
        const offOs = instance
            ? instance.on({ initialized: syncFade, updated: syncFade, scroll: syncFade })
            : null;

        return () => {
            viewport.removeEventListener('scroll', syncFade);
            if (typeof window !== 'undefined') {
                window.removeEventListener('resize', syncFade);
            }
            ro?.disconnect();
            if (offOs && instance && !instance.state().destroyed) {
                offOs();
            }
            setBoolAttr(viewport, 'data-fade-top', false);
            setBoolAttr(viewport, 'data-fade-bottom', false);
        };
    }, [fade, nativeScroll]);

    const nativeViewportStyle = nativeScroll
        ? {
            overflowX: toNativeOverflow(options?.overflow?.x, 'hidden'),
            overflowY: toNativeOverflow(options?.overflow?.y, 'auto'),
            WebkitOverflowScrolling: 'touch',
            overscrollBehavior: 'contain',
        }
        : undefined;

    return (
        <Tag
            ref={hostRef}
            className={joinClasses(className, fade && 'oyiso-scroll-fade')}
            data-overlayscrollbars-initialize={nativeScroll ? undefined : ''}
            data-oyiso-native-scroll={nativeScroll ? '' : undefined}
            {...props}
        >
            <div
                ref={node => {
                    innerViewportRef.current = node;
                    if (typeof viewportRef === 'function') viewportRef(node);
                    else if (viewportRef) viewportRef.current = node;
                }}
                className={joinClasses(viewportClassName, fade && 'oyiso-scroll-fade-viewport')}
                style={nativeViewportStyle}
            >
                {contentClassName ? <div className={contentClassName}>{children}</div> : children}
            </div>
        </Tag>
    );
}
