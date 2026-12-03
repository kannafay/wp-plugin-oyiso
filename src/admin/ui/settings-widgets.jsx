import { useEffect, useRef, useState } from '@wordpress/element';
import { Input } from '@base-ui/react/input';
import {
    Check,
    CircleAlert,
    CircleCheck,
    CircleX,
    Copy,
    ExternalLink,
    FolderOpen,
    LoaderCircle,
    Send,
    ShieldCheck,
    TriangleAlert,
} from 'lucide-react';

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
    const [status, setStatus] = useState({ type: '', message: '' });

    async function runCheck(action, extra = {}) {
        if (!config.ajaxUrl || busyAction) return;
        setBusyAction(action);
        setStatus({ type: '', message: '' });
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action,
                nonce: config.nonce,
                ...extra,
            });
            if (ok && json?.success) {
                setStatus({ type: 'success', message: responseMessage(json, '检测成功。') });
                return;
            }
            setStatus({ type: 'error', message: responseMessage(json, labels.error || '检测失败，请稍后重试。') });
        } catch {
            setStatus({ type: 'error', message: labels.error || '检测失败，请稍后重试。' });
        } finally {
            setBusyAction('');
        }
    }

    function handleKeyCheck() {
        const input = document.querySelector('[name="oyiso[woo_new_order_email_render_api_key]"]');
        const apiKey = String(input?.value || '').trim();
        if (!apiKey) {
            setStatus({ type: 'error', message: labels.keyMissing || '请先填写渲染服务 Key。' });
            return;
        }
        runCheck('oyiso_check_render_api_key', { apiKey });
    }

    return (
        <div className="oyiso-render-service-checks">
            <button
                type="button"
                className="button button-secondary"
                id="oyiso-check-render-service"
                disabled={!!busyAction}
                onClick={() => runCheck('oyiso_check_render_service')}
            >
                {busyAction === 'oyiso_check_render_service' ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                {busyAction === 'oyiso_check_render_service' ? (labels.checking || '检测中…') : '检测服务可用性'}
            </button>
            <button
                type="button"
                className="button button-secondary"
                id="oyiso-check-render-api-key"
                disabled={!!busyAction}
                onClick={handleKeyCheck}
            >
                {busyAction === 'oyiso_check_render_api_key' ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                {busyAction === 'oyiso_check_render_api_key' ? (labels.checking || '检测中…') : '检测密钥正确性'}
            </button>
            <span
                id="oyiso-render-service-check-status"
                className={status.type ? 'is-' + status.type : undefined}
                role="status"
                aria-live="polite"
            >
                {status.message}
            </span>
        </div>
    );
}

function WeComTestWidget({ scope }) {
    const config = window.oyisoWeComTest || {};
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState({ type: '', message: '' });
    const wrapRef = useRef(null);

    async function handleTest() {
        if (!config.ajaxUrl || busy) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const input = (scope && document.querySelector(`[name="${CSS.escape(scope + '[wecom_webhook_key]')}"]`))
            || item?.querySelector('input[name$="[wecom_webhook_key]"]');
        const key = String(input?.value || '').trim();
        if (!key) {
            setStatus({ type: 'error', message: '请先填写 Webhook Key。' });
            return;
        }
        setBusy(true);
        setStatus({ type: '', message: '' });
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_test_wecom_webhook',
                nonce: config.nonce,
                key,
            });
            if (ok && json?.success) {
                setStatus({ type: 'success', message: responseMessage(json, '测试消息已发送。') });
                return;
            }
            setStatus({ type: 'error', message: responseMessage(json, '测试发送失败。') });
        } catch {
            setStatus({ type: 'error', message: '测试发送失败。' });
        } finally {
            setBusy(false);
        }
    }

    return (
        <div ref={wrapRef} className="oyiso-render-service-checks">
            <button
                type="button"
                className="button button-secondary oyiso-wecom-test-button"
                disabled={busy}
                onClick={handleTest}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '发送中…' : '发送测试消息'}
            </button>
            <span
                className={'oyiso-wecom-test-status' + (status.type ? ' is-' + status.type : '')}
                role="status"
                aria-live="polite"
            >
                {status.message}
            </span>
        </div>
    );
}

function OrderEmailHistoryWidget({ data }) {
    const health = data?.health;
    const isError = health?.status === 'error';

    return (
        <div className="oyiso-order-email-history-widget">
            <button type="button" className="button button-secondary" id="oyiso-order-email-file-manager">
                <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
                文件管理
            </button>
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
            setResult({
                status: 'failed',
                message: labels.unsaved || '当前 Token 或 Chat ID 尚未保存，请先保存设置后再测试。',
                results: [],
                unsaved: true,
            });
            return;
        }
        setBusy(true);
        setResult({ status: 'pending', message: labels.sending || '发送中…', results: [] });
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_tg_test_message',
                nonce: config.nonce,
            });
            if (ok && json?.success && json?.data) {
                setResult({
                    status: json.data.status || 'failed',
                    message: json.data.message || labels.error || '发送失败',
                    results: Array.isArray(json.data.results) ? json.data.results : [],
                });
                return;
            }
            setResult({
                status: 'failed',
                message: responseMessage(json, labels.error || '发送失败'),
                results: [],
            });
        } catch {
            setResult({ status: 'failed', message: labels.error || '发送失败', results: [] });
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
            <button
                type="button"
                className="button button-secondary"
                id="oyiso-tg-test-button"
                disabled={busy}
                onClick={handleSend}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? (labels.sending || '发送中…') : '发送测试消息'}
            </button>
            <div id="oyiso-tg-test-status" className={toneClass || undefined} role="status" aria-live="polite">
                {result ? (
                    <div className="oyiso-tg-test-summary">
                        <span>{result.message}</span>
                        {result.results?.length ? (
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
                        ) : null}
                    </div>
                ) : null}
            </div>
        </div>
    );
}

