import { useCallback, useMemo, useRef, useState } from '@wordpress/element';
import { Check, CheckCircle2, ChevronDown, Copy, Download, ExternalLink, LoaderCircle, Power } from 'lucide-react';
import {
    SettingsAccordion,
    SettingsAccordionItem,
    SettingsButton,
    SettingsSegmentedTabs,
    SettingsTooltip,
} from './form-controls';
import { VsCodeBlock } from './code-editor';

async function copyMcpText(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback on HTTP local sites.
        }
    }
    const previousFocus = document.activeElement;
    const buffer = document.createElement('textarea');
    buffer.className = 'oyiso-rest-api-copy-buffer';
    buffer.value = text;
    buffer.readOnly = true;
    buffer.tabIndex = -1;
    document.body.append(buffer);
    buffer.focus({ preventScroll: true });
    buffer.select();
    try {
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        buffer.remove();
        previousFocus?.focus?.({ preventScroll: true });
    }
}

function buildSnippets(endpoint) {
    const httpJson = JSON.stringify({
        mcpServers: {
            oyiso: {
                url: endpoint,
                headers: {
                    Authorization: 'Basic <BASE64(用户名:应用程序密码)>',
                },
            },
        },
    }, null, 2);

    const stdioJson = JSON.stringify({
        mcpServers: {
            oyiso: {
                command: 'npx',
                args: [
                    '-y',
                    'mcp-remote',
                    endpoint,
                    '--header',
                    'Authorization: Basic <BASE64(用户名:应用程序密码)>',
                ],
            },
        },
    }, null, 2);

    const curlSnippet = [
        `curl -X POST "${endpoint}" \\`,
        '  -u "用户名:应用程序密码" \\',
        '  -H "Content-Type: application/json" \\',
        '  -d \'{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\'',
    ].join('\n');

    return [
        {
            id: 'http',
            title: 'HTTP 客户端',
            filename: 'mcp.json',
            language: 'json',
            note: '适用于支持 Streamable HTTP 的客户端（Cursor、Claude Code、Antigravity、VS Code 等）。',
            code: httpJson,
        },
        {
            id: 'remote',
            title: 'mcp-remote',
            filename: 'claude_desktop_config.json',
            language: 'json',
            note: '适用于仅支持 Stdio 配置的桌面端（如 Claude Desktop），需本机安装 Node.js。',
            code: stdioJson,
        },
        {
            id: 'curl',
            title: 'cURL 测试',
            filename: 'mcp-test.sh',
            language: 'bash',
            note: '直接用 WordPress 应用程序密码验证连通性与工具列表。',
            code: curlSnippet,
        },
    ];
}

function normalizeAdapterState(data) {
    const raw = data?.mcpAdapter && typeof data.mcpAdapter === 'object' ? data.mcpAdapter : null;
    const active = Boolean(raw ? raw.active : data?.mcpAdapterActive);
    const installed = Boolean(raw ? raw.installed : active);
    const status = raw?.status === 'active' || raw?.status === 'installed' || raw?.status === 'not_installed'
        ? raw.status
        : (active ? 'active' : (installed ? 'installed' : 'not_installed'));
    return {
        status,
        active,
        installed,
        source: raw?.source === 'bundled' || raw?.source === 'plugin' ? raw.source : (active ? 'plugin' : ''),
        provider: String(raw?.provider || ''),
        version: String(raw?.version || ''),
        pluginFile: String(raw?.pluginFile || ''),
        canInstall: Boolean(raw?.canInstall),
        canActivate: Boolean(raw?.canActivate),
        pluginsUrl: String(raw?.pluginsUrl || ''),
        downloadUrl: String(raw?.downloadUrl || 'https://wordpress.org/plugins/mcp-adapter/'),
        ajaxAction: String(raw?.ajaxAction || 'oyiso_manage_mcp_adapter'),
        nonce: String(raw?.nonce || ''),
    };
}

