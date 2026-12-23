import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import {
    Check,
    ChevronDown,
    ChevronRight,
    Copy,
    Download,
    ExternalLink,
    FileJson,
    LoaderCircle,
    RefreshCw,
    Upload,
} from 'lucide-react';
import { SettingsAccordion, SettingsAccordionItem, SettingsButton, SettingsCheckbox, SettingsTooltip } from './form-controls';
import { VsCodeBlock } from './code-editor';
import { highlightCodeHtml } from './code-highlight';

async function postAjax(url, params) {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) body.set(key, String(value));
    }
    const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body,
    });
    let json = null;
    try { json = await response.json(); } catch { /* Non-JSON response */ }
    return { ok: response.ok, json };
}

function readTextFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('无法读取所选文件，请重新选择。')));
        reader.onerror = reader.onabort = () => reject(new Error('无法读取所选文件，请重新选择。'));
        reader.readAsText(file, 'UTF-8');
    });
}

function stopFormBubble(event) {
    event.stopPropagation();
}

export function PluginBackupWidget({ data }) {
    const config = window.oyisoPluginBackup;
    const exportUrl = data?.exportUrl || '';
    const exportWithSecretsUrl = data?.exportWithSecretsUrl || exportUrl;
    const isMultisite = !!data?.isMultisite;
    const blogId = data?.blogId;

    const panelRef = useRef(null);
    const inputRef = useRef(null);
    const busyRef = useRef(false);
    const [includeSecrets, setIncludeSecrets] = useState(true);
    const [fileName, setFileName] = useState('');
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState({ message: '', state: '' });

    useEffect(() => {
        const panel = panelRef.current;
        if (!panel) return undefined;
        const stop = event => {
            if (event.target !== inputRef.current) {
                event.stopPropagation();
            }
        };
        panel.addEventListener('change', stop);
        panel.addEventListener('input', stop);
        return () => {
            panel.removeEventListener('change', stop);
            panel.removeEventListener('input', stop);
        };
    }, []);

    const activeExportUrl = includeSecrets ? exportWithSecretsUrl : exportUrl;

    const selectedFile = () => inputRef.current?.files?.[0] || null;

    function handleFileChange(event) {
        event.stopPropagation();
        const file = selectedFile();
        setStatus({ message: '', state: '' });
        if (file && config && file.size > config.maxBytes) {
            if (inputRef.current) inputRef.current.value = '';
            setFileName('');
            setStatus({ message: '备份文件不得超过 2 MB。', state: 'is-error' });
            return;
        }
        setFileName(file ? file.name : '');
    }

    function handleRemove() {
        if (inputRef.current) inputRef.current.value = '';
        setFileName('');
        setStatus({ message: '', state: '' });
    }

    async function handleImport() {
        const file = selectedFile();
        if (!config || busyRef.current || !file) return;
        busyRef.current = true;
        setBusy(true);
        setStatus({ message: '正在读取备份…', state: '' });
        let restored = false;
        try {
            if (file.size > config.maxBytes) throw new Error('备份文件不得超过 2 MB。');
            const json = (await readTextFile(file)).replace(/^\uFEFF/, '');
            let payload;
            try { payload = JSON.parse(json); } catch { throw new Error('所选文件不是有效的 JSON 备份。'); }
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                throw new Error('所选文件不是有效的 JSON 备份。');
            }
            const hasSecretsInBackup = payload.secrets_redacted === false || Array.isArray(payload.agent_connections);
            const confirmDesc = hasSecretsInBackup
                ? '恢复配置将覆盖当前插件设置、密钥与 AI 模型连接，确定继续吗？'
                : '恢复配置将覆盖当前插件设置（保留站点现有密钥），确定继续吗？';
            const confirmed = typeof window.oyisoSettingsConfirm === 'function'
                ? await window.oyisoSettingsConfirm({
                    title: '恢复插件配置？',
                    description: confirmDesc,
                    confirmLabel: '确认恢复',
                    danger: true,
                })
                : window.confirm(confirmDesc);
            if (!confirmed) {
                setStatus({ message: '', state: '' });
                return;
            }
            setStatus({ message: '正在恢复配置，请稍候…', state: '' });
            const { ok, json: result } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_plugin_backup_import',
                nonce: config.nonce,
                backup: json,
            });
            const message = typeof result?.data?.message === 'string' ? result.data.message : '';
            if (!ok || result?.success !== true) {
                throw new Error(message || '恢复失败，请稍后重试。');
            }
            restored = true;
            document.dispatchEvent(new Event('oyiso-settings-restored'));
            setStatus({ message: message || '插件配置已恢复，正在刷新页面。', state: 'is-success' });
            window.setTimeout(() => window.location.reload(), 800);
        } catch (error) {
            setStatus({
                message: typeof error?.message === 'string' ? error.message : '恢复失败，请稍后重试。',
                state: 'is-error',
            });
        } finally {
            busyRef.current = restored;
            setBusy(restored);
        }
    }

    return (
        <div
            ref={panelRef}
            className="oyiso-plugin-backup-panel"
            onChange={stopFormBubble}
            onInput={stopFormBubble}
            onKeyPress={stopFormBubble}
        >
            <p className="description">备份当前已保存的插件配置。文件直接下载到您的设备，站点不保留备份副本。</p>
            <div className="oyiso-backup-actions">
                <section className="oyiso-backup-card" aria-labelledby="oyiso-backup-export-title">
                    <div className="oyiso-backup-card-head">
                        <span className="oyiso-backup-card-icon oyiso-backup-card-icon--export" aria-hidden="true">
                            <Download size={16} strokeWidth={1.9} />
                        </span>
                        <div>
                            <h3 id="oyiso-backup-export-title">下载备份</h3>
                            <p className="description">导出配置为 JSON 文件并直接下载到本地，适合换站迁移。</p>
                        </div>
                    </div>
                    <label className="oyiso-backup-option" htmlFor="oyiso-plugin-backup-include-secrets">
                        <SettingsCheckbox
                            id="oyiso-plugin-backup-include-secrets"
                            checked={includeSecrets}
                            onCheckedChange={next => setIncludeSecrets(Boolean(next))}
                        />
                        <span>包含密钥与 AI 模型连接</span>
                    </label>
                    <div className="oyiso-backup-card-footer">
                        <a className="button button-secondary" href={activeExportUrl} id="oyiso-plugin-backup-export">
                            <Download size={14} strokeWidth={1.8} aria-hidden="true" />
                            下载配置备份
                        </a>
                    </div>
                </section>
                <section className="oyiso-backup-card" aria-labelledby="oyiso-backup-import-title">
                    <div className="oyiso-backup-card-head">
                        <span className="oyiso-backup-card-icon oyiso-backup-card-icon--import" aria-hidden="true">
                            <Upload size={16} strokeWidth={1.9} />
                        </span>
                        <div>
                            <h3 id="oyiso-backup-import-title">恢复配置</h3>
                            <p className="description">选择 JSON 配置备份，最大 2 MB。恢复将覆盖当前插件设置。</p>
                        </div>
                    </div>
                    <input
                        ref={inputRef}
                        type="file"
                        id="oyiso-plugin-backup-file"
                        accept=".json,application/json"
                        disabled={busy}
                        hidden
                        onChange={handleFileChange}
                    />
                    <Collapsible.Root open={Boolean(fileName)}>
                        <Collapsible.Panel className="oyiso-settings-collapsible" id="oyiso-plugin-backup-file-meta" keepMounted>
                            <div className="oyiso-settings-collapsible-clip">
                                <div className="oyiso-backup-selected-wrap">
                                    <div className="oyiso-backup-selected">
                                        <FileJson size={14} strokeWidth={1.8} aria-hidden="true" />
                                        <span id="oyiso-plugin-backup-file-name">{fileName}</span>
                                        <button
                                            type="button"
                                            className="button-link"
                                            id="oyiso-plugin-backup-file-remove"
                                            aria-label="取消选择文件"
                                            disabled={busy}
                                            onClick={handleRemove}
                                        >
                                            取消选择
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </Collapsible.Panel>
                    </Collapsible.Root>
                    <div className="oyiso-backup-card-footer oyiso-backup-import-actions">
                        <SettingsButton
                            id="oyiso-plugin-backup-choose"
                            disabled={busy}
                            onClick={() => inputRef.current?.click()}
                        >
                            <Upload size={14} strokeWidth={1.8} aria-hidden="true" />
                            选择 JSON 文件
                        </SettingsButton>
                        <SettingsButton
                            variant="primary"
                            id="oyiso-plugin-backup-import"
                            disabled={busy || !fileName}
                            onClick={handleImport}
                        >
                            {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                            恢复配置
                        </SettingsButton>
                    </div>
                </section>
            </div>
            {isMultisite ? (
                <p className="description">当前站点 ID：{String(blogId ?? '')}。备份与恢复仅作用于当前站点。</p>
            ) : null}
            <p id="oyiso-plugin-backup-status" className={status.state} role="status" aria-live="polite">
                {status.message}
            </p>
        </div>
    );
}

