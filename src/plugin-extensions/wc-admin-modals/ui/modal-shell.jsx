import { useCallback, useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Checkbox } from '@base-ui/react/checkbox';
import { Dialog } from '@base-ui/react/dialog';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown, Minus, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';

export function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ');
}

const SMOOTH_HEIGHT_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

function measureUnscaledBox(el) {
    if (!el) return { width: 0, height: 0 };
    const rect = el.getBoundingClientRect();
    const ow = el.offsetWidth;
    const oh = el.offsetHeight;
    return {
        width: ow > 0 && Math.abs(rect.width - ow) > 1 ? ow : rect.width,
        height: oh > 0 && Math.abs(rect.height - oh) > 1 ? oh : rect.height,
    };
}

/**
 * Smoothly animates vertical height (and width when changed) on a dynamic container
 * (preview box, SKU preview list, log panel, match table panel, media strip)
 * whenever its content grows or shrinks.
 * Returns a callback ref so delayed portal mounts capture their baseline size
 * before the very first content change.
 */
export function useSmoothHeight(contentKey, { resetKey = 0, duration = 240, enabled = true } = {}) {
    const nodeRef = useRef(null);
    const lastSizeRef = useRef(null);
    const lastResetRef = useRef(resetKey);
    const lastEnabledRef = useRef(enabled);
    const animRef = useRef(null);
    const [mountedNode, setMountedNode] = useState(null);

    const cancelAnim = useCallback(() => {
        if (animRef.current) {
            const anim = animRef.current;
            animRef.current = null;
            anim.cancel();
        }
        if (nodeRef.current) {
            nodeRef.current.style.overflow = '';
        }
    }, []);

    const attachRef = useCallback(node => {
        if (nodeRef.current !== node) {
            cancelAnim();
            nodeRef.current = node;
            const initial = node && !node.closest?.('[hidden]')
                ? measureUnscaledBox(node)
                : null;
            lastSizeRef.current = initial && (initial.height > 0 || initial.width > 0) ? initial : null;
            setMountedNode(prev => (prev === node ? prev : node));
        }
    }, [cancelAnim]);

    useLayoutEffect(() => {
        const el = mountedNode || nodeRef.current;
        const resetChanged = lastResetRef.current !== resetKey;
        const justEnabled = !lastEnabledRef.current && enabled;
        lastResetRef.current = resetKey;
        lastEnabledRef.current = enabled;

        if (!el) {
            cancelAnim();
            lastSizeRef.current = null;
            return undefined;
        }

        const wasAnimating = animRef.current !== null;
        const liveSize = wasAnimating ? measureUnscaledBox(el) : null;
        if (wasAnimating) {
            cancelAnim();
        }

        if (el.closest?.('[hidden]')) {
            lastEnabledRef.current = false;
            return undefined;
        }

        const nextSize = measureUnscaledBox(el);
        if (nextSize.height <= 0 && nextSize.width <= 0 && el.getClientRects?.().length === 0) {
            return undefined;
        }
        const prevSize = wasAnimating ? liveSize : lastSizeRef.current;
        lastSizeRef.current = nextSize;

        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const animateHeight = prevSize !== null && Math.abs(nextSize.height - prevSize.height) > 0.5;
        const animateWidth = prevSize !== null && prevSize.width > 0 && nextSize.width > 0
            && Math.abs(nextSize.width - prevSize.width) > 0.5;

        if (
            !enabled
            || justEnabled
            || reducedMotion
            || resetChanged
            || (!animateHeight && !animateWidth)
            || typeof el.animate !== 'function'
        ) {
            return undefined;
        }

        const fromFrame = {};
        const toFrame = {};
        if (animateHeight) {
            fromFrame.height = `${prevSize.height}px`;
            toFrame.height = `${nextSize.height}px`;
        }
        if (animateWidth) {
            fromFrame.width = `${prevSize.width}px`;
            toFrame.width = `${nextSize.width}px`;
        }

        el.style.overflow = 'hidden';
        const anim = el.animate(
            [fromFrame, toFrame],
            { duration, easing: SMOOTH_HEIGHT_EASING }
        );
        animRef.current = anim;

        const finish = () => {
            if (animRef.current === anim) {
                animRef.current = null;
                el.style.overflow = '';
                if (!el.getClientRects || el.getClientRects().length > 0) {
                    lastSizeRef.current = measureUnscaledBox(el);
                }
            }
        };
        anim.addEventListener('finish', finish, { once: true });
        anim.addEventListener('cancel', finish, { once: true });

        return undefined;
    }, [mountedNode, contentKey, resetKey, duration, enabled, cancelAnim]);

    useEffect(() => {
        const el = mountedNode || nodeRef.current;
        if (!el) return undefined;
        const syncSize = () => {
            if (!animRef.current && !el.closest?.('[hidden]') && (!el.getClientRects || el.getClientRects().length > 0)) {
                const measured = measureUnscaledBox(el);
                if (measured.height > 0 || measured.width > 0) {
                    lastSizeRef.current = measured;
                    lastEnabledRef.current = enabled;
                }
            }
        };
        syncSize();
        if (typeof ResizeObserver !== 'function') return undefined;
        const ro = new ResizeObserver(syncSize);
        ro.observe(el);
        return () => ro.disconnect();
    }, [mountedNode, enabled, resetKey]);

    useEffect(() => cancelAnim, [cancelAnim]);

    return attachRef;
}

