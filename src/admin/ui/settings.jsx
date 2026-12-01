import { createPortal, createRoot, flushSync, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@base-ui/react/button';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Menu } from '@base-ui/react/menu';
import { Bell, BookOpen, Bot, Cat, ChartNoAxesColumn, Check, Ellipsis, HardDrive, Package, RotateCcw, Save, Search, ShieldCheck, X } from 'lucide-react';
import { SettingControl } from './setting-controls';

const icons = {
    'wp-optimize': ShieldCheck, 'plugin-extensions': Package, notifications: Bell,
    'code-analytics': ChartNoAxesColumn, 'ai-agent': Bot, 'oyiso-update-backup': HardDrive,
    'rest-api': BookOpen,
};

function SettingsSearch({ items, select }) {
    const [query, setQuery] = useState('');
    const term = query.trim().toLowerCase();
    const filteredItems = useMemo(() => {
        const rank = page => {
            const title = page.title.toLowerCase();
            if (title === term) return 0;
            return title.includes(term) ? 1 : 2;
        };
        return term ? items.filter(page => page.search.includes(term)).sort((a, b) => rank(a) - rank(b)) : [];
    }, [items, term]);

    return (
        <Autocomplete.Root items={items} filteredItems={filteredItems} itemToStringValue={page => page.title}
            value={query} onValueChange={(value, details) => setQuery(details.reason === 'item-press' ? '' : value)}
            autoHighlight openOnInputClick={false}>
            <Autocomplete.InputGroup className="oyiso-settings-search">
                <Search aria-hidden="true" />
                <Autocomplete.Input aria-label="搜索设置" placeholder="搜索设置" autoComplete="off" />
                <Autocomplete.Clear aria-label="清除搜索"><X aria-hidden="true" /></Autocomplete.Clear>
            </Autocomplete.InputGroup>
            <Autocomplete.Portal>
                <Autocomplete.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={8} collisionPadding={12}>
                    <Autocomplete.Popup className="oyiso-settings-popup oyiso-settings-search-results">
                        {term && <Autocomplete.Empty className="oyiso-settings-empty">没有匹配的设置</Autocomplete.Empty>}
                        <Autocomplete.List>
                            {page => (
                                <Autocomplete.Item key={page.id} value={page} className="oyiso-settings-popup-item" onClick={() => {
                                    select(page.id);
                                    setQuery('');
                                    window.scrollTo({ top: 0, behavior: 'instant' });
                                }}>
                                    <span>{page.title}</span>
                                    {page.category && <small>{page.category}</small>}
                                </Autocomplete.Item>
                            )}
                        </Autocomplete.List>
                    </Autocomplete.Popup>
                </Autocomplete.Positioner>
            </Autocomplete.Portal>
        </Autocomplete.Root>
    );
}

function HeaderActions({ saving, reset, menuTrigger }) {
    return (
        <div className="oyiso-settings-actions">
            <Button type="submit" className="oyiso-settings-save" disabled={saving}>
                <Save aria-hidden="true" />{saving ? '保存中…' : '保存配置'}
            </Button>
            <Menu.Root modal={false}>
                <Menu.Trigger ref={menuTrigger} className="oyiso-settings-more" aria-label="更多操作" title="更多操作" disabled={saving}>
                    <Ellipsis aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Portal>
                    <Menu.Positioner className="oyiso-settings-popup-positioner" align="end" sideOffset={8} collisionPadding={12}>
                        <Menu.Popup className="oyiso-settings-popup oyiso-settings-menu">
                            <Menu.Item className="oyiso-settings-popup-item" onClick={() => reset('reset_page')}>
                                <RotateCcw aria-hidden="true" />恢复此页
                            </Menu.Item>
                            <Menu.Item className="oyiso-settings-popup-item oyiso-settings-menu-danger" onClick={() => reset('reset_all')}>
                                <RotateCcw aria-hidden="true" />恢复全部
                            </Menu.Item>
                        </Menu.Popup>
                    </Menu.Positioner>
                </Menu.Portal>
            </Menu.Root>
        </div>
    );
}

function Navigation({ menu, active, select }) {
    const selected = menu.find(group => group.id === active || group.pages.some(page => page.id === active));
    const categories = useRef(null);
    const sections = useRef(null);

    function follow(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    useLayoutEffect(() => {
        function showCurrent() {
            for (const list of [categories.current, sections.current]) {
                const current = list?.querySelector('[aria-current]');
                if (!current || list.scrollWidth <= list.clientWidth) continue;
                const item = current.getBoundingClientRect();
                const area = list.getBoundingClientRect();
                if (item.left < area.left) list.scrollLeft += item.left - area.left;
                else if (item.right > area.right) list.scrollLeft += item.right - area.right;
            }
        }
        showCurrent();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(showCurrent) : null;
        if (categories.current) observer?.observe(categories.current);
        if (sections.current) observer?.observe(sections.current);
        return () => observer?.disconnect();
    }, [active]);

    return (
        <>
            <ul className="oyiso-settings-categories" ref={categories} aria-label="设置分类">
                {menu.map(group => {
                    const Icon = icons[group.id] || Package;
                    const current = group === selected;
                    const destination = current ? active : group.pages[0]?.id ?? group.id;
                    const hasSections = group.pages.length > 1;
                    return (
                        <li key={group.id}>
                            <a href={'#tab=' + destination} data-tab-id={hasSections ? undefined : destination}
                                data-settings-category={group.id} aria-current={current ? (hasSections ? 'location' : 'page') : undefined}
                                onClick={event => follow(event, destination)}>
                                <Icon aria-hidden="true" /><span>{group.title}</span>
                            </a>
                        </li>
                    );
                })}
            </ul>
            {selected?.pages.length > 1 && (
                <ul className="oyiso-settings-subnav" ref={sections} aria-label={selected.title}>
                    {selected.pages.map(page => (
                        <li key={page.id}>
                            <a href={'#tab=' + page.id} data-tab-id={page.id} aria-current={page.id === active ? 'page' : undefined}
                                onClick={event => follow(event, page.id)}>{page.title}</a>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

function SettingTabs({ keyId, titles }) {
    const [active, setActive] = useState(0);
    const tablist = useRef(null);
    useLayoutEffect(() => {
        for (const panel of document.querySelectorAll('[data-settings-tab="' + keyId + '"]')) {
            panel.hidden = Number(panel.dataset.tabIndex) !== active;
        }
    }, [active, keyId]);
    function navigate(event) {
        let next;
        if (event.key === 'ArrowRight') next = (active + 1) % titles.length;
        else if (event.key === 'ArrowLeft') next = (active + titles.length - 1) % titles.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = titles.length - 1;
        else return;
        event.preventDefault();
        setActive(next);
        tablist.current.children[next].focus();
    }
    return (
        <div role="tablist" aria-label="设置分组" onKeyDown={navigate} ref={tablist}>
            {titles.map((title, index) => (
                <button key={title} type="button" id={keyId + '-tab-' + index} role="tab"
                    aria-selected={active === index} aria-controls={keyId + '-panel-' + index}
                    tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)}>{title}</button>
            ))}
        </div>
    );
}

function ResetDialog({ mode, close, apply, menuTrigger }) {
    return (
        <AlertDialog.Root open={!!mode} onOpenChange={open => { if (!open) close(); }}>
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                <AlertDialog.Popup className="oyiso-settings-dialog" finalFocus={menuTrigger}>
                    <AlertDialog.Title>{mode === 'reset_all' ? '恢复全部设置' : '恢复此页设置'}</AlertDialog.Title>
                    <AlertDialog.Description>确认将{mode === 'reset_all' ? '所有插件设置' : '当前页面的设置'}恢复为默认值。</AlertDialog.Description>
                    <div className="oyiso-settings-actions">
                        <AlertDialog.Close className="button">取消</AlertDialog.Close>
                        <button type="button" className="button oyiso-settings-danger" onClick={apply}>恢复默认</button>
                    </div>
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}

function refreshDependencies(form) {
    for (const row of form.querySelectorAll('[data-setting-when]')) {
        const rules = JSON.parse(row.dataset.settingWhen);
        row.classList.toggle('oyiso-setting-dependent-hidden', !rules.every(([name, operator, expected]) => {
            const value = form.elements.namedItem(name)?.value ?? '';
            let equal = String(value) === String(expected);
            if (expected === true || expected === 'true') equal = ['true', '1'].includes(String(value));
            if (expected === false || expected === 'false') equal = ['', '0', 'false'].includes(String(value));
            return operator === '!=' ? !equal : equal;
        }));
    }
}

function submittedSettings(form) {
    const settings = Object.create(null);
    for (const [name, value] of new FormData(form)) {
        if (!name.startsWith('oyiso[') || typeof value !== 'string') continue;
        const path = [...name.matchAll(/\[([^\]]*)\]/g)].map(match => match[1]);
        const last = path.pop();
        let field = settings;
        for (const [index, key] of path.entries()) {
            if (typeof field[key] !== 'object') {
                field[key] = /^(?:\d+)?$/.test(path[index + 1] ?? last) ? [] : Object.create(null);
            }
            field = field[key];
        }
        if (last === '') field.push(value);
        else field[last] = value;
    }
    return settings;
}

function Settings({ schema, config, form }) {
    const pages = useMemo(() => new Map([...form.querySelectorAll('[data-section-id]')].map(page => [page.dataset.sectionId, page])), [form]);
    const allLinks = useMemo(() => schema.menu.flatMap(group => group.pages.length
        ? group.pages.map(page => ({ ...page, category: group.title })) : [group]), [schema]);
    const sectionFromUrl = () => {
        const target = new URLSearchParams(location.hash.slice(1)).get('tab');
        if (target === 'ai-agent/agent-advanced') return 'ai-agent/agent-model';
        return pages.has(target) ? target : pages.keys().next().value;
    };
    const [active, setActive] = useState(sectionFromUrl);
    const [saving, setSaving] = useState(false);
    const [reset, setReset] = useState('');
    const [notice, setNotice] = useState(null);
    const [errors, setErrors] = useState({});
    const menuTrigger = useRef(null);
    const pending = useRef(false);
    const dirty = useRef(false);
    const revision = useRef(0);
    const searchIndex = useMemo(() => allLinks.map(page => ({
        ...page,
        search: ([page.title, page.category].join(' ') + ' ' + [...(pages.get(page.id)?.querySelectorAll('.oyiso-setting-title, .oyiso-setting-description, .oyiso-settings-heading') || [])]
            .map(element => element.textContent).join(' ')).toLowerCase(),
    })), [allLinks, pages]);

    function select(id) {
        if (!pages.has(id)) return false;
        setActive(id);
        history.replaceState(null, '', '#tab=' + id);
        return true;
    }

    useLayoutEffect(() => {
        if (location.hash === '#tab=ai-agent/agent-advanced') {
            form.querySelector('.oyiso-agent-advanced-options')?.setAttribute('open', '');
            history.replaceState(null, '', '#tab=ai-agent/agent-model');
        }
        for (const [id, page] of pages) page.hidden = id !== active;
        document.dispatchEvent(new CustomEvent('oyiso-settings-section', { detail: active }));
    }, [active, pages]);

    useLayoutEffect(() => {
        refreshDependencies(form);
        const change = event => {
            if (event.target.name?.startsWith('oyiso[')) {
                dirty.current = true;
                revision.current++;
            }
            refreshDependencies(form);
        };
        const navigate = event => { if (select(event.detail)) event.preventDefault(); };
        const pop = () => setActive(sectionFromUrl());
        const leaving = event => {
            if (!dirty.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        const restored = () => { dirty.current = false; };
        const observer = new MutationObserver(mutations => {
            if (mutations.some(mutation => mutation.type === 'attributes' || mutation.addedNodes.length || mutation.removedNodes.length)) refreshDependencies(form);
        });
        observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-setting-when'] });
        form.addEventListener('change', change);
        form.addEventListener('input', change);
        document.addEventListener('oyiso-settings-navigate', navigate);
        document.addEventListener('oyiso-settings-restored', restored);
        window.addEventListener('hashchange', pop);
        window.addEventListener('beforeunload', leaving);
        return () => {
            observer.disconnect();
            form.removeEventListener('change', change);
            form.removeEventListener('input', change);
            document.removeEventListener('oyiso-settings-navigate', navigate);
            document.removeEventListener('oyiso-settings-restored', restored);
            window.removeEventListener('hashchange', pop);
            window.removeEventListener('beforeunload', leaving);
        };
    }, [form, pages, schema]);

    async function save(operation) {
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
        setNotice(null);
        setErrors({});
        window.tinymce?.triggerSave?.();
        const submittedRevision = revision.current;
        const values = new URLSearchParams();
        if (operation === 'save') values.set('settings', JSON.stringify(submittedSettings(form)));
        values.set('action', config.action);
        values.set('nonce', config.nonce);
        values.set('operation', operation);
        values.set('section', active);
        try {
            const response = await fetch(config.endpoint, { method: 'POST', credentials: 'same-origin', body: values });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.data?.error || '设置保存失败，请重试。');
            const invalid = result.data.errors || {};
            const rejected = Object.keys(invalid);
            dirty.current = operation === 'save' && (rejected.length > 0 || submittedRevision !== revision.current);
            setErrors(invalid);
            if (rejected.length) {
                const first = form.querySelector('[data-setting-id="' + CSS.escape(rejected[0]) + '"]');
                const section = first?.closest('[data-section-id]');
                if (section) select(section.dataset.sectionId);
            }
            setNotice({ text: rejected.length ? '请检查标记的设置。' : result.data.notice, error: !!rejected.length });
            document.dispatchEvent(new CustomEvent('oyiso-settings-saved', { detail: result.data }));
            if (operation !== 'save') location.reload();
        } catch (error) {
            setNotice({ text: error.message, error: true });
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    useEffect(() => {
        const submit = event => {
            event.preventDefault();
            save('save');
        };
        form.addEventListener('submit', submit);
        return () => form.removeEventListener('submit', submit);
    }, [form, active]);

    return (
        <>
            <header className="oyiso-settings-header">
                <div className="oyiso-settings-brand">
                    <span className="oyiso-settings-mark" aria-hidden="true"><Cat /></span>
                    <h1 className="oyiso-settings-title">橘子猫头</h1>
                </div>
                <div className="oyiso-settings-toolbar">
                    <SettingsSearch items={searchIndex} select={select} />
                    <HeaderActions saving={saving} reset={setReset} menuTrigger={menuTrigger} />
                </div>
            </header>
            {notice ? (
                <div className={'oyiso-settings-notice' + (notice.error ? ' is-error' : '')} role={notice.error ? 'alert' : 'status'}>
                    {!notice.error && <Check aria-hidden="true" />}{notice.text}
                </div>
            ) : null}
            {createPortal(<Navigation menu={schema.menu} active={active} select={select} />, document.getElementById('oyiso-settings-nav'))}
            {schema.fields.map(field => createPortal(<SettingControl field={field} config={config} />,
                form.querySelector('[data-setting-control="' + field.key + '"]'), field.key))}
            {schema.tabs.map(tab => createPortal(<SettingTabs keyId={tab.key} titles={tab.titles} />, document.getElementById(tab.key), tab.key))}
            {Object.entries(errors).map(([id, message]) => {
                const body = form.querySelector('[data-setting-id="' + CSS.escape(id) + '"] > .oyiso-setting-body');
                return body ? createPortal(<p className="oyiso-setting-error" role="alert">{message}</p>, body, id) : null;
            })}
            <ResetDialog mode={reset} menuTrigger={menuTrigger} close={() => setReset('')} apply={() => {
                const operation = reset;
                setReset('');
                save(operation);
            }} />
        </>
    );
}

const element = document.getElementById('oyiso-settings-app');
const schema = document.getElementById('oyiso-settings-schema');
if (element && schema && window.oyisoSettings) {
    const root = createRoot(element);
    flushSync(() => root.render(<Settings schema={JSON.parse(schema.textContent)} config={window.oyisoSettings} form={element.closest('form')} />));
}
