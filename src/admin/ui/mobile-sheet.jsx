import { useEffect, useRef } from '@wordpress/element';

const MOBILE_SHEET_QUERY = '(max-width: 782px)';
const DRAG_HEADER_SELECTOR = '[data-mobile-sheet-handle], .oyiso-settings-dialog-head, .oyiso-agent-tools-dialog-header-top, .oyiso-agent-provider-dialog-heading';
const HEADER_INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="tab"], .oyiso-segmented';
const BODY_INTERACTIVE_SELECTOR = 'input, select, textarea, [contenteditable="true"]';
const BACKDROP_SELECTOR = '.oyiso-settings-dialog-backdrop, [data-mobile-sheet-backdrop]';

function isMobileSheetMode() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia(MOBILE_SHEET_QUERY).matches;
}

function findBackdrop(dialog) {
    let prev = dialog?.previousElementSibling;
    while (prev) {
        if (prev.matches?.(BACKDROP_SELECTOR)) {
            return prev;
        }
        prev = prev.previousElementSibling;
    }
    return dialog?.parentElement?.querySelector?.(BACKDROP_SELECTOR) || null;
}

function hasScrolledAncestor(target, dialog) {
    let node = target;
    while (node && node !== dialog) {
        if (node.nodeType === 1 && node.scrollTop > 0) {
            return true;
        }
        node = node.parentElement;
    }
    return false;
}

/**
 * Mobile bottom-sheet grab handle + swipe-down-to-dismiss controller.
 * Drop as the first child of any mobile bottom-sheet Dialog.Popup / AlertDialog.Popup.
 * Mirrors the frontend variation swatches mobile sheet physics:
 * - Drag from the handle bar or header row via pointer events (mouse & touch).
 * - Drag from the scrollable body via touch when every scroll container is at scrollTop === 0.
 * - Upward rubber-band resistance, live backdrop fade, and velocity/threshold dismiss.
 */
