import { forwardRef } from '@wordpress/element';
import { Accordion } from '@base-ui/react/accordion';
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Collapsible } from '@base-ui/react/collapsible';
import { Input } from '@base-ui/react/input';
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
