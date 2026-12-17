import { createPortal, createRoot, flushSync, useSyncExternalStore } from '@wordpress/element';
import { ContextMenu } from '@base-ui/react/context-menu';
import { Menu } from '@base-ui/react/menu';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown, ChevronRight, History, Maximize, MessageCircle, Minimize, PanelLeft, PanelRight, PanelsTopLeft, Plus, RefreshCw, RotateCcw, Settings, ShieldCheck, SlidersHorizontal, UserCog, X } from 'lucide-react';
import { ContextMenuContent, DropdownMenuContent } from './menus';
import { AgentTooltip, AgentTooltipProvider, IconButton, PanelLayout } from './panel-layout';
import { OverlayScrollBox } from '../../admin/ui/scrollbar';
import { mountMessages } from './messages';
import { mountProposals, proposalFieldLabels } from './proposals';
import { createAgentDialogs } from './dialogs';
import { createAgentComposer } from './composer';
import { createAgentHistory } from './history';

const layouts = [
    { value: 'floating', label: '悬浮', name: '悬浮窗', Icon: PanelsTopLeft },
    { value: 'left', label: '左侧', name: '左侧分屏', Icon: PanelLeft },
    { value: 'right', label: '右侧', name: '右侧分屏', Icon: PanelRight },
];
const settingsLinks = [
    { tab: 'ai-agent/agent-model', label: '模型配置', Icon: SlidersHorizontal },
    { tab: 'ai-agent/agent-personalization', label: '个性化', Icon: UserCog },
    { tab: 'ai-agent/agent-tools', label: '工具权限', Icon: ShieldCheck },
];

function settingsTabUrl(baseUrl, tabId) {
    if (!baseUrl) return `#tab=${tabId}`;
    const hashIndex = baseUrl.indexOf('#');
    const prefix = hashIndex === -1 ? baseUrl : baseUrl.slice(0, hashIndex);
    return `${prefix}#tab=${tabId}`;
}
const menuButton = <button type="button" />;
const emptyActions = {};
const defaultContext = {
    level: 'unknown',
    percent: '-',
    offset: 100,
    count: '最近输入：-',
    limit: '模型容量：未知',
    compacting: false,
    label: '上下文用量尚未获取',
};
const emptyNotice = { id: 0, text: '', error: false, retry: null, persistent: false };

