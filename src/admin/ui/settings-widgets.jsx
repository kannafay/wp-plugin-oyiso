import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import { Toast } from '@base-ui/react/toast';
import {
    Check,
    CircleAlert,
    CircleCheck,
    CircleX,
    Copy,
    ExternalLink,
    Eye,
    FolderOpen,
    LoaderCircle,
    RefreshCw,
    Send,
    ShieldCheck,
    TriangleAlert,
    X,
} from 'lucide-react';
import { SettingsButton, SettingsCheckbox, SettingsEmptyState, SettingsInput, SettingsTooltip } from './form-controls';
import { OverlayScrollBox } from './scrollbar';

function useNotifyToast() {
    const manager = Toast.useToastManager();
    return (title, type = 'success', description = '') => {
        if (!title) return;
        manager?.add?.({
            title,
            description: description || undefined,
            type,
            timeout: type === 'error' ? 4800 : 3200,
        });
    };
}

async function postAjax(url, params, timeoutMs = 0) {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) body.set(key, String(value));
    }
    const controller = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;
    try {
        const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            body,
            signal: controller?.signal,
        });
        let json = null;
        try { json = await response.json(); } catch { /* Non-JSON response */ }
        return { ok: response.ok, json };
    } finally {
        if (timer) window.clearTimeout(timer);
    }
}

function responseMessage(json, fallback) {
    return json?.data?.message || fallback;
}

async function copyText(value) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(value);
            return true;
        } catch {
            // Fall through to legacy execCommand for HTTP/local environments.
        }
    }
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-10000px;top:0;opacity:0;';
    document.body.appendChild(area);
    area.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } finally { area.remove(); }
    return copied;
}

function RenderServiceCheckWidget() {
    const config = window.oyisoRenderServiceCheck || {};
    const labels = config.labels || {};
    const [busyAction, setBusyAction] = useState('');
    const notify = useNotifyToast();

    async function runCheck(action, extra = {}) {
        if (!config.ajaxUrl || busyAction) return;
        setBusyAction(action);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action,
                nonce: config.nonce,
                ...extra,
            });
            if (ok && json?.success) {
                notify(responseMessage(json, '检测成功。'), 'success');
                return;
            }
            notify(responseMessage(json, labels.error || '检测失败，请稍后重试。'), 'error');
        } catch {
            notify(labels.error || '检测失败，请稍后重试。', 'error');
        } finally {
            setBusyAction('');
        }
    }

    function handleKeyCheck() {
        const input = document.querySelector('[name="oyiso[woo_new_order_email_render_api_key]"]');
        const apiKey = String(input?.value || '').trim();
        if (!apiKey) {
            notify(labels.keyMissing || '请先填写渲染服务 Key。', 'error');
            return;
        }
        runCheck('oyiso_check_render_api_key', { apiKey });
    }

    return (
        <div className="oyiso-render-service-checks">
            <div className="oyiso-btn-group" role="group" aria-label="渲染服务检测">
                <SettingsButton
                    variant="secondary"
                    id="oyiso-check-render-service"
                    disabled={!!busyAction}
                    onClick={() => runCheck('oyiso_check_render_service')}
                >
                    {busyAction === 'oyiso_check_render_service' ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                    {busyAction === 'oyiso_check_render_service' ? (labels.checking || '检测中…') : '检测服务可用性'}
                </SettingsButton>
                <SettingsButton
                    variant="secondary"
                    id="oyiso-check-render-api-key"
                    disabled={!!busyAction}
                    onClick={handleKeyCheck}
                >
                    {busyAction === 'oyiso_check_render_api_key' ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                    {busyAction === 'oyiso_check_render_api_key' ? (labels.checking || '检测中…') : '检测密钥正确性'}
                </SettingsButton>
            </div>
        </div>
    );
}

function WeComTestWidget({ scope }) {
    const config = window.oyisoWeComTest || {};
    const [busy, setBusy] = useState(false);
    const wrapRef = useRef(null);
    const notify = useNotifyToast();

    async function handleTest() {
        if (!config.ajaxUrl || busy) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const input = (scope && document.querySelector(`[name="${CSS.escape(scope + '[wecom_webhook_key]')}"]`))
            || item?.querySelector('input[name$="[wecom_webhook_key]"]');
        const key = String(input?.value || '').trim();
        if (!key) {
            notify('请先填写 Webhook Key。', 'error');
            return;
        }
        setBusy(true);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_test_wecom_webhook',
                nonce: config.nonce,
                key,
            });
            if (ok && json?.success) {
                notify(responseMessage(json, '测试消息已发送。'), 'success');
                return;
            }
            notify(responseMessage(json, '测试发送失败。'), 'error');
        } catch {
            notify('测试发送失败。', 'error');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div ref={wrapRef} className="oyiso-render-service-checks">
            <SettingsButton
                variant="secondary"
                className="oyiso-wecom-test-button"
                disabled={busy}
                onClick={handleTest}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '发送中…' : '发送测试消息'}
            </SettingsButton>
        </div>
    );
}

