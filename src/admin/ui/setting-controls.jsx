import { useEffect, useRef, useState } from '@wordpress/element';
import { Combobox } from '@base-ui/react/combobox';
import { Switch } from '@base-ui/react/switch';
import { ArrowDown, ArrowUp, Check, ChevronDown, Plus, Trash2, X } from 'lucide-react';

const text = value => value === true ? '1' : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const checked = value => value === true || value === 'true' || value === '1' || value === 1;
const notifyChange = element => element?.dispatchEvent(new Event('change', { bubbles: true }));

function propsFor(field) {
    const attrs = field.attributes || {};
    return {
        id: field.key,
        name: field.name,
        autoComplete: attrs.autocomplete,
        spellCheck: attrs.spellcheck === undefined ? undefined : attrs.spellcheck !== 'false',
        placeholder: attrs.placeholder ?? field.placeholder,
        maxLength: attrs.maxlength,
        min: attrs.min ?? field.min,
        max: attrs.max ?? field.max,
        step: attrs.step ?? field.step,
        rows: attrs.rows,
        disabled: attrs.disabled !== undefined,
        'aria-describedby': field.desc ? field.key + '-desc' : undefined,
        'aria-labelledby': field.title ? field.key + '-label' : undefined,
    };
}

function Toggle({ field }) {
    const preference = Object.hasOwn(field.attributes || {}, 'data-agent-launcher-preference');
    const [on, setOn] = useState(() => checked(field.value));
    const [available, setAvailable] = useState(!preference);
    const input = useRef(null);

    useEffect(() => {
        if (!preference) return;
        function sync(detail) {
            if (!detail) return;
            setOn(detail.showLauncher);
            setAvailable(detail.enabled);
        }
        const listener = event => sync(event.detail);
        document.addEventListener('oyiso-launcher-preference', listener);
        sync(window.oyisoAgentShell?.getSnapshot());
        return () => document.removeEventListener('oyiso-launcher-preference', listener);
    }, [preference]);

    function toggle(next) {
        if (preference) {
            document.dispatchEvent(new CustomEvent('oyiso-launcher-preference-change', { detail: next }));
            return;
        }
        setOn(next);
        input.current.value = next ? '1' : '0';
        notifyChange(input.current);
    }

    return (
        <div className="oyiso-setting-toggle">
            <Switch.Root id={field.key} className="oyiso-switch" checked={on} disabled={!available}
                aria-labelledby={field.key + '-label'} aria-describedby={[field.label && field.key + '-note', field.desc && field.key + '-desc'].filter(Boolean).join(' ') || undefined}
                data-agent-launcher-preference={preference ? '' : undefined} onCheckedChange={toggle}>
                <Switch.Thumb className="oyiso-switch-thumb" />
            </Switch.Root>
            {!preference ? <input ref={input} type="hidden" name={field.name} value={on ? '1' : '0'} readOnly /> : null}
            {field.label ? <span className="oyiso-switch-label" id={field.key + '-note'}>{field.label}</span> : null}
        </div>
    );
}

function choicesFor(field) {
    return Object.entries(field.options || {}).flatMap(([value, label]) =>
        label && typeof label === 'object'
            ? Object.entries(label).map(([key, name]) => ({ value: key, label: String(name) }))
            : [{ value, label: String(label) }]
    );
}

function ChoiceField({ field }) {
    const props = propsFor(field);
    const multiple = field.type === 'checkbox';
    const selected = Array.isArray(field.value) ? field.value.map(text) : [text(field.value)];
    return (
        <div className={'oyiso-choice-list' + (field.inline || field.type === 'button_set' ? ' is-inline' : '') + (field.type === 'button_set' ? ' is-segmented' : '')}
            role="group" aria-labelledby={field.key + '-label'}>
            {multiple ? <input type="hidden" name={field.name} value="" /> : null}
            {choicesFor(field).map(({ value, label }, index) => (
                <label className="oyiso-setting-choice" key={value}>
                    <input type={multiple ? 'checkbox' : 'radio'} name={field.name + (multiple ? '[]' : '')}
                        id={index === 0 ? props.id : undefined} value={value} defaultChecked={selected.includes(value)} />
                    <span>{label}</span>
                </label>
            ))}
        </div>
    );
}

