import { createPortal, createRoot, flushSync, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@base-ui/react/button';
import { Collapsible } from '@base-ui/react/collapsible';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import { Toast } from '@base-ui/react/toast';
import { Check, ChevronDown, ChevronRight, CircleAlert, Copy, Ellipsis, LoaderCircle, RotateCcw, Trash2, TriangleAlert, X } from 'lucide-react';
import { SettingsSegmentedTabs, SettingsTooltip, SettingsTooltipProvider } from './form-controls';
import { SettingControl, renderSettingsTabIcon, syncSettingDependencies } from './setting-controls';
import { MobileSettingsMenu, SidebarMenu } from './settings-navigation';
import { SettingsCommandPalette, buildSearchIndex } from './settings-search';
import { SettingsOverview } from './settings-overview';
import { SettingsWelcome } from './settings-welcome';
import { ArchiveManagerModal } from './archive-manager-modal';
import { MobileSheetHandle } from './mobile-sheet';
import { OverlayScrollBox, useWorkspaceScrollbar } from './scrollbar';

const OVERVIEW_AUTO_REFRESH_KEY = 'oyiso_overview_auto_refresh_sec';
const OVERVIEW_AUTO_REFRESH_ALLOWED = new Set([0, 5, 10, 30, 60]);

function readOverviewAutoRefresh() {
    try {
        const raw = window.localStorage?.getItem(OVERVIEW_AUTO_REFRESH_KEY);
        if (raw === null || raw === undefined || raw === '') return 5;
        const parsed = Number(raw);
        if (Number.isInteger(parsed) && OVERVIEW_AUTO_REFRESH_ALLOWED.has(parsed)) {
            return parsed;
        }
    } catch { /* ignore storage errors */ }
    return 5;
}

function copyTextToClipboard(value) {
    const str = String(value ?? '');
    if (!str) return Promise.resolve(false);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(str).then(() => true, () => fallbackCopyText(str));
    }
    return Promise.resolve(fallbackCopyText(str));
}

function fallbackCopyText(value) {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; } finally { area.remove(); }
    return copied;
}

function CopyCodeChip({ value, onNotify }) {
    const [copied, setCopied] = useState(false);
    const timerRef = useRef(0);

    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);

    async function handleCopy() {
        const ok = await copyTextToClipboard(value);
        if (!ok) {
            onNotify?.(`复制 ${value} 失败，请手动复制`, 'error');
            return;
        }
        setCopied(true);
        onNotify?.(`已复制 ${value}`, 'success');
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
            timerRef.current = 0;
            setCopied(false);
        }, 1600);
    }

    return (
        <SettingsTooltip content={copied ? '已复制' : '点击复制'}>
            <button
                type="button"
                className="oyiso-copy-code"
                data-copied={copied ? 'true' : undefined}
                aria-label={copied ? `已复制 ${value}` : `复制 ${value}`}
                onClick={handleCopy}
            >
                <code>{value}</code>
                {copied
                    ? <Check size={11} strokeWidth={2.3} className="oyiso-copy-code-icon" aria-hidden="true" />
                    : <Copy size={11} strokeWidth={1.9} className="oyiso-copy-code-icon" aria-hidden="true" />}
            </button>
        </SettingsTooltip>
    );
}

function HeaderActions({ saving, unsaved, onRevert, reset, menuTrigger, pageEditable }) {
    return (
        <div className="oyiso-settings-actions">
            {unsaved ? (
                <Button type="button" className="oyiso-settings-revert" disabled={saving} onClick={onRevert}>
                    撤回
                </Button>
            ) : null}
            <Button type="submit" className="oyiso-settings-save" disabled={!unsaved || saving}>
                {saving ? (
                    <>
                        <LoaderCircle className="oyiso-settings-spinner" size={14} aria-hidden="true" />
                        保存中…
                    </>
                ) : '保存更改'}
            </Button>
            <Menu.Root modal={false}>
                <SettingsTooltip content="恢复选项" side="bottom">
                    <Menu.Trigger ref={menuTrigger} className="oyiso-settings-more" aria-label="恢复选项" disabled={saving}>
                        <Ellipsis size={16} strokeWidth={1.8} aria-hidden="true" />
                    </Menu.Trigger>
                </SettingsTooltip>
                <Menu.Portal>
                    <Menu.Positioner className="oyiso-settings-popup-positioner" align="end" sideOffset={6} collisionPadding={12}>
                        <Menu.Popup className="oyiso-settings-popup oyiso-settings-menu">
                            <Menu.Item className="oyiso-settings-popup-item" disabled={!pageEditable} onClick={() => reset('reset_page')}>
                                <RotateCcw size={14} strokeWidth={1.8} className="oyiso-settings-menu-icon" aria-hidden="true" />
                                恢复此页
                            </Menu.Item>
                            <Menu.Separator className="oyiso-settings-menu-separator" />
                            <Menu.Item className="oyiso-settings-popup-item oyiso-settings-menu-danger" onClick={() => reset('reset_all')}>
                                <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                                恢复全部
                            </Menu.Item>
                        </Menu.Popup>
                    </Menu.Positioner>
                </Menu.Portal>
            </Menu.Root>
        </div>
    );
}

