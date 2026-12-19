import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import { Cookie, Eye, LoaderCircle, ShieldCheck } from 'lucide-react';
import { SettingsButton, SettingsSegmentedControl, SmoothHeightStage } from './form-controls';
import {
    computeSurfaceColorVars,
    normalizeMaintenanceColor,
    previewEventName,
    renderSafePreviewMessage,
} from './checkout-maintenance-widgets';

const DEFAULT_ACCENT = '#18181b';

function interpolateAge(text, age) {
    return String(text ?? '').replaceAll('{age}', String(age));
}

function resolveAge(raw, fallback = 18) {
    const parsed = Number.parseInt(String(raw ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(13, Math.min(25, parsed));
}

export function CompliancePopupPreviewWidget({ data, revertEpoch = 0 }) {
    const defaults = useMemo(() => ({
        age_enabled: true,
        age_minimum: 18,
        age_title: 'Age Verification',
        age_message: 'You must be at least {age} years old to enter this website. Please confirm your age to continue.',
        age_confirm_button: 'I am {age}+, Enter',
        age_deny_button: 'Under {age}, Exit',
        age_deny_url: 'https://www.google.com',
        cookie_enabled: false,
        cookie_layout: 'card',
        cookie_title: 'We use cookies',
        cookie_message: 'We use cookies to improve your browsing experience, personalize content, and analyze site traffic.',
        cookie_accept_button: 'Accept All',
        cookie_reject_button: 'Reject Non-Essential',
        cookie_privacy_url: '',
        cookie_privacy_label: 'Privacy Policy',
        template: 'default',
        theme: 'light',
        accent: DEFAULT_ACCENT,
        ...(data?.defaults || {}),
    }), [data]);

    const templates = useMemo(
        () => (Array.isArray(data?.templates) && data.templates.length ? data.templates : ['default']),
        [data]
    );
    const settingsRoot = data?.settingsRoot || 'oyiso[oyiso_compliance_popup_options]';
    const channel = data?.channel || 'compliance';
    const previewUrl = data?.previewUrl || '';
    const nonce = data?.nonce || '';
    const wpPrivacyUrl = data?.wpPrivacyUrl || '';

    const [previewTab, setPreviewTab] = useState(() => (
        data?.initial?.age_enabled === false && data?.initial?.cookie_enabled ? 'cookie' : 'age'
    ));
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState(false);
    const [modalPayload, setModalPayload] = useState(null);
    const busyRef = useRef(false);
    const containerRef = useRef(null);
    const popupRef = useRef(null);

    const readLiveSettings = useCallback(() => {
        const next = { ...defaults, ...(data?.initial || {}) };
        const textFields = [
            'age_minimum', 'age_title', 'age_message', 'age_confirm_button', 'age_deny_button', 'age_deny_url',
            'cookie_layout', 'cookie_title', 'cookie_message', 'cookie_accept_button', 'cookie_reject_button',
            'cookie_privacy_url', 'cookie_privacy_label', 'template', 'theme', 'accent',
        ];
        const allowBlank = new Set(['age_deny_url', 'cookie_reject_button', 'cookie_privacy_url']);
        for (const fieldName of textFields) {
            const input = document.querySelector(`[name="${settingsRoot}[${fieldName}]"]`);
            if (!input) continue;
            const editor = (fieldName === 'age_message' || fieldName === 'cookie_message')
                && window.tinymce && window.tinymce.get(input.id);
            const raw = editor && !editor.isHidden()
                ? editor.getContent()
                : (fieldName === 'accent' && input.dataset?.oyisoEffectiveAccent ? input.dataset.oyisoEffectiveAccent : input.value);
            if (typeof raw === 'string') {
                const trimmed = raw.trim();
                next[fieldName] = trimmed !== '' || allowBlank.has(fieldName) ? trimmed : defaults[fieldName];
            }
        }
        next.age_minimum = resolveAge(next.age_minimum, defaults.age_minimum);
        next.template = templates.includes(next.template) ? next.template : 'default';
        next.theme = next.theme === 'dark' ? 'dark' : 'light';
        next.cookie_layout = ['card', 'banner', 'modal'].includes(next.cookie_layout) ? next.cookie_layout : 'card';
        next.accent = normalizeMaintenanceColor(next.accent, defaults.accent);
        return next;
    }, [data?.initial, defaults, settingsRoot, templates]);

    const [live, setLive] = useState(() => ({ ...defaults, ...(data?.initial || {}) }));

    const syncLive = useCallback(() => {
        const next = readLiveSettings();
        setLive(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    }, [readLiveSettings]);

    useEffect(() => {
        syncLive();
        const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(syncLive) : 0;
        const form = containerRef.current?.closest('form') || document;
        const prefix = `${settingsRoot}[`;
        const accentEvent = previewEventName(channel, 'accent');
        const themeEvent = previewEventName(channel, 'theme');

        const onFieldEvent = event => {
            const name = event.target?.name;
            if (typeof name === 'string' && name.startsWith(prefix)) {
                syncLive();
            }
        };
        const onAccentPreview = event => {
            if (typeof event.detail !== 'string') return;
            const accent = normalizeMaintenanceColor(event.detail, defaults.accent);
            setLive(prev => (prev.accent === accent ? prev : { ...prev, accent }));
        };
        const onThemePreview = event => {
            if (event.detail !== 'light' && event.detail !== 'dark') return;
            setLive(prev => (prev.theme === event.detail ? prev : { ...prev, theme: event.detail }));
        };
        const onRestored = () => {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(syncLive);
            else syncLive();
        };

        form.addEventListener('input', onFieldEvent);
        form.addEventListener('change', onFieldEvent);
        document.addEventListener(accentEvent, onAccentPreview);
        document.addEventListener(themeEvent, onThemePreview);
        document.addEventListener('oyiso-settings-restored', onRestored);
        return () => {
            if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            form.removeEventListener('input', onFieldEvent);
            form.removeEventListener('change', onFieldEvent);
            document.removeEventListener(accentEvent, onAccentPreview);
            document.removeEventListener(themeEvent, onThemePreview);
            document.removeEventListener('oyiso-settings-restored', onRestored);
        };
    }, [channel, defaults.accent, revertEpoch, settingsRoot, syncLive]);

    async function handleOpenModalPreview() {
        if (busyRef.current) return;
        const current = readLiveSettings();
        if (!previewUrl) {
            setModalPayload(current);
            setOpen(true);
            return;
        }
        busyRef.current = true;
        setBusy(true);
        setFailed(false);
        try {
            const response = await window.fetch(previewUrl, {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {
                    'Content-Type': 'application/json',
                    'X-WP-Nonce': nonce,
                },
                body: JSON.stringify(current),
            });
            if (!response.ok) throw new Error('Preview failed');
            const payload = await response.json();
            setModalPayload(payload);
            setOpen(true);
        } catch {
            setFailed(true);
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    const isCookie = previewTab === 'cookie';
    const liveColorVars = useMemo(
        () => computeSurfaceColorVars(live.accent, defaults.accent, '--oyiso-compliance'),
        [live.accent, defaults.accent]
    );
    const liveAge = resolveAge(live.age_minimum, defaults.age_minimum);
    const liveTitle = isCookie
        ? (live.cookie_title || defaults.cookie_title)
        : interpolateAge(live.age_title || defaults.age_title, liveAge);
    const liveRawMessage = isCookie
        ? (live.cookie_message || defaults.cookie_message)
        : interpolateAge(live.age_message || defaults.age_message, liveAge);
    const liveMessage = useMemo(() => renderSafePreviewMessage(liveRawMessage), [liveRawMessage]);
    const livePrimary = isCookie
        ? (live.cookie_accept_button || defaults.cookie_accept_button)
        : interpolateAge(live.age_confirm_button || defaults.age_confirm_button, liveAge);
    const liveSecondary = isCookie
        ? (typeof live.cookie_reject_button === 'string' ? live.cookie_reject_button : defaults.cookie_reject_button)
        : interpolateAge(live.age_deny_button || defaults.age_deny_button, liveAge);
    const livePrivacyUrl = live.cookie_privacy_url || wpPrivacyUrl;
    const livePrivacyLabel = live.cookie_privacy_label || defaults.cookie_privacy_label;
    const liveCookieLayout = ['card', 'banner', 'modal'].includes(live.cookie_layout) ? live.cookie_layout : 'card';

    const activeModal = modalPayload || live;
    const modalColorVars = computeSurfaceColorVars(activeModal.accent, defaults.accent, '--oyiso-compliance');
    const modalAge = resolveAge(activeModal.age_minimum, defaults.age_minimum);
    const modalTitle = isCookie
        ? (activeModal.cookie_title || defaults.cookie_title)
        : interpolateAge(activeModal.age_title || defaults.age_title, modalAge);
    const modalHtml = isCookie ? activeModal.cookieMessageHtml : activeModal.ageMessageHtml;
    const modalFallbackMsg = useMemo(
        () => renderSafePreviewMessage(
            isCookie
                ? (activeModal.cookie_message || defaults.cookie_message)
                : interpolateAge(activeModal.age_message || defaults.age_message, modalAge)
        ),
        [activeModal.age_message, activeModal.cookie_message, defaults.age_message, defaults.cookie_message, isCookie, modalAge]
    );
    const modalPrimary = isCookie
        ? (activeModal.cookie_accept_button || defaults.cookie_accept_button)
        : interpolateAge(activeModal.age_confirm_button || defaults.age_confirm_button, modalAge);
    const modalSecondary = isCookie
        ? (typeof activeModal.cookie_reject_button === 'string' ? activeModal.cookie_reject_button : defaults.cookie_reject_button)
        : interpolateAge(activeModal.age_deny_button || defaults.age_deny_button, modalAge);
    const modalPrivacyUrl = activeModal.cookie_privacy_url || wpPrivacyUrl;
    const modalPrivacyLabel = activeModal.cookie_privacy_label || defaults.cookie_privacy_label;
    const modalLayout = isCookie
        ? (['card', 'banner', 'modal'].includes(activeModal.cookie_layout) ? activeModal.cookie_layout : 'card')
        : 'modal';

    const cardSurfaceClass = isCookie && liveCookieLayout !== 'modal'
        ? `oyiso-compliance-dialog oyiso-compliance-live-card oyiso-compliance-surface--${liveCookieLayout}`
        : 'oyiso-compliance-dialog oyiso-compliance-live-card';

    const popupSurfaceClass = isCookie && modalLayout !== 'modal'
        ? `oyiso-compliance-dialog oyiso-compliance-preview-popup oyiso-compliance-surface--${modalLayout}`
        : 'oyiso-compliance-dialog oyiso-compliance-preview-popup';

    return (
        <div ref={containerRef} className="oyiso-compliance-preview-widget">
            <div className="oyiso-compliance-preview-bar">
                <SettingsSegmentedControl
                    ariaLabel="切换合规预览类型"
                    value={previewTab}
                    onValueChange={setPreviewTab}
                    items={[
                        {
                            value: 'age',
                            label: '年龄验证',
                            icon: <ShieldCheck size={13} strokeWidth={1.9} aria-hidden="true" />,
                            itemProps: { 'data-compliance-preview-tab': 'age' },
                        },
                        {
                            value: 'cookie',
                            label: 'Cookie 同意',
                            icon: <Cookie size={13} strokeWidth={1.9} aria-hidden="true" />,
                            itemProps: { 'data-compliance-preview-tab': 'cookie' },
                        },
                    ]}
                />
                <SettingsButton
                    variant="secondary"
                    data-oyiso-compliance-preview-btn=""
                    disabled={busy}
                    aria-busy={busy ? 'true' : undefined}
                    onClick={handleOpenModalPreview}
                >
                    {busy
                        ? <LoaderCircle size={14} strokeWidth={1.9} className="oyiso-settings-spinner" aria-hidden="true" />
                        : <Eye size={14} strokeWidth={1.8} aria-hidden="true" />}
                    弹窗预览
                </SettingsButton>
            </div>

            <SmoothHeightStage triggerKey={`${previewTab}:${live.template}:${liveCookieLayout}`}>
                <div
                    className="oyiso-maintenance-live-stage"
                    data-template={live.template}
                    data-theme={live.theme}
                    data-oyiso-compliance-live-preview={previewTab}
                >
                <div
                    className={cardSurfaceClass}
                    data-template={live.template}
                    data-theme={live.theme}
                    data-layout={isCookie ? liveCookieLayout : 'modal'}
                    style={liveColorVars}
                >
                    <div className={isCookie ? 'oyiso-compliance-dialog__content oyiso-compliance-cookie__content' : 'oyiso-compliance-dialog__content'}>
                        <div className={isCookie ? 'oyiso-compliance-cookie__body' : undefined}>
                            <div className="oyiso-compliance-dialog__header">
                                <div className="oyiso-compliance-dialog__icon" aria-hidden="true">
                                    {isCookie
                                        ? <Cookie size={20} strokeWidth={1.8} aria-hidden="true" />
                                        : <ShieldCheck size={20} strokeWidth={1.8} aria-hidden="true" />}
                                </div>
                                <div className="oyiso-compliance-dialog__title" data-oyiso-compliance-live-title="">
                                    {liveTitle}
                                </div>
                            </div>
                            <div
                                className="oyiso-compliance-dialog__message"
                                data-format={liveMessage.isHtml ? 'html' : 'text'}
                                data-oyiso-compliance-live-message=""
                            >
                                {liveMessage.content}
                                {isCookie && livePrivacyUrl ? (
                                    <div className="oyiso-compliance-cookie__policy">
                                        <a href={livePrivacyUrl} target="_blank" rel="noopener noreferrer">
                                            {livePrivacyLabel}
                                        </a>
                                    </div>
                                ) : null}
                            </div>
                        </div>
                        <div className="oyiso-compliance-dialog__actions">
                            {liveSecondary ? (
                                <button
                                    type="button"
                                    className="oyiso-compliance-dialog__secondary"
                                    tabIndex={-1}
                                    data-oyiso-compliance-live-secondary=""
                                >
                                    {liveSecondary}
                                </button>
                            ) : null}
                            <button
                                type="button"
                                className="oyiso-compliance-dialog__primary"
                                tabIndex={-1}
                                data-oyiso-compliance-live-primary=""
                            >
                                {livePrimary}
                            </button>
                        </div>
                    </div>
                </div>
                </div>
            </SmoothHeightStage>

            <p className="oyiso-setting-error" role="alert" hidden={!failed}>
                预览失败，请刷新页面后重试。
            </p>

            <Dialog.Root open={open} onOpenChange={setOpen}>
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-compliance-backdrop" />
                    <Dialog.Popup
                        ref={popupRef}
                        initialFocus={popupRef}
                        className={popupSurfaceClass}
                        data-template={activeModal.template || 'default'}
                        data-theme={activeModal.theme === 'dark' ? 'dark' : 'light'}
                        data-layout={modalLayout}
                        style={modalColorVars}
                        aria-labelledby="oyiso-compliance-preview-title"
                        aria-describedby="oyiso-compliance-preview-message"
                    >
                        <div className={isCookie ? 'oyiso-compliance-dialog__content oyiso-compliance-cookie__content' : 'oyiso-compliance-dialog__content'}>
                            <div className={isCookie ? 'oyiso-compliance-cookie__body' : undefined}>
                                <div className="oyiso-compliance-dialog__header">
                                    <div className="oyiso-compliance-dialog__icon" aria-hidden="true">
                                        {isCookie
                                            ? <Cookie size={20} strokeWidth={1.8} aria-hidden="true" />
                                            : <ShieldCheck size={20} strokeWidth={1.8} aria-hidden="true" />}
                                    </div>
                                    <Dialog.Title id="oyiso-compliance-preview-title" className="oyiso-compliance-dialog__title">
                                        {modalTitle}
                                    </Dialog.Title>
                                </div>
                                {typeof modalHtml === 'string' && modalHtml.trim() !== '' ? (
                                    <div id="oyiso-compliance-preview-message" className="oyiso-compliance-dialog__message" data-format="html">
                                        <div dangerouslySetInnerHTML={{ __html: modalHtml }} />
                                        {isCookie && modalPrivacyUrl ? (
                                            <div className="oyiso-compliance-cookie__policy">
                                                <a href={modalPrivacyUrl} target="_blank" rel="noopener noreferrer">
                                                    {modalPrivacyLabel}
                                                </a>
                                            </div>
                                        ) : null}
                                    </div>
                                ) : (
                                    <div
                                        id="oyiso-compliance-preview-message"
                                        className="oyiso-compliance-dialog__message"
                                        data-format={modalFallbackMsg.isHtml ? 'html' : 'text'}
                                    >
                                        {modalFallbackMsg.content}
                                        {isCookie && modalPrivacyUrl ? (
                                            <div className="oyiso-compliance-cookie__policy">
                                                <a href={modalPrivacyUrl} target="_blank" rel="noopener noreferrer">
                                                    {modalPrivacyLabel}
                                                </a>
                                            </div>
                                        ) : null}
                                    </div>
                                )}
                            </div>
                            <div className="oyiso-compliance-dialog__actions">
                                {modalSecondary ? (
                                    <Dialog.Close className="oyiso-compliance-dialog__secondary">
                                        {modalSecondary}
                                    </Dialog.Close>
                                ) : null}
                                <Dialog.Close className="oyiso-compliance-dialog__primary">
                                    {modalPrimary}
                                </Dialog.Close>
                            </div>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}
