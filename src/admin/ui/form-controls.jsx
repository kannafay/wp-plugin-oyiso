import { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Accordion } from '@base-ui/react/accordion';
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Collapsible } from '@base-ui/react/collapsible';
import { Input } from '@base-ui/react/input';
import { Popover } from '@base-ui/react/popover';
import { Select } from '@base-ui/react/select';
import { Tooltip } from '@base-ui/react/tooltip';
import { Check, ChevronDown, ChevronRight, Minus, Search, X } from 'lucide-react';
import { OverlayScrollBox } from './scrollbar';

function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ');
}

export const SettingsButton = forwardRef(function SettingsButton(
    { variant = 'default', size = 'md', iconOnly = false, className, type = 'button', ...props },
    ref
) {
    const classes = joinClasses(
        'button',
        variant === 'primary' && 'button-primary',
        variant === 'secondary' && 'button-secondary',
        variant === 'danger' && 'oyiso-button-danger',
        variant === 'link' && 'button-link',
        size === 'sm' && 'button-small',
        iconOnly && 'oyiso-icon-btn',
        className
    );
    return <Button ref={ref} type={type} className={classes} {...props} />;
});

export const SettingsInput = forwardRef(function SettingsInput({ className, ...props }, ref) {
    return <Input ref={ref} className={joinClasses('oyiso-settings-input', className)} {...props} />;
});

export function SettingsCheckbox({ indeterminate = false, className, ...props }) {
    const Icon = indeterminate ? Minus : Check;
    return (
        <Checkbox.Root {...props} className={joinClasses('oyiso-choice-checkbox', className)} indeterminate={indeterminate}>
            <Checkbox.Indicator><Icon size={12} strokeWidth={2.5} aria-hidden="true" /></Checkbox.Indicator>
        </Checkbox.Root>
    );
}

