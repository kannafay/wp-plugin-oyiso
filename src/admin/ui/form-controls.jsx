import { forwardRef, useRef, useState } from '@wordpress/element';
import { Accordion } from '@base-ui/react/accordion';
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Collapsible } from '@base-ui/react/collapsible';
import { Input } from '@base-ui/react/input';
import { Popover } from '@base-ui/react/popover';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown, ChevronRight, Minus } from 'lucide-react';

function joinClasses(...parts) {
    return parts.filter(Boolean).join(' ');
}

export const SettingsButton = forwardRef(function SettingsButton(
    { variant = 'default', size = 'md', className, type = 'button', ...props },
    ref
) {
    const classes = joinClasses(
        'button',
        variant === 'primary' && 'button-primary',
        variant === 'secondary' && 'button-secondary',
        variant === 'danger' && 'oyiso-button-danger',
        variant === 'link' && 'button-link',
        size === 'sm' && 'button-small',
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

export function SettingsSelect({ items, value, onValueChange, disabled, container, className, ...trigger }) {
    return (
        <Select.Root items={items} value={value} onValueChange={onValueChange} disabled={disabled} modal={false}>
            <Select.Trigger {...trigger} className={joinClasses('oyiso-settings-select', className)}>
                <Select.Value className="oyiso-settings-select-value" />
                <Select.Icon className="oyiso-settings-select-icon"><ChevronDown size={14} strokeWidth={1.9} aria-hidden="true" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal container={container}>
                <Select.Positioner className="oyiso-settings-popup-positioner" sideOffset={5} collisionPadding={8}
                    align="start" alignItemWithTrigger={false} positionMethod="fixed" hideWhenDetached>
                    <Select.Popup className="oyiso-settings-options oyiso-settings-select-popup">
                        <Select.List>
                            {items.map(item => (
                                <Select.Item key={item.value} value={item.value} className="oyiso-combobox-option">
                                    <Select.ItemText>{item.label}</Select.ItemText>
                                    <Select.ItemIndicator className="oyiso-combobox-check"><Check size={14} strokeWidth={2.2} aria-hidden="true" /></Select.ItemIndicator>
                                </Select.Item>
                            ))}
                        </Select.List>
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
                            <div ref={leftRef} className="oyiso-cascader-col oyiso-cascader-col-parent" role="listbox" aria-label="一级分类">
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
                            </div>
                            <div ref={rightRef} className="oyiso-cascader-col oyiso-cascader-col-child" role="listbox" aria-label="二级选项">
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
                            </div>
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
    children,
    ...props
}) {
    return (
        <Collapsible.Root defaultOpen={defaultOpen} className={joinClasses('oyiso-settings-disclosure', className)} {...props}>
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

export function SettingsAccordion({ className, multiple = true, defaultValue, children, ...props }) {
    return (
        <Accordion.Root
            multiple={multiple}
            defaultValue={defaultValue}
            className={joinClasses('oyiso-ui-accordion', className)}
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