function MultiSelect({ field }) {
    const items = choicesFor(field);
    const initial = Array.isArray(field.value) ? field.value.map(text) : [text(field.value)];
    const values = new Set(initial.filter(Boolean));
    const [selected, setSelected] = useState(() => [...values].map(value => items.find(item => item.value === value) || { value, label: value }));
    const hidden = useRef(null);
    return (
        <Combobox.Root items={items} value={selected} multiple itemToStringLabel={item => item.label}
            isItemEqualToValue={(a, b) => a.value === b.value} onValueChange={next => {
                setSelected(next);
                notifyChange(hidden.current);
            }}>
            <input ref={hidden} type="hidden" name={field.name} value="" />
            {selected.map(item => <input key={item.value} type="hidden" name={field.name + '[]'} value={item.value} />)}
            <Combobox.Chips className="oyiso-combobox">
                {selected.map(item => (
                    <Combobox.Chip key={item.value} className="oyiso-combobox-chip" aria-label={item.label}>
                        <span>{item.label}</span><Combobox.ChipRemove aria-label={'移除' + item.label}><X aria-hidden="true" /></Combobox.ChipRemove>
                    </Combobox.Chip>
                ))}
                <Combobox.Input id={field.key} className="oyiso-combobox-input" aria-labelledby={field.key + '-label'}
                    placeholder={selected.length ? undefined : field.placeholder || '搜索并选择'} />
                <Combobox.Trigger className="oyiso-combobox-trigger" aria-label="显示选项"><ChevronDown aria-hidden="true" /></Combobox.Trigger>
            </Combobox.Chips>
            <Combobox.Portal>
                <Combobox.Positioner className="oyiso-settings-popup-positioner" sideOffset={5} collisionPadding={8}>
                    <Combobox.Popup className="oyiso-settings-options">
                        <Combobox.Empty className="oyiso-settings-empty">没有匹配的选项</Combobox.Empty>
                        <Combobox.List>
                            {item => (
                                <Combobox.Item key={item.value} value={item} className="oyiso-combobox-option">
                                    <span>{item.label}</span>
                                    <Combobox.ItemIndicator><Check aria-hidden="true" /></Combobox.ItemIndicator>
                                </Combobox.Item>
                            )}
                        </Combobox.List>
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
    );
}

function CodeEditor({ field, config }) {
    const element = useRef(null);
    useEffect(() => {
        if (!config.codeEditor || !window.wp?.codeEditor || !element.current) return;
        const settings = config.codeEditor;
        const editor = window.wp.codeEditor.initialize(element.current, {
            ...settings,
            codemirror: { ...settings.codemirror, ...field.settings },
        }).codemirror;
        function update() {
            editor.save();
            notifyChange(element.current);
        }
        function refresh() {
            if (element.current?.closest('[data-section-id]:not([hidden])')) requestAnimationFrame(() => editor.refresh());
        }
        editor.on('change', update);
        document.addEventListener('oyiso-settings-section', refresh);
        refresh();
        return () => {
            document.removeEventListener('oyiso-settings-section', refresh);
            editor.off('change', update);
            editor.toTextArea();
        };
    }, [field, config]);
    return <textarea ref={element} {...propsFor(field)} className="oyiso-code-textarea" defaultValue={text(field.value)} rows={12} />;
}

export function conditions(dependency, scope) {
    if (!dependency?.length) return [];
    if (Array.isArray(dependency[0])) return dependency.map(([id, operator, value]) => [scope + '[' + id + ']', operator, value]);
    const [id, operator, value] = dependency;
    return [[scope + '[' + id + ']', operator, value]];
}