function forceNavigate(url) {
    if (!url) return;
    const win = window.top || window;
    const target = new URL(url, win.location.href);
    const current = new URL(win.location.href);
    const samePage = current.origin === target.origin
        && current.pathname === target.pathname
        && current.search === target.search;
    if (samePage) {
        win.history.replaceState(null, '', target.toString());
        win.location.reload();
        return;
    }
    win.location.href = target.toString();
}

function syncAdminBarDot(payload) {
    const link = document.querySelector('#wp-admin-bar-oyiso > a');
    if (!link) return;
    link.querySelectorAll('.oyiso-admin-bar-update-dot').forEach(dot => dot.remove());
    if (payload?.show) {
        const dot = document.createElement('span');
        dot.className = 'oyiso-admin-bar-update-dot';
        link.appendChild(dot);
    }
}

export function PluginUpdateWidget({ data }) {
    const config = window.oyisoPluginUpdate || {};
    const labels = config.labels || {};

    const [comparison, setComparison] = useState(() => data?.comparison || {
        state: 'unknown',
        label: '等待检查',
        current: '',
        latest: '',
        published: '',
        failed: false,
    });
    const [statusInfo, setStatusInfo] = useState(() => data?.status || {
        text: '尚未检查 GitHub 更新。',
        tone: 'neutral',
    });
    const [actionInfo, setActionInfo] = useState(() => data?.action || {
        hasUpdate: false,
        upgradeUrl: '',
        disabledReason: '',
    });
    const [historyState, setHistoryState] = useState(() => data?.history || {
        releases: null,
        error: '',
        needsLoad: true,
    });
    const [checking, setChecking] = useState(false);
    const [historyBusy, setHistoryBusy] = useState(false);

    const historyBusyRef = useRef(false);
    const refreshPendingRef = useRef(false);
    const autoSyncedRef = useRef(false);
    const historyStateRef = useRef(historyState);
    historyStateRef.current = historyState;

    const hasAvailableUpdate = comparison.state === 'available';

    const applySyncedPayload = useCallback(payload => {
        if (!payload || typeof payload !== 'object') return;
        if (payload.comparison) setComparison(payload.comparison);
        if (payload.status) setStatusInfo(payload.status);
        if (payload.action) setActionInfo(payload.action);
        if (payload.headerBadge) {
            syncAdminBarDot(payload.headerBadge);
            document.dispatchEvent(new CustomEvent('oyiso-plugin-update-badge', { detail: payload.headerBadge }));
        }
    }, []);

    const loadHistory = useCallback(async (force = false) => {
        if (!config.ajaxUrl) return;
        if (historyBusyRef.current) {
            refreshPendingRef.current = refreshPendingRef.current || force;
            return;
        }
        if (!force && !historyStateRef.current?.needsLoad) return;

        historyBusyRef.current = true;
        setHistoryBusy(true);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_plugin_update_history',
                nonce: config.nonce,
            });
            if (ok && json?.success && json?.data) {
                if (json.data.history) setHistoryState(json.data.history);
                applySyncedPayload(json.data);
                return;
            }
            setHistoryState(prev => ({
                releases: prev.releases,
                error: '暂时无法获取更新记录，请稍后重试。',
                needsLoad: false,
            }));
        } catch {
            setHistoryState(prev => ({
                releases: prev.releases,
                error: '暂时无法获取更新记录，请稍后重试。',
                needsLoad: false,
            }));
        } finally {
            historyBusyRef.current = false;
            setHistoryBusy(false);
            if (refreshPendingRef.current) {
                refreshPendingRef.current = false;
                loadHistory(true);
            }
        }
    }, [applySyncedPayload, config.ajaxUrl, config.nonce]);

    useEffect(() => {
        if (config.headerBadge) syncAdminBarDot(config.headerBadge);
        const triggerOpenRefresh = () => {
            const shouldForce = !autoSyncedRef.current;
            autoSyncedRef.current = true;
            loadHistory(shouldForce);
        };
        const onSection = event => {
            if (event.detail === 'oyiso-update') triggerOpenRefresh();
        };
        const onSynced = event => {
            const detail = event.detail;
            if (!detail) return;
            if (detail.checking) {
                setStatusInfo({ text: labels.checking || '正在检查 GitHub 更新…', tone: 'neutral' });
                setActionInfo({ hasUpdate: false, upgradeUrl: '', disabledReason: '' });
                return;
            }
            applySyncedPayload(detail);
            if (detail.reloadHistory) loadHistory(true);
        };
        document.addEventListener('oyiso-settings-section', onSection);
        document.addEventListener('oyiso-plugin-update-synced', onSynced);
        if (location.hash === '#tab=oyiso-update') triggerOpenRefresh();
        return () => {
            document.removeEventListener('oyiso-settings-section', onSection);
            document.removeEventListener('oyiso-plugin-update-synced', onSynced);
        };
    }, [applySyncedPayload, config.headerBadge, labels.checking, loadHistory]);

    async function handleCheck() {
        if (!config.ajaxUrl || checking) return;
        setChecking(true);
        setActionInfo({ hasUpdate: false, upgradeUrl: '', disabledReason: '' });
        setStatusInfo({ text: labels.checking || '正在检查 GitHub 更新…', tone: 'neutral' });
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_plugin_update_check',
                nonce: config.nonce,
            });
            if (ok && json?.success && json?.data) {
                applySyncedPayload(json.data);
                return;
            }
            setStatusInfo({
                text: json?.data?.message || labels.error || '检查失败，请稍后重试。',
                tone: 'error',
            });
        } catch {
            setStatusInfo({ text: labels.error || '检查失败，请稍后重试。', tone: 'error' });
        } finally {
            setChecking(false);
            loadHistory(true);
        }
    }

    async function handleUpgradeClick(event) {
        event.preventDefault();
        if (!actionInfo.upgradeUrl) return;
        const confirmed = typeof window.oyisoSettingsConfirm === 'function'
            ? await window.oyisoSettingsConfirm({
                title: '立即更新插件？',
                description: labels.confirmUpdate || '确定立即更新插件吗？建议先备份插件数据。',
                confirmLabel: '立即更新',
                danger: false,
            })
            : window.confirm(labels.confirmUpdate || '确定立即更新插件吗？建议先备份插件数据。');
        if (confirmed) forceNavigate(actionInfo.upgradeUrl);
    }

    const releases = Array.isArray(historyState?.releases) ? historyState.releases : null;
    const isHistoryLoading = checking || historyBusy;

    return (
        <div className="oyiso-plugin-update-panel">
            <div id="oyiso-plugin-update-comparison">
                <div className={'oyiso-update-overview-wrap' + (hasAvailableUpdate ? ' has-update' : '')}>
                    {hasAvailableUpdate ? (
                        <>
                            <span className="oyiso-update-glow-aura" aria-hidden="true">
                                <span className="oyiso-update-glow-full">
                                    <span className="oyiso-update-glow-flow" />
                                </span>
                            </span>
                            <span className="oyiso-update-glow-rim" aria-hidden="true">
                                <span className="oyiso-update-glow-full">
                                    <span className="oyiso-update-glow-flow" />
                                </span>
                            </span>
                        </>
                    ) : null}
                    <section className={'oyiso-update-overview' + (hasAvailableUpdate ? ' has-update' : '')} data-state={comparison.state || 'unknown'} aria-label="版本对比">
                    <div className="oyiso-update-overview-main">
                        <div className="oyiso-update-overview-body">
                            <div className="oyiso-update-compare">
                                <div className="oyiso-update-ver oyiso-update-ver--current">
                                    <span className="oyiso-update-ver-label">
                                        <span>当前版本</span>
                                        <span className={'oyiso-update-state oyiso-update-state--' + (comparison.state || 'unknown')}>
                                            {comparison.label || '等待检查'}
                                        </span>
                                    </span>
                                    <strong className={!comparison.current ? 'is-placeholder' : undefined}>
                                        {comparison.current ? 'v' + comparison.current : '未知'}
                                    </strong>
                                </div>
                                <span className="oyiso-update-ver-sep" aria-hidden="true" />
                                <div className="oyiso-update-ver oyiso-update-ver--latest">
                                    <span className="oyiso-update-ver-label">
                                        <span>最新版本</span>
                                        {comparison.published ? <span className="oyiso-update-ver-date">{comparison.published}</span> : null}
                                    </span>
                                    <strong className={!comparison.latest ? 'is-placeholder' : undefined}>
                                        {comparison.latest ? 'v' + comparison.latest : (comparison.failed ? '获取失败' : '尚未检查')}
                                    </strong>
                                </div>
                            </div>
                            <div
                                id="oyiso-plugin-update-status"
                                className={statusInfo.tone && statusInfo.tone !== 'neutral' ? 'is-' + statusInfo.tone : undefined}
                                role="status"
                            >
                                {statusInfo.text ? <p>{statusInfo.text}</p> : null}
                                {statusInfo.meta ? <p className="oyiso-update-status-meta">{statusInfo.meta}</p> : null}
                            </div>
                        </div>
                        <div className="oyiso-update-controls">
                            <div className="oyiso-update-actions">
                                <SettingsButton
                                    variant="secondary"
                                    id="oyiso-plugin-update-check"
                                    disabled={isHistoryLoading}
                                    onClick={handleCheck}
                                >
                                    <RefreshCw size={13} strokeWidth={1.8} className={isHistoryLoading ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                                    {isHistoryLoading ? '检查中…' : '检查更新'}
                                </SettingsButton>
                                <span id="oyiso-plugin-update-action">
                                    {actionInfo.hasUpdate ? (
                                        actionInfo.upgradeUrl ? (
                                            <a
                                                className="button button-primary oyiso-plugin-update-now"
                                                href={actionInfo.upgradeUrl}
                                                onClick={handleUpgradeClick}
                                            >
                                                立即更新
                                            </a>
                                        ) : (
                                            <span className="oyiso-update-disabled-wrap">
                                                <SettingsButton variant="primary" disabled>立即更新</SettingsButton>
                                                <span className="oyiso-update-disabled-hint">{actionInfo.disabledReason}</span>
                                            </span>
                                        )
                                    ) : null}
                                </span>
                            </div>
                        </div>
                    </div>
                    <div className="oyiso-update-footer">
                        <p className="oyiso-update-manual-note">
                            手动更新时，请下载 Release 安装包，并保留插件目录名 <code>wp-plugin-oyiso/</code>。
                        </p>
                        <a
                            className="oyiso-update-repository"
                            href="https://github.com/kannafay/wp-plugin-oyiso"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            GitHub 仓库
                            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                        </a>
                    </div>
                    </section>
                </div>
            </div>

            <div className="oyiso-update-history-heading">
                <div>
                    <div className="oyiso-update-history-title-row">
                        <h3>更新记录</h3>
                        {isHistoryLoading ? (
                            <span className="oyiso-update-history-loading-pill" role="status" aria-live="polite">
                                <LoaderCircle size={12} className="oyiso-settings-spinner" aria-hidden="true" />
                                加载中…
                            </span>
                        ) : null}
                    </div>
                    <p>来自 GitHub Releases，显示最近的 10 个正式版本</p>
                </div>
                <a
                    href="https://github.com/kannafay/wp-plugin-oyiso/releases"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    查看全部
                    <ExternalLink size={12.5} strokeWidth={1.8} aria-hidden="true" />
                </a>
            </div>

            <div
                id="oyiso-plugin-update-history"
                className={isHistoryLoading && releases ? 'is-loading' : undefined}
                aria-busy={isHistoryLoading ? 'true' : 'false'}
            >
                {historyState?.error ? (
                    <p className="oyiso-update-history-error" role="status">
                        {historyState.error}{' '}
                        <SettingsButton
                            variant="link"
                            className="oyiso-update-history-retry"
                            disabled={historyBusy}
                            onClick={() => loadHistory(true)}
                        >
                            重新获取
                        </SettingsButton>
                    </p>
                ) : null}

                {releases === null ? (
                    !historyState?.error ? (
                        <div className="oyiso-update-history-skeleton" role="status" aria-label="正在获取更新记录">
                            {[0, 1, 2, 3].map(index => (
                                <div key={index} className="oyiso-update-skeleton-row">
                                    <span className="oyiso-update-skeleton-bar oyiso-update-skeleton-ver" />
                                    {index === 0 ? <span className="oyiso-update-skeleton-bar oyiso-update-skeleton-tag" /> : null}
                                    <span className="oyiso-update-skeleton-bar oyiso-update-skeleton-date" />
                                </div>
                            ))}
                        </div>
                    ) : null
                ) : releases.length === 0 ? (
                    <p className="oyiso-update-history-empty">仓库暂无正式版本的更新记录。</p>
                ) : (
                    <SettingsAccordion
                        defaultValue={[releases[0].tag || releases[0].version]}
                    >
                        {releases.map(release => {
                            const key = release.tag || release.version;
                            return (
                                <SettingsAccordionItem
                                    key={key}
                                    value={key}
                                    className="oyiso-update-release"
                                    triggerClassName="oyiso-update-release-trigger"
                                    trigger={(
                                        <>
                                            <ChevronRight size={15} strokeWidth={2} className="oyiso-update-release-chevron oyiso-settings-disclosure-chevron-right" aria-hidden="true" />
                                            <strong>v{release.version}</strong>
                                            {release.isLatest ? <span className="oyiso-update-release-badge">最新</span> : null}
                                            {release.isCurrent ? <span className="oyiso-update-release-badge oyiso-update-release-badge--installed">当前安装</span> : null}
                                            <span className="oyiso-update-release-date">{release.date}</span>
                                        </>
                                    )}
                                >
                                    <div className="oyiso-update-release-body">
                                        <div className="oyiso-update-release-notes">
                                            {release.body || '此版本未提供更新说明。'}
                                        </div>
                                        <a href={release.url} target="_blank" rel="noopener noreferrer">
                                            在 GitHub 查看此版本
                                            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                                        </a>
                                    </div>
                                </SettingsAccordionItem>
                            );
                        })}
                    </SettingsAccordion>
                )}
            </div>
        </div>
    );
}

