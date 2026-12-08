import { useEffect, useRef } from '@wordpress/element';
import { ClickScrollPlugin, OverlayScrollbars } from 'overlayscrollbars';

let pluginsRegistered = false;

function ensurePlugins() {
    if (pluginsRegistered) return;
    pluginsRegistered = true;
    OverlayScrollbars.plugin(ClickScrollPlugin);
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
        const instance = OverlayScrollbars(
            { target: document.body, cancel: { body: null } },
            mergeOptions({
                overflow: { x: 'scroll', y: 'scroll' },
                scrollbars: { autoHide: 'scroll', autoHideDelay: 800 },
            })
        );
        return () => instance.destroy();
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
        const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 782px)') : null;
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
    }, [form]);
}

export function OverlayScrollBox({
    as: Tag = 'div',
    className,
    viewportClassName,
    contentClassName,
    options,
    viewportRef,
    children,
    ...props
}) {
    const hostRef = useRef(null);
    const innerViewportRef = useRef(null);
    const optionsRef = useRef(options);
    optionsRef.current = options;

    useEffect(() => {
        const target = hostRef.current;
        const viewport = innerViewportRef.current;
        if (!target || !viewport || !supportsOverlayScrollbars()) return undefined;
        ensurePlugins();
        const instance = OverlayScrollbars(
            { target, elements: { viewport } },
            mergeOptions(optionsRef.current)
        );
        return () => instance.destroy();
    }, []);

    return (
        <Tag ref={hostRef} className={className} data-overlayscrollbars-initialize="" {...props}>
            <div
                ref={node => {
                    innerViewportRef.current = node;
                    if (typeof viewportRef === 'function') viewportRef(node);
                    else if (viewportRef) viewportRef.current = node;
                }}
                className={viewportClassName}
            >
                {contentClassName ? <div className={contentClassName}>{children}</div> : children}
            </div>
        </Tag>
    );
}
