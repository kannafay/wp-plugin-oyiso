import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import { Combobox } from '@base-ui/react/combobox';
import { Dialog } from '@base-ui/react/dialog';
import { Toast } from '@base-ui/react/toast';
import {
    Check,
    ChevronDown,
    CircleAlert,
    CircleCheck,
    CircleX,
    Copy,
    ExternalLink,
    Eye,
    FolderOpen,
    LoaderCircle,
    MessageSquare,
    RefreshCw,
    Send,
    ShieldCheck,
    Trash2,
    TriangleAlert,
    X,
} from 'lucide-react';
import { SettingsButton, SettingsCheckbox, SettingsDisclosure, SettingsEmptyState, SettingsInput, SettingsTooltip } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';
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
    const [busyAction, setBusyAction] = useState('');
    const notify = useNotifyToast();
    const getConfig = () => window.oyisoRenderServiceCheck || {};
    const labels = getConfig().labels || {};

    async function runCheck(action, extra = {}) {
        const config = getConfig();
        const cfgLabels = config.labels || {};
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
            notify(responseMessage(json, cfgLabels.error || '检测失败，请稍后重试。'), 'error');
        } catch {
            notify(cfgLabels.error || '检测失败，请稍后重试。', 'error');
        } finally {
            setBusyAction('');
        }
    }

    function handleKeyCheck() {
        const cfgLabels = getConfig().labels || {};
        const input = document.querySelector('[name="oyiso[woo_new_order_email_render_api_key]"]');
        const rawKey = String(input?.value || '').trim();
        const apiKey = rawKey === '__oyiso_secret_clear__' ? '' : rawKey;
        const hasSaved = input?.dataset?.hasSecret === '1';
        if (!apiKey && !hasSaved) {
            notify(cfgLabels.keyMissing || '请先填写渲染服务 Key。', 'error');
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
    const [result, setResult] = useState(null);
    const wrapRef = useRef(null);
    const notify = useNotifyToast();

    async function handleTest() {
        if (!config.ajaxUrl || busy) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const input = (scope && document.querySelector(`[name="${CSS.escape(scope + '[wecom_webhook_key]')}"]`))
            || item?.querySelector('textarea[name$="[wecom_webhook_key]"], input[name$="[wecom_webhook_key]"]');
        const refInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[__secret_ref_wecom_webhook_key]')}"]`))
            || item?.querySelector('input[name$="[__secret_ref_wecom_webhook_key]"]');
        const rawKey = String(input?.value || '').trim();
        const key = rawKey === '__oyiso_secret_clear__' ? '' : rawKey;
        const secretRef = String(refInput?.value || '').trim();
        const hasSaved = input?.dataset?.hasSecret === '1' && secretRef !== '';
        if (!key && !hasSaved) {
            notify('请先填写 Webhook Key。', 'error');
            return;
        }
        setBusy(true);
        setResult(null);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_test_wecom_webhook',
                nonce: config.nonce,
                key,
                secret_ref: key ? '' : secretRef,
            });
            if (ok && json?.success && json?.data) {
                const status = json.data.status || 'success';
                const message = responseMessage(json, '测试消息已发送。');
                const details = Array.isArray(json.data.results) ? json.data.results : [];
                notify(message, status === 'success' ? 'success' : status === 'partial' ? 'warning' : 'error');
                setResult(details.length > 1 ? { status, message, results: details } : null);
                return;
            }
            notify(responseMessage(json, '测试发送失败。'), 'error');
        } catch {
            notify('测试发送失败。', 'error');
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
        <div ref={wrapRef} className="oyiso-tg-test-field">
            <SettingsButton
                variant="secondary"
                className="oyiso-wecom-test-button"
                disabled={busy}
                onClick={handleTest}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '发送中…' : '发送测试消息'}
            </SettingsButton>
            <Collapsible.Root open={Boolean(result?.results?.length)}>
                <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                    <div className="oyiso-settings-collapsible-clip">
                        <div className="oyiso-tg-test-status-wrap">
                            <div className={['oyiso-tg-test-status', toneClass].filter(Boolean).join(' ')} role="status" aria-live="polite">
                                {result?.results?.length ? (
                                    <div className="oyiso-tg-test-summary">
                                        <ul className="oyiso-tg-test-results">
                                            {result.results.map((entry, idx) => {
                                                const ok = !!entry?.success;
                                                const target = entry?.target || '-';
                                                const detail = ok ? '发送成功' : (entry?.message || '发送失败');
                                                return (
                                                    <li key={target + '-' + idx} className={ok ? 'is-success' : 'is-error'}>
                                                        {ok
                                                            ? <CircleCheck size={14} strokeWidth={2} className="oyiso-tg-test-icon" aria-hidden="true" />
                                                            : <CircleX size={14} strokeWidth={2} className="oyiso-tg-test-icon" aria-hidden="true" />}
                                                        <code>{target}</code>
                                                        <span>{detail}</span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    </div>
                </Collapsible.Panel>
            </Collapsible.Root>
        </div>
    );
}

function TelegramScreenshotTestWidget({ scope }) {
    const config = window.oyisoTelegramScreenshotTest || {};
    const wrapRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const notify = useNotifyToast();

    async function handleTest() {
        if (busy || !config.ajaxUrl || !config.nonce) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const tokenInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[bot_token]')}"]`))
            || item?.querySelector('input[name$="[bot_token]"]');
        const refInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[__secret_ref_bot_token]')}"]`))
            || item?.querySelector('input[name$="[__secret_ref_bot_token]"]');
        const chatInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[chat_id]')}"]`))
            || item?.querySelector('textarea[name$="[chat_id]"], input[name$="[chat_id]"]');
        const eventTokenInput = [...document.querySelectorAll('input[name^="oyiso[woo_notify_channels][telegram_channels]"][name$="[bot_token]"]')]
            .find(el => String(el.value || '').trim() !== '');
        const globalTokenInput = eventTokenInput || document.querySelector('[name="oyiso[bot_token]"]');

        const token = String(tokenInput?.value || globalTokenInput?.value || '').trim();
        const secretRef = String(refInput?.value || '').trim();
        const chatId = String(chatInput?.value || '').trim();

        if (!chatId) {
            notify('请先填写至少一个 Chat ID。', 'error');
            return;
        }
        setBusy(true);
        setResult(null);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_test_telegram_screenshot_channel',
                nonce: config.nonce,
                token,
                secret_ref: token ? '' : secretRef,
                chat_id: chatId,
            });
            if (ok && json?.success && json?.data) {
                const details = Array.isArray(json.data.results) ? json.data.results : [];
                if (details.length > 0) {
                    const status = json.data.status || 'failed';
                    const message = json.data.message || '测试消息已发送到 Telegram。';
                    notify(message, status === 'success' ? 'success' : status === 'partial' ? 'warning' : 'error');
                    setResult(details.length > 1 || status !== 'success' ? { status, message, results: details } : null);
                    return;
                }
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
        <div ref={wrapRef} className="oyiso-tg-test-field">
            <div className="oyiso-render-service-checks">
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
            {result ? (
                <div className="oyiso-tg-test-status" data-status={result.status} role="status" aria-live="polite">
                    <div className="oyiso-tg-test-summary">{result.message}</div>
                    {result.results.length ? (
                        <ul className="oyiso-tg-test-list">
                            {result.results.map((item, idx) => (
                                <li key={`${item.chat_id || idx}-${idx}`} className={item.success ? 'is-success' : 'is-error'}>
                                    <span className="oyiso-tg-test-chat">{item.chat_id || '-'}</span>
                                    <span className="oyiso-tg-test-result">{item.success ? '发送成功' : (item.message || '发送失败')}</span>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

function TelegramNotifyChannelTestWidget({ scope }) {
    const wrapRef = useRef(null);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const notify = useNotifyToast();

    async function handleSend() {
        const config = window.oyisoTgTest || {};
        const labels = config.labels || {};
        if (!config.ajaxUrl || !config.nonce || busy) return;
        const item = wrapRef.current?.closest('.oyiso-setting-group-item');
        const groupHost = wrapRef.current?.closest('[data-setting-group="telegram_channels"]');
        const tokenInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[bot_token]')}"]`))
            || item?.querySelector('input[name$="[bot_token]"]');
        const refInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[__secret_ref_bot_token]')}"]`))
            || item?.querySelector('input[name$="[__secret_ref_bot_token]"]');
        const chatInput = (scope && document.querySelector(`[name="${CSS.escape(scope + '[chat_id]')}"]`))
            || (scope && document.querySelector(`[name="${CSS.escape(scope + '[chat_ids]')}"]`))
            || item?.querySelector('input[name$="[chat_id]"], textarea[name$="[chat_ids]"]');

        const rawToken = String(tokenInput?.value || '').trim();
        let token = rawToken === '__oyiso_secret_clear__' ? '' : rawToken;
        let secretRef = String(refInput?.value || '').trim();
        let hasSaved = tokenInput?.dataset?.hasSecret === '1' && secretRef !== '';

        // Fall back to first Telegram channel's Bot Token (typed or saved) when current card leaves it blank.
        if (!token && !hasSaved && groupHost) {
            const siblingItems = [...groupHost.querySelectorAll('.oyiso-setting-group-item')];
            for (const sib of siblingItems) {
                const sibTokenEl = sib.querySelector('input[name$="[bot_token]"]');
                const sibRefEl = sib.querySelector('input[name$="[__secret_ref_bot_token]"]');
                const rawSibToken = String(sibTokenEl?.value || '').trim();
                const sibToken = rawSibToken === '__oyiso_secret_clear__' ? '' : rawSibToken;
                const sibRef = String(sibRefEl?.value || '').trim();
                const sibSaved = sibTokenEl?.dataset?.hasSecret === '1' && sibRef !== '';
                if (sibToken) {
                    token = sibToken;
                    secretRef = '';
                    break;
                }
                if (sibSaved) {
                    secretRef = sibRef;
                    hasSaved = true;
                    break;
                }
            }
        }

        const chatId = String(chatInput?.value || '').trim();

        if (!token && !hasSaved) {
            notify('请先填写 Bot Token。', 'error');
            return;
        }
        if (!chatId) {
            notify('请先填写 Chat ID。', 'error');
            return;
        }

        setBusy(true);
        setResult(null);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_tg_test_message',
                nonce: config.nonce,
                token,
                secret_ref: token ? '' : secretRef,
                chat_ids: chatId,
            });
            if (ok && json?.success && json?.data) {
                const status = json.data.status || 'failed';
                const message = json.data.message || labels.error || '发送失败';
                const details = Array.isArray(json.data.results) ? json.data.results : [];
                notify(message, status === 'success' ? 'success' : status === 'partial' ? 'warning' : 'error');
                setResult(details.length > 1 ? { status, message, results: details } : null);
                return;
            }
            notify(responseMessage(json, labels.error || '发送失败'), 'error');
        } catch {
            notify(labels.error || '发送失败', 'error');
        } finally {
            setBusy(false);
        }
    }

    const labels = (window.oyisoTgTest || {}).labels || {};
    const toneClass = result?.status === 'success'
        ? 'is-success'
        : result?.status === 'partial'
            ? 'is-warning'
            : result?.status === 'failed'
                ? 'is-error'
                : '';

    return (
        <div ref={wrapRef} className="oyiso-tg-test-field">
            <SettingsButton
                variant="secondary"
                className="oyiso-wecom-test-button"
                disabled={busy}
                onClick={handleSend}
            >
                {busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : <Send size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? (labels.sending || '发送中…') : '发送测试消息'}
            </SettingsButton>
            <Collapsible.Root open={Boolean(result?.results?.length)}>
                <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                    <div className="oyiso-settings-collapsible-clip">
                        <div className="oyiso-tg-test-status-wrap">
                            <div className={['oyiso-tg-test-status', toneClass].filter(Boolean).join(' ')} role="status" aria-live="polite">
                                {result?.results?.length ? (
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
                                ) : null}
                            </div>
                        </div>
                    </div>
                </Collapsible.Panel>
            </Collapsible.Root>
        </div>
    );
}

function PluginCacheClearWidget() {
    const [busy, setBusy] = useState(false);
    const notify = useNotifyToast();

    async function handleClear() {
        const config = window.oyisoGeneralSettings || {};
        if (!config.ajaxUrl || !config.nonce || busy) return;
        setBusy(true);
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_clear_plugin_cache',
                nonce: config.nonce,
            });
            if (ok && json?.success) {
                notify(responseMessage(json, '插件缓存已清除。'), 'success');
                return;
            }
            notify(responseMessage(json, '清除插件缓存失败，请重试。'), 'error');
        } catch {
            notify('清除插件缓存失败，请重试。', 'error');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="oyiso-plugin-cache-clear-widget">
            <SettingsButton
                variant="secondary"
                data-plugin-cache-clear=""
                disabled={busy}
                onClick={handleClear}
            >
                {busy
                    ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" />
                    : <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '清理中…' : '清除插件缓存'}
            </SettingsButton>
            <p className="oyiso-setting-description">清除概览统计、商品目录及更新检查缓存，不影响任何已保存配置。</p>
        </div>
    );
}

function ContentViewMetricsClearWidget({ data }) {
    const postType = String(data?.postType || 'post');
    const label = String(data?.label || '内容');
    const [count, setCount] = useState(() => Math.max(0, Number(data?.count) || 0));
    const [busy, setBusy] = useState(false);
    const notify = useNotifyToast();

    useEffect(() => {
        setCount(Math.max(0, Number(data?.count) || 0));
    }, [data?.count, data?.postType]);

    async function handleClear() {
        if (busy || count <= 0 || !data?.ajaxUrl || !data?.action || !data?.nonce) return;
        const message = `将清除全部 ${count} 条${label}的浏览量及趋势记录，清除后不可恢复。确定继续吗？`;
        const confirmed = typeof window.oyisoSettingsConfirm === 'function'
            ? await window.oyisoSettingsConfirm({
                title: `清除${label}浏览数据？`,
                description: message,
                confirmLabel: '确认清除',
                cancelLabel: '取消',
                danger: true,
            })
            : window.confirm(message);
        if (!confirmed) return;

        setBusy(true);
        try {
            const { ok, json } = await postAjax(data.ajaxUrl, {
                action: data.action,
                nonce: data.nonce,
                post_type: postType,
            });
            if (ok && json?.success) {
                const nextCount = Number.isFinite(Number(json?.data?.count)) ? Math.max(0, Number(json.data.count)) : 0;
                setCount(nextCount);
                notify(responseMessage(json, `已清除${label}浏览量数据。`), 'success');
                return;
            }
            notify(responseMessage(json, '清除浏览量数据失败，请稍后重试。'), 'error');
        } catch {
            notify('清除浏览量数据失败，请稍后重试。', 'error');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="oyiso-view-clear-widget">
            <SettingsButton
                variant="secondary"
                data-view-metrics-clear={postType}
                disabled={busy || count <= 0}
                onClick={handleClear}
            >
                {busy
                    ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" />
                    : <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />}
                {busy ? '清除中…' : `清除${label}浏览数据`}
            </SettingsButton>
            <p className="oyiso-setting-description">
                {count > 0
                    ? `当前有 ${count} 条${label}包含浏览数据，清除后不可恢复。`
                    : `当前暂无${label}浏览数据。`}
            </p>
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
            <Collapsible.Root open={Boolean(result?.results?.length)}>
                <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                    <div className="oyiso-settings-collapsible-clip">
                        <div className="oyiso-tg-test-status-wrap">
                            <div id="oyiso-tg-test-status" className={toneClass || undefined} role="status" aria-live="polite">
                                {result?.results?.length ? (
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
                                ) : null}
                            </div>
                        </div>
                    </div>
                </Collapsible.Panel>
            </Collapsible.Root>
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
                        <MobileSheetHandle onClose={() => setDialogOpen(false)} />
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
                                            <td>{item.username || '-'}</td>
                                            <td>
                                                <span className="oyiso-badge" data-tone={item.locked ? 'danger' : 'warning'}>
                                                    <span className="oyiso-badge-dot" aria-hidden="true" />
                                                    {item.locked ? '已拦截' : '观察中'}
                                                </span>
                                            </td>
                                            <td className="oyiso-login-details-num">{item.attempts} / {item.max_attempts}</td>
                                            <td className="oyiso-login-details-num">{formatRemaining(item.remaining_seconds)}</td>
                                            <td className="oyiso-login-details-num">{item.last_attempt || '-'}</td>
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

function normalizeRouteSlug(raw) {
    const cleaned = String(raw || '')
        .trim()
        .replace(/\\+/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .replace(/\/{2,}/g, '/');
    return cleaned || 'catalog';
}

function generateAccessKey(length = 16) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(length);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < length; i += 1) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }
    let out = '';
    for (let i = 0; i < length; i += 1) {
        out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
}

function appendAccessKey(url, mode, key) {
    if (!url || mode !== 'token' || !key) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}key=${encodeURIComponent(key)}`;
}

function ProductTableRoutesWidget({ field, data, revertEpoch = 0 }) {
    const initialSlug = String(field?.value ?? data?.savedSlug ?? 'catalog');
    const homeUrl = String(data?.homeUrl || '');
    const baseHome = homeUrl ? (homeUrl.endsWith('/') ? homeUrl : homeUrl + '/') : '/';
    const baseFallback = `${baseHome}?oyiso_wc_product_table=1`;

    const [slug, setSlug] = useState(initialSlug);
    const [savedSlug, setSavedSlug] = useState(() => normalizeRouteSlug(data?.savedSlug || initialSlug));
    const [accessMode, setAccessMode] = useState(() => String(data?.accessMode || 'public'));
    const [accessKey, setAccessKey] = useState(() => String(data?.accessKey || ''));
    const [copiedKey, setCopiedKey] = useState('');
    const timerRef = useRef(0);
    const lastRevertRef = useRef(revertEpoch);
    const inputRef = useRef(null);
    const notify = useNotifyToast();

    if (lastRevertRef.current !== revertEpoch) {
        lastRevertRef.current = revertEpoch;
        const reverted = String(field?.value ?? data?.savedSlug ?? 'catalog');
        if (slug !== reverted) setSlug(reverted);
    }

    useEffect(() => {
        if (!revertEpoch) return undefined;
        const frame = window.requestAnimationFrame(() => {
            const modeChecked = document.querySelector('[name="oyiso[oyiso_wc_product_table_options][access_mode]"]:checked')
                || document.querySelector('input[type="hidden"][name="oyiso[oyiso_wc_product_table_options][access_mode]"]');
            const keyInput = document.querySelector('[name="oyiso[oyiso_wc_product_table_options][access_key]"]');
            if (modeChecked) setAccessMode(String(modeChecked.value || 'public'));
            if (keyInput) setAccessKey(String(keyInput.value || '').trim());
        });
        return () => window.cancelAnimationFrame(frame);
    }, [revertEpoch]);

    useEffect(() => {
        const syncAccessState = () => {
            const modeChecked = document.querySelector('[name="oyiso[oyiso_wc_product_table_options][access_mode]"]:checked')
                || document.querySelector('input[type="hidden"][name="oyiso[oyiso_wc_product_table_options][access_mode]"]');
            const keyInput = document.querySelector('[name="oyiso[oyiso_wc_product_table_options][access_key]"]');
            if (modeChecked) setAccessMode(String(modeChecked.value || 'public'));
            if (keyInput) setAccessKey(String(keyInput.value || '').trim());
        };
        const onSaved = event => {
            const detail = event?.detail || {};
            const ptOpts = detail.options?.oyiso_wc_product_table_options;
            if (ptOpts && typeof ptOpts === 'object') {
                if (typeof ptOpts.slug === 'string') {
                    setSavedSlug(normalizeRouteSlug(ptOpts.slug));
                }
                if (typeof ptOpts.access_mode === 'string') {
                    setAccessMode(ptOpts.access_mode || 'public');
                }
                if (typeof ptOpts.access_key === 'string') {
                    setAccessKey(ptOpts.access_key.trim());
                }
                return;
            }
            const currentVal = inputRef.current ? inputRef.current.value : slug;
            setSavedSlug(normalizeRouteSlug(currentVal));
            syncAccessState();
        };
        const onFormChange = event => {
            const name = event.target?.name || '';
            if (name === 'oyiso[oyiso_wc_product_table_options][access_mode]' || name === 'oyiso[oyiso_wc_product_table_options][access_key]') {
                syncAccessState();
            }
        };
        const onAccessSync = event => {
            if (event.detail && typeof event.detail.accessKey === 'string') {
                setAccessKey(event.detail.accessKey);
            }
            if (event.detail && typeof event.detail.accessMode === 'string') {
                setAccessMode(event.detail.accessMode);
            }
        };
        document.addEventListener('oyiso-settings-saved', onSaved);
        document.addEventListener('change', onFormChange, true);
        document.addEventListener('input', onFormChange, true);
        document.addEventListener('oyiso-pt-access-sync', onAccessSync);
        return () => {
            document.removeEventListener('oyiso-settings-saved', onSaved);
            document.removeEventListener('change', onFormChange, true);
            document.removeEventListener('input', onFormChange, true);
            document.removeEventListener('oyiso-pt-access-sync', onAccessSync);
            if (timerRef.current) window.clearTimeout(timerRef.current);
        };
    }, [slug]);

    const normalizedSlug = normalizeRouteSlug(slug);
    const isSlugUnsaved = normalizedSlug !== savedSlug;
    const prettyUrl = appendAccessKey(baseHome + normalizedSlug, accessMode, accessKey);
    const openPrettyUrl = appendAccessKey(baseHome + (isSlugUnsaved ? savedSlug : normalizedSlug), accessMode, accessKey);
    const fallbackUrl = appendAccessKey(baseFallback, accessMode, accessKey);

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

    return (
        <div className="oyiso-route-editor-wrap">
            <div className="oyiso-route-preview-row">
                <div className="oyiso-route-slug-box">
                    <SettingsTooltip content={baseHome} onlyWhenTruncated>
                        <span className="oyiso-route-slug-prefix" data-tooltip-ellipsis="">{baseHome}</span>
                    </SettingsTooltip>
                    <input
                        ref={inputRef}
                        type="text"
                        id={field?.key}
                        name={field?.name}
                        className="oyiso-route-slug-input"
                        value={slug}
                        placeholder="catalog"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="页面路径"
                        onChange={event => setSlug(event.target.value)}
                    />
                    {accessMode === 'token' && accessKey ? (
                        <SettingsTooltip content={`?key=${accessKey}`} onlyWhenTruncated>
                            <span className="oyiso-route-slug-query" data-tooltip-ellipsis="">
                                ?key={accessKey}
                            </span>
                        </SettingsTooltip>
                    ) : null}
                </div>
                <div className="oyiso-route-preview-actions">
                    <SettingsTooltip content={copiedKey === 'pretty' ? '已复制' : '复制访问链接'}>
                        <SettingsButton
                            variant="secondary"
                            iconOnly
                            className={copiedKey === 'pretty' ? 'is-copied' : undefined}
                            aria-label={copiedKey === 'pretty' ? '已复制' : '复制访问链接'}
                            onClick={() => handleCopy('pretty', prettyUrl)}
                        >
                            {copiedKey === 'pretty'
                                ? <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                                : <Copy size={15} strokeWidth={1.8} aria-hidden="true" />}
                        </SettingsButton>
                    </SettingsTooltip>
                    <SettingsTooltip content={isSlugUnsaved ? '新路径保存后生效，当前打开旧路径' : '在新标签页打开'}>
                        <a
                            href={openPrettyUrl}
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

            <Collapsible.Root open={isSlugUnsaved}>
                <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                    <div className="oyiso-settings-collapsible-clip">
                        <div className="oyiso-route-unsaved-wrap">
                            <p className="oyiso-route-unsaved-hint">保存更改后自动刷新固定链接，新路径即刻生效。</p>
                        </div>
                    </div>
                </Collapsible.Panel>
            </Collapsible.Root>

            <SettingsDisclosure
                trigger="备用链接"
                className="oyiso-route-fallback-disclosure"
                triggerClassName="oyiso-route-fallback-trigger"
            >
                <div className="oyiso-route-fallback-panel">
                    <div className="oyiso-route-preview-row">
                        <SettingsInput
                            type="text"
                            className="oyiso-route-preview-input"
                            value={fallbackUrl}
                            readOnly
                            aria-label="备用访问链接"
                            onClick={event => event.currentTarget.select()}
                        />
                        <div className="oyiso-route-preview-actions">
                            <SettingsTooltip content={copiedKey === 'fallback' ? '已复制' : '复制备用链接'}>
                                <SettingsButton
                                    variant="secondary"
                                    size="sm"
                                    iconOnly
                                    className={copiedKey === 'fallback' ? 'is-copied' : undefined}
                                    aria-label={copiedKey === 'fallback' ? '已复制' : '复制备用链接'}
                                    onClick={() => handleCopy('fallback', fallbackUrl)}
                                >
                                    {copiedKey === 'fallback'
                                        ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                        : <Copy size={14} strokeWidth={1.8} aria-hidden="true" />}
                                </SettingsButton>
                            </SettingsTooltip>
                            <SettingsTooltip content="在新标签页打开备用链接">
                                <a
                                    href={fallbackUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="button button-secondary button-small oyiso-icon-btn"
                                    aria-label="在新标签页打开备用链接"
                                >
                                    <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                                </a>
                            </SettingsTooltip>
                        </div>
                    </div>
                    <p className="oyiso-setting-description">伪静态（Rewrite）失效导致 404 时使用。</p>
                </div>
            </SettingsDisclosure>
        </div>
    );
}

function ProductTableAccessKeyWidget({ field, revertEpoch = 0 }) {
    const initialValue = String(field?.value ?? '');
    const [value, setValue] = useState(initialValue);
    const [copied, setCopied] = useState(false);
    const inputRef = useRef(null);
    const timerRef = useRef(0);
    const lastRevertRef = useRef(revertEpoch);
    const notify = useNotifyToast();

    if (lastRevertRef.current !== revertEpoch) {
        lastRevertRef.current = revertEpoch;
        const reverted = String(field?.value ?? '');
        if (value !== reverted) setValue(reverted);
    }

    const commitValue = useCallback(nextVal => {
        setValue(nextVal);
        document.dispatchEvent(new CustomEvent('oyiso-pt-access-sync', { detail: { accessKey: nextVal } }));
        window.requestAnimationFrame(() => {
            const el = inputRef.current;
            if (!el) return;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }, []);

    // Auto-generate a key when switching access_mode to token with empty key
    useEffect(() => {
        const onModeChange = event => {
            if (event.target?.name !== 'oyiso[oyiso_wc_product_table_options][access_mode]') return;
            const mode = String(event.target.value || 'public');
            document.dispatchEvent(new CustomEvent('oyiso-pt-access-sync', { detail: { accessMode: mode } }));
            if (mode === 'token' && !(inputRef.current?.value || '').trim()) {
                commitValue(generateAccessKey(16));
            }
        };
        document.addEventListener('change', onModeChange, true);
        return () => {
            document.removeEventListener('change', onModeChange, true);
            if (timerRef.current) window.clearTimeout(timerRef.current);
        };
    }, [commitValue]);

    async function handleCopy() {
        if (!value.trim()) return;
        const ok = await copyText(value.trim());
        if (!ok) {
            notify('复制失败，请手动复制。', 'error');
            return;
        }
        setCopied(true);
        notify('访问密钥已复制', 'success');
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    }

    return (
        <div className="oyiso-route-preview-row oyiso-route-key-row">
            <SettingsInput
                ref={inputRef}
                type="text"
                id={field?.key}
                name={field?.name}
                className="oyiso-route-key-input"
                value={value}
                placeholder="输入自定义密钥或点击右侧生成"
                autoComplete="off"
                spellCheck={false}
                onChange={event => {
                    const next = event.target.value.replace(/[^A-Za-z0-9_-]/g, '');
                    setValue(next);
                    document.dispatchEvent(new CustomEvent('oyiso-pt-access-sync', { detail: { accessKey: next } }));
                }}
            />
            <div className="oyiso-route-preview-actions">
                <SettingsTooltip content="随机生成密钥">
                    <SettingsButton
                        variant="secondary"
                        iconOnly
                        aria-label="随机生成密钥"
                        onClick={() => {
                            commitValue(generateAccessKey(16));
                            notify('已生成新密钥，请保存更改', 'success');
                        }}
                    >
                        <RefreshCw size={14.5} strokeWidth={1.9} aria-hidden="true" />
                    </SettingsButton>
                </SettingsTooltip>
                <SettingsTooltip content={copied ? '已复制' : '复制密钥'}>
                    <SettingsButton
                        variant="secondary"
                        iconOnly
                        disabled={!value.trim()}
                        className={copied ? 'is-copied' : undefined}
                        aria-label={copied ? '已复制' : '复制密钥'}
                        onClick={handleCopy}
                    >
                        {copied
                            ? <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                            : <Copy size={15} strokeWidth={1.8} aria-hidden="true" />}
                    </SettingsButton>
                </SettingsTooltip>
            </div>
        </div>
    );
}

function readLiveUnifiedChannels(form, fallback = []) {
    if (!form) return fallback;
    const section = form.querySelector('[data-setting-id="oyiso_notify_channels"]');
    if (!section) return fallback;
    const specs = [
        { group: 'wecom_webhooks', platform: 'wecom', fallbackName: '企业微信群' },
        { group: 'telegram_channels', platform: 'telegram', fallbackName: 'Telegram 群组' },
    ];
    const list = [];
    let foundHost = false;
    for (const { group, platform, fallbackName } of specs) {
        const host = section.querySelector(`[data-setting-group="${group}"]`);
        if (!host) continue;
        foundHost = true;
        const items = host.querySelectorAll('.oyiso-setting-group-item');
        items.forEach((item, index) => {
            const idInput = item.querySelector('input[type="hidden"][name$="[id]"]');
            const id = String(idInput?.value || '').trim();
            if (!id) return;
            const nameInput = item.querySelector('input[name$="[name]"]');
            const enabledInput = item.querySelector('input[name$="[enabled]"]');
            const rawName = String(nameInput?.value || '').trim();
            const rawEnabled = String(enabledInput?.value ?? '0');
            list.push({
                id,
                platform,
                name: rawName || `${fallbackName} ${index + 1}`,
                enabled: rawEnabled === '1' || rawEnabled === 'true',
            });
        });
    }
    return foundHost ? list : fallback;
}

function NotifyChannelPickerWidget({ field, data, revertEpoch = 0 }) {
    const initialList = Array.isArray(data?.channels) ? data.channels : [];
    const normalizeSelected = raw => (Array.isArray(raw)
        ? [...new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean))]
        : []);
    const [selected, setSelected] = useState(() => normalizeSelected(field.value));
    const [channels, setChannels] = useState(initialList);
    const wrapRef = useRef(null);
    const chipsRef = useRef(null);
    const markerRef = useRef(null);
    const prevRevertEpochRef = useRef(revertEpoch);
    const mountedRef = useRef(false);

    if (prevRevertEpochRef.current !== revertEpoch) {
        prevRevertEpochRef.current = revertEpoch;
        setSelected(normalizeSelected(field.value));
    }

    const { flatItems, groups, itemById } = useMemo(() => {
        const wecom = [];
        const telegram = [];
        const map = new Map();
        for (const c of channels) {
            const item = {
                value: c.id,
                label: c.name,
                platform: c.platform,
                enabled: c.enabled,
            };
            map.set(c.id, item);
            if (c.platform === 'wecom') wecom.push(item);
            else telegram.push(item);
        }
        const grouped = [];
        if (wecom.length) grouped.push({ value: '企业微信', items: wecom });
        if (telegram.length) grouped.push({ value: 'Telegram', items: telegram });
        return {
            flatItems: [...wecom, ...telegram],
            groups: grouped,
            itemById: map,
        };
    }, [channels]);

    const activeSelected = selected.filter(id => itemById.has(id));
    const selectedItems = activeSelected.map(id => itemById.get(id)).filter(Boolean);
    const activeSelectedKey = activeSelected.join('\u0001');
    const prevActiveKeyRef = useRef(activeSelectedKey);

    useLayoutEffect(() => {
        const form = wrapRef.current?.closest('form');
        const nextChannels = form ? readLiveUnifiedChannels(form, initialList) : initialList;
        const nextIds = new Set(nextChannels.map(c => c.id));
        const nextKey = selected.filter(id => nextIds.has(id)).join('\u0001');
        prevActiveKeyRef.current = nextKey;
        setChannels(nextChannels);
    }, [revertEpoch]);

    useEffect(() => {
        const form = wrapRef.current?.closest('form');
        if (!form) return;
        const sync = () => setChannels(readLiveUnifiedChannels(form, initialList));
        sync();
        const section = form.querySelector('[data-setting-id="oyiso_notify_channels"]');
        if (!section) return;
        const onEvent = () => sync();
        section.addEventListener('input', onEvent, true);
        section.addEventListener('change', onEvent, true);
        let observer = null;
        if (typeof MutationObserver !== 'undefined') {
            observer = new MutationObserver(sync);
            observer.observe(section, { childList: true, subtree: true });
        }
        return () => {
            section.removeEventListener('input', onEvent, true);
            section.removeEventListener('change', onEvent, true);
            observer?.disconnect();
        };
    }, []);

    useEffect(() => {
        if (!mountedRef.current) {
            mountedRef.current = true;
            prevActiveKeyRef.current = activeSelectedKey;
            return;
        }
        if (prevActiveKeyRef.current === activeSelectedKey) {
            return;
        }
        prevActiveKeyRef.current = activeSelectedKey;
        markerRef.current?.dispatchEvent(new Event('change', { bubbles: true }));
    }, [activeSelectedKey]);

    const renderPlatformIcon = platform => (platform === 'wecom'
        ? <MessageSquare size={12.5} strokeWidth={1.9} className="oyiso-channel-chip-icon" aria-hidden="true" />
        : <Send size={12.5} strokeWidth={1.9} className="oyiso-channel-chip-icon" aria-hidden="true" />);

    return (
        <div ref={wrapRef} className="oyiso-channel-picker" data-notify-channel-picker={field.id || ''}>
            <Combobox.Root
                items={groups.length > 0 ? groups : flatItems}
                value={selectedItems}
                multiple
                itemToStringLabel={item => item.label}
                isItemEqualToValue={(a, b) => a.value === b.value}
                onValueChange={next => {
                    setSelected(next.map(item => item.value));
                }}
            >
                <input ref={markerRef} type="hidden" name={field.name} value="" />
                {activeSelected.map(id => (
                    <input key={id} type="hidden" name={`${field.name}[]`} value={id} />
                ))}
                <Combobox.Chips ref={chipsRef} className="oyiso-combobox">
                    {selectedItems.map(item => (
                        <Combobox.Chip
                            key={item.value}
                            className={'oyiso-combobox-chip' + (!item.enabled ? ' is-disabled-channel' : '')}
                            aria-label={!item.enabled ? `${item.label}（未启用）` : item.label}
                            title={!item.enabled ? '该渠道当前未启用，开启后才会推送' : undefined}
                        >
                            {renderPlatformIcon(item.platform)}
                            <span>{item.label}</span>
                            <Combobox.ChipRemove aria-label={'移除' + item.label}>
                                <X size={13} strokeWidth={2} aria-hidden="true" />
                            </Combobox.ChipRemove>
                        </Combobox.Chip>
                    ))}
                    <Combobox.Input
                        id={field.key}
                        className="oyiso-combobox-input"
                        aria-labelledby={field.title ? field.key + '-label' : undefined}
                        aria-label={!field.title ? '选择通知渠道' : undefined}
                        placeholder={selectedItems.length ? undefined : (channels.length ? '搜索并选择通知渠道' : '暂未配置通知渠道，请先在上方添加')}
                    />
                    <Combobox.Trigger className="oyiso-combobox-trigger" aria-label="显示通知渠道">
                        <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
                    </Combobox.Trigger>
                </Combobox.Chips>
                <Combobox.Portal>
                    <Combobox.Positioner anchor={chipsRef} align="start" className="oyiso-settings-popup-positioner" sideOffset={6} collisionPadding={8} positionMethod="fixed">
                        <Combobox.Popup className="oyiso-settings-options oyiso-settings-options-scroll">
                            <OverlayScrollBox className="oyiso-select-scroll" viewportClassName="oyiso-select-scroll-viewport" contentClassName="oyiso-select-scroll-content">
                                <Combobox.Empty className="oyiso-settings-empty">
                                    {channels.length ? '没有匹配的渠道' : '暂未配置通知渠道，请先在上方添加'}
                                </Combobox.Empty>
                                <Combobox.List>
                                    {group => (
                                        <Combobox.Group key={group.value} items={group.items} className="oyiso-combobox-group">
                                            <Combobox.GroupLabel className="oyiso-combobox-group-label">{group.value}</Combobox.GroupLabel>
                                            <Combobox.Collection>
                                                {item => (
                                                    <Combobox.Item key={item.value} value={item} className="oyiso-combobox-option">
                                                        <span className="oyiso-channel-option-main">
                                                            {renderPlatformIcon(item.platform)}
                                                            <span>{item.label}</span>
                                                            {!item.enabled ? <span className="oyiso-badge" data-tone="neutral">未启用</span> : null}
                                                        </span>
                                                        <Combobox.ItemIndicator>
                                                            <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                                        </Combobox.ItemIndicator>
                                                    </Combobox.Item>
                                                )}
                                            </Combobox.Collection>
                                        </Combobox.Group>
                                    )}
                                </Combobox.List>
                            </OverlayScrollBox>
                        </Combobox.Popup>
                    </Combobox.Positioner>
                </Combobox.Portal>
            </Combobox.Root>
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
import { CompliancePopupPreviewWidget } from './compliance-popup-widgets';
import {
    PostProductCardsPreviewWidget,
    PostProductCardsTemplateWidget,
} from './post-product-cards-widgets';
import { RegistrationCaptchaPreviewWidget } from './registration-captcha-preview-widget';
import {
    CheckoutFormCoreFieldsWidget,
    CheckoutFormCustomFieldsWidget,
} from './checkout-form-widgets';

export function SettingWidget({ field, config, revertEpoch = 0, onWidgetDataRefreshed, onNotify }) {
    if (field.widget === 'notify-channel-picker') return <NotifyChannelPickerWidget field={field} data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'order-email-history') return <OrderEmailHistoryWidget data={field.widget_data} />;
    if (field.widget === 'plugin-cache-clear') return <PluginCacheClearWidget />;
    if (field.widget === 'content-view-metrics-clear') return <ContentViewMetricsClearWidget data={field.widget_data} />;
    if (field.widget === 'telegram-test') return <TelegramTestWidget />;
    if (field.widget === 'login-unlock') return <LoginUnlockWidget />;
    if (field.widget === 'product-table-routes') return <ProductTableRoutesWidget field={field} data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'product-table-access-key') return <ProductTableAccessKeyWidget field={field} revertEpoch={revertEpoch} />;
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
    if (field.widget === 'checkout-maintenance-template' || field.widget === 'compliance-popup-template') {
        return <CheckoutMaintenanceTemplateWidget field={field} revertEpoch={revertEpoch} />;
    }
    if (field.widget === 'post-product-cards-template') {
        return <PostProductCardsTemplateWidget field={field} revertEpoch={revertEpoch} />;
    }
    if (
        field.widget === 'checkout-maintenance-accent'
        || field.widget === 'compliance-popup-accent'
        || field.widget === 'registration-captcha-accent'
        || field.widget === 'post-product-cards-accent'
        || field.widget === 'admin-accent'
    ) {
        return <CheckoutMaintenanceAccentWidget field={field} revertEpoch={revertEpoch} />;
    }
    if (field.widget === 'color-picker') return <CheckoutMaintenanceAccentWidget field={field} revertEpoch={revertEpoch} broadcast={false} />;
    if (field.widget === 'checkout-maintenance-preview') return <CheckoutMaintenancePreviewWidget data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'compliance-popup-preview') return <CompliancePopupPreviewWidget data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'post-product-cards-preview') return <PostProductCardsPreviewWidget data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'registration-captcha-preview') return <RegistrationCaptchaPreviewWidget data={field.widget_data} revertEpoch={revertEpoch} />;
    if (field.widget === 'checkout-form-core-fields') return <CheckoutFormCoreFieldsWidget field={field} revertEpoch={revertEpoch} />;
    if (field.widget === 'checkout-form-custom-fields') return <CheckoutFormCustomFieldsWidget field={field} revertEpoch={revertEpoch} />;
    return null;
}

export function SettingAfterWidget({ name, scope }) {
    if (name === 'render-service-check') return <RenderServiceCheckWidget />;
    if (name === 'wecom-test') return <WeComTestWidget scope={scope} />;
    if (name === 'telegram-screenshot-test') return <TelegramScreenshotTestWidget scope={scope} />;
    if (name === 'telegram-notify-channel-test') return <TelegramNotifyChannelTestWidget scope={scope} />;
    return null;
}