function splitAtHeading(elements, tagName) {
    const sections = [[]];
    for (const element of elements) {
        if (element.tagName === tagName) sections.push([]);
        sections.at(-1).push(element);
    }
    return sections;
}

function nodesHtml(nodes) {
    const container = document.createElement('div');
    container.append(...nodes);
    return container.innerHTML;
}

function parseMarkdownReference(markdown, liveEndpoint = '') {
    if (typeof window.markdownit !== 'function') return null;
    const template = document.createElement('template');
    template.innerHTML = window.markdownit({
        html: false,
        highlight: (str, lang) => (lang ? highlightCodeHtml(str, lang) : ''),
    }).render(markdown);

    const [overviewNodes, ...sections] = splitAtHeading(template.content.children, 'H3');
    const overview = document.createElement('div');
    overview.append(...overviewNodes);
    for (const method of overview.querySelectorAll('li > code:first-child')) {
        method.dataset.method = method.textContent;
    }

    let endpointDisplay = liveEndpoint;
    const firstPara = overview.querySelector(':scope > p:first-child');
    if (firstPara && firstPara.querySelector('code')) {
        if (!endpointDisplay) endpointDisplay = firstPara.querySelector('code').textContent || '';
        firstPara.remove();
    }

    const fieldSections = [];
    const exampleSections = [];

    for (const [title, ...body] of sections) {
        const [introduction, ...groups] = splitAtHeading(body, 'H4');
        if (groups.length === 0) {
            const preNode = introduction.find(node => node.tagName === 'PRE');
            exampleSections.push({
                title: title.textContent,
                bodyHtml: nodesHtml(introduction),
                codeText: preNode ? preNode.textContent.trim() : '',
            });
            continue;
        }
        fieldSections.push({
            title: title.textContent,
            introHtml: nodesHtml(introduction),
            groups: groups.map(([heading, ...reference], index) => ({
                id: `${title.textContent}-${index}`,
                title: heading.textContent,
                html: nodesHtml(reference),
            })),
        });
    }

    return {
        endpointDisplay,
        overviewMetaHtml: overview.innerHTML,
        fieldSections,
        exampleSections,
    };
}