function AdvancedSettings({ fields }) {
    const panel = useRef(null);
    useLayoutEffect(() => {
        panel.current.append(fields);
    }, [fields]);

    return (
        <Collapsible.Root
            className="oyiso-agent-advanced-options"
            defaultOpen={location.hash === '#tab=ai-agent/agent-advanced'}
            onOpenChange={() => {
                panel.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
            }}
        >
            <Collapsible.Trigger className="oyiso-agent-advanced-trigger">
                <ChevronDown size={14} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                高级选项
            </Collapsible.Trigger>
            <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                <div ref={panel} className="oyiso-settings-collapsible-clip" />
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

function DependentDisclosure({ body, triggerSlot, label, attached, errors, resetIds = [], moduleTitle = '', saving = false, onReset = null }) {
    const panel = useRef(null);
    const closingCleanupRef = useRef(null);
    const [open, setOpen] = useState(false);
    const settingRow = attached
        ? (triggerSlot?.closest?.('.oyiso-setting-has-config') || body?.closest?.('.oyiso-setting-has-config') || null)
        : null;
    const headEl = settingRow?.querySelector?.(':scope > .oyiso-setting-config-head') || null;

    useLayoutEffect(() => {
        if (panel.current && body) {
            panel.current.append(body);
        }
    }, [body]);

    useLayoutEffect(() => {
        if (!settingRow) return undefined;
        if (open) {
            closingCleanupRef.current?.();
            settingRow.setAttribute('data-config-open', 'true');
        } else {
            settingRow.removeAttribute('data-config-open');
            headEl?.removeAttribute('data-stuck');
        }
        return () => {
            settingRow.removeAttribute('data-config-open');
            headEl?.removeAttribute('data-stuck');
        };
    }, [open, settingRow, headEl]);

    useEffect(() => () => {
        closingCleanupRef.current?.();
    }, []);

    useEffect(() => {
        if (!attached || !open || !settingRow || !headEl) return undefined;
        const scrollViewport = settingRow.closest?.('.oyiso-settings-scroll-viewport') || null;
        const isDesktopScroll = () => !!scrollViewport && !window.matchMedia?.('(max-width: 782px)')?.matches;
        let frame = 0;
        const syncStuck = () => {
            frame = 0;
            const appHeader = document.getElementById('oyiso-settings-app');
            const stickyTop = isDesktopScroll()
                ? (scrollViewport.getBoundingClientRect?.().top || (appHeader?.getBoundingClientRect?.().bottom ?? 92))
                : ((appHeader?.getBoundingClientRect?.().bottom ?? 0) > 0 ? appHeader.getBoundingClientRect().bottom : 92);
            const settingRect = settingRow.getBoundingClientRect();
            const headRect = headEl.getBoundingClientRect();
            const stuck = settingRect.top < stickyTop - 2 && headRect.top - settingRect.top > 2;
            if (stuck) {
                if (headEl.dataset.stuck !== 'true') headEl.setAttribute('data-stuck', 'true');
            } else if (headEl.hasAttribute('data-stuck')) {
                headEl.removeAttribute('data-stuck');
            }
        };
        const schedule = () => {
            if (frame) return;
            if (typeof requestAnimationFrame === 'function') {
                frame = requestAnimationFrame(syncStuck);
            } else {
                syncStuck();
            }
        };
        syncStuck();
        scrollViewport?.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule, { passive: true });
        return () => {
            if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            scrollViewport?.removeEventListener('scroll', schedule);
            window.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
            headEl.removeAttribute('data-stuck');
        };
    }, [attached, open, settingRow, headEl]);

    useEffect(() => {
        if (!errors || !Object.keys(errors).length || !body) return;
        const container = body.closest('[data-setting-id]');
        const containerId = container?.dataset?.settingId;
        if (containerId && Object.hasOwn(errors, containerId)) {
            setOpen(true);
            return;
        }
        for (const errorId of Object.keys(errors)) {
            if (body.querySelector('[data-setting-id="' + CSS.escape(errorId) + '"]')) {
                setOpen(true);
                return;
            }
        }
    }, [errors, body]);

    const closedText = attached ? '配置' : '展开' + label;
    const openText = attached ? '收起' : '收起' + label;
    const triggerButton = (
        <Collapsible.Trigger className={'oyiso-dependent-disclosure-trigger' + (attached ? ' is-attached' : '')}>
            <span className="oyiso-dependent-disclosure-label">
                <span className="oyiso-dependent-disclosure-text is-closed" aria-hidden={open}>{closedText}</span>
                <span className="oyiso-dependent-disclosure-text is-open" aria-hidden={!open}>{openText}</span>
            </span>
            <ChevronDown size={13.5} strokeWidth={2} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
        </Collapsible.Trigger>
    );
    const resetTargetTitle = moduleTitle || label;
    const triggerControl = resetIds.length > 0 && onReset ? (
        <div className="oyiso-dependent-disclosure-group">
            {triggerButton}
            <SettingsTooltip content={`重置「${resetTargetTitle}」默认配置`}>
                <button
                    type="button"
                    className="oyiso-dependent-disclosure-reset"
                    aria-label={`重置「${resetTargetTitle}」默认配置`}
                    disabled={saving}
                    onClick={() => onReset({ mode: 'reset_fields', ids: resetIds, title: resetTargetTitle })}
                >
                    <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
                </button>
            </SettingsTooltip>
        </div>
    ) : triggerButton;

    return (
        <Collapsible.Root
            className={'oyiso-dependent-disclosure' + (attached ? ' is-attached' : '')}
            open={open}
            onOpenChange={nextOpen => {
                const wasStuck = !nextOpen && headEl?.dataset.stuck === 'true' && settingRow;
                if (wasStuck) {
                    const scrollViewport = settingRow.closest?.('.oyiso-settings-scroll-viewport') || null;
                    const useViewport = !!scrollViewport && !window.matchMedia?.('(max-width: 782px)')?.matches;
                    const appHeader = document.getElementById('oyiso-settings-app');
                    const headerBottom = appHeader?.getBoundingClientRect?.().bottom ?? 0;
                    const stickyTop = useViewport
                        ? (scrollViewport.getBoundingClientRect?.().top || (headerBottom > 0 ? headerBottom : 92))
                        : (headerBottom > 0 ? headerBottom : 92);

                    // Preserve opaque sticky styling across Base UI's 1-frame deferred ending transition until unstuck/hidden
                    closingCleanupRef.current?.();
                    headEl.setAttribute('data-closing-stuck', 'true');
                    const panelEl = panel.current?.closest?.('.oyiso-dependent-disclosure-panel') || null;
                    const panelHeight = panelEl?.offsetHeight || 0;
                    const collapseDuration = panelHeight > 320
                        ? Math.round(Math.min(420, Math.max(280, 220 + panelHeight * 0.16)))
                        : 260;
                    if (panelEl && panelHeight > 320) {
                        panelEl.style.setProperty('--oyiso-collapsible-duration', `${collapseDuration}ms`);
                        panelEl.style.setProperty('--oyiso-collapsible-opacity-duration', `${Math.round(collapseDuration * 0.8)}ms`);
                        panelEl.style.setProperty('--oyiso-collapsible-easing', 'cubic-bezier(0.4, 0, 0.2, 1)');
                    }
                    let closingTimer = 0;
                    const clearClosingMotion = () => {
                        if (closingTimer) {
                            clearTimeout(closingTimer);
                            closingTimer = 0;
                        }
                        scrollViewport?.removeEventListener('scroll', onClosingScroll);
                        window.removeEventListener('scroll', onClosingScroll);
                        panelEl?.removeEventListener('transitionend', onClosingTransitionEnd);
                        headEl.removeAttribute('data-closing-stuck');
                        if (panelEl) {
                            panelEl.style.removeProperty('--oyiso-collapsible-duration');
                            panelEl.style.removeProperty('--oyiso-collapsible-opacity-duration');
                            panelEl.style.removeProperty('--oyiso-collapsible-easing');
                        }
                        closingCleanupRef.current = null;
                    };
                    const onClosingScroll = () => {
                        const rect = settingRow.getBoundingClientRect();
                        const hRect = headEl.getBoundingClientRect();
                        if (rect.top >= stickyTop - 2 || hRect.top - rect.top <= 2) {
                            headEl.removeAttribute('data-closing-stuck');
                        }
                    };
                    const onClosingTransitionEnd = ev => {
                        if (ev.target === panelEl && ev.propertyName === 'height') {
                            clearClosingMotion();
                        }
                    };
                    scrollViewport?.addEventListener('scroll', onClosingScroll, { passive: true });
                    window.addEventListener('scroll', onClosingScroll, { passive: true });
                    panelEl?.addEventListener('transitionend', onClosingTransitionEnd);
                    closingTimer = window.setTimeout(clearClosingMotion, collapseDuration + 140);
                    closingCleanupRef.current = clearClosingMotion;

                    const settingTop = settingRow.getBoundingClientRect().top;
                    if (settingTop < stickyTop) {
                        const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
                        if (useViewport) {
                            const targetY = Math.max(0, Math.round(scrollViewport.scrollTop + settingTop - stickyTop));
                            const willClampScroll = scrollViewport.scrollHeight > scrollViewport.clientHeight
                                && panelHeight > 0
                                && Math.max(0, scrollViewport.scrollHeight - panelHeight - scrollViewport.clientHeight) <= targetY;
                            if (!willClampScroll) {
                                if (typeof scrollViewport.scrollTo === 'function') {
                                    scrollViewport.scrollTo({ top: targetY, behavior });
                                } else {
                                    scrollViewport.scrollTop = targetY;
                                }
                            }
                        } else {
                            const targetY = Math.max(0, Math.round(window.scrollY + settingTop - stickyTop));
                            window.scrollTo?.({ top: targetY, behavior });
                        }
                    }
                }
                setOpen(nextOpen);
                panel.current?.closest?.('form')?.dispatchEvent(new CustomEvent('oyiso-layout-transition'));
            }}
        >
            {triggerSlot ? createPortal(triggerControl, triggerSlot) : triggerControl}
            <Collapsible.Panel className="oyiso-settings-collapsible oyiso-dependent-disclosure-panel" keepMounted>
                <div ref={panel} className="oyiso-settings-collapsible-clip" />
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

function ConfirmDialogHost() {
    const [request, setRequest] = useState(null);
    const lastRequestRef = useRef(null);
    if (request) lastRequestRef.current = request;
    const display = request || lastRequestRef.current;

    useEffect(() => {
        function confirmDialog(options = {}) {
            return new Promise(resolve => {
                setRequest(prev => {
                    prev?.resolve(false);
                    return {
                        title: options.title || '确认操作？',
                        description: options.description || '',
                        confirmLabel: options.confirmLabel || '确定',
                        cancelLabel: options.cancelLabel || '取消',
                        danger: options.danger !== false,
                        resolve,
                    };
                });
            });
        }
        window.oyisoSettingsConfirm = confirmDialog;
        return () => {
            if (window.oyisoSettingsConfirm === confirmDialog) delete window.oyisoSettingsConfirm;
        };
    }, []);

    function settle(accepted) {
        setRequest(prev => {
            prev?.resolve(accepted);
            return null;
        });
    }

    return (
        <AlertDialog.Root open={!!request} onOpenChange={open => { if (!open) settle(false); }}>
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                <AlertDialog.Popup className="oyiso-settings-dialog">
                    <MobileSheetHandle onClose={() => settle(false)} />
                    <div className="oyiso-settings-dialog-head">
                        <AlertDialog.Title>{display?.title}</AlertDialog.Title>
                        <AlertDialog.Close className="oyiso-dialog-close" aria-label="关闭">
                            <X size={16} strokeWidth={1.8} aria-hidden="true" />
                        </AlertDialog.Close>
                    </div>
                    {display?.description ? (
                        <div className="oyiso-settings-dialog-body">
                            <AlertDialog.Description>{display.description}</AlertDialog.Description>
                        </div>
                    ) : null}
                    <div className="oyiso-settings-dialog-footer">
                        <AlertDialog.Close className="oyiso-settings-dialog-cancel">{display?.cancelLabel || '取消'}</AlertDialog.Close>
                        <button
                            type="button"
                            className={display?.danger ? 'oyiso-settings-dialog-confirm' : 'oyiso-settings-dialog-confirm oyiso-settings-dialog-confirm-primary'}
                            onClick={() => settle(true)}
                        >
                            {display?.confirmLabel || '确定'}
                        </button>
                    </div>
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}

function ResetDialog({ mode, pageTitle, close, apply, menuTrigger }) {
    const lastModeRef = useRef('');
    if (mode) lastModeRef.current = mode;
    const active = mode || lastModeRef.current;
    const isAll = active === 'reset_all';
    const isFields = Boolean(active && typeof active === 'object' && active.mode === 'reset_fields');
    const targetTitle = isFields ? (active.title || pageTitle) : pageTitle;
    return (
        <AlertDialog.Root open={!!mode} onOpenChange={open => { if (!open) close(); }}>
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                <AlertDialog.Popup className="oyiso-settings-dialog" finalFocus={isFields ? undefined : menuTrigger}>
                    <MobileSheetHandle onClose={close} />
                    <div className="oyiso-settings-dialog-head">
                        <AlertDialog.Title>
                            {isAll
                                ? '恢复全部默认设置？'
                                : isFields
                                    ? `恢复「${targetTitle}」默认配置？`
                                    : `恢复「${pageTitle}」默认设置？`}
                        </AlertDialog.Title>
                        <AlertDialog.Close className="oyiso-dialog-close" aria-label="关闭">
                            <X size={16} strokeWidth={1.8} aria-hidden="true" />
                        </AlertDialog.Close>
                    </div>
                    <div className="oyiso-settings-dialog-body">
                        <AlertDialog.Description>
                            {isAll
                                ? '橘子猫头的全部设置项将重置为初始值，此操作不可撤销。'
                                : isFields
                                    ? `仅将「${targetTitle}」内的配置项重置为默认值并立即生效，不影响本页其他模块及开关状态。`
                                    : `仅将「${pageTitle}」中的配置项重置为初始值，不影响其他页面。`}
                        </AlertDialog.Description>
                    </div>
                    <div className="oyiso-settings-dialog-footer">
                        <AlertDialog.Close className="oyiso-settings-dialog-cancel">取消</AlertDialog.Close>
                        <button type="button" className="oyiso-settings-dialog-confirm" onClick={apply}>
                            {isAll ? '确认恢复全部' : isFields ? '确认重置' : '确认恢复此页'}
                        </button>
                    </div>
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}

function refreshDependencies(form, animate = false) {
    syncSettingDependencies(form, form, { animate });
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

function readByName(settings, name) {
    if (!name || !name.startsWith('oyiso[')) return undefined;
    const path = [...name.matchAll(/\[([^\]]*)\]/g)].map(match => match[1]).filter(Boolean);
    let cursor = settings;
    for (const key of path) {
        if (cursor === null || typeof cursor !== 'object' || !(key in cursor)) return undefined;
        cursor = cursor[key];
    }
    return cursor;
}

function writeByName(settings, name, value) {
    if (!name || !name.startsWith('oyiso[')) return;
    const path = [...name.matchAll(/\[([^\]]*)\]/g)].map(match => match[1]);
    const last = path.pop();
    let field = settings;
    for (const [index, key] of path.entries()) {
        if (typeof field[key] !== 'object' || field[key] === null) {
            field[key] = /^(?:\d+)?$/.test(path[index + 1] ?? last) ? [] : Object.create(null);
        }
        field = field[key];
    }
    if (last === '') field.push(value);
    else field[last] = value;
}

function formSnapshotObject(form) {
    const settings = submittedSettings(form);
    if (window.tinymce?.editors?.length) {
        for (const editor of window.tinymce.editors) {
            const textarea = editor.getElement?.();
            if (textarea?.name?.startsWith('oyiso[') && form.contains(textarea)) {
                writeByName(settings, textarea.name, editor.getContent?.() ?? textarea.value ?? '');
            }
        }
    }
    return settings;
}

function formSnapshot(form) {
    return JSON.stringify(formSnapshotObject(form));
}

function diffSubmittedSettings(snapshot, baseline, fields) {
    if (!baseline || typeof baseline !== 'object') return snapshot;
    const delta = Object.create(null);
    const keys = new Set([...Object.keys(baseline), ...Object.keys(snapshot)]);
    for (const key of keys) {
        const hasBefore = Object.hasOwn(baseline, key);
        const hasAfter = Object.hasOwn(snapshot, key);
        if (hasBefore && hasAfter && JSON.stringify(baseline[key]) === JSON.stringify(snapshot[key])) {
            continue;
        }
        delta[key] = hasAfter ? snapshot[key] : '';
    }
    for (const field of fields || []) {
        if (field.type !== 'code_editor' || !field.id || !field.settings?.filesOption) continue;
        const mainKey = field.id;
        const filesKey = String(field.settings.filesOption);
        if ((mainKey in delta) || (filesKey in delta)) {
            if (Object.hasOwn(snapshot, mainKey)) delta[mainKey] = snapshot[mainKey];
            if (Object.hasOwn(snapshot, filesKey)) delta[filesKey] = snapshot[filesKey];
        }
    }
    if ((('agent_mcp_namespaces' in delta) || ('agent_write_tools' in delta)) && Object.hasOwn(snapshot, 'agent_plugin_tools_version')) {
        delta.agent_plugin_tools_version = snapshot.agent_plugin_tools_version;
    }
    return delta;
}

function saveErrorMessage(response, result) {
    if (result?.data?.error) return result.data.error;
    if (response?.status === 403 && !result) {
        return '保存请求被服务器防火墙或安全规则拦截（HTTP 403），请检查 WAF 配置后重试。';
    }
    return `设置保存失败（HTTP ${response?.status ?? 0}），请重试。`;
}

function stripTags(value) {
    return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').trim() : '';
}

function truncateText(value, max = 18) {
    const str = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (!str) return '空';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

function ownedOptionNames(field) {
    if ((field.widget === 'checkout-maintenance-template' || field.widget === 'compliance-popup-template' || field.widget === 'post-product-cards-template') && typeof field.name === 'string') {
        const themeName = field.name.replace(/\[template\]$/, '[theme]');
        return themeName !== field.name ? [field.name, themeName] : [field.name];
    }
    if (field.widget_data?.followable && typeof field.name === 'string') {
        const modeField = field.widget_data.modeField || 'accent_mode';
        const modeName = field.name.replace(/\[[^\]]+\]$/, `[${modeField}]`);
        return modeName !== field.name ? [field.name, modeName] : [field.name];
    }
    if (field.widget === 'agent-permissions') {
        const writeName = field.widget_data?.writeOptionName || 'agent_write_tools';
        return ['oyiso[agent_mcp_namespaces]', 'oyiso[' + writeName + ']'];
    }
    if (field.type === 'code_editor' && field.files_name && typeof field.name === 'string') {
        return [field.name, field.files_name];
    }
    return typeof field.name === 'string' && field.name.startsWith('oyiso[') ? [field.name] : [];
}

function optionLabelFor(options, rawValue) {
    const key = String(rawValue ?? '');
    if (!options || typeof options !== 'object') return key || '空';
    if (Array.isArray(options)) {
        for (const group of options) {
            if (!group || typeof group !== 'object') continue;
            if (Array.isArray(group.children)) {
                const match = group.children.find(child => String(child?.value ?? '') === key);
                if (match) return `${group.label} / ${match.label}`;
            } else if (String(group.value ?? '') === key) {
                return String(group.label ?? key);
            }
        }
        return key || '空';
    }
    if (Object.hasOwn(options, key)) {
        const entry = options[key];
        if (entry && typeof entry === 'object' && Object.hasOwn(entry, 'label')) {
            return String(entry.label);
        }
        if (typeof entry !== 'object') {
            return String(entry);
        }
    }
    for (const [groupLabel, children] of Object.entries(options)) {
        if (children && typeof children === 'object' && Object.hasOwn(children, key)) {
            return `${groupLabel} / ${children[key]}`;
        }
    }
    return key || '空';
}

function normalizeListValue(value) {
    if (Array.isArray(value)) return value.map(item => String(item ?? '')).filter(Boolean);
    if (typeof value === 'string' && value !== '') return [value];
    return [];
}

function diffPair(before, after, extras = {}) {
    const prev = String(before ?? '空');
    const next = String(after ?? '空');
    return { before: prev, after: next, text: `${prev} → ${next}`, ...extras };
}

function diffNote(text) {
    return { text };
}

function isHexColor(value) {
    return typeof value === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value.trim());
}

function formatFieldChange(field, beforeValues, afterValues) {
    const before = beforeValues[0];
    const after = afterValues[0];
    if (field.type === 'switcher') {
        const isOn = val => val === true || val === 1 || val === '1' || val === 'true';
        return isOn(after) ? diffPair('关', '开') : diffPair('开', '关');
    }
    if (
        field.widget === 'checkout-maintenance-template'
        || field.widget === 'compliance-popup-template'
        || field.widget === 'post-product-cards-template'
    ) {
        const templates = Array.isArray(field.widget_data?.templates) ? field.widget_data.templates : [];
        const tplName = id => templates.find(item => item.id === id)?.label || String(id || '默认');
        const themeName = val => (val === 'dark' ? '深色' : '浅色');
        const tplChanged = String(before ?? '') !== String(after ?? '');
        const themeChanged = beforeValues.length > 1 && String(beforeValues[1] ?? '') !== String(afterValues[1] ?? '');
        if (tplChanged && !themeChanged) return diffPair(tplName(before), tplName(after));
        if (!tplChanged && themeChanged) return diffPair(themeName(beforeValues[1]), themeName(afterValues[1]));
        if (tplChanged && themeChanged) {
            return diffPair(
                `${tplName(before)} · ${themeName(beforeValues[1])}`,
                `${tplName(after)} · ${themeName(afterValues[1])}`
            );
        }
        return diffNote('样式已修改');
    }
    if (
        field.widget === 'checkout-maintenance-accent'
        || field.widget === 'compliance-popup-accent'
        || field.widget === 'post-product-cards-accent'
        || field.widget === 'registration-captcha-accent'
        || field.widget === 'admin-accent'
        || field.widget === 'color-picker'
    ) {
        if (field.widget_data?.followable && beforeValues.length > 1) {
            const prevMode = beforeValues[1] === 'custom' ? 'custom' : 'follow';
            const nextMode = afterValues[1] === 'custom' ? 'custom' : 'follow';
            const prevLabel = prevMode === 'follow' ? '跟随全局' : String(before || '默认');
            const nextLabel = nextMode === 'follow' ? '跟随全局' : String(after || '默认');
            return diffPair(prevLabel, nextLabel, {
                beforeColor: prevMode === 'custom' && isHexColor(prevLabel) ? prevLabel : '',
                afterColor: nextMode === 'custom' && isHexColor(nextLabel) ? nextLabel : '',
            });
        }
        const prev = String(before || '默认');
        const next = String(after || '默认');
        return diffPair(prev, next, {
            beforeColor: isHexColor(prev) ? prev : '',
            afterColor: isHexColor(next) ? next : '',
        });
    }
    if (field.widget === 'agent-permissions') {
        return diffNote('工具与权限已调整');
    }
    if (field.widget === 'checkout-form-core-fields') {
        const countOf = raw => {
            try {
                const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
                return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.keys(parsed).length : 0;
            } catch {
                return 0;
            }
        };
        const prevCount = countOf(before);
        const nextCount = countOf(after);
        return prevCount !== nextCount ? diffPair(`${prevCount} 项`, `${nextCount} 项`) : diffNote('核心字段规则已修改');
    }
    if (field.widget === 'checkout-form-custom-fields') {
        const countOf = raw => {
            try {
                const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
                return Array.isArray(parsed) ? parsed.length : 0;
            } catch {
                return 0;
            }
        };
        const prevCount = countOf(before);
        const nextCount = countOf(after);
        return prevCount !== nextCount ? diffPair(`${prevCount} 个`, `${nextCount} 个`) : diffNote('额外字段已修改');
    }
    if (field.type === 'group') {
        const prevCount = Array.isArray(before) ? before.length : 0;
        const nextCount = Array.isArray(after) ? after.length : 0;
        return prevCount !== nextCount ? diffPair(`${prevCount} 条`, `${nextCount} 条`) : diffNote('规则已修改');
    }
    if ((field.type === 'select' && field.multiple) || field.type === 'checkbox') {
        const prevList = normalizeListValue(before);
        const nextList = normalizeListValue(after);
        if (nextList.length <= 2 && prevList.length <= 2) {
            const fmt = list => (list.length ? list.map(v => optionLabelFor(field.options, v)).join('、') : '未选');
            return diffPair(truncateText(fmt(prevList), 16), truncateText(fmt(nextList), 16));
        }
        return diffPair(`${prevList.length} 项`, `${nextList.length} 项`);
    }
    if (field.type === 'select' || field.type === 'radio' || field.type === 'button_set' || field.type === 'cascader' || field.type === 'tabbed_select') {
        return diffPair(
            truncateText(optionLabelFor(field.options, before), 16),
            truncateText(optionLabelFor(field.options, after), 16)
        );
    }
    if (field.widget === 'notify-channel-picker') {
        const prevCount = normalizeListValue(before).length;
        const nextCount = normalizeListValue(after).length;
        return diffPair(`已选 ${prevCount} 个`, `已选 ${nextCount} 个`);
    }
    if (field.attributes?.type === 'password' || (field.class || '').includes('oyiso-secret-field')) {
        const cleaned = String(after ?? '').trim();
        return diffNote(cleaned && cleaned !== '__oyiso_secret_clear__' ? '密钥已修改' : '密钥已清空');
    }
    if (field.type === 'code_editor') {
        const codeChanged = String(before ?? '') !== String(after ?? '');
        if (!codeChanged && beforeValues.length > 1) {
            return diffNote('文件结构已调整');
        }
        return diffNote(String(after ?? '').trim() ? '内容已修改' : '内容已清空');
    }
    if (['wp_editor', 'rich_editor', 'textarea'].includes(field.type)) {
        return diffNote(String(after ?? '').trim() ? '内容已修改' : '内容已清空');
    }
    const unit = field.unit ? ` ${field.unit}` : '';
    const formatScalar = val => {
        const str = String(val ?? '').trim();
        return str ? truncateText(str, 16) + unit : '空';
    };
    return diffPair(formatScalar(before), formatScalar(after));
}

const WIDGET_FALLBACK_TITLES = {
    'notify-channel-picker': '通知渠道',
    'agent-permissions': '工具与写操作权限',
    'checkout-maintenance-template': '弹窗样式与主题',
    'checkout-maintenance-accent': '主题强调色',
    'compliance-popup-template': '合规弹窗样式与主题',
    'compliance-popup-accent': '合规弹窗强调色',
    'checkout-form-core-fields': '结账核心字段',
    'checkout-form-custom-fields': '结账额外字段',
};

function resolveFieldTitle(field, host) {
    const title = stripTags(field.title);
    if (title) return title;
    const label = stripTags(field.label);
    if (label) return label;
    const domLabel = host?.closest('.oyiso-setting')?.querySelector(
        ':scope > .oyiso-setting-title .oyiso-setting-label, :scope > .oyiso-setting-config-head > .oyiso-setting-title .oyiso-setting-label'
    )?.textContent?.trim();
    if (domLabel) return domLabel;
    if (field.widget && WIDGET_FALLBACK_TITLES[field.widget]) return WIDGET_FALLBACK_TITLES[field.widget];
    return field.id || '设置项';
}

function computeDirtyItems(currentObj, baselineObj, fields, form, sectionTitles) {
    if (!currentObj || !baselineObj) return [];
    const items = [];
    const coveredNames = new Set();

    for (const field of fields) {
        const names = ownedOptionNames(field);
        if (!names.length) continue;
        for (const name of names) coveredNames.add(name);
        const beforeValues = names.map(name => readByName(baselineObj, name));
        const afterValues = names.map(name => readByName(currentObj, name));
        const changed = names.some((_, index) => JSON.stringify(beforeValues[index] ?? null) !== JSON.stringify(afterValues[index] ?? null));
        if (!changed) continue;

        const host = form.querySelector('[data-setting-control="' + field.key + '"]');
        const sectionId = host?.closest('[data-section-id]')?.dataset.sectionId || '';
        const diff = formatFieldChange(field, beforeValues, afterValues);
        items.push({
            key: field.key,
            id: field.id || '',
            names,
            title: resolveFieldTitle(field, host),
            sectionId,
            sectionTitle: sectionTitles.get(sectionId) || '',
            diff,
            summary: diff.text,
            isField: true,
        });
    }

    // Fallback for any raw oyiso[...] inputs not managed by baselineFields.
    const allTopKeys = new Set([...Object.keys(baselineObj), ...Object.keys(currentObj)]);
    for (const topKey of allTopKeys) {
        const fullName = 'oyiso[' + topKey + ']';
        let covered = coveredNames.has(fullName);
        if (!covered) {
            for (const name of coveredNames) {
                if (name.startsWith(fullName + '[')) {
                    covered = true;
                    break;
                }
            }
        }
        if (covered) continue;
        const beforeVal = baselineObj[topKey];
        const afterVal = currentObj[topKey];
        if (JSON.stringify(beforeVal ?? null) === JSON.stringify(afterVal ?? null)) continue;

        const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(fullName)
            : fullName.replace(/["\\]/g, '\\$&');
        const input = form.querySelector(`[name="${escaped}"], [name^="${escaped}["]`);
        const settingRow = input?.closest('.oyiso-setting');
        const sectionId = (settingRow || input)?.closest('[data-section-id]')?.dataset.sectionId || '';
        const title = settingRow?.querySelector(':scope > .oyiso-setting-title .oyiso-setting-label')?.textContent?.trim() || topKey;
        items.push({
            key: 'raw:' + topKey,
            id: topKey,
            names: [fullName],
            title,
            sectionId,
            sectionTitle: sectionTitles.get(sectionId) || '',
            diff: diffNote('已修改'),
            summary: '已修改',
            isField: false,
        });
    }

    return items;
}

function UnsavedChangesPopover({ items, activeSection, saving, onLocate, onRevertItem, onRevertAll }) {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!items.length && open) setOpen(false);
    }, [items.length, open]);

    const showSectionGroups = items.some(item => item.sectionId && item.sectionId !== activeSection);
    const grouped = useMemo(() => {
        if (!showSectionGroups) return [{ id: activeSection || '__all__', title: '', items }];
        const buckets = new Map();
        for (const item of items) {
            const key = item.sectionId || '__other__';
            if (!buckets.has(key)) {
                buckets.set(key, { id: key, title: item.sectionTitle || '其他设置', items: [] });
            }
            buckets.get(key).items.push(item);
        }
        return [...buckets.values()];
    }, [items, showSectionGroups, activeSection]);

    return (
        <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
            <Popover.Trigger
                type="button"
                className="oyiso-badge oyiso-settings-unsaved oyiso-settings-unsaved-trigger"
                data-tone="warning"
                aria-label={`查看 ${items.length || ''} 项未保存的更改`}
            >
                <span className="oyiso-badge-dot" aria-hidden="true" />
                <span>未保存</span>
                {items.length > 0 ? <span className="oyiso-unsaved-count">{items.length}</span> : null}
                <ChevronDown size={12} strokeWidth={2.2} className="oyiso-unsaved-chevron" aria-hidden="true" />
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={8} collisionPadding={12}>
                    <Popover.Popup className="oyiso-settings-popup oyiso-unsaved-popover" aria-label="未保存的更改">
                        <OverlayScrollBox
                            className="oyiso-unsaved-list"
                            viewportClassName="oyiso-unsaved-list-viewport"
                            contentClassName="oyiso-unsaved-list-content"
                        >
                            {items.length ? grouped.map(group => (
                                <div key={group.id} className="oyiso-unsaved-group">
                                    {group.title ? <div className="oyiso-unsaved-group-label">{group.title}</div> : null}
                                    {group.items.map(item => {
                                        const diff = item.diff;
                                        const isPair = diff && diff.before !== undefined && diff.after !== undefined;
                                        return (
                                            <div key={item.key} className="oyiso-unsaved-item">
                                                <button
                                                    type="button"
                                                    className="oyiso-unsaved-item-jump"
                                                    onClick={() => {
                                                        setOpen(false);
                                                        onLocate(item);
                                                    }}
                                                >
                                                    <SettingsTooltip content={item.title} side="left" onlyWhenTruncated>
                                                        <span className="oyiso-unsaved-item-title" data-tooltip-ellipsis="">{item.title}</span>
                                                    </SettingsTooltip>
                                                    <span className="oyiso-unsaved-item-summary">
                                                        {isPair ? (
                                                            <>
                                                                <span className="oyiso-unsaved-val-before">
                                                                    {diff.beforeColor ? <span className="oyiso-unsaved-swatch" style={{ background: diff.beforeColor }} aria-hidden="true" /> : null}
                                                                    {diff.before}
                                                                </span>
                                                                <span className="oyiso-unsaved-arrow" aria-hidden="true">{' → '}</span>
                                                                <span className="oyiso-unsaved-val-after">
                                                                    {diff.afterColor ? <span className="oyiso-unsaved-swatch" style={{ background: diff.afterColor }} aria-hidden="true" /> : null}
                                                                    {diff.after}
                                                                </span>
                                                            </>
                                                        ) : item.summary}
                                                    </span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="oyiso-unsaved-item-revert"
                                                    disabled={saving}
                                                    aria-label={`撤回 ${item.title}`}
                                                    onClick={() => onRevertItem(item)}
                                                >
                                                    <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                                                    <span>撤回</span>
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )) : (
                                <div className="oyiso-unsaved-empty">当前存在未保存的表单改动</div>
                            )}
                        </OverlayScrollBox>
                        {items.length > 1 ? (
                            <div className="oyiso-unsaved-footer">
                                <span className="oyiso-unsaved-footer-meta">共 {items.length} 项待保存</span>
                                <button
                                    type="button"
                                    className="oyiso-unsaved-revert-all"
                                    disabled={saving}
                                    onClick={() => {
                                        setOpen(false);
                                        onRevertAll();
                                    }}
                                >
                                    全部撤回
                                </button>
                            </div>
                        ) : null}
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

function secretOptionPath(name) {
    if (typeof name !== 'string' || !name.startsWith('oyiso[')) return '';
    return [...name.matchAll(/\[([^\]]+)\]/g)]
        .map(match => match[1])
        .filter(part => part !== '' && !/^\d+$/.test(part))
        .join('.');
}

function normalizeSavedSecretSnapshot(snapshot, secretMeta, secretGroups) {
    if (!snapshot || typeof snapshot !== 'object') return snapshot;
    let next = snapshot;
    const ensureClone = () => {
        if (next === snapshot) next = { ...snapshot };
        return next;
    };

    if (secretMeta && typeof secretMeta === 'object') {
        for (const path of Object.keys(secretMeta)) {
            const parts = path.split('.');
            if (parts.length === 1 && Object.hasOwn(next, parts[0])) {
                ensureClone()[parts[0]] = '';
            } else if (parts.length === 2 && next[parts[0]] && typeof next[parts[0]] === 'object' && !Array.isArray(next[parts[0]]) && Object.hasOwn(next[parts[0]], parts[1])) {
                ensureClone()[parts[0]] = { ...next[parts[0]], [parts[1]]: '' };
            }
        }
    }

    if (secretGroups && typeof secretGroups === 'object') {
        for (const [groupPath, serverRows] of Object.entries(secretGroups)) {
            if (!Array.isArray(serverRows)) continue;
            const [parent, group] = groupPath.split('.');
            if (!parent || !group) continue;
            const parentVal = next[parent];
            if (!parentVal || typeof parentVal !== 'object' || Array.isArray(parentVal) || !Array.isArray(parentVal[group])) {
                continue;
            }
            const nextRows = parentVal[group].map((row, idx) => {
                if (!row || typeof row !== 'object') return row;
                const srvRow = serverRows[idx] && typeof serverRows[idx] === 'object' ? serverRows[idx] : {};
                const copy = { ...row };
                for (const key of Object.keys(copy)) {
                    if (copy[key] === '__oyiso_secret_clear__') {
                        copy[key] = '';
                    }
                    if (key.startsWith('__secret_ref_')) {
                        const secretKey = key.slice('__secret_ref_'.length);
                        if (Object.hasOwn(copy, secretKey)) copy[secretKey] = '';
                        if (typeof srvRow[key] === 'string' && srvRow[key] !== '') {
                            copy[key] = srvRow[key];
                        } else {
                            delete copy[key];
                        }
                    }
                }
                for (const [srvKey, srvVal] of Object.entries(srvRow)) {
                    if (srvKey.startsWith('__secret_ref_') && typeof srvVal === 'string' && srvVal !== '') {
                        const secretKey = srvKey.slice('__secret_ref_'.length);
                        if (Object.hasOwn(copy, secretKey)) copy[secretKey] = '';
                        copy[srvKey] = srvVal;
                    }
                }
                return copy;
            });
            ensureClone()[parent] = { ...parentVal, [group]: nextRows };
        }
    }

    return next;
}

function collectTouchedSecretKeys(previousFields, nextFields, rawSnapshot, secretMeta, secretGroups) {
    const keys = [];
    if (!secretMeta && !secretGroups) return keys;
    for (let i = 0; i < nextFields.length; i++) {
        const prev = previousFields[i];
        const next = nextFields[i];
        if (!prev || !next) continue;
        const path = secretOptionPath(next.name);
        if (!path) continue;

        if (secretMeta && Object.hasOwn(secretMeta, path)) {
            const submitted = readByName(rawSnapshot, next.name);
            const submittedNonEmpty = typeof submitted === 'string' && submitted !== '';
            if (submittedNonEmpty || Boolean(prev.has_secret) !== Boolean(next.has_secret) || (prev.masked_hint || '') !== (next.masked_hint || '')) {
                keys.push(next.key);
            }
            continue;
        }

        if (next.type === 'group' && secretGroups && Array.isArray(secretGroups[path])) {
            const submittedRows = readByName(rawSnapshot, next.name);
            const secretChildIds = (next.fields || [])
                .filter(child => child && typeof child.class === 'string' && child.class.includes('oyiso-secret-field') && child.id)
                .map(child => child.id);
            let touched = false;
            if (Array.isArray(submittedRows) && secretChildIds.length > 0) {
                for (const row of submittedRows) {
                    if (!row || typeof row !== 'object') continue;
                    if (secretChildIds.some(id => typeof row[id] === 'string' && row[id] !== '')) {
                        touched = true;
                        break;
                    }
                }
            }
            if (!touched && secretChildIds.length > 0) {
                const prevRows = Array.isArray(prev.value) ? prev.value : [];
                const nextRows = Array.isArray(next.value) ? next.value : [];
                if (prevRows.length === nextRows.length) {
                    for (let r = 0; r < nextRows.length; r++) {
                        const pr = prevRows[r] || {};
                        const nr = nextRows[r] || {};
                        if (secretChildIds.some(id => Boolean(pr['__has_secret_' + id]) !== Boolean(nr['__has_secret_' + id]) || (pr['__secret_ref_' + id] || '') !== (nr['__secret_ref_' + id] || ''))) {
                            touched = true;
                            break;
                        }
                    }
                }
            }
            if (touched) {
                keys.push(next.key);
            }
        }
    }
    return keys;
}

function applyOptionsToFields(previous, options, accentDefaults = null, brandAccent = null, secretMeta = null, secretGroups = null) {
    if (!options || typeof options !== 'object') return previous;
    const savedNamespaces = new Set((Array.isArray(options.agent_mcp_namespaces) ? options.agent_mcp_namespaces : []).filter(Boolean));
    const resolvedBrand = typeof brandAccent === 'string' && isHexColor(brandAccent) ? brandAccent.trim().toLowerCase() : null;
    return previous.map(field => {
        if (field.widget === 'agent-permissions' && field.widget_data?.plugins) {
            const writeOptionName = field.widget_data.writeOptionName || 'agent_write_tools';
            const savedWrites = new Set((Array.isArray(options[writeOptionName]) ? options[writeOptionName] : []).filter(Boolean));
            return {
                ...field,
                value: [...savedNamespaces],
                widget_data: {
                    ...field.widget_data,
                    plugins: field.widget_data.plugins.map(plugin => ({
                        ...plugin,
                        enabledMembers: (plugin.members || []).filter(member => savedNamespaces.has(member)),
                        grantedWrites: (plugin.writes || []).filter(write => savedWrites.has(write)),
                    })),
                },
            };
        }
        const nextValue = readByName(options, field.name);
        const syncedDefault = accentDefaults && typeof field.name === 'string' && typeof accentDefaults[field.name] === 'string'
            ? accentDefaults[field.name]
            : null;
        if (
            field.widget === 'checkout-maintenance-template'
            || field.widget === 'compliance-popup-template'
            || field.widget === 'post-product-cards-template'
        ) {
            const themeName = typeof field.name === 'string'
                ? field.name.replace(/\[template\]$/, '[theme]')
                : 'oyiso[oyiso_wc_checkout_maintenance_options][theme]';
            const accentName = typeof field.name === 'string'
                ? field.name.replace(/\[template\]$/, '[accent]')
                : 'oyiso[oyiso_wc_checkout_maintenance_options][accent]';
            const modeName = typeof field.name === 'string'
                ? field.name.replace(/\[template\]$/, '[accent_mode]')
                : 'oyiso[oyiso_wc_checkout_maintenance_options][accent_mode]';
            const rawTheme = readByName(options, themeName);
            const nextTheme = rawTheme === 'dark' || (rawTheme === undefined && nextValue === 'dark') ? 'dark' : 'light';
            const nextAccentMode = readByName(options, modeName);
            const nextAccent = nextAccentMode === 'follow' && resolvedBrand
                ? resolvedBrand
                : readByName(options, accentName);
            const resolvedValue = nextValue !== undefined ? nextValue : (field.default ?? '');
            return {
                ...field,
                value: resolvedValue,
                widget_data: {
                    ...(field.widget_data || {}),
                    theme: nextTheme,
                    ...(typeof nextAccent === 'string' && nextAccent ? { accent: nextAccent } : {}),
                },
            };
        }
        if (field.type === 'code_editor' && field.files_name) {
            const rawFiles = readByName(options, field.files_name);
            let parsedFiles = [];
            if (Array.isArray(rawFiles)) {
                parsedFiles = rawFiles;
            } else if (typeof rawFiles === 'string' && rawFiles.trim()) {
                try {
                    const decoded = JSON.parse(rawFiles);
                    if (Array.isArray(decoded)) parsedFiles = decoded;
                } catch {
                    // Ignore malformed client-side JSON snapshot.
                }
            }
            return {
                ...field,
                value: nextValue !== undefined ? nextValue : '',
                files_value: parsedFiles,
            };
        }
        let nextField = field;
        if (field.widget_data?.followable && typeof field.name === 'string') {
            const modeField = field.widget_data.modeField || 'accent_mode';
            const modeName = field.name.replace(/\[[^\]]+\]$/, `[${modeField}]`);
            const rawMode = readByName(options, modeName);
            const nextBrand = resolvedBrand || syncedDefault || field.widget_data.brandColor;
            const normNext = typeof nextValue === 'string' ? nextValue.trim().toLowerCase() : '';
            const normTarget = typeof (syncedDefault || nextBrand) === 'string' ? (syncedDefault || nextBrand).trim().toLowerCase() : '';
            const nextMode = rawMode === 'custom' || rawMode === 'follow'
                ? rawMode
                : (normNext === '' || (normTarget !== '' && normNext === normTarget) ? 'follow' : 'custom');
            nextField = {
                ...field,
                ...(syncedDefault ? { default: syncedDefault } : {}),
                widget_data: {
                    ...field.widget_data,
                    ...(nextMode ? { mode: nextMode } : {}),
                    ...(nextBrand ? { brandColor: nextBrand } : {}),
                    ...(syncedDefault ? { default: syncedDefault } : {}),
                },
            };
        } else if (syncedDefault) {
            nextField = {
                ...field,
                default: syncedDefault,
                ...(field.widget_data ? { widget_data: { ...field.widget_data, default: syncedDefault } } : {}),
            };
        }
        const secretPath = secretOptionPath(nextField.name);
        if (secretPath && secretMeta && Object.hasOwn(secretMeta, secretPath)) {
            const meta = secretMeta[secretPath] || {};
            return {
                ...nextField,
                value: '',
                has_secret: Boolean(meta.has_secret),
                masked_hint: typeof meta.masked_hint === 'string' ? meta.masked_hint : '',
            };
        }
        if (nextField.type === 'group' && secretPath && secretGroups && Array.isArray(secretGroups[secretPath])) {
            return {
                ...nextField,
                value: secretGroups[secretPath],
            };
        }
        if (nextValue === undefined) {
            return typeof nextField.name === 'string' && nextField.name.startsWith('oyiso[') && Object.hasOwn(nextField, 'default')
                ? { ...nextField, value: nextField.default }
                : nextField;
        }
        return { ...nextField, value: nextValue };
    });
}

function SettingsToasts() {
    const { toasts, close } = Toast.useToastManager();
    return (
        <Toast.Portal>
            <Toast.Viewport className="oyiso-settings-toasts" aria-label="操作通知">
                {toasts.map(toast => {
                    const Icon = toast.type === 'error'
                        ? CircleAlert
                        : toast.type === 'warning'
                            ? TriangleAlert
                            : Check;
                    const action = toast.data?.action || null;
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
                                {action ? (
                                    <button
                                        type="button"
                                        className="oyiso-settings-toast-action"
                                        onClick={() => {
                                            action.onClick?.();
                                            close(toast.id);
                                        }}
                                    >
                                        {action.label}
                                    </button>
                                ) : null}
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

function applyAdminAccentRoot(hex) {
    const root = typeof document !== 'undefined' ? document.documentElement : null;
    if (!root) return;
    const vars = [
        '--oyiso-custom-primary',
        '--oyiso-custom-primary-hover',
        '--oyiso-custom-primary-active',
        '--oyiso-custom-primary-soft',
        '--oyiso-custom-ring',
    ];
    const clean = typeof hex === 'string' ? hex.trim().toLowerCase() : '';
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(clean)) {
        for (const key of vars) root.style.removeProperty(key);
        return;
    }
    const norm = clean.length === 4
        ? '#' + clean.slice(1).split('').map(ch => ch + ch).join('')
        : clean;
    if (norm === '#3858e9') {
        for (const key of vars) root.style.removeProperty(key);
        return;
    }
    const r = parseInt(norm.slice(1, 3), 16);
    const g = parseInt(norm.slice(3, 5), 16);
    const b = parseInt(norm.slice(5, 7), 16);
    const toLinear = ch => {
        const v = ch / 255;
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    const clampByte = v => Math.max(0, Math.min(255, Math.round(v)));
    const makeHex = (nr, ng, nb) => '#' + [nr, ng, nb].map(v => clampByte(v).toString(16).padStart(2, '0')).join('');
    const hover = lum < 0.04 ? makeHex(r + 22, g + 22, b + 22) : makeHex(r * 0.88, g * 0.88, b * 0.88);
    const active = lum < 0.04 ? makeHex(r + 36, g + 36, b + 36) : makeHex(r * 0.78, g * 0.78, b * 0.78);
    root.style.setProperty('--oyiso-custom-primary', norm);
    root.style.setProperty('--oyiso-custom-primary-hover', hover);
    root.style.setProperty('--oyiso-custom-primary-active', active);
    root.style.setProperty('--oyiso-custom-primary-soft', `rgba(${r}, ${g}, ${b}, 0.1)`);
    root.style.setProperty('--oyiso-custom-ring', `rgba(${r}, ${g}, ${b}, 0.22)`);
}

function syncAdminBarMenu(adminBar) {
    if (!adminBar || typeof adminBar !== 'object') return;
    const rootItem = document.getElementById('wp-admin-bar-oyiso');
    if (typeof adminBar.menuVisible === 'boolean' && rootItem) {
        rootItem.hidden = !adminBar.menuVisible;
        rootItem.style.display = adminBar.menuVisible ? '' : 'none';
    }
    const list = document.getElementById('wp-admin-bar-oyiso-actions')
        || document.getElementById('wp-admin-bar-oyiso-default');

    if (adminBar.productTable && typeof adminBar.productTable === 'object') {
        const { enabled, url } = adminBar.productTable;
        let ptItem = document.getElementById('wp-admin-bar-oyiso-product-table');
        if (enabled && url) {
            if (!ptItem && list) {
                ptItem = document.createElement('li');
                ptItem.id = 'wp-admin-bar-oyiso-product-table';
                const link = document.createElement('a');
                link.className = 'ab-item';
                link.href = url;
                link.target = '_blank';
                link.textContent = '商品目录';
                ptItem.appendChild(link);
                const anchorItem = document.getElementById('wp-admin-bar-oyiso-clear-cache')
                    || document.getElementById('wp-admin-bar-oyiso-check-update');
                if (anchorItem && anchorItem.parentNode === list) {
                    list.insertBefore(ptItem, anchorItem);
                } else {
                    list.prepend(ptItem);
                }
            } else if (ptItem) {
                ptItem.hidden = false;
                ptItem.style.display = '';
                const link = ptItem.querySelector('a');
                if (link) link.href = url;
            }
        } else if (ptItem) {
            ptItem.hidden = true;
            ptItem.style.display = 'none';
        }
    }

    if (typeof adminBar.agentEnabled === 'boolean') {
        const agentItem = document.getElementById('wp-admin-bar-oyiso-agent');
        if (agentItem) {
            agentItem.hidden = !adminBar.agentEnabled;
            agentItem.style.display = adminBar.agentEnabled ? '' : 'none';
        }
        const launcherWrap = document.getElementById('oyiso-agent-launcher-wrap');
        if (launcherWrap) {
            launcherWrap.hidden = !adminBar.agentEnabled;
            launcherWrap.style.display = adminBar.agentEnabled ? '' : 'none';
        }
    }
}

function Settings({ schema, config, form }) {
    const pages = useMemo(() => new Map([...form.querySelectorAll('[data-section-id]')].map(page => [page.dataset.sectionId, page])), [form]);
    const fieldHosts = useMemo(() => new Map([...form.querySelectorAll('[data-setting-control]')].map(el => [el.dataset.settingControl, el])), [form]);
    const advancedHost = useMemo(() => form.querySelector('#oyiso-agent-advanced'), [form]);
    const advancedFields = useMemo(() => form.querySelector('#oyiso-agent-advanced-fields'), [form]);
    const copyCodeTargets = useMemo(() => {
        const items = [];
        let index = 0;
        for (const node of [...form.querySelectorAll('code.oyiso-copy-code, .oyiso-copy-code-host')]) {
            if (node.classList.contains('oyiso-copy-code-host')) {
                const val = (node.dataset.copyValue || '').trim();
                if (val) items.push({ key: 'copy-code-' + index++, host: node, value: val });
                continue;
            }
            const val = (node.textContent || '').trim();
            if (!val || !node.parentNode) continue;
            const host = document.createElement('span');
            host.className = 'oyiso-copy-code-host';
            host.dataset.copyValue = val;
            node.parentNode.replaceChild(host, node);
            items.push({ key: 'copy-code-' + index++, host, value: val });
        }
        return items;
    }, [form]);
    const dependentDisclosures = useMemo(() => (
        [...form.querySelectorAll('[data-setting-collapsible]')].map(host => {
            const key = host.dataset.settingCollapsible;
            const body = form.querySelector('[data-setting-collapsible-body="' + key + '"]');
            const triggerSlot = form.querySelector('[data-setting-collapsible-trigger="' + key + '"]');
            let resetIds = [];
            if (host.dataset.collapsibleResetIds) {
                try {
                    const parsed = JSON.parse(host.dataset.collapsibleResetIds);
                    if (Array.isArray(parsed)) {
                        resetIds = parsed.filter(id => typeof id === 'string' && id !== '');
                    }
                } catch { /* ignore malformed dataset */ }
            }
            return body ? {
                key,
                host,
                body,
                triggerSlot,
                attached: host.dataset.collapsibleAttached === '1',
                label: host.dataset.collapsibleLabel || '详细配置',
                moduleTitle: host.dataset.collapsibleTitle || '',
                resetIds,
            } : null;
        }).filter(Boolean)
    ), [form]);
    const allLinks = useMemo(() => schema.menu.flatMap(group => (group.pages.length
        ? group.pages.map(page => ({ ...page, category: group.title, categoryId: group.id })) : [{ ...group, categoryId: group.id }])), [schema]);
    const pageOrder = useMemo(() => {
        const order = new Map();
        let index = 0;
        if (pages.has('overview')) order.set('overview', index++);
        for (const page of allLinks) {
            if (!order.has(page.id)) order.set(page.id, index++);
        }
        for (const id of pages.keys()) {
            if (!order.has(id)) order.set(id, index++);
        }
        return order;
    }, [allLinks, pages]);
    const sectionAliases = useMemo(() => ({
        'ai-agent/agent-advanced': 'ai-agent/agent-model',
        'ai-agent/agent-mcp': 'ai-agent/agent-tools',
        'notifications/telegram-bot': 'shop/order-notifications',
        'notifications/order-email-html': 'shop/order-notifications',
        'plugin-extensions/elementor-widgets': 'content/third-party',
        'plugin-extensions/seopress': 'content/third-party',
    }), []);
    const resolveSection = useCallback(target => sectionAliases[target] || target, [sectionAliases]);
    const sectionFromUrl = () => {
        const raw = new URLSearchParams(location.hash.slice(1)).get('tab');
        const target = resolveSection(raw);
        return pages.has(target) ? target : pages.keys().next().value;
    };
    const [active, setActive] = useState(sectionFromUrl);
    const activeRef = useRef(active);
    activeRef.current = active;
    const overviewHost = pages.get('overview');
    const [overview, setOverview] = useState(schema.overview || {});
    const [onboarding, setOnboarding] = useState(schema.onboarding || null);
    const [welcomeOpen, setWelcomeOpen] = useState(() => {
        if (typeof window !== 'undefined') {
            const queryOpen = new URLSearchParams(window.location.search).get('welcome') === '1';
            if (queryOpen || window.location.hash === '#welcome') return true;
        }
        return Boolean(schema.onboarding?.shouldShow);
    });
    const welcomeOpenRef = useRef(welcomeOpen);
    welcomeOpenRef.current = welcomeOpen;
    const [baselineFields, setBaselineFields] = useState(schema.fields);
    const [undoOverrides, setUndoOverrides] = useState({});
    const [revertEpoch, setRevertEpoch] = useState(0);
    const [fieldRevertEpochs, setFieldRevertEpochs] = useState({});
    const [singleRevertTick, setSingleRevertTick] = useState(0);
    const [dirtyItems, setDirtyItems] = useState([]);
    const displayedPage = useRef(active);
    const pageAnimRef = useRef({ exit: null, enter: null, exitingPage: null, exitingScrolled: false, contentEl: null });
    useWorkspaceScrollbar(form);
    const [saving, setSaving] = useState(false);
    const [refreshingOverview, setRefreshingOverview] = useState(false);
    const refreshingOverviewRef = useRef(false);
    const overviewInFlightSilentRef = useRef(false);
    const overviewAbortRef = useRef(null);
    const overviewSeqRef = useRef(0);
    const lastOverviewRefreshAtRef = useRef(0);
    const mountedRef = useRef(true);
    const [autoRefreshSeconds, setAutoRefreshSeconds] = useState(readOverviewAutoRefresh);
    useEffect(() => () => {
        mountedRef.current = false;
        overviewAbortRef.current?.abort();
        overviewAbortRef.current = null;
    }, []);
    const [unsaved, setUnsaved] = useState(false);
    const [reset, setReset] = useState('');
    const [searchOpen, setSearchOpen] = useState(false);
    const { add: addToast } = Toast.useToastManager();
    const [errors, setErrors] = useState({});
    const menuTrigger = useRef(null);
    const pendingLocateCleanupRef = useRef(null);
    const pending = useRef(false);
    const dirty = useRef(false);
    const revision = useRef(0);
    const baselineSnapshot = useRef(null);
    const baselineSettingsRef = useRef(null);
    const pendingBaselineResetIdsRef = useRef(null);
    const baselineFieldsRef = useRef(baselineFields);
    baselineFieldsRef.current = baselineFields;

    const sectionTitles = useMemo(() => {
        const map = new Map();
        if (overviewHost) map.set('overview', '概览');
        for (const page of allLinks) map.set(page.id, page.title);
        return map;
    }, [allLinks, overviewHost]);
    const sectionTitlesRef = useRef(sectionTitles);
    sectionTitlesRef.current = sectionTitles;

    const searchIndex = useMemo(() => buildSearchIndex({
        allLinks,
        pages,
        overview: !!overviewHost,
        fields: schema.fields,
        tabs: schema.tabs,
    }), [allLinks, overviewHost, pages, schema.fields, schema.tabs]);

    const dirtyKeys = useMemo(() => {
        const keys = new Set();
        for (const item of dirtyItems) {
            if (item.isField && item.key) keys.add(item.key);
            if (item.id) keys.add(item.id);
        }
        return keys;
    }, [dirtyItems]);

    const resetScroll = useCallback(() => {
        const scrollViewport = form.querySelector('.oyiso-settings-scroll-viewport');
        const useViewport = !!scrollViewport && !window.matchMedia?.('(max-width: 782px)')?.matches;
        if (useViewport) {
            if (scrollViewport.scrollTop > 0) scrollViewport.scrollTop = 0;
            return;
        }
        const workspace = form.querySelector('.oyiso-settings-workspace');
        if (workspace && workspace.scrollTop > 0) workspace.scrollTop = 0;
        if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'instant' });
    }, [form]);

    const select = useCallback(id => {
        const resolved = resolveSection(id);
        if (!pages.has(resolved)) return false;
        const samePage = resolved === activeRef.current;
        setActive(resolved);
        history.replaceState(null, '', '#tab=' + resolved);
        if (samePage) resetScroll();
        return true;
    }, [pages, resolveSection, resetScroll]);

    const current = allLinks.find(page => page.id === active);
    const pageEditable = active !== 'overview' && current?.editable !== false;
    const pageTitle = current?.title || (active === 'overview' ? '概览' : '橘子猫头');
    const navigation = {
        menu: schema.menu,
        active,
        select,
        version: schema.version,
        overview: !!overviewHost,
        onOpenSearch: () => setSearchOpen(true),
    };

    function markUnsaved(value) {
        dirty.current = value;
        setUnsaved(value);
    }

    function captureBaseline() {
        const snapshot = formSnapshotObject(form);
        baselineSettingsRef.current = snapshot;
        baselineSnapshot.current = JSON.stringify(snapshot);
        setDirtyItems([]);
        markUnsaved(false);
    }

    function syncDirtyState() {
        if (baselineSnapshot.current === null || baselineSettingsRef.current === null) return;
        const currentObj = formSnapshotObject(form);
        const changed = JSON.stringify(currentObj) !== baselineSnapshot.current;
        if (!changed) {
            setDirtyItems([]);
            markUnsaved(false);
            return;
        }
        const items = computeDirtyItems(currentObj, baselineSettingsRef.current, baselineFieldsRef.current, form, sectionTitlesRef.current);
        setDirtyItems(items);
        markUnsaved(true);
    }

    function locateSetting(item) {
        if (!item) return;
        pendingLocateCleanupRef.current?.();
        pendingLocateCleanupRef.current = null;

        if (item.kind === 'page') {
            if (item.sectionId) select(item.sectionId);
            return;
        }

        const escapeAttr = value => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(value)
            : String(value).replace(/["\\]/g, '\\$&'));

        const readRowLabel = rowEl => {
            if (!rowEl) return '';
            const labelEl = rowEl.classList.contains('oyiso-setting-has-config')
                ? rowEl.querySelector(':scope > .oyiso-setting-config-head > .oyiso-setting-title > .oyiso-setting-label')
                : rowEl.querySelector(':scope > .oyiso-setting-title > .oyiso-setting-label');
            return labelEl?.textContent?.trim() || '';
        };

        const highlight = () => {
            const controlKey = item.controlKey || (item.isField ? item.key : '');
            const host = controlKey
                ? form.querySelector(`[data-setting-control="${escapeAttr(controlKey)}"]`)
                : (item.names?.[0] ? form.querySelector(`[name="${escapeAttr(item.names[0])}"]`) : null);
            const row = (item.row && item.row.isConnected ? item.row : null)
                || host?.closest('.oyiso-setting')
                || host;
            if (!row) return;

            let expandedAny = false;
            let effectiveRow = row;
            let redirectNotice = '';

            // 1. Expand all ancestor collapsible config cards if collapsed.
            let cursor = effectiveRow;
            while (cursor) {
                const collapsibleBody = cursor.closest('[data-setting-collapsible-body]');
                if (!collapsibleBody) break;
                const key = collapsibleBody.dataset.settingCollapsibleBody;
                const trigger = form.querySelector(
                    `[data-setting-collapsible-trigger="${escapeAttr(key)}"] .oyiso-dependent-disclosure-trigger[aria-expanded="false"], [data-setting-collapsible="${escapeAttr(key)}"] .oyiso-dependent-disclosure-trigger[aria-expanded="false"]`
                );
                if (trigger) {
                    trigger.click();
                    expandedAny = true;
                }
                cursor = collapsibleBody.parentElement;
            }

            // 2. Expand AI Agent advanced options disclosure if collapsed.
            if (effectiveRow.closest('#oyiso-agent-advanced-fields')) {
                const advTrigger = form.querySelector('.oyiso-agent-advanced-trigger[aria-expanded="false"]');
                if (advTrigger) {
                    advTrigger.click();
                    expandedAny = true;
                }
            }

            // 3. Switch hidden anonymous tabs without mutating value-bound tabbed_select settings.
            const hiddenTabPanel = effectiveRow.closest('.oyiso-settings-tab-content[hidden]');
            if (hiddenTabPanel?.dataset?.settingsTab) {
                const tabKey = hiddenTabPanel.dataset.settingsTab;
                const tabBar = document.getElementById(tabKey);
                if (tabBar?.hasAttribute('data-setting-control')) {
                    const parentRow = tabBar.closest('.oyiso-setting');
                    if (parentRow) {
                        const parentTitle = readRowLabel(parentRow);
                        effectiveRow = parentRow;
                        if (parentTitle && item.title) {
                            redirectNotice = `「${item.title}」需先切换「${parentTitle}」选项`;
                        }
                    }
                } else {
                    const tabBtn = document.getElementById(`${tabKey}-tab-${hiddenTabPanel.dataset.tabIndex}`);
                    if (tabBtn) {
                        tabBtn.click();
                        expandedAny = true;
                    }
                }
            }

            // 4. If hidden by a conditional dependency, locate the visible controlling switch/radio instead.
            const hiddenDep = effectiveRow.closest('.oyiso-setting-dependent-hidden');
            if (hiddenDep) {
                let controllerRow = null;
                let needsEnable = false;
                try {
                    const rules = JSON.parse(hiddenDep.dataset.settingWhen || '[]');
                    const readDepVal = name => {
                        const checkedRadio = form.querySelector(`input[type="radio"][name="${escapeAttr(name)}"]:checked`);
                        if (checkedRadio) return checkedRadio.value ?? '';
                        return form.querySelector(`[name="${escapeAttr(name)}"]`)?.value ?? '';
                    };
                    const isRuleSatisfied = ([name, operator, expected]) => {
                        const value = readDepVal(name);
                        let equal = String(value) === String(expected);
                        if (expected === true || expected === 'true') equal = ['true', '1'].includes(String(value));
                        if (expected === false || expected === 'false') equal = ['', '0', 'false'].includes(String(value));
                        return operator === '!=' ? !equal : equal;
                    };
                    const orderedRules = Array.isArray(rules)
                        ? [...rules.filter(rule => !isRuleSatisfied(rule)), ...rules.filter(rule => isRuleSatisfied(rule))]
                        : [];
                    for (const rule of orderedRules) {
                        const depName = rule?.[0];
                        if (!depName) continue;
                        const depInput = form.querySelector(`[name="${escapeAttr(depName)}"]`);
                        const candidate = depInput?.closest('.oyiso-setting');
                        if (candidate && !candidate.closest('.oyiso-setting-dependent-hidden')) {
                            controllerRow = candidate;
                            needsEnable = rule[1] === '==' && ['true', '1', true, 1].includes(rule[2]);
                            break;
                        }
                    }
                } catch { /* ignore malformed condition */ }

                if (controllerRow) {
                    const controllerTitle = readRowLabel(controllerRow);
                    effectiveRow = controllerRow;
                    if (controllerTitle && item.title) {
                        redirectNotice = needsEnable
                            ? `需先开启「${controllerTitle}」后可配置「${item.title}」`
                            : `需先调整「${controllerTitle}」以显示「${item.title}」`;
                    }
                } else {
                    const visibleParent = hiddenDep.parentElement?.closest('.oyiso-setting:not(.oyiso-setting-dependent-hidden)');
                    if (visibleParent) effectiveRow = visibleParent;
                }
            }

            const target = effectiveRow.classList.contains('oyiso-setting-has-config')
                ? (effectiveRow.querySelector(':scope > .oyiso-setting-config-head') || effectiveRow)
                : (effectiveRow === row && host?.closest('.oyiso-setting-config-head')) || effectiveRow;

            const focusAndFlash = () => {
                target.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                    target.classList.remove('oyiso-setting-locate-target');
                    void target.offsetWidth;
                    target.classList.add('oyiso-setting-locate-target');
                    if (target._oyisoLocateTimer) clearTimeout(target._oyisoLocateTimer);
                    target._oyisoLocateTimer = window.setTimeout(() => {
                        target.classList.remove('oyiso-setting-locate-target');
                        target._oyisoLocateTimer = 0;
                    }, 1000);
                }
                if (redirectNotice) {
                    addToast({ title: redirectNotice, type: 'warning', priority: 'low', timeout: 3600 });
                }
            };

            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            if (expandedAny && !reducedMotion) {
                const timer = window.setTimeout(focusAndFlash, 220);
                pendingLocateCleanupRef.current = () => clearTimeout(timer);
            } else {
                const raf = requestAnimationFrame(focusAndFlash);
                pendingLocateCleanupRef.current = () => cancelAnimationFrame(raf);
            }
        };

        const targetSection = item.sectionId ? resolveSection(item.sectionId) : '';
        if (targetSection && targetSection !== active) {
            let done = false;
            const runOnce = () => {
                if (done) return;
                done = true;
                cleanup();
                highlight();
            };
            const onSectionReady = event => {
                if (event.detail === targetSection) runOnce();
            };
            const fallbackTimer = window.setTimeout(runOnce, 280);
            const cleanup = () => {
                document.removeEventListener('oyiso-settings-section', onSectionReady);
                clearTimeout(fallbackTimer);
                if (pendingLocateCleanupRef.current === cleanup) {
                    pendingLocateCleanupRef.current = null;
                }
            };
            pendingLocateCleanupRef.current = cleanup;
            document.addEventListener('oyiso-settings-section', onSectionReady);
            select(targetSection);
        } else {
            highlight();
        }
    }

    useEffect(() => () => {
        pendingLocateCleanupRef.current?.();
        pendingLocateCleanupRef.current = null;
    }, []);

    useLayoutEffect(() => {
        const rawHash = new URLSearchParams(location.hash.slice(1)).get('tab');
        if (rawHash && sectionAliases[rawHash]) {
            history.replaceState(null, '', '#tab=' + sectionAliases[rawHash]);
        }
        const state = pageAnimRef.current;
        const shownId = displayedPage.current;
        const shownPage = pages.get(shownId);
        const nextPage = pages.get(active);
        const content = form.querySelector('.oyiso-settings-content');
        const scrollViewport = form.querySelector('.oyiso-settings-scroll-viewport');
        const usesWorkspaceScroll = !!scrollViewport && !window.matchMedia?.('(max-width: 782px)')?.matches;
        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const canAnimate = !reducedMotion
            && shownId !== active
            && shownPage != null
            && nextPage != null
            && typeof nextPage.animate === 'function'
            && typeof shownPage.animate === 'function';

        const readOpacity = element => {
            if (!element) return 1;
            const value = Number.parseFloat(window.getComputedStyle?.(element)?.opacity ?? '1');
            return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
        };

        const clearExitingStyles = page => {
            if (!page) return;
            page.style.position = '';
            page.style.top = '';
            page.style.left = '';
            page.style.right = '';
            page.style.width = '';
            page.style.maxWidth = '';
            page.style.marginInline = '';
            page.style.pointerEvents = '';
            page.style.clipPath = '';
        };

        const clearContentStyles = () => {
            if (!state.contentEl) return;
            state.contentEl.style.overflow = '';
            state.contentEl.style.minHeight = '';
            state.contentEl = null;
        };

        // Read live opacities and scroll offset before cancelling in-flight transitions so rapid switches retarget smoothly.
        const startExitOpacity = canAnimate ? readOpacity(shownPage) : 1;
        const startEnterOpacity = canAnimate && state.exitingPage === nextPage && !state.exitingScrolled
            ? readOpacity(nextPage)
            : 0;
        const prevScrollTop = canAnimate
            ? (usesWorkspaceScroll
                ? (scrollViewport.scrollTop || 0)
                : (content?.getAttribute('data-fits-viewport') === 'true' ? 0 : (window.scrollY || 0)))
            : 0;

        if (state.exit) {
            const anim = state.exit;
            state.exit = null;
            anim.cancel();
        }
        if (state.enter) {
            const anim = state.enter;
            state.enter = null;
            anim.cancel();
        }
        if (state.exitingPage) {
            clearExitingStyles(state.exitingPage);
            state.exitingPage.hidden = true;
            state.exitingPage = null;
            state.exitingScrolled = false;
        }
        clearContentStyles();

        if (!canAnimate) {
            for (const [id, page] of pages) {
                clearExitingStyles(page);
                page.hidden = id !== active;
            }
            displayedPage.current = active;
            if (shownId !== active) resetScroll();
            document.dispatchEvent(new CustomEvent('oyiso-settings-section', { detail: active }));
            window.jQuery?.(document).trigger('wp-pin-menu');
            return undefined;
        }

        const dir = (pageOrder.get(active) ?? 0) >= (pageOrder.get(shownId) ?? 0) ? 1 : -1;
        const easing = 'cubic-bezier(0.32, 0.72, 0, 1)';
        const contentStyle = content ? window.getComputedStyle?.(content) : null;
        const padTop = Number.parseFloat(contentStyle?.paddingTop || '0') || 0;
        const padLeft = Number.parseFloat(contentStyle?.paddingLeft || '0') || 0;
        const padRight = Number.parseFloat(contentStyle?.paddingRight || '0') || 0;
        const contentRect = content?.getBoundingClientRect?.();
        const shownRect = shownPage.getBoundingClientRect?.();
        const hasMeasuredBox = contentRect != null && shownRect != null && shownRect.width > 0;
        const prevLeft = hasMeasuredBox ? (shownRect.left - contentRect.left) : padLeft;
        const prevWidth = hasMeasuredBox ? shownRect.width : 0;

        for (const [id, page] of pages) {
            clearExitingStyles(page);
            page.hidden = id !== active && id !== shownId;
        }

        // Pin outgoing page out of flow at its exact box and visual scroll position so full-width and constrained pages never jump width during crossfade.
        shownPage.style.position = 'absolute';
        shownPage.style.top = `${padTop - prevScrollTop}px`;
        if (prevWidth > 0) {
            shownPage.style.left = `${prevLeft}px`;
            shownPage.style.right = 'auto';
            shownPage.style.width = `${prevWidth}px`;
            shownPage.style.maxWidth = 'none';
            shownPage.style.marginInline = '0';
        } else {
            shownPage.style.left = `${padLeft}px`;
            shownPage.style.right = `${padRight}px`;
        }
        shownPage.style.pointerEvents = 'none';
        if (!usesWorkspaceScroll && prevScrollTop > padTop) {
            shownPage.style.clipPath = `inset(${prevScrollTop - padTop}px 0 0 0)`;
        }
        state.exitingPage = shownPage;
        state.exitingScrolled = prevScrollTop > 0;

        if (content && usesWorkspaceScroll) {
            const viewportHeight = scrollViewport.clientHeight || 0;
            if (viewportHeight > 0) {
                content.style.minHeight = `${viewportHeight}px`;
            }
            content.style.overflow = 'clip';
            state.contentEl = content;
        }

        displayedPage.current = active;
        resetScroll();
        document.dispatchEvent(new CustomEvent('oyiso-settings-section', { detail: active }));
        window.jQuery?.(document).trigger('wp-pin-menu');

        if (startExitOpacity <= 0.05) {
            clearExitingStyles(shownPage);
            shownPage.hidden = true;
            state.exitingPage = null;
            state.exitingScrolled = false;
            clearContentStyles();
        } else {
            const exitDuration = Math.max(80, Math.round(200 * startExitOpacity));
            const exitAnim = shownPage.animate(
                [
                    { opacity: startExitOpacity, transform: 'translate3d(0, 0, 0)' },
                    { opacity: 0, transform: `translate3d(0, ${-dir * 12}px, 0)` },
                ],
                { duration: exitDuration, easing, fill: 'forwards' }
            );
            state.exit = exitAnim;
            const finishExit = () => {
                if (state.exit === exitAnim) {
                    state.exit = null;
                    clearExitingStyles(shownPage);
                    shownPage.hidden = true;
                    if (state.exitingPage === shownPage) {
                        state.exitingPage = null;
                        state.exitingScrolled = false;
                    }
                    clearContentStyles();
                    exitAnim.cancel();
                }
            };
            exitAnim.addEventListener('finish', finishExit, { once: true });
        }

        const startY = Math.round(dir * 12 * (1 - startEnterOpacity));
        const enterAnim = nextPage.animate(
            [
                { opacity: startEnterOpacity, transform: `translate3d(0, ${startY}px, 0)` },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: 260, easing }
        );
        state.enter = enterAnim;
        const clearEnter = () => {
            if (state.enter === enterAnim) state.enter = null;
        };
        enterAnim.addEventListener('finish', clearEnter, { once: true });
        enterAnim.addEventListener('cancel', clearEnter, { once: true });

        return undefined;
    }, [active, form, pages, pageOrder, resetScroll, sectionAliases]);

    useEffect(() => () => {
        const state = pageAnimRef.current;
        if (state.exit) {
            state.exit.cancel();
            state.exit = null;
        }
        if (state.enter) {
            state.enter.cancel();
            state.enter = null;
        }
        if (state.exitingPage) {
            state.exitingPage.style.position = '';
            state.exitingPage.style.top = '';
            state.exitingPage.style.left = '';
            state.exitingPage.style.right = '';
            state.exitingPage.style.width = '';
            state.exitingPage.style.maxWidth = '';
            state.exitingPage.style.marginInline = '';
            state.exitingPage.style.pointerEvents = '';
            state.exitingPage.style.clipPath = '';
            state.exitingPage = null;
            state.exitingScrolled = false;
        }
        if (state.contentEl) {
            state.contentEl.style.overflow = '';
            state.contentEl.style.minHeight = '';
            state.contentEl = null;
        }
    }, []);

    useLayoutEffect(() => {
        const root = form.closest('.oyiso-settings');
        const content = form.querySelector('.oyiso-settings-content');
        const scrollViewport = form.querySelector('.oyiso-settings-scroll-viewport');
        const usesWorkspaceScroll = () => !!scrollViewport && !window.matchMedia?.('(max-width: 782px)')?.matches;
        const adminMenu = document.getElementById('adminmenuwrap');
        if (!root) return;

        let activeHeightTransitions = 0;
        let transitionGuardUntil = 0;
        let settleTimer = 0;
        let settleFrame = 0;
        let pinFrame = 0;

        const schedulePinMenu = () => {
            if (pinFrame || typeof window.jQuery !== 'function') return;
            if (typeof requestAnimationFrame !== 'function') {
                window.jQuery(document).trigger('wp-pin-menu');
                return;
            }
            pinFrame = requestAnimationFrame(() => {
                pinFrame = 0;
                window.jQuery?.(document).trigger('wp-pin-menu');
            });
        };

        const isHeightAnimating = () => {
            if (activeHeightTransitions > 0 || Date.now() < transitionGuardUntil) return true;
            if (!content) return false;
            return !!content.querySelector(
                '.oyiso-settings-collapsible:is([data-starting-style], [data-ending-style]), ' +
                '.oyiso-ui-accordion-panel:is([data-starting-style], [data-ending-style])'
            );
        };

        function syncAdminMenuHeight() {
            if (!adminMenu) return;
            const height = Math.ceil(adminMenu.offsetHeight);
            const value = height > 0 ? `${height}px` : '0px';
            if (root.style.getPropertyValue('--oyiso-admin-menu-height') !== value) {
                root.style.setProperty('--oyiso-admin-menu-height', value);
            }
        }

        function syncViewportFit({ pinMenu = true, force = false, allowScrolled = false } = {}) {
            if (content) {
                if (usesWorkspaceScroll()) {
                    content.removeAttribute('data-fits-viewport');
                    if (pinMenu) schedulePinMenu();
                    return;
                }
                if (!force && isHeightAnimating()) {
                    scheduleSettledSync();
                    return;
                }
                const adminBar = document.getElementById('wpadminbar')?.offsetHeight ?? 32;
                const available = window.innerHeight - adminBar - 60;
                const hadFits = content.getAttribute('data-fits-viewport') === 'true';
                const fits = content.offsetHeight > 0 && content.offsetHeight <= available;
                if (fits) {
                    if (hadFits || allowScrolled || window.scrollY <= 1) {
                        content.setAttribute('data-fits-viewport', 'true');
                    }
                } else if (hadFits) {
                    const wasScrolled = window.scrollY > 1;
                    content.removeAttribute('data-fits-viewport');
                    if (wasScrolled) {
                        window.scrollTo({ top: 0, behavior: 'instant' });
                    }
                }
            }
            if (pinMenu) schedulePinMenu();
        }

        function scheduleSettledSync(delay = 340) {
            if (settleTimer) clearTimeout(settleTimer);
            settleTimer = window.setTimeout(() => {
                settleTimer = 0;
                transitionGuardUntil = 0;
                activeHeightTransitions = 0;
                syncViewportFit({ pinMenu: true, force: true });
            }, delay);
        }

        function syncLayoutMetrics() {
            syncAdminMenuHeight();
            syncViewportFit({ pinMenu: true });
        }

        function onSectionChange() {
            activeHeightTransitions = 0;
            transitionGuardUntil = 0;
            if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = 0;
            }
            syncAdminMenuHeight();
            syncViewportFit({ pinMenu: true, force: true, allowScrolled: true });
        }

        function onLayoutTransition() {
            transitionGuardUntil = Date.now() + 340;
            scheduleSettledSync(360);
        }

        function isTrackedHeightTransition(event) {
            if (!(event.target instanceof Element)) return false;
            if (event.propertyName === 'height') {
                return event.target.matches('.oyiso-settings-collapsible, .oyiso-ui-accordion-panel');
            }
            if (event.propertyName === 'grid-template-rows') {
                return event.target.matches('.oyiso-setting-group-slot, .oyiso-accent-custom-drawer');
            }
            return false;
        }

        function onTransitionStart(event) {
            if (!isTrackedHeightTransition(event)) return;
            activeHeightTransitions++;
            scheduleSettledSync(420);
        }

        function onTransitionFinish(event) {
            if (!isTrackedHeightTransition(event)) return;
            activeHeightTransitions = Math.max(0, activeHeightTransitions - 1);
            if (activeHeightTransitions === 0) {
                transitionGuardUntil = 0;
                if (settleTimer) {
                    clearTimeout(settleTimer);
                    settleTimer = 0;
                }
                if (typeof requestAnimationFrame === 'function') {
                    if (settleFrame) cancelAnimationFrame(settleFrame);
                    settleFrame = requestAnimationFrame(() => {
                        settleFrame = 0;
                        syncViewportFit({ pinMenu: true, force: true });
                    });
                } else {
                    syncViewportFit({ pinMenu: true, force: true });
                }
            }
        }

        function onScroll() {
            if (!content || window.scrollY > 1 || isHeightAnimating()) return;
            if (content.getAttribute('data-fits-viewport') === 'true') return;
            syncViewportFit({ pinMenu: false });
        }

        function syncInitialMetrics() {
            syncAdminMenuHeight();
            syncViewportFit({ pinMenu: true, allowScrolled: true });
        }

        syncInitialMetrics();
        window.addEventListener('resize', syncLayoutMetrics);
        window.addEventListener('pageshow', syncInitialMetrics);
        window.addEventListener('scroll', onScroll, { passive: true });
        document.addEventListener('oyiso-settings-section', onSectionChange);
        form.addEventListener('oyiso-layout-transition', onLayoutTransition);
        content?.addEventListener('transitionstart', onTransitionStart);
        content?.addEventListener('transitionend', onTransitionFinish);
        content?.addEventListener('transitioncancel', onTransitionFinish);
        let observer;
        if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(entries => {
                let menuChanged = false;
                let contentChanged = false;
                for (const entry of entries) {
                    if (entry.target === adminMenu) menuChanged = true;
                    if (entry.target === content) contentChanged = true;
                }
                if (menuChanged) syncAdminMenuHeight();
                if (contentChanged) syncViewportFit({ pinMenu: true });
                else if (menuChanged) schedulePinMenu();
            });
            if (adminMenu) observer.observe(adminMenu);
            if (content) observer.observe(content);
        }
        return () => {
            if (settleTimer) clearTimeout(settleTimer);
            if (settleFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(settleFrame);
            if (pinFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pinFrame);
            window.removeEventListener('resize', syncLayoutMetrics);
            window.removeEventListener('pageshow', syncInitialMetrics);
            window.removeEventListener('scroll', onScroll);
            document.removeEventListener('oyiso-settings-section', onSectionChange);
            form.removeEventListener('oyiso-layout-transition', onLayoutTransition);
            content?.removeEventListener('transitionstart', onTransitionStart);
            content?.removeEventListener('transitionend', onTransitionFinish);
            content?.removeEventListener('transitioncancel', onTransitionFinish);
            observer?.disconnect();
            root.style.removeProperty('--oyiso-admin-menu-height');
            content?.removeAttribute('data-fits-viewport');
        };
    }, [form]);

    useLayoutEffect(() => {
        refreshDependencies(form);
        captureBaseline();
        const syncDirty = () => syncDirtyState();
        const change = event => {
            if (!event.target.name?.startsWith('oyiso[') &&
                !event.target.matches?.('[data-agent-plugin-toggle], [data-agent-write-toggle]')) return;
            revision.current++;
            syncDirty();
            queueMicrotask(syncDirty);
            refreshDependencies(form, true);
            requestAnimationFrame(() => window.jQuery?.(document).trigger('wp-pin-menu'));
        };
        const navigate = event => { if (select(event.detail)) event.preventDefault(); };
        const pop = () => setActive(sectionFromUrl());
        const leaving = event => {
            if (!dirty.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        const restored = () => {
            captureBaseline();
        };
        const boundEditors = new Map();
        const bindTinyMceEditor = editor => {
            if (!editor || boundEditors.has(editor)) return;
            const textarea = editor.getElement?.();
            if (!textarea?.name?.startsWith('oyiso[') || !form.contains(textarea)) return;
            const onEditorChange = () => {
                revision.current++;
                syncDirty();
            };
            const onEditorInit = () => {
                textarea.defaultValue = editor.getContent?.() ?? textarea.value ?? '';
                if (!dirty.current) {
                    captureBaseline();
                }
            };
            editor.on?.('change input keyup Undo Redo SetContent', onEditorChange);
            editor.on?.('init', onEditorInit);
            if (editor.initialized) onEditorInit();
            boundEditors.set(editor, { onEditorChange, onEditorInit });
        };
        const onAddEditor = event => bindTinyMceEditor(event?.editor);
        if (window.tinymce) {
            for (const editor of window.tinymce.editors || []) bindTinyMceEditor(editor);
            window.tinymce.on?.('AddEditor', onAddEditor);
        }
        const observer = new MutationObserver(mutations => {
            if (mutations.some(mutation => mutation.type === 'attributes' || mutation.addedNodes.length || mutation.removedNodes.length)) {
                refreshDependencies(form);
            }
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
            window.tinymce?.off?.('AddEditor', onAddEditor);
            for (const [editor, handlers] of boundEditors) {
                editor.off?.('change input keyup Undo Redo SetContent', handlers.onEditorChange);
                editor.off?.('init', handlers.onEditorInit);
            }
            form.removeEventListener('change', change);
            form.removeEventListener('input', change);
            document.removeEventListener('oyiso-settings-navigate', navigate);
            document.removeEventListener('oyiso-settings-restored', restored);
            window.removeEventListener('hashchange', pop);
            window.removeEventListener('beforeunload', leaving);
        };
    }, [form, pages, schema]);

    function showSaveResult(title, error = false) {
        addToast({
            id: 'settings-save',
            title,
            type: error ? 'error' : 'success',
            priority: error ? 'high' : 'low',
            timeout: error ? 6500 : 2800,
        });
    }

    const syncAdminAccent = useCallback((overrideHex = null) => {
        const colorEl = form.querySelector('[name="oyiso[oyiso_admin_accent_color]"]');
        if (!colorEl && typeof overrideHex !== 'string') return;
        const hex = typeof overrideHex === 'string' ? overrideHex : String(colorEl?.value || '');
        applyAdminAccentRoot(hex);
    }, [form]);

    useEffect(() => {
        const onAdminAccentPreview = event => syncAdminAccent(typeof event?.detail === 'string' ? event.detail : null);
        const onFormAccentChange = event => {
            if (event?.target?.name === 'oyiso[oyiso_admin_accent_color]') {
                syncAdminAccent();
            }
        };
        const onRestored = () => syncAdminAccent();
        syncAdminAccent();
        form.addEventListener('change', onFormAccentChange);
        document.addEventListener('oyiso-admin-accent-accent-preview', onAdminAccentPreview);
        document.addEventListener('oyiso-settings-restored', onRestored);
        return () => {
            form.removeEventListener('change', onFormAccentChange);
            document.removeEventListener('oyiso-admin-accent-accent-preview', onAdminAccentPreview);
            document.removeEventListener('oyiso-settings-restored', onRestored);
        };
    }, [form, syncAdminAccent]);

    useEffect(() => {
        syncAdminAccent();
    }, [syncAdminAccent, revertEpoch, singleRevertTick]);

    useEffect(() => {
        const notice = event => addToast({ id: 'settings-action', title: event.detail, type: 'success', timeout: 2800 });
        document.addEventListener('oyiso-settings-notice', notice);
        return () => document.removeEventListener('oyiso-settings-notice', notice);
    }, [addToast]);

    async function save(operation, extra = null) {
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
        setErrors({});
        window.tinymce?.triggerSave?.();
        const submittedRevision = revision.current;
        const snapshot = operation === 'save' ? formSnapshotObject(form) : null;
        const delta = operation === 'save' && snapshot
            ? diffSubmittedSettings(snapshot, baselineSettingsRef.current, baselineFieldsRef.current)
            : null;
        if (operation === 'save' && delta && Object.keys(delta).length === 0) {
            pending.current = false;
            setSaving(false);
            return;
        }
        const resetIds = operation === 'reset_fields' && Array.isArray(extra?.ids) ? extra.ids : [];
        const values = new URLSearchParams();
        if (operation === 'save') values.set('settings', JSON.stringify(delta));
        if (operation === 'reset_fields') values.set('settings', JSON.stringify(resetIds));
        values.set('action', config.action);
        values.set('nonce', config.nonce);
        values.set('operation', operation);
        values.set('section', active);
        try {
            const response = await fetch(config.endpoint, { method: 'POST', credentials: 'same-origin', body: values });
            let result = null;
            try { result = await response.json(); } catch { /* Non-JSON response */ }
            if (!response.ok || !result?.success) {
                throw new Error(saveErrorMessage(response, result));
            }
            const invalid = result.data.errors || {};
            const rejected = Object.keys(invalid);
            const accentDefaults = result.data.storefront_accent_defaults && typeof result.data.storefront_accent_defaults === 'object'
                ? result.data.storefront_accent_defaults
                : null;
            const brandAccent = typeof result.data.storefront_brand_accent === 'string'
                ? result.data.storefront_brand_accent
                : null;
            const secretMeta = result.data.secret_meta && typeof result.data.secret_meta === 'object'
                ? result.data.secret_meta
                : null;
            const secretGroups = result.data.secret_groups && typeof result.data.secret_groups === 'object'
                ? result.data.secret_groups
                : null;
            if (operation === 'save' && rejected.length === 0 && snapshot) {
                const syncedOptions = result.data.synced_options && typeof result.data.synced_options === 'object'
                    ? result.data.synced_options
                    : null;
                let effectiveSnapshot = syncedOptions ? { ...snapshot } : snapshot;
                if (syncedOptions) {
                    for (const [optKey, optValue] of Object.entries(syncedOptions)) {
                        if (optValue && typeof optValue === 'object' && !Array.isArray(optValue)
                            && effectiveSnapshot[optKey] && typeof effectiveSnapshot[optKey] === 'object' && !Array.isArray(effectiveSnapshot[optKey])) {
                            effectiveSnapshot[optKey] = { ...effectiveSnapshot[optKey], ...optValue };
                        } else {
                            effectiveSnapshot[optKey] = optValue;
                        }
                    }
                }
                effectiveSnapshot = normalizeSavedSecretSnapshot(effectiveSnapshot, secretMeta, secretGroups);
                baselineSettingsRef.current = effectiveSnapshot;
                baselineSnapshot.current = JSON.stringify(effectiveSnapshot);
                if (window.tinymce?.editors?.length) {
                    for (const editor of window.tinymce.editors) {
                        const textarea = editor.getElement?.();
                        if (textarea?.name?.startsWith('oyiso[') && form.contains(textarea)) {
                            textarea.defaultValue = editor.getContent?.() ?? textarea.value ?? '';
                        }
                    }
                }
                const prevFields = baselineFieldsRef.current;
                const nextFields = applyOptionsToFields(prevFields, effectiveSnapshot, accentDefaults, brandAccent, secretMeta, secretGroups);
                const remountSecretKeys = collectTouchedSecretKeys(prevFields, nextFields, snapshot, secretMeta, secretGroups);
                baselineFieldsRef.current = nextFields;
                setBaselineFields(nextFields);
                setUndoOverrides({});
                if (remountSecretKeys.length > 0) {
                    setFieldRevertEpochs(prev => {
                        const next = { ...prev };
                        for (const key of remountSecretKeys) {
                            next[key] = (next[key] || 0) + 1;
                        }
                        return next;
                    });
                }
            } else if (operation === 'reset_fields' && resetIds.length > 0) {
                const syncedOptionKeys = result.data.synced_options && typeof result.data.synced_options === 'object'
                    ? Object.keys(result.data.synced_options)
                    : [];
                const idSet = new Set([...resetIds, ...syncedOptionKeys]);
                const matchesReset = field => {
                    if (typeof field.name !== 'string') return false;
                    if (accentDefaults && typeof accentDefaults[field.name] === 'string') return true;
                    const parts = [...field.name.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]);
                    if (parts.length === 0) return false;
                    return idSet.has(parts[0]) || idSet.has(parts.join('.'));
                };
                const serverOptions = result.data.options && typeof result.data.options === 'object' ? result.data.options : null;
                if (serverOptions) {
                    const currentFields = baselineFieldsRef.current;
                    const updatedAll = applyOptionsToFields(currentFields, serverOptions, accentDefaults, brandAccent, secretMeta, secretGroups);
                    const nextFields = currentFields.map((field, index) => (matchesReset(field) ? updatedAll[index] : field));
                    baselineFieldsRef.current = nextFields;
                    setBaselineFields(nextFields);

                    pendingBaselineResetIdsRef.current = idSet;

                    const bumpedKeys = [];
                    for (const field of nextFields) {
                        if (!matchesReset(field)) continue;
                        bumpedKeys.push(field.key);
                        const host = form.querySelector('[data-setting-control="' + field.key + '"]');
                        if (host && window.tinymce?.editors?.length) {
                            const nextVal = typeof field.value === 'string' ? field.value : '';
                            for (const editor of window.tinymce.editors) {
                                const textarea = editor.getElement?.();
                                if (textarea && host.contains(textarea)) {
                                    textarea.defaultValue = nextVal;
                                    editor.setContent(nextVal);
                                }
                            }
                        }
                    }
                    if (bumpedKeys.length > 0) {
                        setUndoOverrides(prev => {
                            let changed = false;
                            const next = { ...prev };
                            for (const key of bumpedKeys) {
                                if (Object.hasOwn(next, key)) {
                                    delete next[key];
                                    changed = true;
                                }
                            }
                            return changed ? next : prev;
                        });
                        setFieldRevertEpochs(prev => {
                            const next = { ...prev };
                            for (const key of bumpedKeys) {
                                next[key] = (next[key] || 0) + 1;
                            }
                            return next;
                        });
                    }
                    setSingleRevertTick(tick => tick + 1);
                }
            } else if (operation !== 'save') {
                if (result.data.options && typeof result.data.options === 'object') {
                    const nextFields = applyOptionsToFields(baselineFieldsRef.current, result.data.options, accentDefaults, brandAccent, secretMeta, secretGroups);
                    baselineFieldsRef.current = nextFields;
                    setBaselineFields(nextFields);
                }
                setUndoOverrides({});
                setFieldRevertEpochs({});
                setRevertEpoch(epoch => epoch + 1);
            }
            const stillDirty = operation === 'save' && (
                rejected.length > 0
                || (submittedRevision !== revision.current && formSnapshot(form) !== baselineSnapshot.current)
            );
            if (operation === 'reset_fields') {
                // Selective module reset preserves other modules' unsaved edits; singleRevertTick re-syncs dirty state after commit.
            } else if (stillDirty) {
                syncDirtyState();
            } else {
                setDirtyItems([]);
                markUnsaved(false);
            }
            if (result.data.overview) {
                setOverview(result.data.overview);
                syncAdminBarMenu(result.data.overview.adminBar);
            }
            if (result.data.onboarding) {
                setOnboarding(result.data.onboarding);
            }
            setErrors(invalid);
            if (rejected.length) {
                const first = form.querySelector('[data-setting-id="' + CSS.escape(rejected[0]) + '"]');
                const section = first?.closest('[data-section-id]');
                if (section) select(section.dataset.sectionId);
            }
            const successNotice = operation === 'reset_fields' && extra?.title
                ? `已恢复「${extra.title}」默认配置`
                : result.data.notice;
            showSaveResult(rejected.length ? '请检查标记的设置。' : successNotice, !!rejected.length);
            if (rejected.length === 0) {
                document.dispatchEvent(new CustomEvent('oyiso-settings-saved', { detail: { ...result.data, operation, resetIds } }));
            }
            if (operation !== 'save' && operation !== 'reset_fields') {
                document.dispatchEvent(new CustomEvent('oyiso-settings-restored'));
            }
        } catch (error) {
            showSaveResult(error.message, true);
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    const dismissWelcome = useCallback(() => {
        setWelcomeOpen(false);
        if (typeof window !== 'undefined') {
            try {
                const url = new URL(window.location.href);
                let changed = false;
                if (url.searchParams.get('welcome') === '1') {
                    url.searchParams.delete('welcome');
                    changed = true;
                }
                if (url.hash === '#welcome') {
                    url.hash = '#tab=' + (activeRef.current || 'overview');
                    changed = true;
                }
                if (changed) {
                    history.replaceState(null, '', url.pathname + url.search + url.hash);
                }
            } catch { /* ignore malformed URL */ }
        }
    }, []);

    const openWelcome = useCallback(() => {
        setSearchOpen(false);
        setWelcomeOpen(true);
    }, []);

    const loadMoreOverviewRanking = useCallback(async ({ postType, range, offset = 0, limit = 10 } = {}) => {
        if (!config?.endpoint || !postType) return null;
        const values = new URLSearchParams();
        values.set('action', config.action);
        values.set('nonce', config.nonce);
        values.set('operation', 'overview_view_ranking');
        values.set('post_type', String(postType));
        values.set('range', String(range || 'days7'));
        values.set('offset', String(Math.max(0, Number(offset) || 0)));
        values.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 10))));
        const response = await fetch(config.endpoint, { method: 'POST', credentials: 'same-origin', body: values });
        let result = null;
        try { result = await response.json(); } catch { /* ignore */ }
        if (!response.ok || !result?.success) {
            throw new Error(result?.data?.error || '加载更多浏览排名失败，请重试。');
        }
        return result.data || null;
    }, [config]);

    const handleAutoRefreshChange = useCallback(nextSeconds => {
        const parsed = Number(nextSeconds);
        const value = Number.isInteger(parsed) && OVERVIEW_AUTO_REFRESH_ALLOWED.has(parsed) ? parsed : 5;
        setAutoRefreshSeconds(value);
        try {
            window.localStorage?.setItem(OVERVIEW_AUTO_REFRESH_KEY, String(value));
        } catch { /* ignore storage errors */ }
    }, []);

    const refreshOverview = useCallback(async ({ silent = false } = {}) => {
        if (!config?.endpoint) return;
        if (refreshingOverviewRef.current) {
            if (silent || !overviewInFlightSilentRef.current) return;
            overviewAbortRef.current?.abort();
            overviewAbortRef.current = null;
        }
        const seq = ++overviewSeqRef.current;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        overviewAbortRef.current = controller;
        refreshingOverviewRef.current = true;
        overviewInFlightSilentRef.current = Boolean(silent);
        if (!silent) setRefreshingOverview(true);
        try {
            const values = new URLSearchParams();
            values.set('action', config.action);
            values.set('nonce', config.nonce);
            values.set('operation', 'refresh_overview');
            values.set('force', silent ? '0' : '1');
            const fetchInit = { method: 'POST', credentials: 'same-origin', body: values };
            if (controller) fetchInit.signal = controller.signal;
            const response = await fetch(config.endpoint, fetchInit);
            let result = null;
            try { result = await response.json(); } catch { /* ignore */ }
            if (!mountedRef.current || seq !== overviewSeqRef.current) return;
            if (!response.ok || !result?.success) {
                throw new Error(result?.data?.error || '刷新概览数据失败，请重试。');
            }
            lastOverviewRefreshAtRef.current = Date.now();
            if (result.data.overview) {
                setOverview(result.data.overview);
                syncAdminBarMenu(result.data.overview.adminBar);
            }
            if (result.data.onboarding) {
                setOnboarding(result.data.onboarding);
            }
            if (!silent) {
                showSaveResult('已刷新商店与模块数据', false);
            }
        } catch (error) {
            if (error?.name === 'AbortError' || seq !== overviewSeqRef.current) return;
            if (mountedRef.current && !silent) {
                showSaveResult(error.message || '刷新失败，请重试。', true);
            }
        } finally {
            if (seq === overviewSeqRef.current) {
                refreshingOverviewRef.current = false;
                overviewInFlightSilentRef.current = false;
                overviewAbortRef.current = null;
                if (mountedRef.current && !silent) {
                    setRefreshingOverview(false);
                }
            }
        }
    }, [config]);

    useEffect(() => {
        if (!overviewHost || active !== 'overview' || welcomeOpen || autoRefreshSeconds <= 0 || !config?.endpoint) {
            return undefined;
        }
        let cancelled = false;
        let timerId = 0;

        const schedule = (delayMs = autoRefreshSeconds * 1000) => {
            if (cancelled) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            timerId = window.setTimeout(async () => {
                timerId = 0;
                if (cancelled) return;
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                const intervalMs = autoRefreshSeconds * 1000;
                const sinceLast = Date.now() - lastOverviewRefreshAtRef.current;
                if (lastOverviewRefreshAtRef.current > 0 && sinceLast < intervalMs - 250) {
                    schedule(Math.max(250, intervalMs - sinceLast));
                    return;
                }
                if (!pending.current && !refreshingOverviewRef.current) {
                    await refreshOverview({ silent: true });
                }
                schedule();
            }, delayMs);
        };

        const onVisibilityChange = () => {
            if (cancelled) return;
            if (document.visibilityState === 'hidden') {
                if (timerId) {
                    window.clearTimeout(timerId);
                    timerId = 0;
                }
            } else if (!timerId) {
                schedule();
            }
        };

        schedule();
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            cancelled = true;
            if (timerId) window.clearTimeout(timerId);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [overviewHost, active, welcomeOpen, autoRefreshSeconds, config?.endpoint, refreshOverview]);

    async function completeOnboarding({ settings = {}, skipped = false, newlyEnabledAgent = false } = {}) {
        if (pending.current) return false;
        pending.current = true;
        setSaving(true);
        const appliedKeys = Object.keys(settings || {});
        const values = new URLSearchParams();
        values.set('action', config.action);
        values.set('nonce', config.nonce);
        values.set('operation', 'complete_onboarding');
        values.set('section', activeRef.current || 'overview');
        values.set('settings', JSON.stringify(settings || {}));
        try {
            const response = await fetch(config.endpoint, { method: 'POST', credentials: 'same-origin', body: values });
            let result = null;
            try { result = await response.json(); } catch { /* Non-JSON response */ }
            if (!response.ok || !result?.success) {
                throw new Error(saveErrorMessage(response, result));
            }
            const serverOptions = result.data.options && typeof result.data.options === 'object' ? result.data.options : null;
            const secretMeta = result.data.secret_meta && typeof result.data.secret_meta === 'object' ? result.data.secret_meta : null;
            const secretGroups = result.data.secret_groups && typeof result.data.secret_groups === 'object' ? result.data.secret_groups : null;
            if (serverOptions && appliedKeys.length > 0) {
                if (!dirty.current) {
                    const nextFields = applyOptionsToFields(baselineFieldsRef.current, serverOptions, null, null, secretMeta, secretGroups);
                    baselineFieldsRef.current = nextFields;
                    setBaselineFields(nextFields);
                    setUndoOverrides({});
                    setFieldRevertEpochs({});
                    setRevertEpoch(epoch => epoch + 1);
                } else {
                    const idSet = new Set(appliedKeys);
                    const matchesApplied = field => {
                        if (typeof field.name !== 'string') return false;
                        const match = field.name.match(/^oyiso\[([^\]]+)\]/);
                        return Boolean(match && idSet.has(match[1]));
                    };
                    const currentFields = baselineFieldsRef.current;
                    const updatedAll = applyOptionsToFields(currentFields, serverOptions, null, null, secretMeta, secretGroups);
                    const nextFields = currentFields.map((field, index) => (matchesApplied(field) ? updatedAll[index] : field));
                    baselineFieldsRef.current = nextFields;
                    setBaselineFields(nextFields);
                    pendingBaselineResetIdsRef.current = idSet;
                    const bumpedKeys = nextFields.filter(matchesApplied).map(field => field.key);
                    if (bumpedKeys.length > 0) {
                        setUndoOverrides(prev => {
                            let changed = false;
                            const next = { ...prev };
                            for (const key of bumpedKeys) {
                                if (Object.hasOwn(next, key)) {
                                    delete next[key];
                                    changed = true;
                                }
                            }
                            return changed ? next : prev;
                        });
                        setFieldRevertEpochs(prev => {
                            const next = { ...prev };
                            for (const key of bumpedKeys) {
                                next[key] = (next[key] || 0) + 1;
                            }
                            return next;
                        });
                    }
                    setSingleRevertTick(tick => tick + 1);
                }
            }
            if (result.data.overview) {
                setOverview(result.data.overview);
                syncAdminBarMenu(result.data.overview.adminBar);
            }
            if (result.data.onboarding) {
                setOnboarding(result.data.onboarding);
            } else {
                setOnboarding(prev => ({ ...(prev || {}), completed: true, shouldShow: false }));
            }
            dismissWelcome();
            if (newlyEnabledAgent && pages.has('ai-agent/agent-model')) {
                addToast({
                    title: result.data.notice || '初始配置已保存',
                    type: 'success',
                    timeout: 6000,
                    data: {
                        action: {
                            label: '配置 AI 模型',
                            onClick: () => select('ai-agent/agent-model'),
                        },
                    },
                });
            } else if (!skipped && appliedKeys.length > 0) {
                showSaveResult(result.data.notice || '初始配置已保存', false);
            }
            document.dispatchEvent(new CustomEvent('oyiso-settings-saved', { detail: { ...result.data, operation: 'complete_onboarding' } }));
            return true;
        } catch {
            return false;
        } finally {
            pending.current = false;
            setSaving(false);
        }
    }

    function captureRawInputs(names) {
        const saved = [];
        for (const name of names) {
            const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                ? CSS.escape(name)
                : name.replace(/["\\]/g, '\\$&');
            for (const el of form.querySelectorAll(`[name="${escaped}"], [name^="${escaped}["]`)) {
                if (el.tagName === 'SELECT') {
                    saved.push({ el, type: 'select', selected: [...el.options].map(o => o.selected) });
                } else if (el.type === 'checkbox' || el.type === 'radio') {
                    saved.push({ el, type: 'checked', checked: el.checked });
                } else if ('value' in el) {
                    saved.push({ el, type: 'value', value: el.value });
                }
            }
        }
        return saved;
    }

    function restoreRawInputs(saved) {
        for (const entry of saved) {
            const { el } = entry;
            if (!el || !form.contains(el)) continue;
            if (entry.type === 'select') {
                [...el.options].forEach((opt, i) => { opt.selected = !!entry.selected[i]; });
                el.dispatchEvent(new Event('oyiso-select-sync'));
            } else if (entry.type === 'checked') {
                el.checked = entry.checked;
                el.dispatchEvent(new Event('oyiso-checkbox-sync'));
            } else if (entry.type === 'value') {
                el.value = entry.value;
            }
        }
    }

    function applyUndoSnapshot({ snapshot, targetKeys, rawInputs = [], tinymceValues = [], notice }) {
        if (pending.current) return;
        const currentFields = baselineFieldsRef.current;
        const resolved = applyOptionsToFields(currentFields, snapshot);
        const keySet = targetKeys ? new Set(targetKeys) : null;
        const nextOverrides = {};
        const bumpedKeys = [];
        currentFields.forEach((field, index) => {
            if (keySet && !keySet.has(field.key)) return;
            const nextField = resolved[index];
            if (!nextField) return;
            const value = field.type === 'checkbox' && readByName(snapshot, field.name) === undefined
                ? []
                : nextField.value;
            nextOverrides[field.key] = {
                value,
                __isUndoOverride: true,
                ...(nextField.widget_data ? { widget_data: nextField.widget_data } : {}),
                ...(Object.prototype.hasOwnProperty.call(nextField, 'files_value') ? { files_value: nextField.files_value } : {}),
            };
            bumpedKeys.push(field.key);
        });

        for (const { editor, content } of tinymceValues) {
            try { editor?.setContent?.(content); } catch { /* ignore */ }
        }
        restoreRawInputs(rawInputs);

        if (bumpedKeys.length > 0) {
            setUndoOverrides(prev => ({ ...prev, ...nextOverrides }));
            setFieldRevertEpochs(prev => {
                const next = { ...prev };
                for (const key of bumpedKeys) {
                    next[key] = (next[key] || 0) + 1;
                }
                return next;
            });
        }
        revision.current++;
        setSingleRevertTick(tick => tick + 1);
        showSaveResult(notice);
    }

    function handleRevert() {
        window.tinymce?.triggerSave?.();
        const preRevertSnapshot = submittedSettings(form);
        const preRevertKeys = dirtyItems.filter(item => item.isField).map(item => item.key);
        const preRevertRawNames = dirtyItems.filter(item => !item.isField && item.names?.length).flatMap(item => item.names);
        const preRevertRaw = preRevertRawNames.length ? captureRawInputs(preRevertRawNames) : [];
        const preRevertEditors = [];
        if (window.tinymce?.editors?.length) {
            for (const editor of window.tinymce.editors) {
                const textarea = editor.getElement?.();
                if (textarea && form.contains(textarea)) {
                    preRevertEditors.push({ editor, content: editor.getContent?.() ?? textarea.value ?? '' });
                    editor.setContent(textarea.defaultValue || '');
                }
            }
        }
        form.reset();
        setUndoOverrides({});
        setFieldRevertEpochs({});
        setRevertEpoch(epoch => epoch + 1);
        setErrors({});
        setDirtyItems([]);
        markUnsaved(false);
        document.dispatchEvent(new CustomEvent('oyiso-settings-restored'));
        addToast({
            title: '已撤回更改',
            type: 'success',
            priority: 'low',
            timeout: 5500,
            data: {
                action: {
                    label: '撤销',
                    onClick: () => applyUndoSnapshot({
                        snapshot: preRevertSnapshot,
                        targetKeys: preRevertKeys.length ? preRevertKeys : null,
                        rawInputs: preRevertRaw,
                        tinymceValues: preRevertEditors,
                        notice: '已恢复撤回的更改',
                    }),
                },
            },
        });
    }

    function handleRevertItem(item) {
        if (saving || pending.current) return;
        window.tinymce?.triggerSave?.();
        const preRevertSnapshot = submittedSettings(form);
        const preRevertEditors = [];
        let preRevertRaw = [];
        if (item.isField) {
            const host = form.querySelector('[data-setting-control="' + item.key + '"]');
            if (host && window.tinymce?.editors?.length) {
                for (const editor of window.tinymce.editors) {
                    const textarea = editor.getElement?.();
                    if (textarea && host.contains(textarea)) {
                        preRevertEditors.push({ editor, content: editor.getContent?.() ?? textarea.value ?? '' });
                        editor.setContent(textarea.defaultValue || '');
                    }
                }
            }
            setUndoOverrides(prev => {
                if (!Object.hasOwn(prev, item.key)) return prev;
                const next = { ...prev };
                delete next[item.key];
                return next;
            });
            setFieldRevertEpochs(prev => ({ ...prev, [item.key]: (prev[item.key] || 0) + 1 }));
        } else if (item.names?.length) {
            preRevertRaw = captureRawInputs(item.names);
            for (const name of item.names) {
                const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                    ? CSS.escape(name)
                    : name.replace(/["\\]/g, '\\$&');
                for (const el of form.querySelectorAll(`[name="${escaped}"], [name^="${escaped}["]`)) {
                    if (el.tagName === 'SELECT') {
                        for (const option of el.options) option.selected = option.defaultSelected;
                        el.dispatchEvent(new Event('oyiso-select-sync'));
                    } else if (el.type === 'checkbox' || el.type === 'radio') {
                        el.checked = el.defaultChecked;
                        el.dispatchEvent(new Event('oyiso-checkbox-sync'));
                    } else if ('defaultValue' in el) {
                        el.value = el.defaultValue;
                    }
                }
            }
        }
        if (item.id) {
            setErrors(prev => {
                if (!Object.hasOwn(prev, item.id)) return prev;
                const next = { ...prev };
                delete next[item.id];
                return next;
            });
        }
        setSingleRevertTick(tick => tick + 1);
        addToast({
            title: `已撤回「${item.title}」`,
            type: 'success',
            priority: 'low',
            timeout: 5500,
            data: {
                action: {
                    label: '撤销',
                    onClick: () => applyUndoSnapshot({
                        snapshot: preRevertSnapshot,
                        targetKeys: item.isField ? [item.key] : [],
                        rawInputs: preRevertRaw,
                        tinymceValues: preRevertEditors,
                        notice: `已恢复「${item.title}」`,
                    }),
                },
            },
        });
    }

    useLayoutEffect(() => {
        if (revertEpoch === 0) return;
        refreshDependencies(form);
        for (const element of form.querySelectorAll('select[data-oyiso-select]')) {
            element.dispatchEvent(new Event('oyiso-select-sync'));
        }
        for (const element of form.querySelectorAll('input[type="checkbox"][data-oyiso-checkbox]')) {
            element.dispatchEvent(new Event('oyiso-checkbox-sync'));
        }
        captureBaseline();
    }, [form, revertEpoch]);

    useLayoutEffect(() => {
        if (singleRevertTick === 0) return;
        refreshDependencies(form);
        const resetIdSet = pendingBaselineResetIdsRef.current;
        if (resetIdSet) {
            pendingBaselineResetIdsRef.current = null;
            const fresh = submittedSettings(form);
            const nextBaseline = { ...(baselineSettingsRef.current || {}) };
            for (const id of resetIdSet) {
                if (id.includes('.')) {
                    const [parentKey, childKey] = id.split('.', 2);
                    const freshParent = fresh[parentKey];
                    const nextParent = nextBaseline[parentKey] && typeof nextBaseline[parentKey] === 'object' && !Array.isArray(nextBaseline[parentKey])
                        ? { ...nextBaseline[parentKey] }
                        : {};
                    if (freshParent && typeof freshParent === 'object' && Object.hasOwn(freshParent, childKey)) {
                        nextParent[childKey] = freshParent[childKey];
                    } else {
                        delete nextParent[childKey];
                    }
                    nextBaseline[parentKey] = nextParent;
                } else if (Object.hasOwn(fresh, id)) {
                    nextBaseline[id] = fresh[id];
                } else {
                    delete nextBaseline[id];
                }
            }
            baselineSettingsRef.current = nextBaseline;
            baselineSnapshot.current = JSON.stringify(nextBaseline);
        }
        syncDirtyState();
        requestAnimationFrame(() => window.jQuery?.(document).trigger('wp-pin-menu'));
    }, [form, singleRevertTick]);

    useEffect(() => {
        const submit = event => {
            event.preventDefault();
            save('save');
        };
        const onKeyDown = event => {
            if (welcomeOpenRef.current) return;
            if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
                if (document.querySelector('.oyiso-code-editor-portal')) return;
                event.preventDefault();
                setSearchOpen(prev => !prev);
            }
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                if (dirty.current && !pending.current) save('save');
            }
        };
        form.addEventListener('submit', submit);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            form.removeEventListener('submit', submit);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [form, active]);

    const [updateBadge, setUpdateBadge] = useState(() => window.oyisoPluginUpdate?.headerBadge || null);
    const backupUrl = useMemo(() => {
        const backupData = baselineFields.find(field => field.widget === 'plugin-backup')?.widget_data;
        return backupData?.exportWithSecretsUrl
            || backupData?.exportUrl
            || form.querySelector('#oyiso-plugin-backup-export')?.getAttribute('href')
            || '';
    }, [baselineFields, form]);

    useEffect(() => {
        const onBadge = event => setUpdateBadge(event.detail || null);
        document.addEventListener('oyiso-plugin-update-badge', onBadge);
        return () => document.removeEventListener('oyiso-plugin-update-badge', onBadge);
    }, []);

    const navHost = useMemo(() => document.getElementById('oyiso-settings-nav'), []);

    const handleControlNotify = useCallback((title, type = 'success') => {
        if (!title) return;
        addToast({
            title,
            type: type === 'error' ? 'error' : type === 'warning' ? 'warning' : 'success',
            timeout: type === 'error' ? 4800 : 3200,
        });
    }, [addToast]);

    const overviewPortal = useMemo(() => (overviewHost ? createPortal(
        <SettingsOverview
            menu={schema.menu}
            data={overview}
            version={schema.version}
            select={select}
            backupUrl={backupUrl}
            onOpenWelcome={openWelcome}
            onRefreshOverview={refreshOverview}
            refreshingOverview={refreshingOverview}
            autoRefreshSeconds={autoRefreshSeconds}
            onAutoRefreshChange={handleAutoRefreshChange}
            onLoadMoreRanking={loadMoreOverviewRanking}
            onNotify={handleControlNotify}
        />,
        overviewHost
    ) : null), [overviewHost, schema.menu, overview, schema.version, select, backupUrl, openWelcome, refreshOverview, refreshingOverview, autoRefreshSeconds, handleAutoRefreshChange, loadMoreOverviewRanking, handleControlNotify]);

    const handleOptionsRefreshed = useCallback((fieldKey, nextOptions) => {
        if (!fieldKey || !nextOptions || typeof nextOptions !== 'object') return;
        setBaselineFields(prev => prev.map(item => (
            item.key === fieldKey ? { ...item, options: nextOptions } : item
        )));
    }, []);

    const handleWidgetDataRefreshed = useCallback((fieldKey, nextWidgetData) => {
        if (!fieldKey || !nextWidgetData || typeof nextWidgetData !== 'object') return;
        setBaselineFields(prev => prev.map(item => (
            item.key === fieldKey ? { ...item, widget_data: nextWidgetData } : item
        )));
    }, []);

    const fieldPortals = useMemo(() => baselineFields.map(baseField => {
        const override = undoOverrides[baseField.key];
        const field = override ? { ...baseField, ...override } : baseField;
        const host = fieldHosts.get(field.key) || form.querySelector('[data-setting-control="' + field.key + '"]');
        if (!host) return null;
        const resettable = typeof field.name === 'string' && field.name.startsWith('oyiso[');
        const inPlaceRevert = resettable && (
            field.type === 'switcher'
            || field.type === 'button_set'
            || field.type === 'tabbed_select'
            || field.type === 'checkbox'
            || field.type === 'radio'
            || field.type === 'wp_editor'
            || field.type === 'rich_editor'
            || field.type === 'code_editor'
            || field.type === 'select'
            || field.type === 'cascader'
            || field.widget === 'checkout-maintenance-template'
            || field.widget === 'checkout-maintenance-accent'
            || field.widget === 'compliance-popup-template'
            || field.widget === 'compliance-popup-accent'
            || field.widget === 'post-product-cards-template'
            || field.widget === 'post-product-cards-accent'
            || field.widget === 'registration-captcha-accent'
            || field.widget === 'admin-accent'
            || field.widget === 'color-picker'
            || field.widget === 'product-table-routes'
            || field.widget === 'product-table-access-key'
            || field.widget === 'notify-channel-picker'
            || field.widget === 'checkout-form-core-fields'
            || field.widget === 'checkout-form-custom-fields'
        );
        const fieldEpoch = revertEpoch + (fieldRevertEpochs[field.key] || 0);
        if (field.type === 'tabbed_select') {
            const tabItems = (field.tab_titles || []).map((title, index) => ({
                title,
                value: field.tab_values?.[index] ?? '',
                icon: renderSettingsTabIcon(field.tab_icons?.[index]),
            }));
            return createPortal(
                <SettingsSegmentedTabs
                    key={field.key}
                    keyId={field.key}
                    tabs={tabItems}
                    name={field.name}
                    value={field.value}
                    revertEpoch={fieldEpoch}
                />,
                host,
                field.key
            );
        }
        return createPortal(
            <SettingControl
                key={resettable && !inPlaceRevert ? field.key + '-' + fieldEpoch : field.key}
                field={field}
                config={config}
                revertEpoch={inPlaceRevert ? fieldEpoch : ((
                    field.widget === 'checkout-maintenance-preview'
                    || field.widget === 'compliance-popup-preview'
                    || field.widget === 'post-product-cards-preview'
                    || field.widget === 'registration-captcha-preview'
                ) ? revertEpoch + singleRevertTick : 0)}
                onOptionsRefreshed={handleOptionsRefreshed}
                onWidgetDataRefreshed={handleWidgetDataRefreshed}
                onNotify={handleControlNotify}
            />,
            host,
            field.key
        );
    }), [baselineFields, undoOverrides, fieldHosts, form, revertEpoch, fieldRevertEpochs, singleRevertTick, config, handleOptionsRefreshed, handleWidgetDataRefreshed, handleControlNotify]);

    const advancedPortal = useMemo(
        () => (advancedHost && advancedFields ? createPortal(<AdvancedSettings fields={advancedFields} />, advancedHost) : null),
        [advancedHost, advancedFields]
    );

    const disclosurePortals = useMemo(() => dependentDisclosures.map(item => createPortal(
        <DependentDisclosure
            body={item.body}
            triggerSlot={item.triggerSlot}
            label={item.label}
            attached={item.attached}
            errors={errors}
            resetIds={item.resetIds}
            moduleTitle={item.moduleTitle}
            saving={saving}
            onReset={setReset}
        />,
        item.host,
        item.key
    )), [dependentDisclosures, errors, saving]);

    const copyCodePortals = useMemo(() => copyCodeTargets.map(item => createPortal(
        <CopyCodeChip value={item.value} onNotify={handleControlNotify} />,
        item.host,
        item.key
    )), [copyCodeTargets, handleControlNotify]);

    const tabPortals = useMemo(() => schema.tabs.map(tab => {
        const host = document.getElementById(tab.key);
        if (!host) return null;
        const tabItems = (tab.titles || []).map((title, index) => ({
            title,
            icon: renderSettingsTabIcon(tab.icons?.[index]),
        }));
        return createPortal(<SettingsSegmentedTabs keyId={tab.key} tabs={tabItems} />, host, tab.key);
    }), [schema.tabs]);

    return (
        <>
            <header className="oyiso-settings-header">
                <div className="oyiso-settings-header-inner">
                    <div className="oyiso-settings-breadcrumb">
                        <MobileSettingsMenu {...navigation} updateBadge={updateBadge} />
                        {current?.category ? (
                            <span className="oyiso-settings-breadcrumb-group">
                                <span>{current.category}</span>
                                <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
                            </span>
                        ) : null}
                        <h1 className="oyiso-settings-title">{pageTitle}</h1>
                        {unsaved ? (
                            <UnsavedChangesPopover
                                items={dirtyItems}
                                activeSection={active}
                                saving={saving}
                                onLocate={locateSetting}
                                onRevertItem={handleRevertItem}
                                onRevertAll={handleRevert}
                            />
                        ) : null}
                    </div>
                    <HeaderActions
                        saving={saving}
                        unsaved={unsaved}
                        onRevert={handleRevert}
                        reset={setReset}
                        menuTrigger={menuTrigger}
                        pageEditable={pageEditable}
                    />
                </div>
            </header>
            <SettingsToasts />
            <SettingsCommandPalette
                open={searchOpen}
                onOpenChange={setSearchOpen}
                items={searchIndex}
                activeSection={active}
                dirtyKeys={dirtyKeys}
                onSelect={locateSetting}
            />
            <SettingsWelcome
                open={welcomeOpen}
                version={schema.version}
                onboarding={onboarding}
                menu={schema.menu}
                saving={saving}
                onComplete={completeOnboarding}
                onDismiss={dismissWelcome}
            />
            {navHost ? createPortal(<SidebarMenu {...navigation} updateBadge={updateBadge} />, navHost) : null}
            {overviewPortal}
            {fieldPortals}
            {advancedPortal}
            {disclosurePortals}
            {copyCodePortals}
            {tabPortals}
            {Object.entries(errors).map(([id, message]) => {
                const escaped = CSS.escape(id);
                const body = form.querySelector(
                    `[data-setting-id="${escaped}"] > .oyiso-setting-body, [data-setting-id="${escaped}"] > .oyiso-setting-config-head > .oyiso-setting-body`
                );
                return body ? createPortal(<p className="oyiso-setting-error" role="alert">{message}</p>, body, id) : null;
            })}
            <ResetDialog
                mode={reset}
                pageTitle={pageTitle}
                menuTrigger={menuTrigger}
                close={() => setReset('')}
                apply={() => {
                    const target = reset;
                    setReset('');
                    if (target && typeof target === 'object' && target.mode === 'reset_fields') {
                        save('reset_fields', target);
                    } else if (target) {
                        save(target);
                    }
                }}
            />
            <ConfirmDialogHost />
            <ArchiveManagerModal form={form} />
        </>
    );
}

const element = document.getElementById('oyiso-settings-app');
const schema = document.getElementById('oyiso-settings-schema');
if (element && schema && window.oyisoSettings) {
    const root = createRoot(element);
    flushSync(() => root.render(
        <Toast.Provider limit={3}>
            <SettingsTooltipProvider>
                <Settings schema={JSON.parse(schema.textContent)} config={window.oyisoSettings} form={element.closest('form')} />
            </SettingsTooltipProvider>
        </Toast.Provider>
    ));
}