export function McpServerDocsWidget({ data, config, onNotify }) {
    const endpoint = String(data?.endpoint || '');
    const protocol = String(data?.protocol || '2025-03-26');
    const mcpAdapterEndpoint = String(data?.mcpAdapterEndpoint || '');
    const profileUrl = String(data?.profileUrl || '');
    const tools = Array.isArray(data?.tools) ? data.tools : [];
    const resources = Array.isArray(data?.resources) ? data.resources : [];
    const ajaxEndpoint = String(config?.endpoint || window.oyisoSettings?.endpoint || '');

    const snippets = useMemo(() => buildSnippets(endpoint), [endpoint]);
    const [activeTab, setActiveTab] = useState(0);
    const [copiedKey, setCopiedKey] = useState('');
    const [manualText, setManualText] = useState('');
    const [openPanels, setOpenPanels] = useState([]);
    const [adapter, setAdapter] = useState(() => normalizeAdapterState(data));
    const [adapterBusy, setAdapterBusy] = useState(false);
    const [adapterNotice, setAdapterNotice] = useState({ text: '', error: false });
    const timerRef = useRef(0);
    const manualRef = useRef(null);
    const mcpAdapterActive = adapter.active;

    const handleAdapterAction = useCallback(async intent => {
        if (adapterBusy || !ajaxEndpoint || !adapter.nonce) return;
        setAdapterBusy(true);
        setAdapterNotice({ text: '', error: false });
        try {
            const body = new URLSearchParams({
                action: adapter.ajaxAction || 'oyiso_manage_mcp_adapter',
                nonce: adapter.nonce,
                intent,
            });
            const response = await fetch(ajaxEndpoint, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                body,
            });
            let payload = null;
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }
            const nextRaw = payload?.data?.adapter;
            if (nextRaw && typeof nextRaw === 'object') {
                setAdapter(prev => ({ ...prev, ...normalizeAdapterState({ mcpAdapter: nextRaw }) }));
            }
            if (!response.ok || !payload?.success) {
                const errMsg = payload?.data?.message || '操作失败，请稍后重试。';
                setAdapterNotice({ text: errMsg, error: true });
                onNotify?.(errMsg, 'error');
                return;
            }
            const okMsg = payload?.data?.message || 'WP 适配器状态已更新。';
            setAdapterNotice({ text: '', error: false });
            onNotify?.(okMsg, 'success');
        } catch {
            const errMsg = '网络请求失败，请检查网络连接后重试。';
            setAdapterNotice({ text: errMsg, error: true });
            onNotify?.(errMsg, 'error');
        } finally {
            setAdapterBusy(false);
        }
    }, [adapter, adapterBusy, ajaxEndpoint, onNotify]);

    const allPanelIds = useMemo(
        () => ['tools', ...(resources.length ? ['resources'] : []), 'auth'],
        [resources.length]
    );
    const allExpanded = allPanelIds.every(id => openPanels.includes(id));

    const copyWithFeedback = useCallback(async (key, text) => {
        const ok = await copyMcpText(text);
        window.clearTimeout(timerRef.current);
        if (ok) {
            setManualText('');
            setCopiedKey(key);
            timerRef.current = window.setTimeout(() => setCopiedKey(''), 2000);
        } else {
            setCopiedKey('');
            setManualText(text);
            requestAnimationFrame(() => {
                manualRef.current?.focus();
                manualRef.current?.select();
            });
        }
    }, []);

    const activeSnippet = snippets[activeTab] || snippets[0];

    return (
        <div className="oyiso-rest-api-docs oyiso-mcp-docs" data-oyiso-mcp-docs="" data-endpoint={endpoint}>
            {manualText ? (
                <div className="oyiso-rest-api-manual" data-mcp-copy-manual="">
                    <label htmlFor="oyiso-mcp-manual-copy">请手动复制以下内容</label>
                    <textarea ref={manualRef} id="oyiso-mcp-manual-copy" rows={6} value={manualText} readOnly />
                </div>
            ) : null}

            <div className="oyiso-rest-api-overview">
                <div className="oyiso-rest-api-overview-main">
                    <div className="oyiso-api-endpoint-line">
                        <code data-mcp-endpoint="">{endpoint}</code>
                        <SettingsTooltip content={copiedKey === 'endpoint' ? '已复制端点' : '复制端点'}>
                            <SettingsButton
                                variant="secondary"
                                size="sm"
                                iconOnly
                                className={copiedKey === 'endpoint' ? 'is-copied' : undefined}
                                data-copy-mcp-endpoint=""
                                aria-label={copiedKey === 'endpoint' ? '已复制端点' : '复制端点'}
                                onClick={() => copyWithFeedback('endpoint', endpoint)}
                            >
                                {copiedKey === 'endpoint'
                                    ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                    : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                            </SettingsButton>
                        </SettingsTooltip>
                    </div>
                    <div className="oyiso-api-overview-meta">
                        <ul>
                            <li>
                                <code data-method="POST">POST</code>
                                <span>Streamable HTTP · JSON-RPC 2.0（MCP {protocol}）</span>
                            </li>
                            <li>
                                <span
                                    className="oyiso-mcp-status-badge"
                                    data-mcp-adapter-status={adapter.status}
                                    data-tone={adapter.active ? 'success' : (adapter.installed ? 'warning' : 'neutral')}
                                >
                                    <span className="oyiso-mcp-status-dot" aria-hidden="true" />
                                    {adapter.active
                                        ? (adapter.source === 'bundled'
                                            ? (() => {
                                                const detail = [adapter.provider, adapter.version ? `v${adapter.version}` : ''].filter(Boolean).join(' · ');
                                                return detail ? `WP 适配器已内置（${detail}）` : 'WP 适配器已由其他插件提供';
                                            })()
                                            : `WP 适配器已启用${adapter.version ? ` · v${adapter.version}` : ''}`)
                                        : (adapter.installed
                                            ? `WP 适配器已安装 · 未启用${adapter.version ? `（v${adapter.version}）` : ''}`
                                            : '未安装 WP 适配器 · 独立端点运行')}
                                </span>
                            </li>
                        </ul>
                    </div>
                    {adapterNotice.text ? (
                        <p
                            className={'oyiso-mcp-adapter-notice' + (adapterNotice.error ? ' is-error' : '')}
                            data-mcp-adapter-notice=""
                            role="status"
                            aria-live="polite"
                        >
                            {adapterNotice.text}
                        </p>
                    ) : null}
                </div>
                <div className="oyiso-rest-api-overview-actions">
                    {adapter.active ? (
                        adapter.source !== 'bundled' && adapter.pluginsUrl ? (
                            <a
                                className="button button-secondary oyiso-mcp-adapter-btn is-active"
                                href={adapter.pluginsUrl}
                                data-mcp-adapter-action="manage"
                            >
                                <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
                                <span>管理 WP 适配器</span>
                            </a>
                        ) : null
                    ) : adapter.installed ? (
                        <SettingsTooltip
                            content="当前账号无权启用插件"
                            disabled={adapter.canActivate}
                            allowWhenDisabled
                        >
                            <SettingsButton
                                variant="secondary"
                                className="oyiso-mcp-adapter-btn"
                                data-mcp-adapter-action="activate"
                                disabled={adapterBusy || !adapter.canActivate || !ajaxEndpoint || !adapter.nonce}
                                onClick={() => handleAdapterAction('activate')}
                            >
                                {adapterBusy
                                    ? <LoaderCircle size={14} strokeWidth={2} className="oyiso-settings-spinner" aria-hidden="true" />
                                    : <Power size={14} strokeWidth={1.9} aria-hidden="true" />}
                                <span>{adapterBusy ? '启用中…' : '启用 WP 适配器'}</span>
                            </SettingsButton>
                        </SettingsTooltip>
                    ) : (adapter.canInstall && ajaxEndpoint && adapter.nonce ? (
                        <SettingsButton
                            variant="secondary"
                            className="oyiso-mcp-adapter-btn"
                            data-mcp-adapter-action="install"
                            disabled={adapterBusy}
                            onClick={() => handleAdapterAction('install')}
                        >
                            {adapterBusy
                                ? <LoaderCircle size={14} strokeWidth={2} className="oyiso-settings-spinner" aria-hidden="true" />
                                : <Download size={14} strokeWidth={1.9} aria-hidden="true" />}
                            <span>{adapterBusy ? '安装中…' : '安装 WP 适配器'}</span>
                        </SettingsButton>
                    ) : (
                        <SettingsTooltip content="当前环境不支持在线安装，前往官方页面获取 MCP Adapter">
                            <a
                                className="button button-secondary oyiso-mcp-adapter-btn"
                                href={adapter.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-mcp-adapter-action="download"
                            >
                                <ExternalLink size={13.5} strokeWidth={1.9} aria-hidden="true" />
                                <span>安装 WP 适配器</span>
                            </a>
                        </SettingsTooltip>
                    ))}
                    <SettingsButton
                        variant="primary"
                        className="oyiso-rest-api-copy"
                        data-copy-mcp-config=""
                        onClick={() => copyWithFeedback('config', activeSnippet.code)}
                    >
                        {copiedKey === 'config'
                            ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                            : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                        <span>{copiedKey === 'config' ? '已复制配置' : '复制配置'}</span>
                    </SettingsButton>
                </div>
            </div>

            <div className="oyiso-api-columns">
                <div className="oyiso-api-col-main">
                    <section className="oyiso-rest-api-fields">
                        <div className="oyiso-rest-api-section-head">
                            <div className="oyiso-api-section-bar">
                                <div className="oyiso-api-section-title-row">
                                    <h3>服务能力与说明</h3>
                                    <span className="oyiso-api-count-pill">
                                        {tools.length} 工具{resources.length ? ` · ${resources.length} 资源` : ''}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    className="oyiso-api-toggle-all"
                                    data-mcp-toggle-all=""
                                    onClick={() => setOpenPanels(allExpanded ? [] : allPanelIds)}
                                >
                                    {allExpanded ? '全部收起' : '全部展开'}
                                </button>
                            </div>
                        </div>

                        <div className="oyiso-rest-api-fields-card">
                            <SettingsAccordion value={openPanels} onValueChange={setOpenPanels}>
                                <SettingsAccordionItem
                                    value="tools"
                                    className="oyiso-rest-api-group"
                                    triggerClassName="oyiso-rest-api-group-trigger"
                                    data-mcp-section="tools"
                                    trigger={(
                                        <>
                                            <span className="oyiso-api-group-title-meta">
                                                <span>开放工具</span>
                                                <span className="oyiso-api-count-pill">{tools.length} 项</span>
                                            </span>
                                            <ChevronDown size={15} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                        </>
                                    )}
                                >
                                    <div className="oyiso-rest-api-group-body">
                                        <p>同时注册为 WordPress Abilities（<code>oyiso/*</code>），排除密钥、Webhook 与自定义代码。</p>
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>工具名称</th>
                                                    <th>权限</th>
                                                    <th>功能与参数</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {tools.map(tool => (
                                                    <tr key={tool.name} data-mcp-tool={tool.name}>
                                                        <td><code>{tool.name}</code></td>
                                                        <td>
                                                            <span className="oyiso-badge" data-tone={tool.readonly ? 'neutral' : 'warning'}>
                                                                {tool.readonly ? '只读' : '写入'}
                                                            </span>
                                                        </td>
                                                        <td>
                                                            <strong className="oyiso-mcp-table-title">{tool.title}</strong>
                                                            <span className="oyiso-mcp-table-desc">{tool.description}</span>
                                                            {tool.params?.length ? (
                                                                <div className="oyiso-mcp-tool-params">
                                                                    参数：{tool.params.map(param => <code key={param}>{param}</code>)}
                                                                </div>
                                                            ) : null}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </SettingsAccordionItem>

                                {resources.length ? (
                                    <SettingsAccordionItem
                                        value="resources"
                                        className="oyiso-rest-api-group"
                                        triggerClassName="oyiso-rest-api-group-trigger"
                                        data-mcp-section="resources"
                                        trigger={(
                                            <>
                                                <span className="oyiso-api-group-title-meta">
                                                    <span>只读资源</span>
                                                    <span className="oyiso-api-count-pill">{resources.length} 项</span>
                                                </span>
                                                <ChevronDown size={15} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                            </>
                                        )}
                                    >
                                        <div className="oyiso-rest-api-group-body">
                                            <table className="oyiso-mcp-resources-table">
                                                <thead>
                                                    <tr>
                                                        <th>资源 URI</th>
                                                        <th>名称</th>
                                                        <th>说明</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {resources.map(res => (
                                                        <tr key={res.uri}>
                                                            <td><code>{res.uri}</code></td>
                                                            <td>{res.title}</td>
                                                            <td>{res.description}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </SettingsAccordionItem>
                                ) : null}

                                <SettingsAccordionItem
                                    value="auth"
                                    className="oyiso-rest-api-group"
                                    triggerClassName="oyiso-rest-api-group-trigger"
                                    data-mcp-section="auth"
                                    trigger={(
                                        <>
                                            <span>认证与安全说明</span>
                                            <ChevronDown size={15} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                        </>
                                    )}
                                >
                                    <div className="oyiso-rest-api-group-body oyiso-api-note-body">
                                        <ul>
                                            <li>需要 WordPress 管理员认证（<code>manage_options</code> 权限），推荐使用 HTTPS + 应用程序密码。</li>
                                            <li>与 REST API 开关相互独立，关闭「MCP 服务接口」后独立端点与 Abilities 工具将同时停用。</li>
                                            {mcpAdapterActive && mcpAdapterEndpoint ? (
                                                <li>已检测到官方 <code>mcp-adapter</code>，本插件工具亦可通过 <code>{mcpAdapterEndpoint}</code> 发现与调用。</li>
                                            ) : adapter.installed ? (
                                                <li>已检测到本地安装 <code>mcp-adapter</code>（尚未启用），点击上方「启用 WP 适配器」即可将本插件 Abilities 接入官方适配器。</li>
                                            ) : (
                                                <li>如站点安装并启用官方 <code>mcp-adapter</code> 插件，本插件已注册的 Abilities 会自动接入，无需额外配置。</li>
                                            )}
                                        </ul>
                                        {profileUrl ? (
                                            <p className="oyiso-mcp-profile-link">
                                                <a href={profileUrl} target="_blank" rel="noopener noreferrer">
                                                    前往生成 WordPress 应用程序密码
                                                    <ExternalLink size={12.5} strokeWidth={1.9} aria-hidden="true" />
                                                </a>
                                            </p>
                                        ) : null}
                                    </div>
                                </SettingsAccordionItem>
                            </SettingsAccordion>
                        </div>
                    </section>
                </div>

                <div className="oyiso-api-col-side">
                    <section className="oyiso-api-panel">
                        <div className="oyiso-api-panel-head">
                            <h3>客户端接入配置</h3>
                        </div>
                        <SettingsSegmentedTabs
                            keyId="oyiso-mcp-client-tabs"
                            titles={snippets.map(item => item.title)}
                            ariaLabel="客户端接入方式"
                            size="sm"
                            onValueChange={(_val, idx) => setActiveTab(idx)}
                            renderPanel={(_tab, idx) => {
                                const item = snippets[idx];
                                return (
                                    <div className="oyiso-mcp-snippet-panel">
                                        <p className="oyiso-mcp-snippet-note">{item.note}</p>
                                        <VsCodeBlock
                                            code={item.code}
                                            language={item.language}
                                            filename={item.filename}
                                            copied={copiedKey === 'snippet-' + item.id}
                                            copyAttr="data-copy-mcp-snippet"
                                            onCopy={() => copyWithFeedback('snippet-' + item.id, item.code)}
                                        />
                                    </div>
                                );
                            }}
                        />
                    </section>
                </div>
            </div>
        </div>
    );
}