export function WcCheckbox({ indeterminate = false, className, ...props }) {
    const Icon = indeterminate ? Minus : Check;
    return (
        <Checkbox.Root {...props} className={joinClasses('oyiso-choice-checkbox', className)} indeterminate={indeterminate}>
            <Checkbox.Indicator><Icon size={12} strokeWidth={2.5} aria-hidden="true" /></Checkbox.Indicator>
        </Checkbox.Root>
    );
}

/**
 * Unified Base UI Select matching SettingsSelect visual tokens & focus rings,
 * portaled safely above WC modals (z-index: 100015).
 */
export function WcSelect({
    items = [],
    value = '',
    onValueChange,
    placeholder = '请选择',
    disabled = false,
    className,
    id,
    'aria-label': ariaLabel,
}) {
    const normalizedItems = Array.isArray(items) ? items : [];
    const selectedItem = normalizedItems.find(item => item.value === value) || null;
    const isDisabled = disabled || !normalizedItems.length;

    return (
        <Select.Root
            items={normalizedItems}
            value={selectedItem ? selectedItem.value : null}
            onValueChange={next => {
                if (next !== null && next !== undefined) {
                    onValueChange?.(next);
                }
            }}
            disabled={isDisabled}
            modal={false}
        >
            <Select.Trigger
                id={id}
                aria-label={ariaLabel}
                className={joinClasses('oyiso-wc-select-trigger', className)}
            >
                <span className={joinClasses('oyiso-wc-select-value', !selectedItem && 'is-placeholder')}>
                    {selectedItem ? selectedItem.label : placeholder}
                </span>
                <Select.Icon className="oyiso-wc-select-icon">
                    <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" />
                </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
                <Select.Positioner
                    className="oyiso-wc-popover-positioner"
                    sideOffset={5}
                    collisionPadding={8}
                    align="start"
                    alignItemWithTrigger={false}
                    positionMethod="fixed"
                >
                    <Select.Popup className="oyiso-wc-popover-popup oyiso-wc-select-popup">
                        <OverlayScrollBox
                            className="oyiso-wc-select-scroll"
                            viewportClassName="oyiso-wc-select-scroll-viewport"
                            contentClassName="oyiso-wc-select-scroll-content"
                        >
                            <Select.List className="oyiso-wc-select-list">
                                {normalizedItems.map(item => (
                                    <Select.Item
                                        key={item.value}
                                        value={item.value}
                                        className="oyiso-wc-select-option"
                                    >
                                        <Select.ItemText className="oyiso-wc-select-option-text">
                                            {item.label}
                                        </Select.ItemText>
                                        <Select.ItemIndicator className="oyiso-wc-select-check">
                                            <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                        </Select.ItemIndicator>
                                    </Select.Item>
                                ))}
                            </Select.List>
                        </OverlayScrollBox>
                    </Select.Popup>
                </Select.Positioner>
            </Select.Portal>
        </Select.Root>
    );
}

