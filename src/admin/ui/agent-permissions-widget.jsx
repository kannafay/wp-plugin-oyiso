import { useEffect, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import { ArrowUpRight, RefreshCw, SlidersHorizontal, Wrench, X } from 'lucide-react';
import { SettingsButton, SettingsCheckbox, SettingsEmptyState } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';
import { OverlayScrollBox } from './scrollbar';
import { SettingsSegmentedTabs } from './segmented-tabs';

function toolKindTone(kind) {
    if (kind === '写入') return 'write';
    if (kind === '方案预览') return 'preview';
    return 'read';
}

function groupPermissionTools(row) {
    const tools = Array.isArray(row?.tools) ? row.tools : [];
    const builtin = [];
    const external = [];
    for (const tool of tools) {
        if (typeof tool?.name === 'string' && tool.name.startsWith('oyiso/')) {
            builtin.push(tool);
        } else {
            external.push(tool);
        }
    }
    if (!builtin.length || !external.length) {
        return [{ id: 'all', label: '', tools }];
    }
    const externalLabel = row.namespace === 'wordpress'
        ? 'WordPress 核心'
        : `${row.label} 官方`;
    return [
        { id: 'builtin', label: '橘子猫头内置', tools: builtin },
        { id: 'external', label: externalLabel, tools: external },
    ];
}

function renderToolList(group) {
    return (
        <div key={group.id} className="oyiso-agent-permission-group" data-agent-tool-group={group.id}>
            <ul className="oyiso-agent-permission-tools">
                {group.tools.map(tool => (
                    <li key={tool.name}>
                        <span className="oyiso-agent-permission-tool-name">{tool.label}</span>
                        {tool.kind ? (
                            <span className="oyiso-agent-permission-tool-kind" data-kind={toolKindTone(tool.kind)}>{tool.kind}</span>
                        ) : null}
                    </li>
                ))}
            </ul>
        </div>
    );
}

function notifyFormChange(element) {
    element?.dispatchEvent(new Event('change', { bubbles: true }));
}

function getRowWriteTools(row) {
    if (!row || !Array.isArray(row.writes) || !row.writes.length) return [];
    const byName = new Map((Array.isArray(row.tools) ? row.tools : []).map(tool => [tool.name, tool]));
    return row.writes.map(name => {
        const found = byName.get(name);
        return found ? { name, label: found.label || name } : { name, label: name };
    });
}

function applyWriteSet(row, nextGrantedSet) {
    const valid = new Set(row.writes);
    const grantedSet = new Set();
    for (const name of nextGrantedSet) {
        if (valid.has(name)) grantedSet.add(name);
    }
    const allWrites = row.writes.length > 0 && grantedSet.size === row.writes.length;
    const partialWrites = grantedSet.size > 0 && grantedSet.size < row.writes.length;
    return {
        ...row,
        writeChecked: allWrites,
        writeIndeterminate: partialWrites,
        writePartialVisible: partialWrites,
        grantedSet,
    };
}

function buildInitialRows(plugins) {
    return (Array.isArray(plugins) ? plugins : []).map(plugin => {
        const members = Array.isArray(plugin.members) ? plugin.members : [];
        const enabledMembers = Array.isArray(plugin.enabledMembers) ? plugin.enabledMembers : [];
        const writes = Array.isArray(plugin.writes) ? plugin.writes : [];
        const grantedWrites = Array.isArray(plugin.grantedWrites) ? plugin.grantedWrites : [];

        const enabledSet = new Set(enabledMembers);
        const allEnabled = members.length > 0 && enabledSet.size === members.length;
        const partialEnabled = enabledSet.size > 0 && enabledSet.size < members.length;

        return applyWriteSet({
            ...plugin,
            members,
            writes,
            pluginChecked: allEnabled,
            pluginIndeterminate: partialEnabled,
            pluginPartialVisible: partialEnabled,
            enabledSet,
        }, grantedWrites);
    });
}

function mergeRefreshedRows(freshPlugins, localEdits) {
    return buildInitialRows(freshPlugins).map(row => {
        const edits = localEdits.get(row.namespace);
        if (!edits) return row;
        let next = row;
        if (typeof edits.pluginChecked === 'boolean') {
            next = {
                ...next,
                pluginChecked: edits.pluginChecked,
                pluginIndeterminate: false,
                pluginPartialVisible: false,
                enabledSet: edits.pluginChecked ? new Set(next.members) : new Set(),
            };
        }
        if (next.writes.length) {
            if (edits.writeSelection === 'all') {
                next = applyWriteSet(next, next.writes);
            } else if (edits.writeSelection === 'none') {
                next = applyWriteSet(next, []);
            } else if (edits.writeSelection instanceof Set) {
                next = applyWriteSet(next, edits.writeSelection);
            }
        }
        return next;
    });
}

export function AgentPermissionsWidget({ data, field, config, onWidgetDataRefreshed, onNotify }) {
    const [supported, setSupported] = useState(() => data?.supported !== false);
    const [settingsVersionName, setSettingsVersionName] = useState(() => data?.settingsVersionName || 'agent_plugin_tools_version');
    const [writeOptionName, setWriteOptionName] = useState(() => data?.writeOptionName || 'agent_write_tools');
    const [hasWoodmart, setHasWoodmart] = useState(() => !!data?.hasWoodmart);

    const [rows, setRows] = useState(() => buildInitialRows(data?.plugins));
    const [pendingPlugins, setPendingPlugins] = useState(() => Array.isArray(data?.pendingPlugins) ? data.pendingPlugins : []);
    const [enableUrl, setEnableUrl] = useState(() => typeof data?.enableUrl === 'string' ? data.enableUrl : '');
    const [restNonce, setRestNonce] = useState(() => typeof data?.restNonce === 'string' ? data.restNonce : '');
    const [refreshing, setRefreshing] = useState(false);
    const [enablingId, setEnablingId] = useState(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [viewingNamespace, setViewingNamespace] = useState(null);
    const [toolTab, setToolTab] = useState('all');
    const [writeDialogOpen, setWriteDialogOpen] = useState(false);
    const [writeDialogNamespace, setWriteDialogNamespace] = useState(null);
    const [writeDialogTab, setWriteDialogTab] = useState('all');
    const markerRef = useRef(null);
    const mountedRef = useRef(true);
    const localEditsRef = useRef(new Map());
    const lastDataRef = useRef(data);
    const lastRefreshedDataRef = useRef(null);
    const viewingRow = viewingNamespace
        ? rows.find(row => row.namespace === viewingNamespace)
            || pendingPlugins.find(item => item.id === viewingNamespace)
            || null
        : null;
    const viewingKey = viewingRow?.namespace || viewingRow?.id || '';
    const viewingGroups = viewingRow ? groupPermissionTools(viewingRow) : [];
    const hasMultipleGroups = viewingGroups.length > 1;
    const activeToolTab = hasMultipleGroups && (toolTab === 'all' || viewingGroups.some(group => group.id === toolTab))
        ? toolTab
        : 'all';
    const viewingTabs = hasMultipleGroups ? [
        {
            value: 'all',
            title: '全部',
            label: (
                <span className="oyiso-agent-tools-tab-label">
                    全部<span className="oyiso-agent-tools-tab-count">({viewingRow.tools.length})</span>
                </span>
            ),
            group: { id: 'all', tools: viewingGroups.flatMap(group => group.tools) },
            itemProps: { 'data-agent-tool-tab': 'all' },
        },
        ...viewingGroups.map(group => ({
            value: group.id,
            title: group.label,
            label: (
                <span className="oyiso-agent-tools-tab-label">
                    {group.label}<span className="oyiso-agent-tools-tab-count">({group.tools.length})</span>
                </span>
            ),
            group,
            itemProps: { 'data-agent-tool-tab': group.id },
        })),
    ] : [];
    const writeDialogRow = writeDialogNamespace
        ? rows.find(row => row.namespace === writeDialogNamespace && row.writes.length > 0) || null
        : null;
    const writeDialogTools = writeDialogRow ? getRowWriteTools(writeDialogRow) : [];
    const writeDialogGroups = writeDialogRow
        ? groupPermissionTools({ ...writeDialogRow, tools: writeDialogTools })
        : [];
    const hasMultipleWriteGroups = writeDialogGroups.length > 1;
    const activeWriteTab = hasMultipleWriteGroups && (writeDialogTab === 'all' || writeDialogGroups.some(group => group.id === writeDialogTab))
        ? writeDialogTab
        : 'all';
    const writeDialogTabs = hasMultipleWriteGroups ? [
        {
            value: 'all',
            title: '全部',
            label: (
                <span className="oyiso-agent-tools-tab-label">
                    全部<span className="oyiso-agent-tools-tab-count">({writeDialogTools.length})</span>
                </span>
            ),
            group: { id: 'all', tools: writeDialogGroups.flatMap(group => group.tools) },
            itemProps: { 'data-agent-write-tab': 'all' },
        },
        ...writeDialogGroups.map(group => ({
            value: group.id,
            title: group.label,
            label: (
                <span className="oyiso-agent-tools-tab-label">
                    {group.label}<span className="oyiso-agent-tools-tab-count">({group.tools.length})</span>
                </span>
            ),
            group,
            itemProps: { 'data-agent-write-tab': group.id },
        })),
    ] : [];
    const activeWriteTools = hasMultipleWriteGroups
        ? (writeDialogTabs.find(tab => tab.value === activeWriteTab)?.group.tools || writeDialogTools)
        : writeDialogTools;
    const activeWriteGrantedCount = writeDialogRow
        ? activeWriteTools.filter(tool => writeDialogRow.grantedSet.has(tool.name)).length
        : 0;
    const activeWriteAllChecked = activeWriteTools.length > 0 && activeWriteGrantedCount === activeWriteTools.length;
    const activeWriteSomeChecked = activeWriteGrantedCount > 0 && activeWriteGrantedCount < activeWriteTools.length;
    const canRefresh = Boolean(
        supported
        && field?.refreshable !== false
        && (field?.id || 'agent_mcp_namespaces')
        && config?.endpoint
        && config?.nonce
    );

    if (lastDataRef.current !== data) {
        lastDataRef.current = data;
        if (data !== lastRefreshedDataRef.current) {
            localEditsRef.current.clear();
        }
    }

    useEffect(() => () => {
        mountedRef.current = false;
    }, []);

    useEffect(() => {
        if (window.location.hash === '#tab=ai-agent/agent-mcp') {
            window.location.replace('#tab=ai-agent/agent-tools');
        }
    }, []);

    function togglePlugin(namespace, nextChecked) {
        const current = localEditsRef.current.get(namespace) || {};
        localEditsRef.current.set(namespace, { ...current, pluginChecked: nextChecked });
        setRows(prev => prev.map(row => {
            if (row.namespace !== namespace) return row;
            return {
                ...row,
                pluginChecked: nextChecked,
                pluginIndeterminate: false,
                pluginPartialVisible: false,
                enabledSet: nextChecked ? new Set(row.members) : new Set(),
            };
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    function toggleAllPlugins(nextChecked) {
        setRows(prev => prev.map(row => {
            const current = localEditsRef.current.get(row.namespace) || {};
            localEditsRef.current.set(row.namespace, { ...current, pluginChecked: nextChecked });
            return {
                ...row,
                pluginChecked: nextChecked,
                pluginIndeterminate: false,
                pluginPartialVisible: false,
                enabledSet: nextChecked ? new Set(row.members) : new Set(),
            };
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    function toggleAllWrites(nextChecked) {
        setRows(prev => prev.map(row => {
            if (!row.writes.length) return row;
            const current = localEditsRef.current.get(row.namespace) || {};
            localEditsRef.current.set(row.namespace, { ...current, writeSelection: nextChecked ? 'all' : 'none' });
            return applyWriteSet(row, nextChecked ? row.writes : []);
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    const allPluginsChecked = rows.length > 0 && rows.every(row => row.pluginChecked && !row.pluginIndeterminate);
    const somePluginsChecked = rows.some(row => row.pluginChecked || row.pluginIndeterminate) && !allPluginsChecked;
    const writableRows = rows.filter(row => row.writes.length > 0);
    const allWritesChecked = writableRows.length > 0 && writableRows.every(row => row.writeChecked && !row.writeIndeterminate);
    const someWritesChecked = writableRows.some(row => row.writeChecked || row.writeIndeterminate) && !allWritesChecked;

    function toggleWrites(namespace, nextChecked) {
        const current = localEditsRef.current.get(namespace) || {};
        localEditsRef.current.set(namespace, { ...current, writeSelection: nextChecked ? 'all' : 'none' });
        setRows(prev => prev.map(row => {
            if (row.namespace !== namespace || !row.writes.length) return row;
            return applyWriteSet(row, nextChecked ? row.writes : []);
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    function toggleSingleWrite(namespace, toolName, nextChecked) {
        setRows(prev => prev.map(row => {
            if (row.namespace !== namespace || !row.writes.includes(toolName)) return row;
            const nextSet = new Set(row.grantedSet);
            if (nextChecked) nextSet.add(toolName);
            else nextSet.delete(toolName);
            const current = localEditsRef.current.get(namespace) || {};
            localEditsRef.current.set(namespace, { ...current, writeSelection: nextSet });
            return applyWriteSet(row, nextSet);
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    function toggleWriteBatch(namespace, toolNames, nextChecked) {
        if (!toolNames.length) return;
        setRows(prev => prev.map(row => {
            if (row.namespace !== namespace || !row.writes.length) return row;
            const nextSet = new Set(row.grantedSet);
            for (const name of toolNames) {
                if (!row.writes.includes(name)) continue;
                if (nextChecked) nextSet.add(name);
                else nextSet.delete(name);
            }
            const current = localEditsRef.current.get(namespace) || {};
            const writeSelection = nextSet.size === row.writes.length
                ? 'all'
                : (nextSet.size === 0 ? 'none' : nextSet);
            localEditsRef.current.set(namespace, { ...current, writeSelection });
            return applyWriteSet(row, nextSet);
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    async function fetchFreshWidgetData() {
        const body = new URLSearchParams();
        body.set('action', config.refreshOptionsAction || 'oyiso_refresh_field_options');
        body.set('nonce', config.nonce);
        body.set('field_id', field?.id || 'agent_mcp_namespaces');
        const response = await fetch(config.endpoint, {
            method: 'POST',
            credentials: 'same-origin',
            body,
        });
        const payload = await response.json().catch(() => null);
        const freshData = payload?.data?.widget_data;
        if (!response.ok || !payload?.success || !freshData || typeof freshData !== 'object') {
            throw new Error(payload?.data?.error || '刷新工具权限失败，请稍后重试。');
        }
        return freshData;
    }

    function applyFreshWidgetData(freshData) {
        const freshPlugins = Array.isArray(freshData.plugins) ? freshData.plugins : [];
        const nextRows = mergeRefreshedRows(freshPlugins, localEditsRef.current);
        const nextPending = Array.isArray(freshData.pendingPlugins) ? freshData.pendingPlugins : [];
        setSupported(freshData.supported !== false);
        if (freshData.settingsVersionName) setSettingsVersionName(freshData.settingsVersionName);
        if (freshData.writeOptionName) setWriteOptionName(freshData.writeOptionName);
        setHasWoodmart(!!freshData.hasWoodmart);
        if (typeof freshData.enableUrl === 'string') setEnableUrl(freshData.enableUrl);
        if (typeof freshData.restNonce === 'string') setRestNonce(freshData.restNonce);
        setRows(nextRows);
        setPendingPlugins(nextPending);
        lastRefreshedDataRef.current = freshData;
        if (field?.key) onWidgetDataRefreshed?.(field.key, freshData);
        return { nextRows, nextPending };
    }

    async function handleRefresh() {
        if (!canRefresh || refreshing || enablingId !== null) return;
        setRefreshing(true);
        try {
            const freshData = await fetchFreshWidgetData();
            if (!mountedRef.current) return;
            const { nextRows } = applyFreshWidgetData(freshData);
            const totalTools = nextRows.reduce((sum, row) => sum + (Array.isArray(row.tools) ? row.tools.length : 0), 0);
            onNotify?.(`已刷新工具列表（${nextRows.length} 个来源，共 ${totalTools} 个工具）`, 'success');
        } catch (error) {
            if (!mountedRef.current) return;
            onNotify?.(error instanceof Error ? error.message : '刷新工具权限失败，请稍后重试。', 'error');
        } finally {
            if (mountedRef.current) setRefreshing(false);
        }
    }

    async function handleEnablePending(item) {
        if (!item?.canEnable || !enableUrl || !restNonce || enablingId !== null || refreshing) return;
        setEnablingId(item.id);
        try {
            const response = await fetch(enableUrl, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/json',
                    'X-WP-Nonce': restNonce,
                },
                body: JSON.stringify({ plugin: item.id }),
            });
            const payload = await response.json().catch(() => null);
            if (!response.ok || !payload?.enabled) {
                throw new Error(payload?.message || payload?.data?.error || `开启 ${item.label} 失败，请前往插件设置页重试。`);
            }
            if (!mountedRef.current) return;
            if (!canRefresh) {
                setPendingPlugins(prev => prev.filter(entry => entry.id !== item.id));
                onNotify?.(`已开启 ${item.label} 的 MCP 功能`, 'success');
                return;
            }
            try {
                const freshData = await fetchFreshWidgetData();
                if (!mountedRef.current) return;
                const { nextRows } = applyFreshWidgetData(freshData);
                const added = nextRows.find(row => row.namespace === item.id);
                if (added) {
                    onNotify?.(`已开启 ${item.label}（共 ${added.tools.length} 个工具），勾选启用并保存后即可使用`, 'success');
                } else {
                    onNotify?.(`已开启 ${item.label} 的 MCP 功能`, 'success');
                }
            } catch {
                if (!mountedRef.current) return;
                setPendingPlugins(prev => prev.filter(entry => entry.id !== item.id));
                onNotify?.(`已开启 ${item.label}，但刷新列表失败，请点击「刷新」重试`, 'error');
            }
        } catch (error) {
            if (!mountedRef.current) return;
            onNotify?.(error instanceof Error ? error.message : `开启 ${item.label} 失败，请稍后重试。`, 'error');
        } finally {
            if (mountedRef.current) setEnablingId(null);
        }
    }

    return (
        <div className="oyiso-agent oyiso-agent-mcp-settings oyiso-agent-permission-settings">
            <div className="oyiso-agent-permission-heading">
                <p className="description">选择助手可用的工具。默认只读，按来源开启写入权限并保存，执行前仍需在对话中确认。</p>
                {canRefresh ? (
                    <SettingsButton
                        data-agent-permissions-refresh=""
                        aria-busy={refreshing ? 'true' : 'false'}
                        disabled={refreshing || enablingId !== null}
                        onClick={handleRefresh}
                    >
                        <RefreshCw size={13} strokeWidth={1.8} className={refreshing ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                        刷新
                    </SettingsButton>
                ) : null}
            </div>
            {!supported ? (
                <p>AI Agent 需要 WordPress 7.0 或以上版本，当前环境暂不可用。</p>
            ) : (
                <>
                    <input ref={markerRef} type="hidden" name={`oyiso[${settingsVersionName}]`} value="2" />
                    <input type="hidden" name="oyiso[agent_mcp_namespaces][]" value="" />
                    <input type="hidden" name={`oyiso[${writeOptionName}][]`} value="" />
                    {!rows.length && !pendingPlugins.length ? (
                        <div className="oyiso-agent-table-wrap">
                            <SettingsEmptyState illustration="tools" title="尚未发现可用的工具" />
                        </div>
                    ) : (
                        <>
                            <div className="oyiso-agent-table-wrap">
                                <table className="widefat striped oyiso-agent-mcp-table oyiso-agent-permissions-table">
                                    <thead>
                                        <tr>
                                            <th scope="col">来源</th>
                                            <th scope="col">类型</th>
                                            <th scope="col">工具</th>
                                            <th scope="col">
                                                <label className="oyiso-table-th-check">
                                                    <SettingsCheckbox
                                                        checked={allPluginsChecked}
                                                        indeterminate={somePluginsChecked}
                                                        disabled={!rows.length}
                                                        aria-label="全选启用工具"
                                                        onCheckedChange={toggleAllPlugins}
                                                    />
                                                    <span>启用工具</span>
                                                </label>
                                            </th>
                                            <th scope="col">
                                                <label className="oyiso-table-th-check">
                                                    <SettingsCheckbox
                                                        checked={allWritesChecked}
                                                        indeterminate={someWritesChecked}
                                                        disabled={!writableRows.length}
                                                        aria-label="全选写入权限"
                                                        onCheckedChange={toggleAllWrites}
                                                    />
                                                    <span>写入权限</span>
                                                </label>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map(row => (
                                            <tr key={row.namespace} data-agent-mcp-plugin={row.namespace} data-agent-write-group={row.namespace}>
                                                <th scope="row">{row.label}</th>
                                                <td>{row.typeLabel}</td>
                                                <td>
                                                    <div className="oyiso-agent-permission-summary">
                                                        <span>{row.description}共 {row.tools.length} 个工具</span>
                                                        <SettingsButton
                                                            size="sm"
                                                            className="oyiso-agent-permission-trigger"
                                                            data-agent-permission-trigger=""
                                                            onClick={() => {
                                                                setViewingNamespace(row.namespace);
                                                                setToolTab('all');
                                                                setDialogOpen(true);
                                                            }}
                                                        >
                                                            <Wrench size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                            查看工具
                                                        </SettingsButton>
                                                    </div>
                                                </td>
                                                <td>
                                                    <label>
                                                        <SettingsCheckbox
                                                            checked={row.pluginChecked}
                                                            indeterminate={row.pluginIndeterminate}
                                                            data-agent-plugin-toggle=""
                                                            data-partial={row.pluginIndeterminate ? 'true' : 'false'}
                                                            aria-label={'启用 ' + row.label + ' 工具'}
                                                            onCheckedChange={checked => togglePlugin(row.namespace, checked)}
                                                        />
                                                        <span>启用</span>
                                                    </label>
                                                    {row.pluginPartialVisible ? (
                                                        <span className="description oyiso-agent-plugin-partial" data-agent-plugin-partial="">
                                                            部分工具已启用
                                                        </span>
                                                    ) : null}
                                                    {row.members.map(member => (
                                                        <input
                                                            key={member}
                                                            type="hidden"
                                                            data-agent-plugin-member=""
                                                            name="oyiso[agent_mcp_namespaces][]"
                                                            value={member}
                                                            disabled={!row.enabledSet.has(member)}
                                                        />
                                                    ))}
                                                </td>
                                                <td>
                                                    {row.writes.length ? (
                                                        <div className="oyiso-agent-write-cell">
                                                            <SettingsCheckbox
                                                                checked={row.writeChecked}
                                                                indeterminate={row.writeIndeterminate}
                                                                data-agent-write-toggle=""
                                                                data-partial={row.writePartialVisible ? 'true' : 'false'}
                                                                aria-label={'允许 ' + row.label + ' 写入'}
                                                                onCheckedChange={checked => toggleWrites(row.namespace, checked)}
                                                            />
                                                            <SettingsButton
                                                                size="sm"
                                                                className={`oyiso-agent-write-picker${row.grantedSet.size > 0 ? ' has-grants' : ''}`}
                                                                data-agent-write-picker={row.namespace}
                                                                aria-label={`选择 ${row.label} 写入权限（已授权 ${row.grantedSet.size} / ${row.writes.length}）`}
                                                                onClick={() => {
                                                                    setWriteDialogNamespace(row.namespace);
                                                                    setWriteDialogTab('all');
                                                                    setWriteDialogOpen(true);
                                                                }}
                                                            >
                                                                <span className="oyiso-agent-write-picker-count">{row.grantedSet.size} / {row.writes.length}</span>
                                                                <SlidersHorizontal size={12} strokeWidth={1.9} aria-hidden="true" />
                                                            </SettingsButton>
                                                        </div>
                                                    ) : (
                                                        <label>
                                                            <SettingsCheckbox
                                                                checked={false}
                                                                disabled
                                                                data-agent-write-toggle=""
                                                                data-partial="false"
                                                                aria-label={'允许 ' + row.label + ' 写入'}
                                                            />
                                                            <span>仅查询</span>
                                                        </label>
                                                    )}
                                                    {row.writes.map(name => (
                                                        <input
                                                            key={name}
                                                            type="hidden"
                                                            data-agent-write-grant=""
                                                            name={`oyiso[${writeOptionName}][]`}
                                                            value={name}
                                                            disabled={!row.grantedSet.has(name)}
                                                        />
                                                    ))}
                                                </td>
                                            </tr>
                                        ))}
                                        {pendingPlugins.map(item => {
                                            const isEnabling = enablingId === item.id;
                                            const showEnable = Boolean(item.canEnable && enableUrl && restNonce);
                                            const pendingTools = Array.isArray(item.tools) ? item.tools : [];
                                            return (
                                                <tr key={`pending-${item.id}`} className="oyiso-agent-pending-row" data-agent-pending-plugin={item.id}>
                                                    <th scope="row">{item.label}</th>
                                                    <td>{item.typeLabel || '插件'}</td>
                                                    <td>
                                                        <div className="oyiso-agent-permission-summary">
                                                            <span>{pendingTools.length ? `共 ${pendingTools.length} 个工具` : item.status}</span>
                                                            {pendingTools.length ? (
                                                                <SettingsButton
                                                                    size="sm"
                                                                    className="oyiso-agent-permission-trigger"
                                                                    data-agent-permission-trigger=""
                                                                    data-agent-pending-preview={item.id}
                                                                    onClick={() => {
                                                                        setViewingNamespace(item.id);
                                                                        setToolTab('all');
                                                                        setDialogOpen(true);
                                                                    }}
                                                                >
                                                                    <Wrench size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                                    查看工具
                                                                </SettingsButton>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                    <td colSpan={2}>
                                                        <div className="oyiso-agent-pending-actions">
                                                            {showEnable ? (
                                                                <SettingsButton
                                                                    size="sm"
                                                                    variant="primary"
                                                                    data-agent-pending-enable={item.id}
                                                                    aria-busy={isEnabling ? 'true' : 'false'}
                                                                    disabled={enablingId !== null || refreshing}
                                                                    onClick={() => handleEnablePending(item)}
                                                                >
                                                                    {isEnabling ? (
                                                                        <RefreshCw size={12.5} strokeWidth={1.8} className="oyiso-settings-spinner" aria-hidden="true" />
                                                                    ) : null}
                                                                    {isEnabling ? '开启中…' : '开启'}
                                                                </SettingsButton>
                                                            ) : (
                                                                <span className="oyiso-agent-pending-muted">{item.status || '需手动开启'}</span>
                                                            )}
                                                            {item.settingsUrl ? (
                                                                <a
                                                                    className="button button-small oyiso-agent-pending-settings-link"
                                                                    href={item.settingsUrl}
                                                                    data-agent-pending-settings={item.id}
                                                                >
                                                                    <span>设置</span>
                                                                    <ArrowUpRight size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                                </a>
                                                            ) : null}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {hasWoodmart ? (
                                <p className="description">WoodMart 区块和布局编辑适用于 Gutenberg；待处理的区块修改还需要在 AI Block Queue 中完成。</p>
                            ) : null}
                            <Dialog.Root
                                open={dialogOpen && !!viewingRow}
                                onOpenChange={nextOpen => {
                                    setDialogOpen(nextOpen);
                                }}
                                onOpenChangeComplete={nextOpen => {
                                    if (!nextOpen) setViewingNamespace(null);
                                }}
                            >
                                <Dialog.Portal>
                                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                                    <Dialog.Popup className="oyiso-settings-dialog oyiso-agent-tools-dialog" data-agent-tools-dialog="">
                                        {viewingRow ? (
                                            <>
                                                <MobileSheetHandle onClose={() => setDialogOpen(false)} />
                                                {hasMultipleGroups ? (
                                                    <SettingsSegmentedTabs
                                                    key={viewingKey}
                                                    keyId={`oyiso-agent-tools-${viewingKey}`}
                                                    tabs={viewingTabs}
                                                    activeValue={activeToolTab}
                                                    onValueChange={next => setToolTab(next)}
                                                    resetKey={viewingKey}
                                                    ariaLabel="按工具来源筛选"
                                                    size="sm"
                                                    panelsClassName="oyiso-agent-tools-dialog-panels"
                                                    panelClassName="oyiso-agent-tools-dialog-panel"
                                                    renderBar={tabBar => (
                                                        <div className="oyiso-agent-tools-dialog-header">
                                                            <div className="oyiso-agent-tools-dialog-header-top">
                                                                <div className="oyiso-agent-tools-dialog-heading">
                                                                    <Dialog.Title>{viewingRow.label}</Dialog.Title>
                                                                    <span className="oyiso-agent-tools-dialog-count">共 {viewingRow.tools.length} 个工具</span>
                                                                </div>
                                                                <Dialog.Close className="oyiso-agent-tools-dialog-close" aria-label="关闭">
                                                                    <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                                                </Dialog.Close>
                                                            </div>
                                                            <div className="oyiso-agent-tools-dialog-tabs" data-agent-tools-tabs="">
                                                                {tabBar}
                                                            </div>
                                                        </div>
                                                    )}
                                                    renderPanel={tab => (
                                                        <OverlayScrollBox
                                                            className="oyiso-agent-tools-dialog-body"
                                                            viewportClassName="oyiso-agent-tools-dialog-viewport"
                                                            contentClassName="oyiso-agent-tools-dialog-content"
                                                        >
                                                            {renderToolList(tab.group)}
                                                        </OverlayScrollBox>
                                                    )}
                                                />
                                            ) : (
                                                <>
                                                    <div className="oyiso-agent-tools-dialog-header">
                                                        <div className="oyiso-agent-tools-dialog-header-top">
                                                            <div className="oyiso-agent-tools-dialog-heading">
                                                                <Dialog.Title>{viewingRow.label}</Dialog.Title>
                                                                <span className="oyiso-agent-tools-dialog-count">共 {viewingRow.tools.length} 个工具</span>
                                                            </div>
                                                            <Dialog.Close className="oyiso-agent-tools-dialog-close" aria-label="关闭">
                                                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                                            </Dialog.Close>
                                                        </div>
                                                    </div>
                                                    <OverlayScrollBox
                                                        className="oyiso-agent-tools-dialog-body"
                                                        viewportClassName="oyiso-agent-tools-dialog-viewport"
                                                        contentClassName="oyiso-agent-tools-dialog-content"
                                                    >
                                                        {viewingGroups[0] ? renderToolList(viewingGroups[0]) : null}
                                                    </OverlayScrollBox>
                                                </>
                                                )}
                                            </>
                                        ) : null}
                                    </Dialog.Popup>
                                </Dialog.Portal>
                            </Dialog.Root>
                            <Dialog.Root
                                open={writeDialogOpen && !!writeDialogRow}
                                onOpenChange={nextOpen => {
                                    setWriteDialogOpen(nextOpen);
                                }}
                                onOpenChangeComplete={nextOpen => {
                                    if (!nextOpen) setWriteDialogNamespace(null);
                                }}
                            >
                                <Dialog.Portal>
                                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                                    <Dialog.Popup className="oyiso-settings-dialog oyiso-agent-tools-dialog oyiso-agent-write-dialog" data-agent-write-dialog="">
                                        {writeDialogRow ? (
                                            <>
                                                <MobileSheetHandle onClose={() => setWriteDialogOpen(false)} />
                                                {(() => {
                                                    const renderWriteChecklist = tools => (
                                                        <ul className="oyiso-agent-write-list">
                                                            {tools.map(tool => {
                                                                const checked = writeDialogRow.grantedSet.has(tool.name);
                                                                return (
                                                                    <li key={tool.name}>
                                                                        <label
                                                                            className={`oyiso-agent-write-item${checked ? ' is-checked' : ''}`}
                                                                            data-agent-write-option={tool.name}
                                                                            title={tool.label !== tool.name ? tool.name : undefined}
                                                                        >
                                                                            <SettingsCheckbox
                                                                                checked={checked}
                                                                                onCheckedChange={next => toggleSingleWrite(writeDialogRow.namespace, tool.name, next)}
                                                                            />
                                                                            <span className="oyiso-agent-write-item-label">{tool.label}</span>
                                                                        </label>
                                                                    </li>
                                                                );
                                                            })}
                                                        </ul>
                                                    );
                                                    const selectAllBar = (
                                                        <div className="oyiso-agent-write-dialog-bar">
                                                            <label className="oyiso-agent-write-select-all">
                                                                <SettingsCheckbox
                                                                    checked={activeWriteAllChecked}
                                                                    indeterminate={activeWriteSomeChecked}
                                                                    data-agent-write-dialog-select-all=""
                                                                    onCheckedChange={next => toggleWriteBatch(
                                                                        writeDialogRow.namespace,
                                                                        activeWriteTools.map(tool => tool.name),
                                                                        next
                                                                    )}
                                                                />
                                                                <span>{activeWriteTab === 'all' ? '全选' : '全选当前分组'}</span>
                                                            </label>
                                                            {activeWriteGrantedCount > 0 ? (
                                                                <SettingsButton
                                                                    size="sm"
                                                                    className="oyiso-agent-write-clear"
                                                                    data-agent-write-dialog-clear=""
                                                                    onClick={() => toggleWriteBatch(
                                                                        writeDialogRow.namespace,
                                                                        activeWriteTools.map(tool => tool.name),
                                                                        false
                                                                    )}
                                                                >
                                                                    清空
                                                                </SettingsButton>
                                                            ) : null}
                                                        </div>
                                                    );
                                                    if (hasMultipleWriteGroups) {
                                                        return (
                                                            <SettingsSegmentedTabs
                                                                key={`write-${writeDialogRow.namespace}`}
                                                                keyId={`oyiso-agent-writes-${writeDialogRow.namespace}`}
                                                                tabs={writeDialogTabs}
                                                                activeValue={activeWriteTab}
                                                                onValueChange={next => setWriteDialogTab(next)}
                                                                resetKey={writeDialogRow.namespace}
                                                                ariaLabel="按写入工具来源筛选"
                                                                size="sm"
                                                                panelsClassName="oyiso-agent-tools-dialog-panels"
                                                                panelClassName="oyiso-agent-tools-dialog-panel"
                                                                renderBar={tabBar => (
                                                                    <>
                                                                        <div className="oyiso-agent-tools-dialog-header">
                                                                            <div className="oyiso-agent-tools-dialog-header-top">
                                                                                <div className="oyiso-agent-tools-dialog-heading">
                                                                                    <Dialog.Title>{writeDialogRow.label} 写入权限</Dialog.Title>
                                                                                    <span className="oyiso-agent-tools-dialog-count" data-agent-write-dialog-count="">
                                                                                        已选 {writeDialogRow.grantedSet.size} / {writeDialogRow.writes.length}
                                                                                    </span>
                                                                                </div>
                                                                                <Dialog.Close className="oyiso-agent-tools-dialog-close" aria-label="关闭">
                                                                                    <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                                                                </Dialog.Close>
                                                                            </div>
                                                                            <div className="oyiso-agent-tools-dialog-tabs" data-agent-write-tabs="">
                                                                                {tabBar}
                                                                            </div>
                                                                        </div>
                                                                        {selectAllBar}
                                                                    </>
                                                                )}
                                                                renderPanel={tab => (
                                                                    <OverlayScrollBox
                                                                        className="oyiso-agent-tools-dialog-body"
                                                                        viewportClassName="oyiso-agent-tools-dialog-viewport"
                                                                        contentClassName="oyiso-agent-write-dialog-content"
                                                                    >
                                                                        {renderWriteChecklist(tab.group.tools)}
                                                                    </OverlayScrollBox>
                                                                )}
                                                            />
                                                        );
                                                    }
                                                    return (
                                                        <>
                                                            <div className="oyiso-agent-tools-dialog-header">
                                                                <div className="oyiso-agent-tools-dialog-header-top">
                                                                    <div className="oyiso-agent-tools-dialog-heading">
                                                                        <Dialog.Title>{writeDialogRow.label} 写入权限</Dialog.Title>
                                                                        <span className="oyiso-agent-tools-dialog-count" data-agent-write-dialog-count="">
                                                                            已选 {writeDialogRow.grantedSet.size} / {writeDialogRow.writes.length}
                                                                        </span>
                                                                    </div>
                                                                    <Dialog.Close className="oyiso-agent-tools-dialog-close" aria-label="关闭">
                                                                        <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                                                    </Dialog.Close>
                                                                </div>
                                                            </div>
                                                            {selectAllBar}
                                                            <OverlayScrollBox
                                                                className="oyiso-agent-tools-dialog-body"
                                                                viewportClassName="oyiso-agent-tools-dialog-viewport"
                                                                contentClassName="oyiso-agent-write-dialog-content"
                                                            >
                                                                {renderWriteChecklist(writeDialogTools)}
                                                            </OverlayScrollBox>
                                                        </>
                                                    );
                                                })()}
                                            </>
                                        ) : null}
                                    </Dialog.Popup>
                                </Dialog.Portal>
                            </Dialog.Root>
                        </>
                    )}
                </>
            )}
        </div>
    );
}
