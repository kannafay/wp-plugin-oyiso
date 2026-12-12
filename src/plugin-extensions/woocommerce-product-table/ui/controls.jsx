import { createPortal, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Checkbox } from '@base-ui/react/checkbox';
import { Dialog } from '@base-ui/react/dialog';
import { Popover } from '@base-ui/react/popover';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown, Minus, Search, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';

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
            className={joinClasses('opt-checkbox', className)}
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
 * Compact Base UI Select for modal options (conflict mode / default post status).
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
        if (!open) {
            setQuery('');
            return undefined;
        }
        if (!searchable) return undefined;
        const frame = window.requestAnimationFrame(() => {
            searchRef.current?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, searchable]);

    return (
        <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
            <Popover.Trigger
                type="button"
                disabled={disabled}
                className={joinClasses('opt-btn opt-btn--filter', isFiltered && 'is-active')}
            >
                {Icon ? <Icon size={14} strokeWidth={1.9} className="opt-btn-icon" aria-hidden="true" /> : null}
                <span className="opt-filter-prefix">{label}</span>
                <span className="opt-filter-val">{activeItem ? activeItem.label : '全部'}</span>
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

/**
 * Unified Oyiso Dialog shell (neutral non-blurred rgba(0, 0, 0, 0.36) backdrop,
 * desktop centered modal, mobile 12px top-radius bottom sheet with drag-to-dismiss).
 */
export function OptModalDialog({
    open,
    onRequestClose,
    title,
    busy = false,
    footer,
    children,
    id,
}) {
    const popupRef = useRef(null);
    const backdropRef = useRef(null);
    const dragRef = useRef(null);

    const handleSheetPointerDown = useCallback(event => {
        if (!open || busy || event.button !== 0) return;
        if (typeof window === 'undefined' || !window.matchMedia?.('(max-width: 782px)').matches) return;
        if (event.target?.closest?.('button, a, input, select, textarea, [role="button"]')) return;
        const popup = popupRef.current;
        if (!popup) return;
        dragRef.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            lastY: event.clientY,
            lastTime: event.timeStamp,
            velocity: 0,
            moved: false,
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);

        const handleMove = ev => {
            const state = dragRef.current;
            if (!state || ev.pointerId !== state.pointerId) return;
            const dy = Math.max(0, ev.clientY - state.startY);
            if (!state.moved && dy < 4) return;
            state.moved = true;
            const dt = Math.max(1, ev.timeStamp - state.lastTime);
            state.velocity = (ev.clientY - state.lastY) / dt;
            state.lastY = ev.clientY;
            state.lastTime = ev.timeStamp;
            popup.style.transition = 'none';
            popup.style.transform = `translate3d(0, ${dy}px, 0)`;
            if (backdropRef.current) {
                const height = popup.getBoundingClientRect().height || 400;
                const progress = Math.min(1, dy / height);
                backdropRef.current.style.transition = 'none';
                backdropRef.current.style.opacity = String(Math.max(0.12, 1 - progress * 0.85));
            }
        };

        const cleanup = () => {
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleEnd);
            window.removeEventListener('pointercancel', handleEnd);
        };

        const handleEnd = ev => {
            const state = dragRef.current;
            if (!state || ev.pointerId !== state.pointerId) return;
            dragRef.current = null;
            cleanup();
            if (!state.moved) return;
            const dy = Math.max(0, ev.clientY - state.startY);
            const height = popup.getBoundingClientRect().height || 400;
            const shouldDismiss = dy > Math.min(140, height * 0.3) || state.velocity > 0.55;
            if (shouldDismiss) {
                popup.style.transition = 'transform 190ms cubic-bezier(0.32, 0.72, 0, 1)';
                popup.style.transform = `translate3d(0, ${height + 24}px, 0)`;
                if (backdropRef.current) {
                    backdropRef.current.style.transition = 'opacity 180ms ease';
                    backdropRef.current.style.opacity = '0';
                }
                window.setTimeout(() => {
                    popup.style.transition = '';
                    popup.style.transform = '';
                    if (backdropRef.current) {
                        backdropRef.current.style.transition = '';
                        backdropRef.current.style.opacity = '';
                    }
                    onRequestClose?.();
                }, 170);
            } else {
                popup.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
                popup.style.transform = 'translate3d(0, 0, 0)';
                if (backdropRef.current) {
                    backdropRef.current.style.transition = 'opacity 200ms ease';
                    backdropRef.current.style.opacity = '';
                }
                window.setTimeout(() => {
                    popup.style.transition = '';
                    popup.style.transform = '';
                    if (backdropRef.current) backdropRef.current.style.transition = '';
                }, 230);
            }
        };

        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleEnd);
        window.addEventListener('pointercancel', handleEnd);
    }, [open, busy, onRequestClose]);

    return (
        <Dialog.Root
            open={open}
            onOpenChange={nextOpen => {
                if (!nextOpen) {
                    if (busy) return;
                    onRequestClose?.();
                }
            }}
        >
            <Dialog.Portal>
                <Dialog.Backdrop ref={backdropRef} className="opt-modal-backdrop" />
                <Dialog.Popup ref={popupRef} id={id} className="opt-modal-popup">
                    <div
                        className="opt-modal-sheet-handle"
                        aria-hidden="true"
                        onPointerDown={handleSheetPointerDown}
                    >
                        <span className="opt-modal-sheet-grabber" />
                    </div>
                    <div className="opt-modal-header" onPointerDown={handleSheetPointerDown}>
                        <Dialog.Title className="opt-modal-title">{title}</Dialog.Title>
                        <Dialog.Close className="opt-modal-close" aria-label="关闭" disabled={busy}>
                            <X size={16} strokeWidth={2} aria-hidden="true" />
                        </Dialog.Close>
                    </div>
                    <div className="opt-modal-body">
                        {children}
                    </div>
                    {footer ? <div className="opt-modal-footer">{footer}</div> : null}
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
