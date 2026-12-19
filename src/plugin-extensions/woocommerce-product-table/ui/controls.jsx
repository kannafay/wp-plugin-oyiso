import { createPortal, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Checkbox } from '@base-ui/react/checkbox';
import { Dialog } from '@base-ui/react/dialog';
import { Popover } from '@base-ui/react/popover';
import { Select } from '@base-ui/react/select';
import { Toast } from '@base-ui/react/toast';
import { Check, ChevronDown, CircleAlert, Minus, Search, TriangleAlert, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { useSmoothHeight } from '../../wc-admin-modals/ui/modal-shell';

export function joinClasses(...names) {
    return names.filter(Boolean).join(' ');
}

export function OptCheckbox({
    checked,
    indeterminate = false,
    disabled = false,
    onCheckedChange,
    ariaLabel,
    onClick,
    className,
}) {
    return (
        <Checkbox.Root
            checked={Boolean(checked)}
            indeterminate={Boolean(indeterminate)}
            disabled={disabled}
            aria-label={ariaLabel}
            className={joinClasses('oyiso-choice-checkbox', 'opt-checkbox', className)}
            onClick={onClick}
            onCheckedChange={next => onCheckedChange?.(Boolean(next))}
        >
            <Checkbox.Indicator
                keepMounted
                className="opt-checkbox-indicator"
                render={(props, state) => (
                    <span {...props}>
                        {state.indeterminate ? (
                            <Minus size={11} strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                            <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                        )}
                    </span>
                )}
            />
        </Checkbox.Root>
    );
}

/**
 * Compact Base UI Select styled identically to Oyiso Settings Select.
 */
export function OptSelect({
    value,
    onValueChange,
    items,
    disabled = false,
    ariaLabel,
    className,
}) {
    const normalized = useMemo(
        () => (items || []).map(item => ({ value: String(item.value), label: String(item.label) })),
        [items]
    );
    const active = normalized.find(item => item.value === String(value));

    return (
        <Select.Root
            value={String(value)}
            disabled={disabled}
            items={normalized}
            modal={false}
            onValueChange={next => {
                if (next != null) onValueChange?.(String(next));
            }}
        >
            <Select.Trigger
                className={joinClasses('opt-select-trigger', className)}
                aria-label={ariaLabel}
            >
                <Select.Value className="opt-select-value">
                    {active ? active.label : ''}
                </Select.Value>
                <Select.Icon className="opt-select-chevron" aria-hidden="true">
                    <ChevronDown size={14} strokeWidth={1.9} />
                </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
                <Select.Positioner
                    className="opt-popover-positioner"
                    sideOffset={5}
                    collisionPadding={8}
                    align="start"
                    alignItemWithTrigger={false}
                    positionMethod="fixed"
                >
                    <Select.Popup className="opt-popover-popup opt-select-popup">
                        <OverlayScrollBox
                            className="opt-popover-scroll"
                            viewportClassName="opt-popover-scroll-viewport"
                            contentClassName="opt-popover-scroll-content"
                            options={{ scrollbars: { autoHide: 'never' } }}
                        >
                            <Select.List className="opt-popover-list">
                                {normalized.map(item => (
                                    <Select.Item
                                        key={item.value}
                                        value={item.value}
                                        className="opt-popover-option"
                                    >
                                        <Select.ItemText className="opt-popover-option-label">
                                            {item.label}
                                        </Select.ItemText>
                                        <Select.ItemIndicator className="opt-popover-check">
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

/**
 * Searchable filter dropdown backed by Base UI Popover.
 * Automatically enables search input when option count exceeds 8.
 */
export function OptFilterDropdown({
    icon: Icon,
    label,
    value,
    items,
    onChange,
    disabled = false,
    align = 'start',
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const searchRef = useRef(null);

    const searchable = items.length > 8;
    const activeItem = items.find(item => item.value === value) || items[0];
    const isFiltered = value !== 'all';

    const visibleItems = useMemo(() => {
        const term = query.trim().toLowerCase();
        if (!term) return items;
        return items.filter(item => item.label.toLowerCase().includes(term));
    }, [items, query]);

    useEffect(() => {
        if (!open || !searchable) return undefined;
        const frame = window.requestAnimationFrame(() => {
            searchRef.current?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, searchable]);

    return (
        <Popover.Root
            open={open}
            onOpenChange={nextOpen => {
                if (nextOpen) setQuery('');
                setOpen(nextOpen);
            }}
            onOpenChangeComplete={nextOpen => {
                if (!nextOpen) setQuery('');
            }}
            modal={false}
        >
            <Popover.Trigger
                type="button"
                disabled={disabled}
                className={joinClasses('opt-btn opt-btn--filter', isFiltered && 'is-active')}
            >
                {Icon ? <Icon size={13.5} strokeWidth={1.9} className="opt-btn-icon" aria-hidden="true" /> : null}
                <span className="opt-filter-prefix">{label}</span>
                {isFiltered ? (
                    <span className="opt-filter-val">{activeItem ? activeItem.label : '全部'}</span>
                ) : null}
                <ChevronDown size={13} strokeWidth={2} className="opt-btn-caret" aria-hidden="true" />
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Positioner
                    className="opt-popover-positioner"
                    sideOffset={5}
                    collisionPadding={10}
                    align={align}
                    positionMethod="fixed"
                >
                    <Popover.Popup className="opt-popover-popup opt-filter-popup">
                        {searchable ? (
                            <div className="opt-popover-search">
                                <Search size={13.5} strokeWidth={2} aria-hidden="true" />
                                <input
                                    ref={searchRef}
                                    type="text"
                                    className="opt-popover-search-input"
                                    value={query}
                                    placeholder={`搜索${label}…`}
                                    aria-label={`搜索${label}`}
                                    onChange={e => setQuery(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === 'Escape' && query) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setQuery('');
                                        }
                                    }}
                                />
                                {query ? (
                                    <button
                                        type="button"
                                        className="opt-popover-search-clear"
                                        aria-label="清空搜索"
                                        onClick={() => {
                                            setQuery('');
                                            searchRef.current?.focus();
                                        }}
                                    >
                                        <X size={12} strokeWidth={2} aria-hidden="true" />
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                        <OverlayScrollBox
                            className="opt-popover-scroll"
                            viewportClassName="opt-popover-scroll-viewport"
                            contentClassName="opt-popover-scroll-content"
                            options={{ scrollbars: { autoHide: 'never' } }}
                        >
                            <div className="opt-popover-list" role="listbox" aria-label={label}>
                                {visibleItems.length === 0 ? (
                                    <div className="opt-popover-empty">没有匹配项</div>
                                ) : visibleItems.map(item => {
                                    const selected = item.value === value;
                                    return (
                                        <button
                                            key={item.value}
                                            type="button"
                                            role="option"
                                            aria-selected={selected}
                                            className={joinClasses('opt-popover-option', selected && 'is-selected')}
                                            onClick={() => {
                                                onChange(item.value);
                                                setOpen(false);
                                            }}
                                        >
                                            <span className="opt-popover-option-main">
                                                {item.dotColor ? (
                                                    <span className="opt-dot" style={{ background: item.dotColor }} aria-hidden="true" />
                                                ) : null}
                                                <span className="opt-popover-option-label">{item.label}</span>
                                            </span>
                                            <span className="opt-popover-option-end">
                                                {typeof item.count === 'number' ? (
                                                    <span className="opt-popover-count">{item.count}</span>
                                                ) : null}
                                                {selected ? (
                                                    <span className="opt-popover-check">
                                                        <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                                    </span>
                                                ) : null}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </OverlayScrollBox>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

/**
 * Portaled 10px-radius 3-side-equal-padding hover cover preview card
 * matching ImageMatchModal & variation-inline.
 */
export function OptHoverPreview({ preview }) {
    if (!preview || typeof document === 'undefined' || !document.body) {
        return null;
    }
    return createPortal(
        <div
            className={joinClasses('opt-preview-pop', preview.below && 'is-below')}
            style={{ left: `${preview.left}px`, top: `${preview.top}px` }}
            aria-hidden="true"
        >
            <div className="opt-preview-frame">
                <img src={preview.url} alt="" />
            </div>
            {preview.label ? <span className="opt-preview-name">{preview.label}</span> : null}
        </div>,
        document.body
    );
}

function sheetRubberBand(rawDy) {
    if (rawDy >= 0) return rawDy;
    const pull = -rawDy;
    return -Math.round((pull * 34) / (pull + 68) * 10) / 10;
}

/**
 * Unified Oyiso Settings Dialog shell:
 * - Neutral non-blurred backdrop (`rgba(0, 0, 0, 0.36)`)
 * - Smooth height/width transitions via `useSmoothHeight`
 * - Desktop centered modal (`sm` / `md` / `lg`)
 * - Mobile `12px 12px 0 0` bottom sheet with rubber-band drag-to-dismiss
 */
export function OptModalDialog({
    open,
    onRequestClose,
    onOpenChangeComplete,
    title,
    subtitle = null,
    headerLeading = null,
    headerExtra = null,
    size = 'lg',
    busy = false,
    smoothKey = 0,
    bodyClassName = '',
    footer = null,
    children,
    id,
}) {
    const popupRef = useRef(null);
    const backdropRef = useRef(null);
    const dragRef = useRef(null);
    const snapTimerRef = useRef(0);
    const smoothBodyRef = useSmoothHeight(smoothKey, { enabled: open, resetKey: open ? 1 : 0 });

    const clearInlineDragStyles = useCallback(() => {
        if (snapTimerRef.current) {
            window.clearTimeout(snapTimerRef.current);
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
    }, []);

    useEffect(() => {
        if (!open) {
            dragRef.current = null;
            clearInlineDragStyles();
        }
        return clearInlineDragStyles;
    }, [open, clearInlineDragStyles]);

    const handleSheetPointerDown = useCallback(event => {
        if (!open || busy) return;
        if (event.button !== undefined && event.button !== 0) return;
        if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 782px)').matches) return;
        if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return;
        const popup = popupRef.current;
        if (!popup) return;

        if (snapTimerRef.current) {
            window.clearTimeout(snapTimerRef.current);
            snapTimerRef.current = 0;
        }
        popup.classList.remove('is-sheet-snapping');
        backdropRef.current?.classList.remove('is-sheet-snapping');

        const rect = popup.getBoundingClientRect();
        const visibleHeight = Math.max(180, rect.height - 48);
        const now = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();

        dragRef.current = {
            pointerId: event.pointerId,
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
    }, [open, busy]);

    useEffect(() => {
        if (!open) return undefined;

        const onPointerMove = event => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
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
            if (!drag || (event && event.pointerId !== drag.pointerId)) return;
            dragRef.current = null;
            if (drag.target?.hasPointerCapture?.(drag.pointerId)) {
                try { drag.target.releasePointerCapture(drag.pointerId); } catch { /* ignore */ }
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
                onRequestClose?.();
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
    }, [open, onRequestClose, clearInlineDragStyles]);

    return (
        <Dialog.Root
            open={open}
            onOpenChange={nextOpen => {
                if (!nextOpen) {
                    if (busy) return;
                    onRequestClose?.();
                }
            }}
            onOpenChangeComplete={onOpenChangeComplete}
        >
            <Dialog.Portal>
                <Dialog.Backdrop ref={backdropRef} className="opt-modal-backdrop" />
                <Dialog.Popup
                    ref={popupRef}
                    id={id}
                    className={joinClasses('opt-modal-popup', `opt-modal-popup--${size}`)}
                >
                    <div
                        className="opt-modal-sheet-handle"
                        aria-hidden="true"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <span className="opt-modal-sheet-grabber" />
                    </div>
                    <div className="opt-modal-header" onPointerDown={handleSheetPointerDown}>
                        <div className="opt-modal-header-main">
                            {headerLeading}
                            <div className="opt-modal-title-group">
                                <Dialog.Title className="opt-modal-title">{title}</Dialog.Title>
                                {subtitle ? <div className="opt-modal-subtitle">{subtitle}</div> : null}
                            </div>
                        </div>
                        <div className="opt-modal-header-end">
                            {headerExtra}
                            <Dialog.Close className="opt-modal-close" aria-label="关闭" disabled={busy}>
                                <X size={16} strokeWidth={1.9} aria-hidden="true" />
                            </Dialog.Close>
                        </div>
                    </div>
                    <div ref={smoothBodyRef} className={joinClasses('opt-modal-body', bodyClassName)}>
                        {children}
                    </div>
                    {footer ? <div className="opt-modal-footer">{footer}</div> : null}
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

/**
 * Stacked dark floating toast deck matching Oyiso Settings Page's exact Base UI Toast.
 */
export function OptToasts({ lifted = false }) {
    const { toasts } = Toast.useToastManager();
    return (
        <Toast.Portal>
            <Toast.Viewport
                className={joinClasses('oyiso-settings-toasts', 'opt-toasts', lifted && 'is-lifted')}
                aria-label="操作通知"
            >
                {toasts.map(toast => {
                    const Icon = toast.type === 'error'
                        ? CircleAlert
                        : toast.type === 'warning'
                            ? TriangleAlert
                            : Check;
                    return (
                        <Toast.Root
                            key={toast.id}
                            toast={toast}
                            swipeDirection={['right', 'down']}
                            className="oyiso-settings-toast"
                        >
                            <Toast.Content className="oyiso-settings-toast-content">
                                <Icon size={15} strokeWidth={2.3} className="oyiso-settings-toast-icon" aria-hidden="true" />
                                <div className="oyiso-settings-toast-body">
                                    <Toast.Title className="oyiso-settings-toast-title" />
                                    {toast.description ? <Toast.Description className="oyiso-settings-toast-desc" /> : null}
                                </div>
                                <Toast.Close className="oyiso-settings-toast-close" aria-label="关闭提示">
                                    <X size={14} strokeWidth={2} aria-hidden="true" />
                                </Toast.Close>
                            </Toast.Content>
                        </Toast.Root>
                    );
                })}
            </Toast.Viewport>
        </Toast.Portal>
    );
}