function SearchableSelect({
    items,
    value,
    onValueChange,
    disabled,
    container,
    className,
    searchPlaceholder = '搜索选项…',
    emptyLabel = '没有匹配的选项',
    ...trigger
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const searchInputRef = useRef(null);
    const listViewportRef = useRef(null);

    const selectedItem = items.find(item => item.value === value) || null;
    const filtered = useMemo(() => {
        const term = query.trim().toLowerCase();
        if (!term) return items;
        return items.filter(item => (
            String(item.label ?? '').toLowerCase().includes(term)
            || String(item.value ?? '').toLowerCase().includes(term)
        ));
    }, [items, query]);

    useEffect(() => {
        if (!open) return;
        const idx = filtered.findIndex(item => item.value === value);
        setHighlightedIndex(idx >= 0 ? idx : 0);
    }, [open, query, filtered, value]);

    useEffect(() => {
        if (!open) return;
        const frame = requestAnimationFrame(() => {
            searchInputRef.current?.focus({ preventScroll: true });
            const selectedEl = listViewportRef.current?.querySelector('[data-selected]');
            selectedEl?.scrollIntoView?.({ block: 'nearest' });
        });
        return () => cancelAnimationFrame(frame);
    }, [open]);

    function handleOpenChange(nextOpen) {
        if (nextOpen) setQuery('');
        setOpen(nextOpen);
    }

    function selectItem(item) {
        onValueChange?.(item.value);
        setOpen(false);
    }

    function handleSearchKeyDown(event) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!filtered.length) return;
            setHighlightedIndex(prev => {
                const next = (prev + 1) % filtered.length;
                listViewportRef.current?.querySelectorAll('[data-select-opt]')[next]?.scrollIntoView?.({ block: 'nearest' });
                return next;
            });
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!filtered.length) return;
            setHighlightedIndex(prev => {
                const next = (prev - 1 + filtered.length) % filtered.length;
                listViewportRef.current?.querySelectorAll('[data-select-opt]')[next]?.scrollIntoView?.({ block: 'nearest' });
                return next;
            });
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const target = filtered[highlightedIndex] || filtered[0];
            if (target) selectItem(target);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            setOpen(false);
        }
    }

    return (
        <Popover.Root
            open={open}
            onOpenChange={handleOpenChange}
            onOpenChangeComplete={nextOpen => {
                if (!nextOpen) setQuery('');
            }}
            modal={false}
        >
            <Popover.Trigger
                {...trigger}
                type="button"
                disabled={disabled}
                className={joinClasses('oyiso-settings-select', className)}
            >
                <span className="oyiso-settings-select-value">
                    {selectedItem ? selectedItem.label : (value ?? '')}
                </span>
                <span className="oyiso-settings-select-icon">
                    <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" />
                </span>
            </Popover.Trigger>
            <Popover.Portal container={container}>
                <Popover.Positioner
                    className="oyiso-settings-popup-positioner"
                    sideOffset={5}
                    collisionPadding={8}
                    align="start"
                    positionMethod="fixed"
                >
                    <Popover.Popup className="oyiso-settings-options oyiso-settings-options-scroll oyiso-settings-select-popup oyiso-settings-select-searchable">
                        <div className="oyiso-select-search">
                            <Search size={13.5} strokeWidth={2} className="oyiso-select-search-icon" aria-hidden="true" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                className="oyiso-select-search-input"
                                value={query}
                                placeholder={searchPlaceholder}
                                aria-label={searchPlaceholder}
                                onChange={event => setQuery(event.target.value)}
                                onKeyDown={handleSearchKeyDown}
                            />
                            {query ? (
                                <button
                                    type="button"
                                    className="oyiso-select-search-clear"
                                    aria-label="清除搜索"
                                    onClick={() => {
                                        setQuery('');
                                        searchInputRef.current?.focus({ preventScroll: true });
                                    }}
                                >
                                    <X size={12.5} strokeWidth={2} aria-hidden="true" />
                                </button>
                            ) : null}
                        </div>
                        <OverlayScrollBox
                            className="oyiso-select-scroll oyiso-select-scroll-searchable"
                            viewportClassName="oyiso-select-scroll-viewport"
                            contentClassName="oyiso-select-scroll-content"
                            viewportRef={listViewportRef}
                        >
                            {filtered.length ? (
                                <div role="listbox" className="oyiso-select-option-list">
                                    {filtered.map((item, index) => {
                                        const isSelected = item.value === value;
                                        const isHighlighted = index === highlightedIndex;
                                        return (
                                            <button
                                                key={item.value}
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                data-select-opt=""
                                                data-selected={isSelected ? '' : undefined}
                                                data-highlighted={isHighlighted ? '' : undefined}
                                                className="oyiso-combobox-option oyiso-select-option-btn"
                                                onMouseEnter={() => setHighlightedIndex(index)}
                                                onClick={() => selectItem(item)}
                                            >
                                                <span className="oyiso-select-option-text">{item.label}</span>
                                                {isSelected ? (
                                                    <span className="oyiso-combobox-check">
                                                        <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                                    </span>
                                                ) : null}
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="oyiso-settings-empty">{emptyLabel}</div>
                            )}
                        </OverlayScrollBox>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

export function SettingsSelect({
    items,
    value,
    onValueChange,
    disabled,
    container,
    className,
    searchable = false,
    searchPlaceholder,
    emptyLabel,
    ...trigger
}) {
    if (searchable) {
        return (
            <SearchableSelect
                items={items}
                value={value}
                onValueChange={onValueChange}
                disabled={disabled}
                container={container}
                className={className}
                searchPlaceholder={searchPlaceholder}
                emptyLabel={emptyLabel}
                {...trigger}
            />
        );
    }

    return (
        <Select.Root items={items} value={value} onValueChange={onValueChange} disabled={disabled} modal={false}>
            <Select.Trigger {...trigger} className={joinClasses('oyiso-settings-select', className)}>
                <Select.Value className="oyiso-settings-select-value" />
                <Select.Icon className="oyiso-settings-select-icon"><ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal container={container}>
                <Select.Positioner className="oyiso-settings-popup-positioner" sideOffset={5} collisionPadding={8}
                    align="start" alignItemWithTrigger={false} positionMethod="fixed" hideWhenDetached>
                    <Select.Popup className="oyiso-settings-options oyiso-settings-options-scroll oyiso-settings-select-popup">
                        <OverlayScrollBox className="oyiso-select-scroll" viewportClassName="oyiso-select-scroll-viewport" contentClassName="oyiso-select-scroll-content">
                            <Select.List>
                                {items.map(item => (
                                    <Select.Item key={item.value} value={item.value} className="oyiso-combobox-option">
                                        <Select.ItemText>{item.label}</Select.ItemText>
                                        <Select.ItemIndicator className="oyiso-combobox-check"><Check size={14} strokeWidth={2.2} aria-hidden="true" /></Select.ItemIndicator>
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

function findCascaderMatch(groups, value) {
    if (!value) return null;
    for (const group of groups) {
        const item = group.children.find(child => child.value === value);
        if (item) return { group, item };
    }
    return null;
}

export function SettingsCascader({
    groups = [],
    value = '',
    onValueChange,
    placeholder = '请选择',
    emptyLabel = '暂无可选项',
    disabled = false,
    container,
    className,
    ...trigger
}) {
    const [open, setOpen] = useState(false);
    const match = findCascaderMatch(groups, value);
    const [activeGroupValue, setActiveGroupValue] = useState(() => match?.group.value ?? groups[0]?.value ?? '');
    const leftRef = useRef(null);
    const rightRef = useRef(null);
    const isDisabled = disabled || !groups.length;

    const activeGroup = groups.find(group => group.value === activeGroupValue)
        ?? match?.group
        ?? groups[0]
        ?? null;

    function handleOpenChange(nextOpen) {
        if (nextOpen) {
            const currentMatch = findCascaderMatch(groups, value);
            setActiveGroupValue(currentMatch?.group.value ?? groups[0]?.value ?? '');
        }
        setOpen(nextOpen);
    }

    function selectItem(itemValue) {
        onValueChange?.(itemValue);
        setOpen(false);
    }

    function focusOption(listEl, index) {
        const buttons = listEl?.querySelectorAll('button[data-cascader-opt]');
        if (!buttons?.length) return;
        const clamped = Math.max(0, Math.min(index, buttons.length - 1));
        buttons[clamped]?.focus();
    }

    function handleLeftKeyDown(event, index) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            const nextIndex = (index + 1) % groups.length;
            setActiveGroupValue(groups[nextIndex].value);
            focusOption(leftRef.current, nextIndex);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            const prevIndex = (index - 1 + groups.length) % groups.length;
            setActiveGroupValue(groups[prevIndex].value);
            focusOption(leftRef.current, prevIndex);
        } else if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            const targetGroup = groups[index];
            setActiveGroupValue(targetGroup.value);
            queueMicrotask(() => {
                const selectedIdx = targetGroup.children.findIndex(child => child.value === value);
                focusOption(rightRef.current, selectedIdx >= 0 ? selectedIdx : 0);
            });
        }
    }

    function handleRightKeyDown(event, index, count) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusOption(rightRef.current, (index + 1) % count);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            focusOption(rightRef.current, (index - 1 + count) % count);
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            const activeIdx = groups.findIndex(group => group.value === activeGroup?.value);
            focusOption(leftRef.current, activeIdx >= 0 ? activeIdx : 0);
        }
    }

    return (
        <Popover.Root open={open} onOpenChange={handleOpenChange} modal={false}>
            <Popover.Trigger
                {...trigger}
                type="button"
                disabled={isDisabled}
                className={joinClasses('oyiso-settings-select oyiso-cascader-trigger', className)}
            >
                <span className="oyiso-settings-select-value oyiso-cascader-value">
                    {match ? (
                        <span className="oyiso-cascader-path">
                            <span>{match.group.label}</span>
                            <span className="oyiso-cascader-sep" aria-hidden="true">/</span>
                            <span>{match.item.label}</span>
                            {match.item.meta ? <span className="oyiso-cascader-meta">({match.item.meta})</span> : null}
                        </span>
                    ) : value ? (
                        <span>{value}</span>
                    ) : (
                        <span className="oyiso-cascader-placeholder">{groups.length ? placeholder : emptyLabel}</span>
                    )}
                </span>
                <span className="oyiso-settings-select-icon">
                    <ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" />
                </span>
            </Popover.Trigger>
            <Popover.Portal container={container}>
                <Popover.Positioner
                    className="oyiso-settings-popup-positioner"
                    sideOffset={5}
                    collisionPadding={8}
                    align="start"
                    positionMethod="fixed"
                >
                    <Popover.Popup className="oyiso-settings-options oyiso-cascader-popup">
                        <div className="oyiso-cascader-columns">
                            <OverlayScrollBox
                                className="oyiso-cascader-col oyiso-cascader-col-parent"
                                viewportClassName="oyiso-cascader-col-viewport"
                                contentClassName="oyiso-cascader-col-content"
                                viewportRef={leftRef}
                                role="listbox"
                                aria-label="一级分类"
                            >
                                {groups.map((group, index) => {
                                    const isActive = activeGroup?.value === group.value;
                                    const hasSelected = match?.group.value === group.value;
                                    return (
                                        <button
                                            key={group.value}
                                            type="button"
                                            role="option"
                                            aria-selected={hasSelected}
                                            data-cascader-opt=""
                                            data-active={isActive ? 'true' : undefined}
                                            data-selected={hasSelected ? 'true' : undefined}
                                            className="oyiso-cascader-option"
                                            onMouseEnter={() => setActiveGroupValue(group.value)}
                                            onClick={() => setActiveGroupValue(group.value)}
                                            onKeyDown={event => handleLeftKeyDown(event, index)}
                                        >
                                            <span className="oyiso-cascader-option-label">{group.label}</span>
                                            <ChevronRight size={13} strokeWidth={2} className="oyiso-cascader-arrow" aria-hidden="true" />
                                        </button>
                                    );
                                })}
                            </OverlayScrollBox>
                            <OverlayScrollBox
                                className="oyiso-cascader-col oyiso-cascader-col-child"
                                viewportClassName="oyiso-cascader-col-viewport"
                                contentClassName="oyiso-cascader-col-content"
                                viewportRef={rightRef}
                                role="listbox"
                                aria-label="二级选项"
                            >
                                {(activeGroup?.children || []).map((child, index, list) => {
                                    const isSelected = child.value === value;
                                    return (
                                        <button
                                            key={child.value}
                                            type="button"
                                            role="option"
                                            aria-selected={isSelected}
                                            data-cascader-opt=""
                                            data-selected={isSelected ? 'true' : undefined}
                                            className="oyiso-cascader-option"
                                            onClick={() => selectItem(child.value)}
                                            onKeyDown={event => handleRightKeyDown(event, index, list.length)}
                                        >
                                            <span className="oyiso-cascader-option-main">
                                                <span className="oyiso-cascader-option-label">{child.label}</span>
                                                {child.meta ? <small className="oyiso-cascader-option-meta">{child.meta}</small> : null}
                                            </span>
                                            {isSelected ? <Check size={14} strokeWidth={2.2} className="oyiso-combobox-check" aria-hidden="true" /> : null}
                                        </button>
                                    );
                                })}
                            </OverlayScrollBox>
                        </div>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

export function SettingsDisclosure({
    trigger,
    defaultOpen = false,
    className,
    triggerClassName,
    panelClassName,
    chevron = true,
    keepMounted = true,
    onOpenChange,
    children,
    ...props
}) {
    const rootRef = useRef(null);
    return (
        <Collapsible.Root
            ref={rootRef}
            defaultOpen={defaultOpen}
            className={joinClasses('oyiso-settings-disclosure', className)}
            onOpenChange={(open, details) => {
                rootRef.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
                onOpenChange?.(open, details);
            }}
            {...props}
        >
            <Collapsible.Trigger className={joinClasses('oyiso-settings-disclosure-trigger', triggerClassName)}>
                {chevron ? <ChevronRight size={14} strokeWidth={2} className="oyiso-settings-disclosure-chevron-right" aria-hidden="true" /> : null}
                {trigger}
            </Collapsible.Trigger>
            <Collapsible.Panel className={joinClasses('oyiso-settings-collapsible', panelClassName)} keepMounted={keepMounted}>
                <div className="oyiso-settings-collapsible-clip">{children}</div>
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

export function SettingsAccordion({ className, multiple = true, defaultValue, onValueChange, children, ...props }) {
    const rootRef = useRef(null);
    return (
        <Accordion.Root
            ref={rootRef}
            multiple={multiple}
            defaultValue={defaultValue}
            className={joinClasses('oyiso-ui-accordion', className)}
            onValueChange={(value, details) => {
                rootRef.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
                onValueChange?.(value, details);
            }}
            {...props}
        >
            {children}
        </Accordion.Root>
    );
}

export function SettingsAccordionItem({
    value,
    trigger,
    className,
    headerClassName,
    triggerClassName,
    panelClassName,
    keepMounted = true,
    children,
    ...props
}) {
    return (
        <Accordion.Item value={value} className={joinClasses('oyiso-ui-accordion-item', className)} {...props}>
            <Accordion.Header className={joinClasses('oyiso-ui-accordion-header', headerClassName)}>
                <Accordion.Trigger className={joinClasses('oyiso-ui-accordion-trigger', triggerClassName)}>
                    {trigger}
                </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className={joinClasses('oyiso-ui-accordion-panel', panelClassName)} keepMounted={keepMounted}>
                <div className="oyiso-settings-collapsible-clip">{children}</div>
            </Accordion.Panel>
        </Accordion.Item>
    );
}

export function SmoothHeightStage({ triggerKey, className, children, ...props }) {
    const outerRef = useRef(null);
    const innerRef = useRef(null);
    const lastKeyRef = useRef(triggerKey);
    const lastHeightRef = useRef(0);
    const animRef = useRef(null);
    const fadeRef = useRef(null);

    useEffect(() => {
        const inner = innerRef.current;
        if (!inner) return undefined;
        const measure = () => {
            if (!animRef.current) {
                const h = inner.getBoundingClientRect().height;
                if (h > 0) lastHeightRef.current = h;
            }
        };
        measure();
        if (typeof ResizeObserver !== 'function') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(inner);
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return;
        const prevKey = lastKeyRef.current;
        lastKeyRef.current = triggerKey;

        const running = animRef.current;
        const fromHeight = running ? outer.getBoundingClientRect().height : lastHeightRef.current;
        if (running) {
            running.cancel();
            animRef.current = null;
            outer.style.overflow = '';
        }
        if (fadeRef.current) {
            fadeRef.current.cancel();
            fadeRef.current = null;
        }

        const toHeight = inner.getBoundingClientRect().height;
        if (toHeight > 0) lastHeightRef.current = toHeight;
        if (prevKey === triggerKey) return;

        const reduced = typeof window !== 'undefined'
            && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced || typeof outer.animate !== 'function') return;

        if (fromHeight > 0 && toHeight > 0 && Math.abs(toHeight - fromHeight) > 1) {
            outer.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
            outer.style.overflow = 'hidden';
            const anim = outer.animate(
                [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }],
                { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
            animRef.current = anim;
            const cleanup = () => {
                if (animRef.current === anim) {
                    animRef.current = null;
                    outer.style.overflow = '';
                }
            };
            anim.addEventListener?.('finish', cleanup, { once: true });
            anim.addEventListener?.('cancel', cleanup, { once: true });
        }

        if (typeof inner.animate === 'function' && toHeight > 0) {
            const fade = inner.animate(
                [{ opacity: 0.72 }, { opacity: 1 }],
                { duration: 170, easing: 'ease-out' }
            );
            fadeRef.current = fade;
            const clearFade = () => {
                if (fadeRef.current === fade) fadeRef.current = null;
            };
            fade.addEventListener?.('finish', clearFade, { once: true });
            fade.addEventListener?.('cancel', clearFade, { once: true });
        }
    }, [triggerKey]);

    useEffect(() => () => {
        animRef.current?.cancel?.();
        fadeRef.current?.cancel?.();
    }, []);

    return (
        <div ref={outerRef} className={joinClasses('oyiso-smooth-height-stage', className)} {...props}>
            <div ref={innerRef} className="oyiso-smooth-height-inner">
                {children}
            </div>
        </div>
    );
}

export function SettingsTooltipProvider({ delay = 260, closeDelay = 0, timeout = 360, children }) {
    return (
        <Tooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
            {children}
        </Tooltip.Provider>
    );
}

function isTooltipTargetTruncated(root) {
    if (!root) return false;
    const isOverflowing = el => {
        if (!el || typeof el.scrollWidth !== 'number' || typeof el.clientWidth !== 'number') return false;
        return (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
            || (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1);
    };
    if (isOverflowing(root)) return true;
    if (typeof root.querySelectorAll === 'function') {
        for (const child of root.querySelectorAll('[data-tooltip-ellipsis]')) {
            if (isOverflowing(child)) return true;
        }
    }
    return false;
}

export function SettingsTooltip({
    content,
    side = 'top',
    align = 'center',
    sideOffset = 6,
    delay,
    closeDelay,
    disabled = false,
    allowWhenDisabled = false,
    onlyWhenTruncated = false,
    className,
    children,
}) {
    const triggerRef = useRef(null);
    const [open, setOpen] = useState(false);
    const childDisabled = Boolean(children?.props?.disabled);
    const isDisabled = Boolean(disabled || (!allowWhenDisabled && childDisabled));

    useEffect(() => {
        if (isDisabled) setOpen(false);
    }, [isDisabled]);

    if (content === null || content === undefined || content === '') {
        return children;
    }

    const triggerNode = allowWhenDisabled ? (
        <Tooltip.Trigger
            ref={onlyWhenTruncated ? triggerRef : undefined}
            render={(
                <span
                    className="oyiso-tooltip-disabled-trigger"
                    tabIndex={childDisabled && !disabled ? 0 : undefined}
                />
            )}
            delay={delay}
            closeDelay={closeDelay}
        >
            {children}
        </Tooltip.Trigger>
    ) : (
        <Tooltip.Trigger
            ref={onlyWhenTruncated ? triggerRef : undefined}
            render={children}
            delay={delay}
            closeDelay={closeDelay}
        />
    );

    if (onlyWhenTruncated) {
        return (
            <Tooltip.Root
                open={isDisabled ? false : open}
                onOpenChange={nextOpen => {
                    if (!nextOpen) {
                        setOpen(false);
                        return;
                    }
                    const target = allowWhenDisabled
                        ? (triggerRef.current?.firstElementChild || triggerRef.current)
                        : triggerRef.current;
                    if (isTooltipTargetTruncated(target)) {
                        setOpen(true);
                    }
                }}
                disabled={isDisabled}
                disableHoverablePopup
            >
                {triggerNode}
                <Tooltip.Portal>
                    <Tooltip.Positioner
                        className="oyiso-settings-tooltip-positioner"
                        side={side}
                        align={align}
                        sideOffset={sideOffset}
                        collisionPadding={8}
                        positionMethod="fixed"
                    >
                        <Tooltip.Popup className={joinClasses('oyiso-settings-tooltip', className)}>
                            <span className="oyiso-settings-tooltip-content">{content}</span>
                        </Tooltip.Popup>
                    </Tooltip.Positioner>
                </Tooltip.Portal>
            </Tooltip.Root>
        );
    }

    return (
        <Tooltip.Root disabled={isDisabled} disableHoverablePopup>
            {triggerNode}
            <Tooltip.Portal>
                <Tooltip.Positioner
                    className="oyiso-settings-tooltip-positioner"
                    side={side}
                    align={align}
                    sideOffset={sideOffset}
                    collisionPadding={8}
                    positionMethod="fixed"
                >
                    <Tooltip.Popup className={joinClasses('oyiso-settings-tooltip', className)}>
                        <span className="oyiso-settings-tooltip-content">{content}</span>
                    </Tooltip.Popup>
                </Tooltip.Positioner>
            </Tooltip.Portal>
        </Tooltip.Root>
    );
}

export { SettingsEmptyState } from './empty-state';
export { AnimatedTabPanels, SettingsSegmentedControl, SettingsSegmentedTabs, useAnimatedTabPanels, useSlidingThumb } from './segmented-tabs';