function LoginUnlockWidget() {
    const config = window.oyisoLoginProtection || {};
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState({ type: '', message: '' });

    async function handleUnlock() {
        if (!config.ajaxUrl || busy) return;
        setBusy(true);
        setStatus({ type: '', message: '' });
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_unlock_login_limits',
                nonce: config.nonce,
            }, 15000);
            if (ok && json?.success) {
                setStatus({ type: 'success', message: responseMessage(json, '已解除全部登录限制。') });
                return;
            }
            setStatus({ type: 'error', message: responseMessage(json, '解除失败，请稍后重试。') });
        } catch {
            setStatus({ type: 'error', message: '解除失败，请刷新页面后重试。' });
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="oyiso-login-unlock-widget">
            <div className="oyiso-render-service-checks">
                <button
                    type="button"
                    className="button button-secondary"
                    id="oyiso-unlock-logins"
                    disabled={busy}
                    onClick={handleUnlock}
                >
                    {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
                    {busy ? '正在解除…' : '解除全部登录限制'}
                </button>
                <span
                    id="oyiso-unlock-logins-status"
                    className={status.type ? 'is-' + status.type : undefined}
                    role="status"
                    aria-live="polite"
                >
                    {status.message}
                </span>
            </div>
            <p className="oyiso-setting-description">立即解除本站所有 IP 的限制，并重置失败次数。已登录用户可在此操作。</p>
        </div>
    );
}

function ProductTableRoutesWidget({ data }) {
    const [prettyUrl, setPrettyUrl] = useState(() => String(data?.prettyUrl || ''));
    const fallbackUrl = String(data?.fallbackUrl || '');
    const homeUrl = String(data?.homeUrl || '');
    const [copiedKey, setCopiedKey] = useState('');
    const timerRef = useRef(0);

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
        if (!ok) return;
        setCopiedKey(key);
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
                        <Input
                            type="text"
                            className="oyiso-route-preview-input"
                            value={row.url}
                            readOnly
                            onClick={event => event.currentTarget.select()}
                        />
                        <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => handleCopy(row.key, row.url)}
                        >
                            {copiedKey === row.key
                                ? <Check size={13} strokeWidth={2} aria-hidden="true" />
                                : <Copy size={13} strokeWidth={1.8} aria-hidden="true" />}
                            {copiedKey === row.key ? '已复制' : '复制'}
                        </button>
                        <a
                            href={row.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="button button-secondary"
                        >
                            <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
                            查看
                        </a>
                    </div>
                    {row.desc ? <p className="oyiso-setting-description">{row.desc}</p> : null}
                </div>
            ))}
        </div>
    );
}

import { PluginBackupWidget, PluginUpdateWidget, RestApiDocsWidget } from './maintenance-widgets';
import { AgentPermissionsWidget } from './agent-permissions-widget';
import { AgentFilesWidget } from './agent-files-widget';
import { AgentProvidersWidget } from './agent-providers-widget';
import { CheckoutMaintenanceAccentWidget, CheckoutMaintenancePreviewWidget } from './checkout-maintenance-widgets';

export function SettingWidget({ field }) {
    if (field.widget === 'order-email-history') return <OrderEmailHistoryWidget data={field.widget_data} />;
    if (field.widget === 'telegram-test') return <TelegramTestWidget />;
    if (field.widget === 'login-unlock') return <LoginUnlockWidget />;
    if (field.widget === 'product-table-routes') return <ProductTableRoutesWidget data={field.widget_data} />;
    if (field.widget === 'plugin-backup') return <PluginBackupWidget data={field.widget_data} />;
    if (field.widget === 'plugin-update') return <PluginUpdateWidget data={field.widget_data} />;
    if (field.widget === 'rest-api-docs') return <RestApiDocsWidget data={field.widget_data} />;
    if (field.widget === 'agent-permissions') return <AgentPermissionsWidget data={field.widget_data} />;
    if (field.widget === 'agent-files') return <AgentFilesWidget />;
    if (field.widget === 'agent-providers') return <AgentProvidersWidget data={field.widget_data} />;
    if (field.widget === 'checkout-maintenance-accent') return <CheckoutMaintenanceAccentWidget field={field} />;
    if (field.widget === 'checkout-maintenance-preview') return <CheckoutMaintenancePreviewWidget data={field.widget_data} />;
    return null;
}

export function SettingAfterWidget({ name, scope }) {
    if (name === 'render-service-check') return <RenderServiceCheckWidget />;
    if (name === 'wecom-test') return <WeComTestWidget scope={scope} />;
    return null;
}
