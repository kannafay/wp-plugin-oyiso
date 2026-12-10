import { useEffect } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Checkbox } from '@base-ui/react/checkbox';
import { Dialog } from '@base-ui/react/dialog';
import { Check, Minus, X } from 'lucide-react';

export function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ');
}

export function WcCheckbox({ indeterminate = false, className, ...props }) {
    const Icon = indeterminate ? Minus : Check;
    return (
        <Checkbox.Root {...props} className={joinClasses('oyiso-choice-checkbox', className)} indeterminate={indeterminate}>
            <Checkbox.Indicator><Icon size={12} strokeWidth={2.5} aria-hidden="true" /></Checkbox.Indicator>
        </Checkbox.Root>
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

        // Fetch fallback when jQuery is not loaded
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

/**
 * Shared Base UI Dialog shell matching Oyiso Settings' editorial dialog framing
 * and neutral non-blurred backdrop (`rgba(0, 0, 0, 0.36)`).
 */
export function WcModalDialog({
    open,
    onRequestClose,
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
            modal={modal}
            disablePointerDismissal={busy || inert}
        >
            <Dialog.Portal>
                <Dialog.Backdrop
                    className={joinClasses(
                        'oyiso-wc-modal-backdrop',
                        inert && 'is-inert',
                        backdropClassName
                    )}
                    onClick={!modal ? () => { if (!busy && !inert) onRequestClose?.(); } : undefined}
                />
                <Dialog.Popup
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
                    <div className="oyiso-wc-modal-header">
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
    title,
    description,
    cancelLabel = '取消',
    confirmLabel = '确认',
    danger = false,
    busy = false,
    onConfirm,
}) {
    return (
        <AlertDialog.Root
            open={open}
            onOpenChange={nextOpen => {
                if (!nextOpen && busy) return;
                onOpenChange?.(nextOpen);
            }}
        >
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="oyiso-wc-alert-backdrop" />
                <AlertDialog.Popup className="oyiso-wc-modal-popup oyiso-wc-modal-popup--sm oyiso-wc-modal-alert">
                    <div className="oyiso-wc-modal-header">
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