function syncFlush(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

function moveMenuFocus(event) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const items = [...event.currentTarget.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')];
    const index = items.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    items[(index + items.length + (event.key === 'ArrowRight' ? 1 : -1)) % items.length].focus();
}

function AssistantSettings({ view, modelUrl, getSnapshot, update, actions }) {
    const activeLayoutIndex = Math.max(0, layouts.findIndex(item => item.value === view.layout));
    return (
        <Menu.Root modal={false} open={view.settingsOpen} onOpenChange={open => update({ settingsOpen: open && getSnapshot().panelOpen })}>
            <AgentTooltip content="设置" side="bottom" disabled={view.settingsOpen}>
                <Menu.Trigger type="button" className="oyiso-agent-icon-button" data-agent-settings-toggle aria-label="设置">
                    <Settings aria-hidden="true" />
                </Menu.Trigger>
            </AgentTooltip>
            <DropdownMenuContent id="oyiso-agent-settings-menu" data-agent-settings-menu aria-label="助手设置" onKeyDown={moveMenuFocus}>
                <Menu.Group className="oyiso-agent-layout-grid" data-agent-layout-menu aria-label="窗口布局">
                    <Menu.RadioGroup
                        value={view.layout}
                        className="oyiso-agent-layout-segmented"
                        style={{ '--oyiso-layout-index': activeLayoutIndex }}
                    >
                        <span className="oyiso-agent-layout-slider" aria-hidden="true" />
                        {layouts.map(({ value, label, name, Icon }) => {
                            const splitDisabled = value !== 'floating' && !view.canSplit;
                            return (
                                <AgentTooltip
                                    key={value}
                                    content="窗口较窄，请放大浏览器窗口后使用分屏"
                                    side="top"
                                    disabled={!splitDisabled}
                                    allowDisabled
                                >
                                    <Menu.RadioItem value={value} data-agent-layout-choice={value}
                                        disabled={splitDisabled} aria-label={name}
                                        render={menuButton} nativeButton onClick={() => actions.layout(value)}>
                                        <Icon aria-hidden="true" /><span>{label}</span>
                                    </Menu.RadioItem>
                                </AgentTooltip>
                            );
                        })}
                    </Menu.RadioGroup>
                    <AgentTooltip content="重置窗口" side="top">
                        <Menu.Item render={menuButton} nativeButton data-agent-reset className="oyiso-agent-layout-reset" aria-label="恢复默认大小和位置" onClick={actions.reset}>
                            <RotateCcw aria-hidden="true" />
                        </Menu.Item>
                    </AgentTooltip>
                </Menu.Group>
                <Menu.CheckboxItem render={menuButton} nativeButton checked={view.showLauncher} closeOnClick={false}
                    disabled={!view.enabled} onCheckedChange={visible => actions.setLauncherVisible(visible)} data-agent-launcher-toggle>
                    <MessageCircle aria-hidden="true" /><span>显示悬浮球</span><span className="oyiso-agent-launcher-switch" aria-hidden="true" />
                </Menu.CheckboxItem>
                <Menu.Separator className="oyiso-agent-settings-separator" />
                {settingsLinks.map(({ tab, label, Icon }) => (
                    <Menu.LinkItem key={tab} href={settingsTabUrl(modelUrl, tab)} className="oyiso-agent-settings-link" aria-label={label} data-agent-tab={tab} onClick={actions.modelSettings}>
                        <Icon aria-hidden="true" /><span>{label}</span><ChevronRight className="oyiso-agent-settings-chevron" aria-hidden="true" />
                    </Menu.LinkItem>
                ))}
            </DropdownMenuContent>
        </Menu.Root>
    );
}

function Launcher({ view, getSnapshot, update, actions }) {
    function handleMenuKey(event) {
        if (event.defaultPrevented || !(event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        const button = event.currentTarget;
        const { left, bottom } = button.getBoundingClientRect();
        button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: left, clientY: bottom }));
    }

    function focusAfterMenu() {
        const current = getSnapshot();
        if (current.panelOpen) return document.querySelector('[data-agent-close]');
        if (!current.enabled) return false;
        if (current.showLauncher) return document.getElementById('oyiso-agent-launcher');
        return document.querySelector('#wp-admin-bar-oyiso > a, #wp-admin-bar-oyiso-agent > a');
    }

    return (
        <ContextMenu.Root modal={false} open={view.launcherMenuOpen}
            onOpenChange={open => update({ launcherMenuOpen: open && view.enabled && view.showLauncher && !view.panelOpen })}>
            <ContextMenu.Trigger className="oyiso-agent-launcher-trigger">
                <AgentTooltip content="AI 助手（右键打开菜单）" side="top" disabled={view.launcherMenuOpen || view.panelOpen}>
                    <button type="button" id="oyiso-agent-launcher" aria-label="AI 助手" aria-describedby="oyiso-agent-launcher-help"
                        aria-controls="oyiso-agent-panel" aria-expanded={view.panelOpen}
                        onClick={actions.openLauncher} onKeyDown={handleMenuKey}>
                        <span><MessageCircle aria-hidden="true" /></span><span>AI 助手</span>
                        <MessageCircle className="oyiso-agent-launcher-edge-icon" aria-hidden="true" />
                    </button>
                </AgentTooltip>
            </ContextMenu.Trigger>
            <ContextMenuContent id="oyiso-agent-launcher-menu" aria-label="悬浮球设置" finalFocus={focusAfterMenu}>
                <ContextMenu.Item render={menuButton} nativeButton data-agent-launcher-open onClick={actions.openLauncher}>打开 AI 助手</ContextMenu.Item>
                <ContextMenu.Item render={menuButton} nativeButton data-agent-launcher-hide onClick={actions.hideLauncher}>隐藏悬浮球</ContextMenu.Item>
            </ContextMenuContent>
        </ContextMenu.Root>
    );
}

function ModelPicker({ view, update, actions }) {
    return (
        <Select.Root modal={false} open={view.modelMenuOpen && view.panelOpen && !view.modelDisabled}
            onOpenChange={open => update({ modelMenuOpen: open && view.panelOpen && !view.modelDisabled })}
            value={view.selectedModel || null} disabled={view.modelDisabled || !view.modelGroups.length}
            onValueChange={actions.selectModel}>
            <AgentTooltip content={view.modelLabel} side="top" disabled={view.modelMenuOpen || !view.modelLabel} onlyWhenTruncated>
                <Select.Trigger id="oyiso-agent-model" className="oyiso-agent-model-picker" data-agent-model
                    aria-label={'对话模型，' + view.modelLabel}>
                    <span data-tooltip-ellipsis="">{view.modelLabel}</span>
                    <Select.Icon><ChevronDown aria-hidden="true" /></Select.Icon>
                </Select.Trigger>
            </AgentTooltip>
            <Select.Portal>
                <Select.Positioner className="oyiso-agent-menu-positioner" side="top" align="start"
                    alignItemWithTrigger={false} sideOffset={5} collisionPadding={8} positionMethod="fixed">
                    <Select.Popup className="oyiso-agent-settings-menu oyiso-agent-model-menu">
                        <OverlayScrollBox
                            className="oyiso-agent-model-scroll"
                            viewportClassName="oyiso-agent-model-scroll-viewport"
                            contentClassName="oyiso-agent-model-scroll-content"
                        >
                            <Select.List>
                                {view.modelGroups.map(group => (
                                    <Select.Group key={group.id} className="oyiso-agent-model-group-wrap">
                                        <Select.GroupLabel className="oyiso-agent-model-group">{group.label}</Select.GroupLabel>
                                        {group.options.map(option => (
                                            <Select.Item key={option.id} value={option.id} data-agent-model-option={option.id}
                                                className="oyiso-agent-model-option">
                                                <Select.ItemText>{option.name}</Select.ItemText>
                                                <Select.ItemIndicator><Check size={14} strokeWidth={2.2} aria-hidden="true" /></Select.ItemIndicator>
                                            </Select.Item>
                                        ))}
                                    </Select.Group>
                                ))}
                            </Select.List>
                        </OverlayScrollBox>
                    </Select.Popup>
                </Select.Positioner>
            </Select.Portal>
        </Select.Root>
    );
}

