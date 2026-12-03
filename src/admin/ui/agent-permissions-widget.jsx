import { useEffect, useRef, useState } from '@wordpress/element';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { SettingsCheckbox } from './form-controls';
import { OverlayScrollBox } from './scrollbar';

function toolKindTone(kind) {
    if (kind === '写入') return 'write';
    if (kind === '方案预览') return 'preview';
    return 'read';
}

function notifyFormChange(element) {
    element?.dispatchEvent(new Event('change', { bubbles: true }));
}

function buildInitialRows(plugins) {
    return (Array.isArray(plugins) ? plugins : []).map(plugin => {
        const members = Array.isArray(plugin.members) ? plugin.members : [];
        const enabledMembers = Array.isArray(plugin.enabledMembers) ? plugin.enabledMembers : [];
        const writes = Array.isArray(plugin.writes) ? plugin.writes : [];
        const grantedWrites = Array.isArray(plugin.grantedWrites) ? plugin.grantedWrites : [];

        const enabledSet = new Set(enabledMembers);
        const grantedSet = new Set(grantedWrites);
        const allEnabled = members.length > 0 && enabledSet.size === members.length;
        const partialEnabled = enabledSet.size > 0 && enabledSet.size < members.length;
        const hasWriteGrant = grantedSet.size > 0;
        const partialWrite = hasWriteGrant && grantedSet.size < writes.length;

        return {
            ...plugin,
            members,
            writes,
            pluginChecked: allEnabled,
            pluginIndeterminate: partialEnabled,
            pluginPartialVisible: partialEnabled,
            enabledSet,
            writeChecked: hasWriteGrant,
            writePartialVisible: partialWrite,
            grantedSet,
        };
    });
}

export function AgentPermissionsWidget({ data }) {
    const supported = data?.supported !== false;
    const settingsVersionName = data?.settingsVersionName || 'agent_plugin_tools_version';
    const writeOptionName = data?.writeOptionName || 'agent_write_tools';
    const hasWoodmart = !!data?.hasWoodmart;

    const [rows, setRows] = useState(() => buildInitialRows(data?.plugins));
    const [dialogOpen, setDialogOpen] = useState(false);
    const [viewingNamespace, setViewingNamespace] = useState(null);
    const markerRef = useRef(null);
    const viewingRow = viewingNamespace ? rows.find(row => row.namespace === viewingNamespace) || null : null;

    useEffect(() => {
        if (window.location.hash === '#tab=ai-agent/agent-mcp') {
            window.location.replace('#tab=ai-agent/agent-tools');
        }
    }, []);

    function togglePlugin(namespace, nextChecked) {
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

    function toggleWrites(namespace, nextChecked) {
        setRows(prev => prev.map(row => {
            if (row.namespace !== namespace || !row.writes.length) return row;
            return {
                ...row,
                writeChecked: nextChecked,
                writePartialVisible: false,
                grantedSet: nextChecked ? new Set(row.writes) : new Set(),
            };
        }));
        queueMicrotask(() => notifyFormChange(markerRef.current));
    }

    return (
        <div className="oyiso-agent oyiso-agent-mcp-settings oyiso-agent-permission-settings">
            <p className="description">选择助手可用的工具。默认只读，按来源开启写入权限并保存，执行前仍需在对话中确认。</p>
            {!supported ? (
                <p>AI Agent 需要 WordPress 7.0 或以上版本，当前环境暂不可用。</p>
            ) : (
                <>
                    <input ref={markerRef} type="hidden" name={`oyiso[${settingsVersionName}]`} value="2" />
                    <input type="hidden" name="oyiso[agent_mcp_namespaces][]" value="" />
                    <input type="hidden" name={`oyiso[${writeOptionName}][]`} value="" />
                    {!rows.length ? (
                        <p>尚未发现可用的工具。</p>
                    ) : (
                        <>
                            <div className="oyiso-agent-table-wrap">
                                <table className="widefat striped oyiso-agent-mcp-table oyiso-agent-permissions-table">
                                    <thead>
                                        <tr>
                                            <th scope="col">来源</th>
                                            <th scope="col">类型</th>
                                            <th scope="col">工具</th>
                                            <th scope="col">启用工具</th>
                                            <th scope="col">写入权限</th>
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
                                                        <Button
                                                            className="oyiso-agent-permission-trigger"
                                                            data-agent-permission-trigger=""
                                                            onClick={() => {
                                                                setViewingNamespace(row.namespace);
                                                                setDialogOpen(true);
                                                            }}
                                                        >
                                                            查看工具
                                                        </Button>
                                                    </div>
                                                    {row.woodmartUrl ? (
                                                        <p className="description oyiso-agent-permission-links">
                                                            <a href={row.woodmartUrl}>WoodMart MCP 设置</a>
                                                            {' · '}
                                                            <a href="https://woodmarttheme.com/docs/woodmart-mcp/" target="_blank" rel="noopener noreferrer">接入说明</a>
                                                        </p>
                                                    ) : null}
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
                                                    <label>
                                                        <SettingsCheckbox
                                                            checked={row.writeChecked}
                                                            disabled={!row.writes.length}
                                                            data-agent-write-toggle=""
                                                            data-partial={row.writePartialVisible ? 'true' : 'false'}
                                                            aria-label={'允许 ' + row.label + ' 写入'}
                                                            onCheckedChange={checked => toggleWrites(row.namespace, checked)}
                                                        />
                                                        <span>{row.writes.length ? '允许写入' : '仅查询'}</span>
                                                    </label>
                                                    {row.writePartialVisible ? (
                                                        <span className="description oyiso-agent-write-partial" data-agent-write-partial="">
                                                            已授权 {row.grantedSet.size} / {row.writes.length} 个写入工具
                                                        </span>
                                                    ) : null}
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
                                                <div className="oyiso-agent-tools-dialog-header">
                                                    <div className="oyiso-agent-tools-dialog-heading">
                                                        <Dialog.Title>{viewingRow.label}</Dialog.Title>
                                                        <span className="oyiso-agent-tools-dialog-count">共 {viewingRow.tools.length} 个工具</span>
                                                    </div>
                                                    <Dialog.Close className="oyiso-agent-tools-dialog-close" aria-label="关闭">
                                                        <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                                    </Dialog.Close>
                                                </div>
                                                <OverlayScrollBox
                                                    className="oyiso-agent-tools-dialog-body"
                                                    viewportClassName="oyiso-agent-tools-dialog-viewport"
                                                    contentClassName="oyiso-agent-tools-dialog-content"
                                                >
                                                    <ul className="oyiso-agent-permission-tools">
                                                        {viewingRow.tools.map(tool => (
                                                            <li key={tool.name}>
                                                                <span className="oyiso-agent-permission-tool-name">{tool.label}</span>
                                                                <span className="oyiso-agent-permission-tool-kind" data-kind={toolKindTone(tool.kind)}>{tool.kind}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </OverlayScrollBox>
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