async function copyRestPromptText(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to selection fallback on HTTP sites or denied clipboard permission.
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

export function RestApiDocsWidget({ data }) {
    const markdown = String(data?.markdown || '').trim();
    const endpoint = String(data?.endpoint || '');
    const missing = !!data?.missing || !markdown;

    const manualFieldRef = useRef(null);
    const resetTimerRef = useRef(0);
    const quickCopyTimerRef = useRef(0);

    const [copied, setCopied] = useState(false);
    const [copiedQuickKey, setCopiedQuickKey] = useState('');
    const [manualVisible, setManualVisible] = useState(false);
    const [statusText, setStatusText] = useState('');
    const [openGroups, setOpenGroups] = useState([]);
    const [markdownReady, setMarkdownReady] = useState(() => typeof window.markdownit === 'function');

    useEffect(() => {
        if (markdownReady || missing) return undefined;
        const check = () => {
            if (typeof window.markdownit === 'function') {
                setMarkdownReady(true);
            }
        };
        check();
        window.addEventListener('load', check);
        return () => window.removeEventListener('load', check);
    }, [markdownReady, missing]);

    const parsed = useMemo(
        () => (missing || !markdownReady ? null : parseMarkdownReference(markdown, endpoint)),
        [markdown, missing, endpoint, markdownReady]
    );
    const allGroupIds = useMemo(
        () => (parsed ? parsed.fieldSections.flatMap(section => section.groups.map(group => group.id)) : []),
        [parsed]
    );
    const allExpanded = allGroupIds.length > 0 && allGroupIds.every(id => openGroups.includes(id));

    const codeExampleSections = useMemo(
        () => (parsed ? parsed.exampleSections.filter(section => section.codeText) : []),
        [parsed]
    );
    const noteExampleSections = useMemo(
        () => (parsed ? parsed.exampleSections.filter(section => !section.codeText) : []),
        [parsed]
    );

    const copyQuick = useCallback(async (key, text) => {
        if (!text) return;
        const ok = await copyRestPromptText(text);
        if (!ok) return;
        window.clearTimeout(quickCopyTimerRef.current);
        setCopiedQuickKey(key);
        quickCopyTimerRef.current = window.setTimeout(() => setCopiedQuickKey(''), 1800);
    }, []);

    const prompt = useMemo(() => [
        '请根据下面的接口说明，帮我查询或修改橘子猫头插件设置。',
        `本站接口 ${endpoint}`,
        '先用 GET 查看当前设置。修改时只提交我明确指定的字段和值。若没有已授权的连接，请给出请求示例。文档中的示例用于说明格式。',
        '',
        '## 设置 REST API',
        markdown,
        '',
        '## 我的需求',
        '',
    ].join('\n'), [endpoint, markdown]);

    const copyPrompt = useCallback(async (fromOverview = false) => {
        const ok = await copyRestPromptText(prompt);
        if (fromOverview) {
            if (ok) {
                document.dispatchEvent(new CustomEvent('oyiso-settings-notice', { detail: '已复制接口文档，可以粘贴给 AI。' }));
            } else {
                document.dispatchEvent(new CustomEvent('oyiso-settings-navigate', { detail: 'rest-api', cancelable: true }));
            }
        }
        window.clearTimeout(resetTimerRef.current);
        setManualVisible(!ok);
        setCopied(ok);
        setStatusText(ok ? '已复制，可以粘贴给 AI。' : '请手动复制选中的说明。');
        if (ok) {
            resetTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
        } else {
            requestAnimationFrame(() => {
                manualFieldRef.current?.focus();
                manualFieldRef.current?.select();
            });
        }
    }, [prompt]);

    useEffect(() => {
        if (missing) return;
        const onOverviewCopy = () => copyPrompt(true);
        document.addEventListener('oyiso-rest-api-copy', onOverviewCopy);
        return () => {
            document.removeEventListener('oyiso-rest-api-copy', onOverviewCopy);
            window.clearTimeout(resetTimerRef.current);
            window.clearTimeout(quickCopyTimerRef.current);
        };
    }, [copyPrompt, missing]);

    if (missing) {
        return <p>找不到 REST API 说明，请检查插件目录中的 src/admin/rest-api-docs.md。</p>;
    }

    return (
        <div className="oyiso-rest-api-docs" data-oyiso-rest-api-docs="" data-endpoint={endpoint}>
            <div className="oyiso-rest-api-manual" data-copy-manual="" hidden={!manualVisible}>
                <label htmlFor="oyiso-rest-api-prompt">请手动复制给 AI</label>
                <textarea ref={manualFieldRef} id="oyiso-rest-api-prompt" rows={5} value={prompt} readOnly />
            </div>
            <div data-rest-api-content="">
                {parsed ? (
                    <>
                        <div className="oyiso-rest-api-overview">
                            <div className="oyiso-rest-api-overview-main">
                                {parsed.endpointDisplay ? (
                                    <div className="oyiso-api-endpoint-line">
                                        <code data-rest-endpoint="">{parsed.endpointDisplay}</code>
                                        <SettingsTooltip content={copiedQuickKey === 'endpoint' ? '已复制端点' : '复制端点'}>
                                            <SettingsButton
                                                variant="secondary"
                                                size="sm"
                                                iconOnly
                                                className={copiedQuickKey === 'endpoint' ? 'is-copied' : undefined}
                                                data-copy-rest-endpoint=""
                                                aria-label={copiedQuickKey === 'endpoint' ? '已复制端点' : '复制端点'}
                                                onClick={() => copyQuick('endpoint', parsed.endpointDisplay)}
                                            >
                                                {copiedQuickKey === 'endpoint'
                                                    ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                                    : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                                            </SettingsButton>
                                        </SettingsTooltip>
                                    </div>
                                ) : null}
                                <div className="oyiso-api-overview-meta" dangerouslySetInnerHTML={{ __html: parsed.overviewMetaHtml }} />
                            </div>
                            <div className="oyiso-rest-api-overview-actions">
                                <SettingsButton
                                    variant="primary"
                                    className="oyiso-rest-api-copy"
                                    data-copy-prompt=""
                                    onClick={() => copyPrompt(false)}
                                >
                                    {copied
                                        ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                        : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                                    <span data-copy-label="">{copied ? '已复制' : '复制给 AI'}</span>
                                </SettingsButton>
                                <span className="screen-reader-text" role="status" data-copy-status="">{statusText}</span>
                            </div>
                        </div>
                        <div className="oyiso-api-columns">
                            <div className="oyiso-api-col-main">
                                {parsed.fieldSections.map(section => (
                                    <section key={section.title} className="oyiso-rest-api-fields">
                                        <div className="oyiso-rest-api-section-head">
                                            <div className="oyiso-api-section-bar">
                                                <div className="oyiso-api-section-title-row">
                                                    <h3>{section.title}</h3>
                                                    <span className="oyiso-api-count-pill">{section.groups.length} 分组</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    className="oyiso-api-toggle-all"
                                                    data-rest-api-toggle-all=""
                                                    onClick={() => setOpenGroups(allExpanded ? [] : allGroupIds)}
                                                >
                                                    {allExpanded ? '全部收起' : '全部展开'}
                                                </button>
                                            </div>
                                            {section.introHtml ? <div className="oyiso-rest-api-section-intro" dangerouslySetInnerHTML={{ __html: section.introHtml }} /> : null}
                                        </div>
                                        <div className="oyiso-rest-api-fields-card">
                                            <SettingsAccordion value={openGroups} onValueChange={setOpenGroups}>
                                                {section.groups.map(group => (
                                                    <SettingsAccordionItem
                                                        key={group.id}
                                                        value={group.id}
                                                        className="oyiso-rest-api-group"
                                                        triggerClassName="oyiso-rest-api-group-trigger"
                                                        data-rest-api-group=""
                                                        trigger={(
                                                            <>
                                                                <span>{group.title}</span>
                                                                <ChevronDown size={15} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                                            </>
                                                        )}
                                                    >
                                                        <div className="oyiso-rest-api-group-body" dangerouslySetInnerHTML={{ __html: group.html }} />
                                                    </SettingsAccordionItem>
                                                ))}
                                            </SettingsAccordion>
                                        </div>
                                    </section>
                                ))}

                                {noteExampleSections.length ? (
                                    <div className="oyiso-rest-api-fields-card oyiso-api-notes-card">
                                        <SettingsAccordion defaultValue={[]}>
                                            {noteExampleSections.map((section, idx) => (
                                                <SettingsAccordionItem
                                                    key={section.title}
                                                    value={`note-${idx}`}
                                                    className="oyiso-rest-api-group"
                                                    triggerClassName="oyiso-rest-api-group-trigger"
                                                    trigger={(
                                                        <>
                                                            <span>{section.title}</span>
                                                            <ChevronDown size={15} strokeWidth={1.9} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                                                        </>
                                                    )}
                                                >
                                                    <div className="oyiso-rest-api-group-body oyiso-api-note-body" dangerouslySetInnerHTML={{ __html: section.bodyHtml }} />
                                                </SettingsAccordionItem>
                                            ))}
                                        </SettingsAccordion>
                                    </div>
                                ) : null}
                            </div>

                            {codeExampleSections.length ? (
                                <div className="oyiso-api-col-side">
                                    {codeExampleSections.map((section, idx) => {
                                        const copyKey = `example-${idx}`;
                                        return (
                                            <section key={section.title} className="oyiso-api-panel">
                                                <div className="oyiso-api-panel-head">
                                                    <h3>{section.title}</h3>
                                                </div>
                                                <VsCodeBlock
                                                    code={section.codeText}
                                                    language="json"
                                                    filename="patch-settings.json"
                                                    copied={copiedQuickKey === copyKey}
                                                    onCopy={() => copyQuick(copyKey, section.codeText)}
                                                />
                                            </section>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>
                    </>
                ) : (
                    <>
                        <div className="oyiso-rest-api-fallback-bar">
                            <SettingsButton
                                variant="primary"
                                className="oyiso-rest-api-copy"
                                data-copy-prompt=""
                                onClick={() => copyPrompt(false)}
                            >
                                {copied
                                    ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                    : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                                <span data-copy-label="">{copied ? '已复制' : '复制给 AI'}</span>
                            </SettingsButton>
                            <span className="screen-reader-text" role="status" data-copy-status="">{statusText}</span>
                        </div>
                        <pre className="oyiso-rest-api-source">{markdown}</pre>
                    </>
                )}
            </div>
        </div>
    );
}