const panel = document.querySelector('[data-agent-panel-mount]');
const launcher = document.getElementById('oyiso-agent-launcher-wrap');

if (panel && launcher) {
    let snapshot = {
        enabled: false, showLauncher: true, panelOpen: false, historyOpen: false,
        fullscreen: false, refreshing: false, newDisabled: true, refreshDisabled: true,
        settingsOpen: false, launcherMenuOpen: false, canSplit: false, layout: 'floating',
        modelGroups: [], selectedModel: '', modelLabel: '暂无可用模型', modelMenuOpen: false, modelDisabled: true,
        active: false, sending: false, stopping: false, sendDisabled: true, promptDisabled: true,
        legacyProposalsHidden: true,
        pageContextTooltip: '',
        notice: emptyNotice,
        context: defaultContext,
        progressParked: true,
        progressStatusLabel: '尚未开始',
        progressStatusCode: 'idle',
        progressWaiting: false,
        progressResponseLabel: '正在准备回复…',
    };
    const listeners = new Set();
    const getSnapshot = () => snapshot;
    function subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }
    function update(patch) {
        if (!Object.keys(patch).some(key => snapshot[key] !== patch[key])) return;
        snapshot = { ...snapshot, ...patch };
        listeners.forEach(listener => listener());
    }
    function sync(patch) {
        if (!Object.keys(patch).some(key => snapshot[key] !== patch[key])) return;
        snapshot = { ...snapshot, ...patch };
        syncFlush(() => listeners.forEach(listener => listener()));
    }
    const dismissNotice = () => update({ notice: emptyNotice });
    const { AgentDialogsHost, dialogsApi, filePreviewApi } = createAgentDialogs();
    function AssistantShell() {
        const view = useSyncExternalStore(subscribe, getSnapshot);
        const actions = view.actions ?? emptyActions;
        const historyToggle = (
            <IconButton icon={History} label="对话记录" data-agent-history-toggle aria-controls="oyiso-agent-panel-history"
                aria-expanded={view.historyOpen} onClick={actions.history} />
        );
        const toolbar = (
            <>
                <button type="button" className="button oyiso-agent-new" data-agent-new aria-label="新建对话"
                    onClick={actions.newConversation} disabled={view.newDisabled}>
                    <Plus aria-hidden="true" /><span>新建对话</span>
                </button>
                <IconButton icon={RefreshCw} label="刷新当前对话" data-agent-refresh aria-busy={view.refreshing} onClick={actions.refresh} disabled={view.refreshDisabled} />
                <AssistantSettings view={view} modelUrl={panel.dataset.agentModelSettingsUrl} getSnapshot={getSnapshot} update={update} actions={actions} />
                <IconButton icon={view.fullscreen ? Minimize : Maximize} label={view.fullscreen ? '退出全屏' : '全屏'} data-agent-fullscreen-toggle aria-pressed={view.fullscreen} onClick={actions.fullscreen} />
                <IconButton icon={X} label="关闭助手" data-agent-close onClick={actions.close} />
            </>
        );
        return (
            <AgentTooltipProvider>
                <PanelLayout
                    view={view}
                    actions={actions}
                    historyToggle={historyToggle}
                    toolbar={toolbar}
                    modelPicker={<ModelPicker view={view} update={update} actions={actions} />}
                    onDismissNotice={dismissNotice}
                />
                {createPortal(<Launcher view={view} getSnapshot={getSnapshot} update={update} actions={actions} />, launcher)}
                <AgentDialogsHost />
            </AgentTooltipProvider>
        );
    }

    window.oyisoAgentShell = { update, sync, getSnapshot, connect: actions => update({ actions }) };
    window.oyisoAgentDialogs = dialogsApi;
    window.oyisoAgentFilePreview = filePreviewApi;
    window.oyisoAgentComposer = createAgentComposer;
    window.oyisoAgentHistory = createAgentHistory;
    window.oyisoAgentViews = { mountMessages, mountProposals, proposalFieldLabels };
    const root = createRoot(panel);
    // Geometry initialization immediately measures the launcher element.
    flushSync(() => root.render(<AssistantShell />));
}
