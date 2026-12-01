import { createPortal, createRoot, flushSync, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@base-ui/react/button';
import { Collapsible } from '@base-ui/react/collapsible';
import { Menu } from '@base-ui/react/menu';
import { Tabs } from '@base-ui/react/tabs';
import { Toast } from '@base-ui/react/toast';
import { Check, ChevronDown, ChevronRight, CircleAlert, Ellipsis, LoaderCircle, RotateCcw, Save, X } from 'lucide-react';
import { SettingControl } from './setting-controls';
import { LinkedSettingsControls } from './form-controls';
import { MobileSettingsMenu, SidebarMenu } from './settings-navigation';
import { SettingsOverview } from './settings-overview';

function HeaderActions({ saving, reset, menuTrigger, showSave, pageEditable }) {
    const SaveIcon = saving ? LoaderCircle : Save;
    return (
        <div className="oyiso-settings-actions">
            {showSave ? <Button type="submit" className="oyiso-settings-save" disabled={saving}>
                <SaveIcon className={saving ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />{saving ? '保存中…' : '保存配置'}
            </Button> : null}
            <Menu.Root modal={false}>
                <Menu.Trigger ref={menuTrigger} className="oyiso-settings-more" aria-label="更多操作" title="更多操作" disabled={saving}>
                    <Ellipsis aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Portal>
                    <Menu.Positioner className="oyiso-settings-popup-positioner" align="end" sideOffset={8} collisionPadding={12}>
                        <Menu.Popup className="oyiso-settings-popup oyiso-settings-menu">
                            <Menu.Item className="oyiso-settings-popup-item" disabled={!pageEditable} onClick={() => reset('reset_page')}>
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

function revealSetting(element) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    return element?.animate?.([
        { opacity: 0.48, transform: 'translateY(5px)' },
        { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 190, easing: 'cubic-bezier(.2,.72,.25,1)' });
}

function SettingTabs({ keyId, titles }) {
    const [active, setActive] = useState(0);
    const previous = useRef(active);
    useLayoutEffect(() => {
        let nextPanel;
        for (const panel of document.querySelectorAll('[data-settings-tab="' + keyId + '"]')) {
            panel.hidden = Number(panel.dataset.tabIndex) !== active;
            if (!panel.hidden) nextPanel = panel;
        }
        const animation = previous.current !== active ? revealSetting(nextPanel) : undefined;
        previous.current = active;
        return () => animation?.cancel();
    }, [active, keyId]);
    return (
        <Tabs.Root value={active} onValueChange={setActive}>
            <Tabs.List aria-label="设置分组" activateOnFocus loopFocus>
                {titles.map((title, index) => (
                    <Tabs.Tab key={title} id={keyId + '-tab-' + index} value={index}
                        aria-controls={keyId + '-panel-' + index}>{title}</Tabs.Tab>
                ))}
            </Tabs.List>
        </Tabs.Root>
    );
}

function AdvancedSettings({ fields }) {
    const panel = useRef(null);
    useLayoutEffect(() => {
        panel.current.append(fields);
    }, [fields]);

    return (
        <Collapsible.Root className="oyiso-agent-advanced-options"
            defaultOpen={location.hash === '#tab=ai-agent/agent-advanced'}>
            <Collapsible.Trigger className="oyiso-agent-advanced-trigger">
                <ChevronDown className="oyiso-settings-disclosure-chevron" aria-hidden="true" />高级选项
            </Collapsible.Trigger>
            <Collapsible.Panel ref={panel} className="oyiso-settings-collapsible" keepMounted />
        </Collapsible.Root>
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

function refreshDependencies(form, animate = false) {
    for (const row of form.querySelectorAll('[data-setting-when]')) {
        const rules = JSON.parse(row.dataset.settingWhen);
        const wasHidden = row.classList.contains('oyiso-setting-dependent-hidden');
        const visible = rules.every(([name, operator, expected]) => {
            const value = form.elements.namedItem(name)?.value ?? '';
            let equal = String(value) === String(expected);
            if (expected === true || expected === 'true') equal = ['true', '1'].includes(String(value));
            if (expected === false || expected === 'false') equal = ['', '0', 'false'].includes(String(value));
            return operator === '!=' ? !equal : equal;
        });
        row.classList.toggle('oyiso-setting-dependent-hidden', !visible);
        if (animate && visible && wasHidden) revealSetting(row);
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

const resetToastKey = 'oyiso-settings:reset-notice';

function SettingsToasts() {
    const { toasts } = Toast.useToastManager();
    return (
        <Toast.Portal>
            <Toast.Viewport className="oyiso-settings-toasts">
                {toasts.map(toast => {
                    const Icon = toast.type === 'error' ? CircleAlert : Check;
                    return (
                        <Toast.Root key={toast.id} toast={toast} className="oyiso-settings-toast">
                            <Toast.Content className="oyiso-settings-toast-content">
                                <Icon className="oyiso-settings-toast-icon" aria-hidden="true" />
                                <Toast.Title className="oyiso-settings-toast-title" />
                                <Toast.Close className="oyiso-settings-toast-close" aria-label="关闭提示">
                                    <X aria-hidden="true" />
                                </Toast.Close>
                            </Toast.Content>
                        </Toast.Root>
                    );
                })}
            </Toast.Viewport>
        </Toast.Portal>
    );
}

function Settings({ schema, config, form }) {
    const pages = useMemo(() => new Map([...form.querySelectorAll('[data-section-id]')].map(page => [page.dataset.sectionId, page])), [form]);
    const advancedHost = form.querySelector('#oyiso-agent-advanced');
    const advancedFields = form.querySelector('#oyiso-agent-advanced-fields');
    const allLinks = useMemo(() => schema.menu.flatMap(group => group.pages.length
        ? group.pages.map(page => ({ ...page, category: group.title })) : [group]), [schema]);
    const sectionFromUrl = () => {
        const target = new URLSearchParams(location.hash.slice(1)).get('tab');
        if (target === 'ai-agent/agent-advanced') return 'ai-agent/agent-model';
        return pages.has(target) ? target : pages.keys().next().value;
    };
    const [active, setActive] = useState(sectionFromUrl);
    const overviewHost = pages.get('overview');
    const [overview, setOverview] = useState(schema.overview || {});
    const previousPage = useRef(active);
    const [saving, setSaving] = useState(false);
    const [unsaved, setUnsaved] = useState(false);
    const [reset, setReset] = useState('');
    const { add: addToast } = Toast.useToastManager();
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
    const current = allLinks.find(page => page.id === active);
    const pageEditable = active !== 'overview' && current?.editable !== false;
    const navigation = { menu: schema.menu, active, items: searchIndex, select, version: schema.version, overview: !!overviewHost };

    function select(id) {
        if (!pages.has(id)) return false;
        setActive(id);
        history.replaceState(null, '', '#tab=' + id);
        if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
        return true;
    }

    function markUnsaved(value) {
        dirty.current = value;
        setUnsaved(value);
    }

    useLayoutEffect(() => {
        if (location.hash === '#tab=ai-agent/agent-advanced') {
            history.replaceState(null, '', '#tab=ai-agent/agent-model');
        }
        for (const [id, page] of pages) page.hidden = id !== active;
        const animation = previousPage.current !== active ? revealSetting(pages.get(active)) : undefined;
        previousPage.current = active;
        document.dispatchEvent(new CustomEvent('oyiso-settings-section', { detail: active }));
        return () => animation?.cancel();
    }, [active, pages]);

    useLayoutEffect(() => {
        const nav = form.querySelector('#oyiso-settings-nav');
        const header = form.querySelector('#oyiso-settings-app');
        if (!nav || !header) return;

        const property = '--oyiso-settings-sidebar-space';
        let frameId = 0;
        function fitSidebar() {
            frameId = 0;
            if (!nav.getClientRects().length || getComputedStyle(header).position !== 'sticky') return;
            const { top, height } = header.getBoundingClientRect();
            const bottom = Math.min(nav.getBoundingClientRect().bottom, document.documentElement.clientHeight);
            // Keep the sidebar within the frame as its bottom approaches the toolbar.
            const space = `${Math.max(height, bottom - top)}px`;
            if (nav.style.getPropertyValue(property) !== space) nav.style.setProperty(property, space);
        }
        function scheduleFit() {
            if (!frameId) frameId = requestAnimationFrame(fitSidebar);
        }

        const observer = new ResizeObserver(scheduleFit);
        observer.observe(nav);
        observer.observe(header);
        window.addEventListener('scroll', scheduleFit, { passive: true });
        window.addEventListener('resize', scheduleFit);
        fitSidebar();
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frameId);
            window.removeEventListener('scroll', scheduleFit);
            window.removeEventListener('resize', scheduleFit);
            nav.style.removeProperty(property);
        };
    }, [form]);

    useLayoutEffect(() => {
        refreshDependencies(form);
        const change = event => {
            if (!event.target.name?.startsWith('oyiso[') &&
                !event.target.matches?.('[data-agent-plugin-toggle], [data-agent-write-toggle]')) return;
            markUnsaved(true);
            revision.current++;
            refreshDependencies(form, true);
        };
        const navigate = event => { if (select(event.detail)) event.preventDefault(); };
        const pop = () => setActive(sectionFromUrl());
        const leaving = event => {
            if (!dirty.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        const restored = () => markUnsaved(false);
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

    function showSaveResult(title, error = false) {
        addToast({ id: 'settings-save', title, type: error ? 'error' : 'success', priority: error ? 'high' : 'low', timeout: error ? 6500 : 3200 });
    }

    useEffect(() => {
        const notice = event => addToast({ id: 'settings-action', title: event.detail, type: 'success', timeout: 3200 });
        document.addEventListener('oyiso-settings-notice', notice);
        return () => document.removeEventListener('oyiso-settings-notice', notice);
    }, [addToast]);

    useEffect(() => {
        try {
            const restored = sessionStorage.getItem(resetToastKey);
            if (!restored) return;
            sessionStorage.removeItem(resetToastKey);
            addToast({ id: 'settings-save', title: restored, type: 'success', timeout: 3200 });
        } catch { /* Storage is optional. */ }
    }, [addToast]);

    async function save(operation) {
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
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
            markUnsaved(operation === 'save' && (rejected.length > 0 || submittedRevision !== revision.current));
            if (result.data.overview) setOverview(result.data.overview);
            setErrors(invalid);
            if (rejected.length) {
                const first = form.querySelector('[data-setting-id="' + CSS.escape(rejected[0]) + '"]');
                const section = first?.closest('[data-section-id]');
                if (section) select(section.dataset.sectionId);
            }
            if (operation === 'save') showSaveResult(rejected.length ? '请检查标记的设置。' : result.data.notice, !!rejected.length);
            document.dispatchEvent(new CustomEvent('oyiso-settings-saved', { detail: result.data }));
            if (operation !== 'save') {
                try { sessionStorage.setItem(resetToastKey, result.data.notice); } catch { /* Storage is optional. */ }
                location.reload();
            }
        } catch (error) {
            showSaveResult(error.message, true);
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
                <div className="oyiso-settings-header-inner">
                    <div className="oyiso-settings-breadcrumb">
                        <MobileSettingsMenu {...navigation} />
                        {current?.category ? <span className="oyiso-settings-breadcrumb-group">{current.category}<ChevronRight aria-hidden="true" /></span> : null}
                        <h1 className="oyiso-settings-title">{current?.title || (active === 'overview' ? '概览' : '橘子猫头')}</h1>
                        {unsaved ? <span className="oyiso-settings-unsaved">未保存</span> : null}
                    </div>
                    {active !== 'overview' || unsaved ? (
                        <HeaderActions saving={saving} reset={setReset} menuTrigger={menuTrigger}
                            showSave={pageEditable || unsaved} pageEditable={pageEditable} />
                    ) : null}
                </div>
            </header>
            <SettingsToasts />
            {createPortal(<SidebarMenu {...navigation} />, document.getElementById('oyiso-settings-nav'))}
            {overviewHost ? createPortal(
                <SettingsOverview menu={schema.menu} data={overview} select={select}
                    backupUrl={form.querySelector('#oyiso-plugin-backup-export')?.getAttribute('href')} />, overviewHost
            ) : null}
            {schema.fields.map(field => createPortal(<SettingControl field={field} config={config} />,
                form.querySelector('[data-setting-control="' + field.key + '"]'), field.key))}
            <LinkedSettingsControls form={form} />
            {advancedHost && advancedFields ? createPortal(<AdvancedSettings fields={advancedFields} />, advancedHost) : null}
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
    element.closest('.oyiso-settings')?.style.setProperty('--oyiso-settings-admin-background', getComputedStyle(document.body).backgroundColor);
    const root = createRoot(element);
    flushSync(() => root.render(
        <Toast.Provider limit={1}>
            <Settings schema={JSON.parse(schema.textContent)} config={window.oyisoSettings} form={element.closest('form')} />
        </Toast.Provider>
    ));
}