export function MobileSheetHandle({ onClose, disabled = false }) {
    const handleRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const disabledRef = useRef(disabled);
    onCloseRef.current = onClose;
    disabledRef.current = disabled;

    useEffect(() => {
        const handleEl = handleRef.current;
        const dialog = handleEl?.parentElement;
        if (!dialog || typeof document === 'undefined') return undefined;

        let drag = null;
        let suppressBodyClickUntil = 0;
        let resetTimer = null;

        function clearStyles(targetDialog, targetBackdrop) {
            if (targetDialog) {
                targetDialog.classList.remove('is-dragging');
                targetDialog.style.transform = '';
            }
            if (targetBackdrop) {
                targetBackdrop.classList.remove('is-dragging');
                targetBackdrop.style.opacity = '';
            }
        }

        function beginDrag(clientX, clientY, options) {
            if (disabledRef.current || !isMobileSheetMode()) return;
            clearTimeout(resetTimer);
            resetTimer = null;

            const backdrop = findBackdrop(dialog);
            const fromBody = Boolean(options?.fromBody);
            drag = {
                mode: options?.mode || 'pointer',
                pointerId: options?.pointerId,
                touchId: options?.touchId,
                target: options?.target || null,
                startX: clientX,
                startY: clientY,
                lastY: clientY,
                activateOffset: 0,
                maxDragY: 0,
                startTime: Date.now(),
                active: !fromBody,
                fromBody,
                dialog,
                backdrop,
                height: dialog.offsetHeight || 360,
            };
            if (!fromBody) {
                dialog.classList.add('is-dragging');
                if (backdrop) backdrop.classList.add('is-dragging');
            }
        }

        function moveDrag(clientX, clientY, event) {
            if (!drag) return;
            const dx = clientX - drag.startX;
            const dy = clientY - drag.startY;
            drag.lastY = clientY;

            if (!drag.active) {
                if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 4) {
                    drag = null;
                    return;
                }
                if (dy < -2) {
                    drag = null;
                    return;
                }
                if (dy > 1) {
                    if (drag.fromBody && hasScrolledAncestor(drag.target, dialog)) {
                        drag = null;
                        return;
                    }
                    if (event?.cancelable) event.preventDefault();
                    drag.active = true;
                    drag.activateOffset = dy;
                    drag.dialog.classList.add('is-dragging');
                    if (drag.backdrop) drag.backdrop.classList.add('is-dragging');
                } else {
                    return;
                }
            }

            if (event?.cancelable) event.preventDefault();

            const rawDrag = dy - drag.activateOffset;
            if (rawDrag > drag.maxDragY) drag.maxDragY = rawDrag;
            const offset = rawDrag >= 0 ? rawDrag : Math.max(-14, rawDrag * 0.15);
            drag.dialog.style.transform = `translate3d(0, ${Math.round(offset)}px, 0)`;
            if (drag.backdrop && rawDrag > 0) {
                const ratio = Math.max(0.15, 1 - rawDrag / Math.max(220, drag.height));
                drag.backdrop.style.opacity = String(ratio);
            }
        }

        function endDrag(cancelled = false) {
            if (!drag) return;
            const current = drag;
            drag = null;

            const dy = Math.max(0, current.lastY - current.startY - current.activateOffset);
            const elapsed = Math.max(1, Date.now() - current.startTime);
            const velocity = dy / elapsed;
            const threshold = Math.min(110, Math.max(64, current.height * 0.28));
            const shouldClose = !cancelled
                && !disabledRef.current
                && current.active
                && (dy > threshold || (dy > 32 && velocity > 0.45));

            if (current.fromBody && current.active && current.maxDragY > 8) {
                suppressBodyClickUntil = Date.now() + 260;
            }

            current.dialog.classList.remove('is-dragging');
            if (current.backdrop) current.backdrop.classList.remove('is-dragging');

            if (shouldClose && typeof onCloseRef.current === 'function') {
                current.dialog.style.transform = 'translate3d(0, 100%, 0)';
                if (current.backdrop) current.backdrop.style.opacity = '0';
                onCloseRef.current();
                clearTimeout(resetTimer);
                resetTimer = setTimeout(() => {
                    resetTimer = null;
                    if (current.dialog.isConnected) {
                        current.dialog.style.transform = '';
                    }
                    if (current.backdrop?.isConnected) {
                        current.backdrop.style.opacity = '';
                    }
                }, 360);
                return;
            }

            current.dialog.style.transform = '';
            if (current.backdrop) current.backdrop.style.opacity = '';
        }

        function onPointerDown(event) {
            if (disabledRef.current || !isMobileSheetMode()) return;
            if (drag && drag.mode === 'touch') return;
            if (event.button && event.button !== 0) return;
            const target = event.target;
            if (!target?.closest) return;
            if (target.closest(HEADER_INTERACTIVE_SELECTOR)) return;
            if (!target.closest(DRAG_HEADER_SELECTOR)) return;

            beginDrag(event.clientX, event.clientY, {
                mode: 'pointer',
                pointerId: event.pointerId,
                fromBody: false,
                target,
            });
        }

        function onPointerMove(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            moveDrag(event.clientX, event.clientY, event);
        }

        function onPointerUp(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            endDrag(false);
        }

        function onPointerCancel(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            endDrag(true);
        }

        function onTouchStart(event) {
            if (disabledRef.current || !isMobileSheetMode()) return;
            if (!event.touches || event.touches.length !== 1) return;
            const target = event.target;
            if (!target?.closest) return;
            if (target.closest(DRAG_HEADER_SELECTOR) || target.closest(BODY_INTERACTIVE_SELECTOR)) return;
            if (target.closest('.oyiso-segmented')) return;
            if (hasScrolledAncestor(target, dialog)) return;

            const touch = event.touches[0];
            beginDrag(touch.clientX, touch.clientY, {
                mode: 'touch',
                touchId: touch.identifier,
                fromBody: true,
                target,
            });
        }

        function onTouchMove(event) {
            if (!drag || drag.mode !== 'touch' || !event.touches) return;
            let touch = null;
            for (let i = 0; i < event.touches.length; i++) {
                if (drag.touchId === undefined || event.touches[i].identifier === drag.touchId) {
                    touch = event.touches[i];
                    break;
                }
            }
            if (!touch) return;
            moveDrag(touch.clientX, touch.clientY, event);
        }

        function onTouchEnd(event) {
            if (!drag || drag.mode !== 'touch') return;
            if (event.changedTouches && drag.touchId !== undefined) {
                let matched = false;
                for (let i = 0; i < event.changedTouches.length; i++) {
                    if (event.changedTouches[i].identifier === drag.touchId) {
                        matched = true;
                        break;
                    }
                }
                if (!matched) return;
            }
            endDrag(false);
        }

        function onTouchCancel() {
            if (!drag || drag.mode !== 'touch') return;
            endDrag(true);
        }

        function onCaptureClick(event) {
            if (suppressBodyClickUntil && Date.now() < suppressBodyClickUntil) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }

        dialog.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('pointermove', onPointerMove, { passive: false });
        document.addEventListener('pointerup', onPointerUp);
        document.addEventListener('pointercancel', onPointerCancel);

        dialog.addEventListener('touchstart', onTouchStart, { passive: true });
        document.addEventListener('touchmove', onTouchMove, { passive: false });
        document.addEventListener('touchend', onTouchEnd);
        document.addEventListener('touchcancel', onTouchCancel);

        dialog.addEventListener('click', onCaptureClick, true);

        return () => {
            clearTimeout(resetTimer);
            const activeBackdrop = drag?.backdrop || findBackdrop(dialog);
            drag = null;
            clearStyles(dialog, activeBackdrop);
            dialog.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
            document.removeEventListener('pointercancel', onPointerCancel);
            dialog.removeEventListener('touchstart', onTouchStart);
            document.removeEventListener('touchmove', onTouchMove);
            document.removeEventListener('touchend', onTouchEnd);
            document.removeEventListener('touchcancel', onTouchCancel);
            dialog.removeEventListener('click', onCaptureClick, true);
        };
    }, []);

    return (
        <span
            ref={handleRef}
            className="oyiso-mobile-sheet-handle"
            data-mobile-sheet-handle=""
            aria-hidden="true"
        />
    );
}