function TelegramScreenshotTestWidget({ scope }) {
    const config = window.oyisoTelegramScreenshotTest || {};
    const wrapRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const notify = useNotifyToast();

    async function handleTest() {
        if (busy || !config.ajaxUrl || !config.nonce) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const tokenInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[bot_token]')}"]`))
            || item?.querySelector('input[name$="[bot_token]"]');
        const chatInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[chat_id]')}"]`))
            || item?.querySelector('input[name$="[chat_id]"]');
        const globalTokenInput = document.querySelector('[name="oyiso[bot_token]"]');

        const token = String(tokenInput?.value || globalTokenInput?.value || '').trim();
        const chatId = String(chatInput?.value || '').trim();

        if (!chatId) {
            notify('请先填写 Chat ID。', 'error');
            return;
        }
        setBusy(true);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_test_telegram_screenshot_channel',
                nonce: config.nonce,
                token,
                chat_id: chatId,
            });
            if (ok && json?.success) {
                notify(responseMessage(json, '测试消息已发送到 Telegram。'), 'success');
                return;
            }
            notify(responseMessage(json, '测试发送失败。'), 'error');
        } catch {
            notify('测试发送失败。', 'error');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div ref={wrapRef} className="oyiso-render-service-checks">
            <SettingsButton
                variant="secondary"
                className="oyiso-wecom-test-button"
                disabled={busy}
                onClick={handleTest}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '发送中…' : '发送测试消息'}
            </SettingsButton>
        </div>
    );
}

function OrderEmailHistoryWidget({ data }) {
    const health = data?.health;
    const isError = health?.status === 'error';

    return (
        <div className="oyiso-order-email-history-widget">
            <SettingsButton variant="secondary" id="oyiso-order-email-file-manager">
                <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
                文件管理
            </SettingsButton>
            <p className="oyiso-setting-description">查看并清理当前站点此前生成的 HTML 和截图。</p>
            {health?.message ? (
                <div className={'oyiso-history-health ' + (isError ? 'is-error' : 'is-warning')} role="status">
                    {isError
                        ? <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
                        : <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />}
                    <span>{health.message}</span>
                </div>
            ) : null}
        </div>
    );
}