function GroupField({ field, config }) {
    const rows = field.value && typeof field.value === 'object' ? Object.values(field.value).filter(value => value && typeof value === 'object') : [];
    const sequence = useRef(rows.length);
    const marker = useRef(null);
    const [items, setItems] = useState(() => rows.map((value, index) => ({ key: index, value })));
    const [titles, setTitles] = useState({});
    const minimum = Number(field.min) || 0;
    const maximum = Number(field.max) || Infinity;
    const sectionTitle = field.accordion_title_prefix || field.title || '规则';
    const titleField = field.accordion_title_by?.[0];

    function add() {
        if (items.length >= maximum) return;
        const key = sequence.current++;
        setItems(previous => [...previous, { key, value: {}, added: true }]);
        notifyChange(marker.current);
    }
    function remove(key) {
        setItems(previous => previous.length > minimum ? previous.filter(item => item.key !== key) : previous);
        notifyChange(marker.current);
    }
    function move(index, offset) {
        setItems(previous => {
            const shifted = index + offset;
            if (shifted < 0 || shifted >= previous.length) return previous;
            const next = [...previous];
            [next[index], next[shifted]] = [next[shifted], next[index]];
            return next;
        });
        notifyChange(marker.current);
    }

    return (
        <div className="oyiso-setting-group-list" data-setting-group={field.id}>
            <input type="hidden" ref={marker} name={field.name} value="" />
            {items.map((item, index) => {
                const scope = field.name + '[' + index + ']';
                const title = titles[item.key] ?? text(item.value[titleField]);
                return (
                    <div className="oyiso-setting-group-item" key={item.key}>
                        <details open={item.added || undefined}>
                            <summary>
                                <span data-oyiso-channel-status />
                                <span>{title || sectionTitle + ' ' + (index + 1)}</span>
                            </summary>
                            <div className="oyiso-setting-group-body" onInput={event => {
                                if (titleField && event.target.name === scope + '[' + titleField + ']') {
                                    const value = event.target.value;
                                    setTitles(previous => ({ ...previous, [item.key]: value }));
                                }
                            }}>
                                {field.fields.map(source => {
                                    const key = field.key + '-' + item.key + '-' + source.id;
                                    const child = { ...source, key, name: scope + '[' + source.id + ']', value: item.value[source.id] ?? source.default };
                                    const when = conditions(source.dependency, scope);
                                    return (
                                        <div key={key} className={'oyiso-setting oyiso-setting-' + child.type + ' ' + (child.class || '')}
                                            data-setting-id={child.id} data-setting-when={when.length ? JSON.stringify(when) : undefined}>
                                            <div className="oyiso-setting-title"><label id={key + '-label'} htmlFor={key}>{child.title}</label></div>
                                            <div className="oyiso-setting-body">
                                                <SettingControl field={child} config={config} />
                                                {child.after ? <div dangerouslySetInnerHTML={{ __html: child.after }} /> : null}
                                                {child.desc ? <p className="oyiso-setting-description" id={key + '-desc'}>{child.desc}</p> : null}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </details>
                        <div className="oyiso-setting-group-actions">
                            <button className="oyiso-settings-icon" type="button" aria-label="上移" title="上移" disabled={!index} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></button>
                            <button className="oyiso-settings-icon" type="button" aria-label="下移" title="下移" disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></button>
                            <button className="oyiso-settings-icon" type="button" aria-label="删除规则" title="删除规则" disabled={items.length <= minimum} onClick={() => remove(item.key)}><Trash2 aria-hidden="true" /></button>
                        </div>
                    </div>
                );
            })}
            <button className="button oyiso-setting-add" type="button" disabled={items.length >= maximum} onClick={add}>
                <Plus aria-hidden="true" />{field.button_title || '新增规则'}
            </button>
        </div>
    );
}

export function SettingControl({ field, config }) {
    const props = propsFor(field);
    if (field.type === 'switcher') return <Toggle field={field} />;
    if (['checkbox', 'radio', 'button_set'].includes(field.type)) return <ChoiceField field={field} />;
    if (field.type === 'group') return <GroupField field={field} config={config} />;
    if (field.type === 'code_editor') return <CodeEditor field={field} config={config} />;
    if (field.type === 'textarea') return <textarea {...props} defaultValue={text(field.value)} rows={props.rows ?? 4} />;
    if (field.type === 'select') {
        if (field.multiple) return <MultiSelect field={field} />;
        const items = choicesFor(field);
        const value = text(field.value);
        return (
            <select {...props} defaultValue={value}>
                {field.placeholder && !items.some(item => item.value === '') ? <option value="">{field.placeholder}</option> : null}
                {value && !items.some(item => item.value === value) ? <option value={value}>{value}</option> : null}
                {items.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
        );
    }
    const type = field.type === 'number' ? 'number' : field.attributes?.type || 'text';
    return (
        <span className="oyiso-setting-input">
            <input {...props} type={type} defaultValue={text(field.value)} />
            {field.unit ? <span className="oyiso-setting-unit">{field.unit}</span> : null}
        </span>
    );
}