export function responseMessage(resp, fallback) {
    return resp && resp.data && typeof resp.data.message === 'string' && resp.data.message
        ? resp.data.message
        : fallback;
}

export function requestErrorMessage(xhr, status, fallback) {
    if (status === 'timeout') {
        return '请求超时，请重试。';
    }
    return responseMessage(xhr && xhr.responseJSON, fallback);
}

/**
 * Shared AJAX helper backed by jQuery.ajax when present (preserving WordPress/WooCommerce
 * prefilters, ajaxTransports, timeout semantics, and synchronous beforeSend cancellations),
 * with a clean fetch fallback.
 *
 * Returns `{ promise, abort }`. When aborted, the promise resolves to `{ aborted: true }`
 * and never triggers unhandled rejections.
 */
export function sendAjax({ url, data, timeout = 30000 }) {
    let aborted = false;
    let settled = false;
    let activeXhr = null;
    let abortController = null;
    let timer = 0;

    const abort = () => {
        if (aborted) return;
        aborted = true;
        if (timer) {
            clearTimeout(timer);
            timer = 0;
        }
        const xhr = activeXhr;
        activeXhr = null;
        if (xhr && typeof xhr.abort === 'function') {
            try { xhr.abort(); } catch { /* ignore */ }
        }
        if (abortController) {
            try { abortController.abort(); } catch { /* ignore */ }
            abortController = null;
        }
    };

    const $ = typeof window !== 'undefined' ? window.jQuery : null;

    const promise = new Promise(resolve => {
        const done = result => {
            if (settled) return;
            settled = true;
            if (timer) {
                clearTimeout(timer);
                timer = 0;
            }
            activeXhr = null;
            resolve(aborted ? { aborted: true } : result);
        };

        if ($ && typeof $.ajax === 'function') {
            const handleFail = (xhr, status) => {
                if (aborted || status === 'abort') {
                    done({ aborted: true });
                    return;
                }
                done({ ok: false, xhr: xhr || null, status: status || 'error', resp: xhr?.responseJSON ?? null });
            };

            try {
                const jqXhr = $.ajax({
                    url,
                    type: 'POST',
                    dataType: 'json',
                    timeout,
                    data,
                    success(resp) {
                        if (aborted) {
                            done({ aborted: true });
                            return;
                        }
                        done({ ok: true, xhr: jqXhr, status: 'success', resp });
                    },
                    error: handleFail,
                });
                activeXhr = jqXhr;
                if (jqXhr && typeof jqXhr.fail === 'function') {
                    jqXhr.fail(handleFail);
                }
            } catch {
                handleFail(null, 'error');
            }
            return;
        }

        const body = new URLSearchParams();
        for (const [key, value] of Object.entries(data || {})) {
            if (value === undefined || value === null) continue;
            if (Array.isArray(value)) {
                value.forEach(item => body.append(`${key}[]`, String(item)));
            } else {
                body.append(key, String(value));
            }
        }

        abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let timedOut = false;
        if (timeout > 0 && abortController) {
            timer = window.setTimeout(() => {
                timedOut = true;
                try { abortController?.abort(); } catch { /* ignore */ }
            }, timeout);
        }

        fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            body,
            signal: abortController?.signal,
        }).then(async response => {
            let json = null;
            try { json = await response.json(); } catch { /* non-JSON */ }
            if (aborted) {
                done({ aborted: true });
                return;
            }
            if (!response.ok) {
                done({ ok: false, xhr: { responseJSON: json, status: response.status }, status: 'error', resp: json });
                return;
            }
            done({ ok: true, xhr: null, status: 'success', resp: json });
        }).catch(() => {
            if (aborted) {
                done({ aborted: true });
                return;
            }
            done({ ok: false, xhr: null, status: timedOut ? 'timeout' : 'error', resp: null });
        });
    });

    return { promise, abort };
}