function TelegramTestWidget() {
    const config = window.oyisoTgTest || {};
    const labels = config.labels || {};
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const savedRef = useRef({ token: '', chatIds: '' });
    const notify = useNotifyToast();

    useEffect(() => {
        const readValues = () => ({
            token: String(document.querySelector('[name="oyiso[bot_token]"]')?.value || ''),
            chatIds: String(document.querySelector('[name="oyiso[tg_chatids]"]')?.value || ''),
        });
        savedRef.current = readValues();
        const syncSaved = () => {
            savedRef.current = readValues();
            setResult(prev => (prev?.unsaved ? null : prev));
        };
        document.addEventListener('oyiso-settings-saved', syncSaved);
        document.addEventListener('oyiso-settings-restored', syncSaved);
        return () => {
            document.removeEventListener('oyiso-settings-saved', syncSaved);
            document.removeEventListener('oyiso-settings-restored', syncSaved);
        };
    }, []);

    async function handleSend() {
        if (!config.ajaxUrl || busy) return;
        const currentToken = String(document.querySelector('[name="oyiso[bot_token]"]')?.value || '');
        const currentChatIds = String(document.querySelector('[name="oyiso[tg_chatids]"]')?.value || '');
        if (currentToken !== savedRef.current.token || currentChatIds !== savedRef.current.chatIds) {
            notify(labels.unsaved || '当前 Token 或 Chat ID 尚未保存，请先保存设置后再测试。', 'error');
            return;
        }
        setBusy(true);
        setResult(null);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_tg_test_message',
                nonce: config.nonce,
            });
            if (ok && json?.success && json?.data) {
                const status = json.data.status || 'failed';
                const message = json.data.message || labels.error || '发送失败';
                const details = Array.isArray(json.data.results) ? json.data.results : [];
                notify(message, status === 'success' ? 'success' : status === 'partial' ? 'warning' : 'error');
                setResult(details.length > 1 || status !== 'success' ? { status, message, results: details } : null);
                return;
            }
            notify(responseMessage(json, labels.error || '发送失败'), 'error');
        } catch {
            notify(labels.error || '发送失败', 'error');
        } finally {
            setBusy(false);
        }
    }

    const toneClass = result?.status === 'success'
        ? 'is-success'
        : result?.status === 'partial'
            ? 'is-warning'
            : result?.status === 'failed'
                ? 'is-error'
                : '';

    return (
        <div className="oyiso-tg-test-field">
            <SettingsButton
                variant="secondary"
                id="oyiso-tg-test-button"
                disabled={busy}
                onClick={handleSend}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? (labels.sending || '发送中…') : '发送测试消息'}
            </SettingsButton>
            {result?.results?.length ? (
                <div id="oyiso-tg-test-status" className={toneClass || undefined} role="status" aria-live="polite">
                    <div className="oyiso-tg-test-summary">
                        <ul className="oyiso-tg-test-results">
                            {result.results.map((item, idx) => {
                                const ok = !!item?.success;
                                const chatId = item?.chat_id || '-';
                                const detail = ok
                                    ? (labels.recipientSuccess || '发送成功')
                                    : (item?.message || labels.error || '发送失败');
                                return (
                                    <li key={chatId + '-' + idx} className={ok ? 'is-success' : 'is-error'}>
                                        {ok
                                            ? <CircleCheck size={13} strokeWidth={2} aria-hidden="true" />
                                            : <CircleX size={13} strokeWidth={2} aria-hidden="true" />}
                                        <span>{chatId}：{detail}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function formatRemaining(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    if (s < 60) return `${s} 秒`;
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    if (mins < 60) return secs ? `${mins} 分 ${secs} 秒` : `${mins} 分钟`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins ? `${hours} 小时 ${remMins} 分` : `${hours} 小时`;
}

function LoginUnlockWidget() {
    const config = window.oyisoLoginProtection || {};
    const [busy, setBusy] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [items, setItems] = useState([]);
    const [selectedKeys, setSelectedKeys] = useState([]);
    const [counts, setCounts] = useState({ locked: 0, tracking: 0 });
    const [unlockingKey, setUnlockingKey] = useState('');
    const notify = useNotifyToast();

    const loadRecords = useCallback(async () => {
        if (!config.ajaxUrl || !config.nonce) return;
        setLoading(true);
        setError('');
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_list_login_limits',
                nonce: config.nonce,
            }, 15000);
            if (ok && json?.success && json.data) {
                const nextItems = Array.isArray(json.data.items) ? json.data.items : [];
                const validSet = new Set(nextItems.map(item => item.key));
                setItems(nextItems);
                setSelectedKeys(prev => prev.filter(key => validSet.has(key)));
                setCounts({
                    locked: Number(json.data.locked_count) || 0,
                    tracking: Number(json.data.tracking_count) || 0,
                });
                return;
            }
            setError(responseMessage(json, '读取拦截记录失败。'));
        } catch {
            setError('读取拦截记录失败，请稍后重试。');
        } finally {
            setLoading(false);
        }
    }, [config.ajaxUrl, config.nonce]);

    async function handleUnlock(singleKey = '', batchKeys = null) {
        if (!config.ajaxUrl || busy || unlockingKey) return;
        const keys = Array.isArray(batchKeys) ? batchKeys.filter(Boolean) : null;
        if (singleKey) setUnlockingKey(singleKey);
        else setBusy(true);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_unlock_login_limits',
                nonce: config.nonce,
                ...(singleKey ? { key: singleKey } : {}),
                ...(keys && keys.length ? { keys: JSON.stringify(keys) } : {}),
            }, 15000);
            if (ok && json?.success) {
                const fallbackMsg = singleKey
                    ? '已解除该 IP 的登录限制。'
                    : (keys && keys.length ? `已解除所选 ${keys.length} 条登录限制。` : '已解除全部登录限制。');
                notify(responseMessage(json, fallbackMsg), 'success');
                if (dialogOpen) {
                    if (singleKey || (keys && keys.length)) {
                        const removeSet = new Set(singleKey ? [singleKey] : keys);
                        setItems(prev => {
                            const next = prev.filter(item => !removeSet.has(item.key));
                            setCounts({
                                locked: next.filter(item => item.locked).length,
                                tracking: next.filter(item => !item.locked).length,
                            });
                            return next;
                        });
                        setSelectedKeys(prev => prev.filter(key => !removeSet.has(key)));
                    } else {
                        setItems([]);
                        setSelectedKeys([]);
                        setCounts({ locked: 0, tracking: 0 });
                    }
                }
                return;
            }
            notify(responseMessage(json, '解除失败，请稍后重试。'), 'error');
        } catch {
            notify('解除失败，请刷新页面后重试。', 'error');
        } finally {
            setBusy(false);
            setUnlockingKey('');
        }
    }

    const allSelected = items.length > 0 && selectedKeys.length === items.length;
    const someSelected = selectedKeys.length > 0 && selectedKeys.length < items.length;

    function toggleSelectAll(checked) {
        setSelectedKeys(checked ? items.map(item => item.key) : []);
    }

    function toggleSelectRow(key, checked) {
        setSelectedKeys(prev => (checked ? (prev.includes(key) ? prev : [...prev, key]) : prev.filter(k => k !== key)));
    }

    function openDetails() {
        setDialogOpen(true);
        loadRecords();
    }

    return (
        <div className="oyiso-login-unlock-widget">
            <div className="oyiso-render-service-checks">
                <SettingsButton
                    variant="secondary"
                    id="oyiso-view-login-limits"
                    disabled={busy}
                    onClick={openDetails}
                >
                    <Eye size={14} strokeWidth={1.8} aria-hidden="true" />
                    查看拦截详情
                </SettingsButton>
                <SettingsButton
                    variant="secondary"
                    id="oyiso-unlock-logins"
                    disabled={busy}
                    onClick={() => handleUnlock()}
                >
                    {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
                    {busy ? '正在解除…' : '解除全部登录限制'}
                </SettingsButton>
            </div>
            <p className="oyiso-setting-description">查看当前被限制或记录失败的 IP，支持单条解除或一键清空。已登录用户可在此操作。</p>

            <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                    <Dialog.Popup className="oyiso-settings-dialog oyiso-login-details-dialog">
                        <div className="oyiso-settings-dialog-head">
                            <Dialog.Title>登录拦截详情</Dialog.Title>
                            <Dialog.Close className="oyiso-dialog-close" aria-label="关闭">
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </Dialog.Close>
                        </div>
                        <div className="oyiso-login-details-toolbar">
                            <span className="oyiso-login-details-summary">
                                拦截中 <strong>{counts.locked}</strong> 个 · 失败观察中 <strong>{counts.tracking}</strong> 个
                            </span>
                            <div className="oyiso-login-details-actions">
                                {selectedKeys.length > 0 ? (
                                    <SettingsButton
                                        size="sm"
                                        variant="secondary"
                                        disabled={busy || loading}
                                        onClick={() => handleUnlock('', selectedKeys)}
                                    >
                                        <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
                                        解除所选（{selectedKeys.length}）
                                    </SettingsButton>
                                ) : null}
                                <SettingsButton size="sm" variant="secondary" disabled={loading || busy} onClick={loadRecords}>
                                    <RefreshCw size={12} strokeWidth={2} className={loading ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                                    刷新
                                </SettingsButton>
                                <SettingsButton size="sm" variant="secondary" disabled={!items.length || busy || loading} onClick={() => handleUnlock()}>
                                    <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
                                    解除全部
                                </SettingsButton>
                            </div>
                        </div>
                        {error ? <p className="oyiso-login-details-error" role="alert">{error}</p> : null}
                        <OverlayScrollBox
                            className="oyiso-login-details-table-wrap"
                            viewportClassName="oyiso-login-details-table-viewport"
                            options={{ overflow: { x: 'scroll', y: 'scroll' } }}
                        >
                            <table className="oyiso-login-details-table">
                                <thead>
                                    <tr>
                                        <th className="check-column">
                                            <SettingsCheckbox
                                                checked={allSelected}
                                                indeterminate={someSelected}
                                                disabled={!items.length || busy || loading}
                                                aria-label="全选拦截记录"
                                                onCheckedChange={toggleSelectAll}
                                            />
                                        </th>
                                        <th>IP 地址</th>
                                        <th>尝试账号</th>
                                        <th>状态</th>
                                        <th>失败次数</th>
                                        <th>剩余时间</th>
                                        <th>最近尝试</th>
                                        <th>操作</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading && !items.length ? (
                                        <tr>
                                            <td colSpan={8} className="oyiso-table-empty-cell">
                                                <SettingsEmptyState loading compact title="正在读取拦截记录…" />
                                            </td>
                                        </tr>
                                    ) : !items.length ? (
                                        <tr>
                                            <td colSpan={8} className="oyiso-table-empty-cell">
                                                <SettingsEmptyState illustration="shield" compact title="当前没有被拦截或记录失败的 IP" />
                                            </td>
                                        </tr>
                                    ) : items.map(item => (
                                        <tr key={item.key}>
                                            <td className="check-column">
                                                <SettingsCheckbox
                                                    checked={selectedKeys.includes(item.key)}
                                                    disabled={busy || unlockingKey === item.key}
                                                    aria-label={`选择 ${item.ip}`}
                                                    onCheckedChange={checked => toggleSelectRow(item.key, checked)}
                                                />
                                            </td>
                                            <td className="oyiso-login-details-ip">{item.ip}</td>
                                            <td>{item.username || '—'}</td>
                                            <td>
                                                <span className="oyiso-badge" data-tone={item.locked ? 'danger' : 'warning'}>
                                                    <span className="oyiso-badge-dot" aria-hidden="true" />
                                                    {item.locked ? '已拦截' : '观察中'}
                                                </span>
                                            </td>
                                            <td className="oyiso-login-details-num">{item.attempts} / {item.max_attempts}</td>
                                            <td className="oyiso-login-details-num">{formatRemaining(item.remaining_seconds)}</td>
                                            <td className="oyiso-login-details-num">{item.last_attempt || '—'}</td>
                                            <td className="oyiso-login-details-op">
                                                <div className="oyiso-table-actions">
                                                    <SettingsButton
                                                        size="sm"
                                                        variant="secondary"
                                                        disabled={busy || unlockingKey === item.key}
                                                        onClick={() => handleUnlock(item.key)}
                                                    >
                                                        <ShieldCheck size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                        {unlockingKey === item.key ? '解除中…' : '解除'}
                                                    </SettingsButton>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </OverlayScrollBox>
                        <div className="oyiso-settings-dialog-footer">
                            <Dialog.Close className="oyiso-settings-dialog-cancel">关闭</Dialog.Close>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}

function ProductTableRoutesWidget({ data }) {
    const [prettyUrl, setPrettyUrl] = useState(() => String(data?.prettyUrl || ''));
    const fallbackUrl = String(data?.fallbackUrl || '');
    const homeUrl = String(data?.homeUrl || '');
    const [copiedKey, setCopiedKey] = useState('');
    const timerRef = useRef(0);
    const notify = useNotifyToast();

    useEffect(() => {
        const onSaved = () => {
            if (!homeUrl) return;
            const slugInput = document.querySelector('[name="oyiso[oyiso_wc_product_table_options][slug]"]');
            const raw = String(slugInput?.value || '').trim().replace(/^\/+|\/+$/g, '');
            const slug = raw || 'product-table';
            const base = homeUrl.endsWith('/') ? homeUrl : homeUrl + '/';
            setPrettyUrl(base + slug);
        };
        document.addEventListener('oyiso-settings-saved', onSaved);
        return () => {
            document.removeEventListener('oyiso-settings-saved', onSaved);
            if (timerRef.current) window.clearTimeout(timerRef.current);
        };
    }, [homeUrl]);

    async function handleCopy(key, value) {
        if (!value) return;
        const ok = await copyText(value);
        if (!ok) {
            notify('复制失败，请手动选中链接复制。', 'error');
            return;
        }
        setCopiedKey(key);
        notify('链接已复制到剪贴板', 'success');
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedKey(''), 1800);
    }

    const rows = [
        { key: 'pretty', label: '常规访问链接', url: prettyUrl },
        {
            key: 'fallback',
            label: '备用查询参数',
            url: fallbackUrl,
            desc: '当伪静态（Rewrite）失效导致当前路径 404 时，可使用此备用链接强行访问。',
        },
    ];

    return (
        <div className="oyiso-route-preview-list">
            {rows.map(row => (
                <div key={row.key} className="oyiso-route-preview-item">
                    <span className="oyiso-route-preview-label">{row.label}</span>
                    <div className="oyiso-route-preview-row">
                        <SettingsInput
                            type="text"
                            className="oyiso-route-preview-input"
                            value={row.url}
                            readOnly
                            onClick={event => event.currentTarget.select()}
                        />
                        <div className="oyiso-route-preview-actions">
                            <SettingsTooltip content={copiedKey === row.key ? '已复制' : '复制链接'}>
                                <SettingsButton
                                    variant="secondary"
                                    iconOnly
                                    className={copiedKey === row.key ? 'is-copied' : undefined}
                                    aria-label={copiedKey === row.key ? '已复制' : '复制链接'}
                                    onClick={() => handleCopy(row.key, row.url)}
                                >
                                    {copiedKey === row.key
                                        ? <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                                        : <Copy size={15} strokeWidth={1.8} aria-hidden="true" />}
                                </SettingsButton>
                            </SettingsTooltip>
                            <SettingsTooltip content="在新标签页打开">
                                <a
                                    href={row.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="button button-secondary oyiso-icon-btn"
                                    aria-label="在新标签页打开"
                                >
                                    <ExternalLink size={15} strokeWidth={1.8} aria-hidden="true" />
                                </a>
                            </SettingsTooltip>
                        </div>
                    </div>
                    {row.desc ? <p className="oyiso-setting-description">{row.desc}</p> : null}
                </div>
            ))}
        </div>
    );
}

import { PluginBackupWidget, PluginUpdateWidget, RestApiDocsWidget } from './maintenance-widgets';
import { McpServerDocsWidget } from './mcp-server-widget';
import { AgentPermissionsWidget } from './agent-permissions-widget';
import { AgentFilesWidget } from './agent-files-widget';
import { AgentProvidersWidget } from './agent-providers-widget';
import {
    CheckoutMaintenanceAccentWidget,
    CheckoutMaintenancePreviewWidget,
    CheckoutMaintenanceTemplateWidget,
} from './checkout-maintenance-widgets';

export function SettingWidget({ field, config, revertEpoch = 0, onWidgetDataRefreshed, onNotify }) {
    if (field.widget === 'order-email-history') return <OrderEmailHistoryWidget data={field.widget_data} />;
    if (field.widget === 'telegram-test') return <TelegramTestWidget />;
    if (field.widget === 'login-unlock') return <LoginUnlockWidget />;
    if (field.widget === 'product-table-routes') return <ProductTableRoutesWidget data={field.widget_data} />;
    if (field.widget === 'plugin-backup') return <PluginBackupWidget data={field.widget_data} />;
    if (field.widget === 'plugin-update') return <PluginUpdateWidget data={field.widget_data} />;
    if (field.widget === 'rest-api-docs') return <RestApiDocsWidget data={field.widget_data} />;
    if (field.widget === 'mcp-server-docs') {
        return <McpServerDocsWidget data={field.widget_data} config={config} onNotify={onNotify} />;
    }
    if (field.widget === 'agent-permissions') {
        return (
            <AgentPermissionsWidget
                data={field.widget_data}
                field={field}
                config={config}
                onWidgetDataRefreshed={onWidgetDataRefreshed}
                onNotify={onNotify}
            />
        );
    }
    if (field.widget === 'agent-files') return <AgentFilesWidget />;
    if (field.widget === 'agent-providers') return <AgentProvidersWidget data={field.widget_data} />;
    if (field.widget === 'checkout-maintenance-template') return <CheckoutMaintenanceTemplateWidget field={field} revertEpoch={revertEpoch} />;
    if (field.widget === 'checkout-maintenance-accent') return <CheckoutMaintenanceAccentWidget field={field} revertEpoch={revertEpoch} />;
    if (field.widget === 'color-picker') return <CheckoutMaintenanceAccentWidget field={field} revertEpoch={revertEpoch} broadcast={false} />;
    if (field.widget === 'checkout-maintenance-preview') return <CheckoutMaintenancePreviewWidget data={field.widget_data} revertEpoch={revertEpoch} />;
    return null;
}

export function SettingAfterWidget({ name, scope }) {
    if (name === 'render-service-check') return <RenderServiceCheckWidget />;
    if (name === 'wecom-test') return <WeComTestWidget scope={scope} />;
    if (name === 'telegram-screenshot-test') return <TelegramScreenshotTestWidget scope={scope} />;
    return null;
}
