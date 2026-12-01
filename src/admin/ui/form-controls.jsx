import { createPortal, useId, useLayoutEffect, useMemo, useState } from '@wordpress/element';
import { Checkbox } from '@base-ui/react/checkbox';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown, Minus } from 'lucide-react';

export function SettingsCheckbox({ indeterminate = false, ...props }) {
    const Icon = indeterminate ? Minus : Check;
    return (
        <Checkbox.Root {...props} className="oyiso-choice-checkbox" indeterminate={indeterminate}>
            <Checkbox.Indicator><Icon aria-hidden="true" /></Checkbox.Indicator>
        </Checkbox.Root>
    );
}

export function SettingsSelect({ items, value, onValueChange, disabled, container, ...trigger }) {
    return (
        <Select.Root items={items} value={value} onValueChange={onValueChange} disabled={disabled} modal={false}>
            <Select.Trigger {...trigger} className="oyiso-settings-select">
                <Select.Value className="oyiso-settings-select-value" />
                <Select.Icon className="oyiso-settings-select-icon"><ChevronDown aria-hidden="true" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal container={container}>
                <Select.Positioner className="oyiso-settings-popup-positioner" sideOffset={5} collisionPadding={8}
                    align="start" alignItemWithTrigger={false} positionMethod="fixed" hideWhenDetached>
                    <Select.Popup className="oyiso-settings-options oyiso-settings-select-popup">
                        <Select.List>
                            {items.map(item => (
                                <Select.Item key={item.value} value={item.value} className="oyiso-combobox-option">
                                    <Select.ItemText>{item.label}</Select.ItemText>
                                    <Select.ItemIndicator><Check aria-hidden="true" /></Select.ItemIndicator>
                                </Select.Item>
                            ))}
                        </Select.List>
                    </Select.Popup>
                </Select.Positioner>
            </Select.Portal>
        </Select.Root>
    );
}

function LinkedSelect({ control }) {
    const [value, setValue] = useState(() => control.value);
    const id = control.id + '-trigger';
    const items = useMemo(() => [...control.options].map(option => ({ value: option.value, label: option.text })), [control]);

    useLayoutEffect(() => {
        const sync = () => setValue(control.value);
        const labels = [...control.labels].map(label => [label, label.htmlFor]);
        for (const [label] of labels) label.htmlFor = id;
        control.hidden = true;
        control.addEventListener('change', sync);
        control.addEventListener('oyiso-select-sync', sync);
        sync();
        return () => {
            control.hidden = false;
            for (const [label, htmlFor] of labels) label.htmlFor = htmlFor;
            control.removeEventListener('change', sync);
            control.removeEventListener('oyiso-select-sync', sync);
        };
    }, [control, id]);

    return (
        <SettingsSelect id={id} items={items} value={value} disabled={!items.length}
            aria-label={control.getAttribute('aria-label') || undefined}
            aria-labelledby={control.getAttribute('aria-labelledby') || undefined}
            aria-describedby={control.getAttribute('aria-describedby') || undefined}
            container={control.closest('dialog') || undefined} onValueChange={next => {
                control.value = next ?? '';
                control.dispatchEvent(new Event('change', { bubbles: true }));
            }} />
    );
}

function readCheckbox(control) {
    return { checked: control.checked, indeterminate: control.indeterminate, disabled: control.disabled };
}

function LinkedCheckbox({ control }) {
    const [state, setState] = useState(() => readCheckbox(control));
    const id = useId();
    useLayoutEffect(() => {
        const sync = () => {
            const next = readCheckbox(control);
            setState(previous => previous.checked === next.checked && previous.indeterminate === next.indeterminate &&
                previous.disabled === next.disabled ? previous : next);
        };
        const labels = [...control.labels].map(label => [label, label.htmlFor]);
        for (const [label] of labels) label.htmlFor = id;
        control.hidden = true;
        control.addEventListener('change', sync);
        control.addEventListener('oyiso-checkbox-sync', sync);
        sync();
        return () => {
            control.hidden = false;
            for (const [label, htmlFor] of labels) label.htmlFor = htmlFor;
            control.removeEventListener('change', sync);
            control.removeEventListener('oyiso-checkbox-sync', sync);
        };
    }, [control, id]);

    return (
        <SettingsCheckbox {...state} id={id} aria-label={control.getAttribute('aria-label') || undefined}
            nativeButton render={<button type="button" />} onCheckedChange={() => control.click()} />
    );
}

const linkedSelector = 'select[data-oyiso-select], input[type="checkbox"][data-oyiso-checkbox]';

export function LinkedSettingsControls({ form }) {
    const [controls, setControls] = useState(() => [...form.querySelectorAll(linkedSelector)]);

    useLayoutEffect(() => {
        const sync = () => setControls([...form.querySelectorAll(linkedSelector)]);
        const observer = new MutationObserver(sync);
        for (const list of form.querySelectorAll('[data-oyiso-control-list]')) {
            observer.observe(list, { childList: true });
        }
        sync();
        return () => observer.disconnect();
    }, [form]);

    return controls.map((control, index) => {
        const Control = control.matches('select') ? LinkedSelect : LinkedCheckbox;
        return createPortal(<Control control={control} />, control.parentElement, control.id || index);
    });
}