function sheetRubberBand(rawDy) {
    if (rawDy >= 0) return rawDy;
    const pull = -rawDy;
    return -Math.round((pull * 34) / (pull + 68) * 10) / 10;
}

/**
 * Mobile bottom-sheet pointer drag-to-dismiss hook (active <= 782px).
 * Matches AI Assistant's silky upward rubber-band pull, backdrop opacity fade,
 * velocity/distance dismiss, and smooth snap-back.
 */
function useSheetDrag({ open, disabled, popupRef, backdropRef, onDismiss }) {
    const dragRef = useRef(null);
    const snapTimerRef = useRef(0);

    const clearInlineDragStyles = useCallback(() => {
        if (snapTimerRef.current) {
            clearTimeout(snapTimerRef.current);
            snapTimerRef.current = 0;
        }
        const popup = popupRef.current;
        const backdrop = backdropRef.current;
        if (popup) {
            popup.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
            popup.style.transform = '';
        }
        if (backdrop) {
            backdrop.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
            backdrop.style.opacity = '';
        }
    }, [popupRef, backdropRef]);

    useEffect(() => {
        if (!open) {
            dragRef.current = null;
            clearInlineDragStyles();
        }
        return clearInlineDragStyles;
    }, [open, clearInlineDragStyles]);

    const onHandlePointerDown = useCallback(event => {
        if (disabled || !open) return;
        if (event.button !== undefined && event.button !== 0) return;
        if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 782px)').matches) return;
        if (event.target?.closest?.('button, a, input, select, textarea')) return;

        const popup = popupRef.current;
        if (!popup) return;

        if (snapTimerRef.current) {
            clearTimeout(snapTimerRef.current);
            snapTimerRef.current = 0;
        }
        popup.classList.remove('is-sheet-snapping');
        backdropRef.current?.classList.remove('is-sheet-snapping');

        const rect = popup.getBoundingClientRect();
        const visibleHeight = Math.max(180, rect.height - 48);
        const now = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();

        dragRef.current = {
            id: event.pointerId,
            startY: event.clientY,
            lastY: event.clientY,
            lastTime: now,
            velocityY: 0,
            offset: 0,
            sheetHeight: visibleHeight,
            moved: false,
            target: event.currentTarget,
        };

        try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
    }, [disabled, open, popupRef, backdropRef]);

    useEffect(() => {
        if (!open) return undefined;

        const onPointerMove = event => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.id) return;
            const dy = event.clientY - drag.startY;
            if (!drag.moved && Math.abs(dy) < 4) return;
            drag.moved = true;
            event.preventDefault();

            const now = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();
            const dt = now - drag.lastTime;
            if (dt >= 4) {
                const instant = (event.clientY - drag.lastY) / dt;
                drag.velocityY = drag.velocityY * 0.35 + instant * 0.65;
                drag.lastY = event.clientY;
                drag.lastTime = now;
            }

            drag.offset = sheetRubberBand(dy);
            const popup = popupRef.current;
            const backdrop = backdropRef.current;
            if (popup) {
                popup.classList.add('is-sheet-dragging');
                popup.style.transform = `translate3d(0, ${drag.offset.toFixed(1)}px, 0)`;
            }
            if (backdrop) {
                backdrop.classList.add('is-sheet-dragging');
                const ratio = drag.offset <= 0
                    ? 1
                    : Math.max(0.15, 1 - (drag.offset / drag.sheetHeight) * 0.85);
                backdrop.style.opacity = String(ratio);
            }
        };

        const finishDrag = (event, cancelled = false) => {
            const drag = dragRef.current;
            if (!drag || (event && event.pointerId !== drag.id)) return;
            dragRef.current = null;
            if (drag.target?.hasPointerCapture?.(drag.id)) {
                try { drag.target.releasePointerCapture(drag.id); } catch { /* ignore */ }
            }

            const popup = popupRef.current;
            const backdrop = backdropRef.current;
            if (!drag.moved) {
                popup?.classList.remove('is-sheet-dragging');
                backdrop?.classList.remove('is-sheet-dragging');
                return;
            }

            const now = event && Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();
            const velocity = now - drag.lastTime > 100 ? 0 : drag.velocityY;
            const threshold = Math.min(120, drag.sheetHeight * 0.28);
            const shouldDismiss = !cancelled && drag.offset > 0 && (drag.offset >= threshold || (drag.offset >= 28 && velocity > 0.45));

            popup?.classList.remove('is-sheet-dragging');
            backdrop?.classList.remove('is-sheet-dragging');

            if (shouldDismiss) {
                if (popup) popup.style.transform = '';
                if (backdrop) backdrop.style.opacity = '';
                onDismiss?.();
                return;
            }

            if (popup) {
                popup.classList.add('is-sheet-snapping');
                popup.style.transform = 'translate3d(0, 0, 0)';
            }
            if (backdrop) {
                backdrop.classList.add('is-sheet-snapping');
                backdrop.style.opacity = '1';
            }
            snapTimerRef.current = window.setTimeout(() => {
                snapTimerRef.current = 0;
                clearInlineDragStyles();
            }, 340);
        };

        const onUp = event => finishDrag(event, false);
        const onCancel = event => finishDrag(event, true);

        document.addEventListener('pointermove', onPointerMove, { passive: false });
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onCancel);
        return () => {
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onCancel);
        };
    }, [open, popupRef, backdropRef, onDismiss, clearInlineDragStyles]);

    return onHandlePointerDown;
}

