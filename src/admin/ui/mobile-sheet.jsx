import { useEffect, useRef } from '@wordpress/element';

const MOBILE_SHEET_QUERY = '(max-width: 782px)';
const DRAG_HEADER_SELECTOR = [
    '[data-mobile-sheet-handle]',
    '.oyiso-settings-dialog-head',
    '.oyiso-agent-tools-dialog-header-top',
    '.oyiso-agent-provider-dialog-heading',
    '.oyiso-wc-modal-header',
    '.oyiso-confirm-dialog__heading',
].join(', ');
const HEADER_INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="tab"], .oyiso-segmented';
const BODY_INTERACTIVE_SELECTOR = 'input, select, textarea, [contenteditable="true"]';
const BACKDROP_SELECTOR = [
    '.oyiso-settings-dialog-backdrop',
    '.oyiso-wc-modal-backdrop',
    '.oyiso-wc-alert-backdrop',
    '.oyiso-confirm-backdrop',
    '[data-mobile-sheet-backdrop]',
].join(', ');

function isMobileSheetMode() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia(MOBILE_SHEET_QUERY).matches;
}

function findBackdrop(dialog, backdropRef) {
    if (backdropRef?.current) return backdropRef.current;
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

function sheetRubberBand(rawDy) {
    if (rawDy >= 0) return rawDy;
    const pull = -rawDy;
    return -Math.round(((pull * 34) / (pull + 68)) * 10) / 10;
}

function eventTimestamp(event) {
    if (event && Number.isFinite(event.timeStamp) && event.timeStamp > 0) {
        return event.timeStamp;
    }
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
}

/**
 * Unified admin mobile bottom-sheet grab handle + swipe-down-to-dismiss controller.
 * Shared across Settings dialogs, WooCommerce admin modals, and AI Agent dialogs.
 *
 * Place as the first child of any mobile bottom-sheet Dialog.Popup / AlertDialog.Popup:
 * - Drag from the handle bar or header row via pointer events (mouse & touch).
 * - Drag from the scrollable body via touch when every scroll container is at scrollTop === 0.
 * - Asymptotic upward rubber-band pull, live backdrop fade, and velocity/threshold dismiss.
 */
export function MobileSheetHandle({ onClose, disabled = false, backdropRef = null, className = '' }) {
    const handleRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const disabledRef = useRef(disabled);
    const backdropRefRef = useRef(backdropRef);
    onCloseRef.current = onClose;
    disabledRef.current = disabled;
    backdropRefRef.current = backdropRef;

    useEffect(() => {
        const handleEl = handleRef.current;
        const dialog = handleEl?.parentElement;
        if (!dialog || typeof document === 'undefined') return undefined;

        let drag = null;
        let suppressBodyClickUntil = 0;
        let resetTimer = null;

        function clearStyles(targetDialog, targetBackdrop) {
            if (targetDialog) {
                targetDialog.classList.remove('is-sheet-dragging');
                targetDialog.style.transform = '';
            }
            if (targetBackdrop) {
                targetBackdrop.classList.remove('is-sheet-dragging');
                targetBackdrop.style.opacity = '';
            }
        }

        function measureVisibleHeight() {
            const rect = typeof dialog.getBoundingClientRect === 'function' ? dialog.getBoundingClientRect() : null;
            const rawHeight = (rect && rect.height > 0 ? rect.height : dialog.offsetHeight) || 360;
            return Math.max(180, rawHeight - 48);
        }

        function beginDrag(clientX, clientY, event, options) {
            if (disabledRef.current || !isMobileSheetMode()) return;
            clearTimeout(resetTimer);
            resetTimer = null;

            const backdrop = findBackdrop(dialog, backdropRefRef.current);
            const fromBody = Boolean(options?.fromBody);
            const now = eventTimestamp(event);

            drag = {
                mode: options?.mode || 'pointer',
                pointerId: options?.pointerId,
                touchId: options?.touchId,
                captureTarget: options?.captureTarget || null,
                target: options?.target || null,
                startX: clientX,
                startY: clientY,
                lastY: clientY,
                prevSampleY: clientY,
                lastTime: now,
                velocityY: 0,
                activateOffset: 0,
                offset: 0,
                maxDragY: 0,
                active: !fromBody,
                moved: false,
                fromBody,
                dialog,
                backdrop,
                height: measureVisibleHeight(),
            };

            if (!fromBody && drag.captureTarget && drag.pointerId !== undefined) {
                try { drag.captureTarget.setPointerCapture?.(drag.pointerId); } catch { /* ignore */ }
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
                    drag.moved = true;
                    drag.activateOffset = dy;
                } else {
                    return;
                }
            } else if (!drag.moved) {
                if (Math.abs(dy) < 4) return;
                drag.moved = true;
            }

            if (event?.cancelable) event.preventDefault();

            const now = eventTimestamp(event);
            const dt = now - drag.lastTime;
            if (dt >= 4) {
                const instant = (clientY - drag.prevSampleY) / dt;
                drag.velocityY = drag.velocityY * 0.35 + instant * 0.65;
                drag.prevSampleY = clientY;
                drag.lastTime = now;
            }

            const rawDrag = dy - drag.activateOffset;
            if (rawDrag > drag.maxDragY) drag.maxDragY = rawDrag;
            drag.offset = sheetRubberBand(rawDrag);

            drag.dialog.classList.add('is-sheet-dragging');
            drag.dialog.style.transform = `translate3d(0, ${Math.round(drag.offset * 10) / 10}px, 0)`;
            if (drag.backdrop) {
                drag.backdrop.classList.add('is-sheet-dragging');
                const ratio = drag.offset <= 0
                    ? 1
                    : Math.max(0.15, 1 - (drag.offset / Math.max(220, drag.height)) * 0.85);
                drag.backdrop.style.opacity = String(ratio);
            }
        }

        function endDrag(event, cancelled = false) {
            if (!drag) return;
            const current = drag;
            drag = null;

            if (current.captureTarget?.hasPointerCapture?.(current.pointerId)) {
                try { current.captureTarget.releasePointerCapture(current.pointerId); } catch { /* ignore */ }
            }

            if (!current.moved) {
                current.dialog.classList.remove('is-sheet-dragging');
                if (current.backdrop) current.backdrop.classList.remove('is-sheet-dragging');
                return;
            }

            const now = eventTimestamp(event);
            const velocity = now - current.lastTime > 100 ? 0 : current.velocityY;
            const threshold = Math.min(120, Math.max(64, current.height * 0.28));
            const shouldClose = !cancelled
                && !disabledRef.current
                && current.active
                && current.offset > 0
                && (current.offset >= threshold || (current.offset >= 28 && velocity > 0.45));

            if (current.fromBody && current.active && current.maxDragY > 8) {
                suppressBodyClickUntil = Date.now() + 260;
            }

            current.dialog.classList.remove('is-sheet-dragging');
            if (current.backdrop) current.backdrop.classList.remove('is-sheet-dragging');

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
            if (event.button !== undefined && event.button !== 0) return;
            const target = event.target;
            if (!target?.closest) return;
            if (target.closest(HEADER_INTERACTIVE_SELECTOR)) return;
            const dragRegion = target.closest(DRAG_HEADER_SELECTOR);
            if (!dragRegion) return;

            beginDrag(event.clientX || 0, event.clientY || 0, event, {
                mode: 'pointer',
                pointerId: event.pointerId,
                captureTarget: dragRegion,
                fromBody: false,
                target,
            });
        }

        function onPointerMove(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            moveDrag(event.clientX || 0, event.clientY || 0, event);
        }

        function onPointerUp(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            endDrag(event, false);
        }

        function onPointerCancel(event) {
            if (!drag || drag.mode !== 'pointer') return;
            if (drag.pointerId !== undefined && event.pointerId !== drag.pointerId) return;
            endDrag(event, true);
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
            beginDrag(touch.clientX, touch.clientY, event, {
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
            endDrag(event, false);
        }

        function onTouchCancel(event) {
            if (!drag || drag.mode !== 'touch') return;
            endDrag(event, true);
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
            const activeBackdrop = drag?.backdrop || findBackdrop(dialog, backdropRefRef.current);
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
            className={className ? `oyiso-mobile-sheet-handle ${className}` : 'oyiso-mobile-sheet-handle'}
            data-mobile-sheet-handle=""
            aria-hidden="true"
        />
    );
}
