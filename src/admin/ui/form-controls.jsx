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