/**
 * Shared Base UI Dialog shell matching Oyiso Settings' editorial dialog framing,
 * neutral non-blurred backdrop (`rgba(0, 0, 0, 0.36)`), and mobile bottom-sheet behavior.
 */
export function WcModalDialog({
    open,
    onRequestClose,
    onOpenChangeComplete,
    title,
    titleId,
    size = 'md',
    busy = false,
    inert = false,
    modal = true,
    id,
    className,
    backdropClassName,
    bodyClassName,
    footer = null,
    headerExtra = null,
    children,
}) {
    const popupRef = useRef(null);
    const backdropRef = useRef(null);

    const handleSheetPointerDown = useSheetDrag({
        open,
        disabled: busy || inert,
        popupRef,
        backdropRef,
        onDismiss: onRequestClose,
    });

    // Support Escape key even when `modal={false}` (e.g. ImageMatch allowing wp.media overlay)
    useEffect(() => {
        if (!open || modal) return undefined;
        const onKeyDown = event => {
            if (event.key !== 'Escape' || busy || inert) return;
            event.preventDefault();
            onRequestClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [open, modal, busy, inert, onRequestClose]);

    const handleOpenChange = nextOpen => {
        if (nextOpen) return;
        if (busy || inert) return;
        onRequestClose?.();
    };

    return (
        <Dialog.Root
            open={open}
            onOpenChange={handleOpenChange}
            onOpenChangeComplete={onOpenChangeComplete}
            modal={modal}
            disablePointerDismissal={busy || inert}
        >
            <Dialog.Portal>
                <Dialog.Backdrop
                    ref={backdropRef}
                    className={joinClasses(
                        'oyiso-wc-modal-backdrop',
                        inert && 'is-inert',
                        backdropClassName
                    )}
                    onClick={!modal ? () => { if (!busy && !inert) onRequestClose?.(); } : undefined}
                />
                <Dialog.Popup
                    ref={popupRef}
                    id={id}
                    aria-hidden={inert ? 'true' : undefined}
                    inert={inert ? '' : undefined}
                    className={joinClasses(
                        'oyiso-wc-modal-popup',
                        `oyiso-wc-modal-popup--${size}`,
                        inert && 'is-inert',
                        className
                    )}
                >
                    <div
                        className="oyiso-wc-modal-sheet-handle"
                        aria-hidden="true"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <span className="oyiso-wc-modal-sheet-grabber" />
                    </div>
                    <div
                        className="oyiso-wc-modal-header"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <Dialog.Title id={titleId} className="oyiso-wc-modal-title">
                            {title}
                        </Dialog.Title>
                        <div className="oyiso-wc-modal-header-end">
                            {headerExtra}
                            <Dialog.Close
                                className="oyiso-wc-modal-close"
                                aria-label="关闭"
                                disabled={busy}
                            >
                                <X size={16} strokeWidth={2} aria-hidden="true" />
                            </Dialog.Close>
                        </div>
                    </div>
                    <div className={joinClasses('oyiso-wc-modal-body', bodyClassName)}>
                        {children}
                    </div>
                    {footer ? (
                        <div className="oyiso-wc-modal-footer">
                            {footer}
                        </div>
                    ) : null}
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

/**
 * Shared nested AlertDialog for destructive secondary confirmations (e.g. Delete SKU).
 */
export function WcAlertDialog({
    open,
    onOpenChange,
    onOpenChangeComplete,
    title,
    description,
    cancelLabel = '取消',
    confirmLabel = '确认',
    danger = false,
    busy = false,
    onConfirm,
}) {
    const popupRef = useRef(null);
    const backdropRef = useRef(null);

    const handleSheetPointerDown = useSheetDrag({
        open,
        disabled: busy,
        popupRef,
        backdropRef,
        onDismiss: () => onOpenChange?.(false),
    });

    return (
        <AlertDialog.Root
            open={open}
            onOpenChange={nextOpen => {
                if (!nextOpen && busy) return;
                onOpenChange?.(nextOpen);
            }}
            onOpenChangeComplete={onOpenChangeComplete}
        >
            <AlertDialog.Portal>
                <AlertDialog.Backdrop ref={backdropRef} className="oyiso-wc-alert-backdrop" />
                <AlertDialog.Popup
                    ref={popupRef}
                    className="oyiso-wc-modal-popup oyiso-wc-modal-popup--sm oyiso-wc-modal-alert"
                >
                    <div
                        className="oyiso-wc-modal-sheet-handle"
                        aria-hidden="true"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <span className="oyiso-wc-modal-sheet-grabber" />
                    </div>
                    <div
                        className="oyiso-wc-modal-header"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <AlertDialog.Title className="oyiso-wc-modal-title">
                            {title}
                        </AlertDialog.Title>
                        <AlertDialog.Close
                            className="oyiso-wc-modal-close"
                            aria-label="关闭"
                            disabled={busy}
                        >
                            <X size={16} strokeWidth={2} aria-hidden="true" />
                        </AlertDialog.Close>
                    </div>
                    <div className="oyiso-wc-modal-body">
                        <AlertDialog.Description className="oyiso-wc-modal-desc">
                            {description}
                        </AlertDialog.Description>
                    </div>
                    <div className="oyiso-wc-modal-footer">
                        <AlertDialog.Close className="oyiso-wc-btn" disabled={busy}>
                            {cancelLabel}
                        </AlertDialog.Close>
                        <button
                            type="button"
                            className={joinClasses('oyiso-wc-btn', danger ? 'oyiso-wc-btn--danger' : 'oyiso-wc-btn--primary')}
                            disabled={busy}
                            onClick={onConfirm}
                        >
                            {confirmLabel}
                        </button>
                    </div>
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}
