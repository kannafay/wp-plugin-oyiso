import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Button } from '@base-ui/react/button';
import { Dialog } from '@base-ui/react/dialog';
import { Toast } from '@base-ui/react/toast';
import { Camera, Copy, Download, FileCode, Image as ImageIcon, LoaderCircle, Maximize2, Minimize2, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { SettingsEmptyState, SettingsSegmentedControl, SettingsTooltip } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';
import { OverlayScrollBox } from './scrollbar';

const KNOWN_STATUSES = new Set(['sent', 'partial', 'failed', 'queued', 'sending', 'retrying', 'not_sent', 'disabled']);

function postAjax(url, params) {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) body.set(key, String(value));
    }
    return fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body,
    }).then(async response => {
        let json = null;
        try { json = await response.json(); } catch { /* Non-JSON response */ }
        return { ok: response.ok, json };
    });
}

function getResponseMessage(json, fallback) {
    return json?.data?.message || fallback;
}

function convertImageBlobToPng(blob) {
    if (blob.type === 'image/png') return Promise.resolve(blob);
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(blob);
        const source = new Image();
        source.onload = () => {
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            URL.revokeObjectURL(objectUrl);
            canvas.width = source.naturalWidth;
            canvas.height = source.naturalHeight;
            if (!context) return reject(new Error('Canvas unavailable'));
            context.drawImage(source, 0, 0);
            canvas.toBlob(pngBlob => (pngBlob ? resolve(pngBlob) : reject(new Error('PNG conversion failed'))), 'image/png');
        };
        source.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Image decode failed'));
        };
        source.src = objectUrl;
    });
}

function copyPngWithLegacyCommand(pngBlob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const container = document.createElement('div');
            const image = document.createElement('img');
            const selection = window.getSelection();
            const range = document.createRange();
            container.contentEditable = 'true';
            container.setAttribute('aria-hidden', 'true');
            container.style.cssText = 'position:fixed;left:-10000px;top:0;';
            image.src = String(reader.result || '');
            container.appendChild(image);
            document.body.appendChild(container);
            range.selectNodeContents(container);
            if (selection) {
                selection.removeAllRanges();
                selection.addRange(range);
            }
            let copied = false;
            try { copied = document.execCommand('copy'); } finally {
                selection?.removeAllRanges();
                container.remove();
            }
            if (copied) resolve();
            else reject(new Error('Legacy copy failed'));
        };
        reader.onerror = () => reject(new Error('Image read failed'));
        reader.readAsDataURL(pngBlob);
    });
}

async function writePngToClipboard(pngBlob) {
    if (navigator.clipboard?.write && window.ClipboardItem) {
        try {
            await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pngBlob })]);
            return;
        } catch {
            // Fall through to legacy command for HTTP/local environments.
        }
    }
    await copyPngWithLegacyCommand(pngBlob);
}

export function ArchiveManagerModal({ form }) {
    const config = window.oyisoOrderEmailArchiveManager;
    const labels = config?.labels || {};
    const toastManager = Toast.useToastManager();

    const notify = useCallback((text, type = 'success') => {
        if (!text) return;
        const normalized = type === 'error' ? 'error' : type === 'warning' || type === 'partial' ? 'warning' : 'success';
        toastManager?.add?.({
            title: text,
            type: normalized,
            timeout: normalized === 'error' ? 4800 : 3200,
        });
    }, [toastManager]);

    const [open, setOpen] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [records, setRecords] = useState([]);
    const [listState, setListState] = useState({ loading: false, error: '' });
    const [activeId, setActiveId] = useState('');
    const [activePreview, setActivePreview] = useState('');
    const [previewStatus, setPreviewStatus] = useState({ loading: false, message: '请选择左侧订单查看文件', url: '' });
    const [filesBusy, setFilesBusy] = useState(false);
    const [sendMode, setSendMode] = useState('');
    const [copying, setCopying] = useState(false);
    const [savedRetention, setSavedRetention] = useState(() => String(config?.savedRetention || '24'));
    const [confirmState, setConfirmState] = useState(null);

    const requestSeq = useRef(0);
    const htmlTimer = useRef(0);
    const activePreviewRef = useRef(activePreview);
    activePreviewRef.current = activePreview;
    const activeIdRef = useRef(activeId);
    activeIdRef.current = activeId;
    const isPermanentRef = useRef(savedRetention === '0');
    isPermanentRef.current = savedRetention === '0';
    const openRef = useRef(open);
    openRef.current = open;
    const lastConfirmRef = useRef(null);
    if (confirmState) lastConfirmRef.current = confirmState;
    const displayConfirm = confirmState || lastConfirmRef.current;

    const activeRecord = records.find(r => r.id === activeId) || null;
    const activeImage = activeRecord?.images?.length ? activeRecord.images[0] : null;
    const isPermanent = savedRetention === '0';

    const buildImageUrl = useCallback(filename => {
        const params = new URLSearchParams({
            action: 'oyiso_get_order_email_archive_image',
            nonce: config.nonce,
            file: filename,
            _: String(Date.now()),
        });
        return config.ajaxUrl + '?' + params.toString();
    }, [config]);

    const buildHtmlUrl = useCallback(filename => {
        const params = new URLSearchParams({
            action: 'oyiso_get_order_email_archive_html',
            nonce: config.nonce,
            file: filename,
            preview: String(Date.now()),
        });
        return config.ajaxUrl + '?' + params.toString();
    }, [config]);

    const clearHtmlTimeout = () => {
        if (htmlTimer.current) {
            window.clearTimeout(htmlTimer.current);
            htmlTimer.current = 0;
        }
    };

    const showPreview = useCallback((record, mode) => {
        clearHtmlTimeout();
        requestSeq.current += 1;
        if (!record) {
            setActivePreview('');
            setPreviewStatus({ loading: false, message: '请选择左侧订单查看文件', url: '' });
            return;
        }
        const hasImage = !!(record.images && record.images.length);
        const hasHtml = !!record.html;
        const resolved = (mode === 'html' && hasHtml)
            ? 'html'
            : (hasImage ? 'image' : (hasHtml ? 'html' : ''));

        if (!resolved) {
            setActivePreview('');
            setPreviewStatus({ loading: false, message: labels.previewError || '无法加载文件预览。', url: '' });
            return;
        }

        const seq = requestSeq.current;
        setActivePreview(resolved);
        const url = resolved === 'image' ? buildImageUrl(record.images[0].filename) : buildHtmlUrl(record.html.filename);
        setPreviewStatus({ loading: true, message: labels.loading || '正在加载预览…', url });

        if (resolved === 'html') {
            htmlTimer.current = window.setTimeout(() => {
                if (requestSeq.current === seq) {
                    setPreviewStatus({ loading: false, message: labels.previewError || '无法加载文件预览。', url: '' });
                }
            }, 30000);
        }
    }, [buildImageUrl, buildHtmlUrl, labels.loading, labels.previewError]);

    const loadRecords = useCallback(async (preferredId = '', preferredMode = '') => {
        if (!config) return;
        clearHtmlTimeout();
        const seq = ++requestSeq.current;
        setListState({ loading: true, error: '' });
        setPreviewStatus({ loading: true, message: labels.listLoading || '正在读取归档文件…', url: '' });

        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_list_order_email_archives',
                nonce: config.nonce,
            });
            if (seq !== requestSeq.current || !openRef.current) return;
            if (!ok || json?.success !== true || !json?.data) {
                setRecords([]);
                setActiveId('');
                setListState({ loading: false, error: getResponseMessage(json, labels.listError || '无法读取归档文件。') });
                showPreview(null, '');
                return;
            }
            const list = Array.isArray(json.data.records) ? json.data.records : [];
            setRecords(list);
            setListState({ loading: false, error: '' });
            if (!list.length) {
                setActiveId('');
                showPreview(null, '');
                return;
            }
            const next = list.find(item => item.id === preferredId) || list[0];
            setActiveId(next.id);
            showPreview(next, preferredMode || activePreviewRef.current);
        } catch {
            if (seq !== requestSeq.current || !openRef.current) return;
            setRecords([]);
            setActiveId('');
            setListState({ loading: false, error: labels.listError || '无法读取归档文件。' });
            showPreview(null, '');
        }
    }, [config, labels.listError, labels.listLoading, showPreview]);

    useEffect(() => {
        if (!config) return;
        const onClick = event => {
            const trigger = event.target?.closest?.('#oyiso-order-email-file-manager');
            if (!trigger) return;
            event.preventDefault();
            openRef.current = true;
            setOpen(true);
            loadRecords(activeIdRef.current);
        };
        const onSaved = event => {
            const detail = event?.detail || {};
            if (detail.operation === 'reset_fields') {
                const ids = Array.isArray(detail.resetIds) ? detail.resetIds : [];
                if (!ids.includes('woo_new_order_email_file_retention') && !ids.includes('woo_new_order_email_html_archive')) {
                    return;
                }
            }
            if (detail.options && typeof detail.options === 'object' && Object.hasOwn(detail.options, 'woo_new_order_email_file_retention')) {
                setSavedRetention(String(detail.options.woo_new_order_email_file_retention ?? '24'));
                return;
            }
            const retentionField = form?.querySelector('[name="oyiso[woo_new_order_email_file_retention]"]');
            const next = String(retentionField?.value || '24');
            setSavedRetention(next);
        };
        document.addEventListener('click', onClick);
        document.addEventListener('oyiso-settings-saved', onSaved);
        return () => {
            document.removeEventListener('click', onClick);
            document.removeEventListener('oyiso-settings-saved', onSaved);
            clearHtmlTimeout();
        };
    }, [config, form, loadRecords]);

    if (!config) return null;

    function handleSelectRecord(record) {
        setActiveId(record.id);
        showPreview(record, activePreview);
    }

    async function handleCopyImage() {
        if (!activeImage || activePreview !== 'image') {
            notify(labels.copyError || '无法复制截图，请使用下载按钮。', 'error');
            return;
        }
        setCopying(true);
        try {
            const response = await fetch(buildImageUrl(activeImage.filename), { credentials: 'same-origin' });
            if (!response.ok) throw new Error('Image request failed');
            const pngBlob = await convertImageBlobToPng(await response.blob());
            await writePngToClipboard(pngBlob);
            notify(labels.copySuccess || '截图已复制到剪贴板。', 'success');
        } catch {
            notify(labels.copyError || '无法复制截图，请使用下载按钮。', 'error');
        } finally {
            setCopying(false);
        }
    }

    function handleDownloadImage() {
        if (!activeImage || activePreview !== 'image') return;
        const link = document.createElement('a');
        link.href = buildImageUrl(activeImage.filename);
        link.download = activeImage.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
    }

    async function handleSendRecord(mode) {
        if (filesBusy || !activeRecord) return;
        const record = activeRecord;
        const isRerender = mode === 'rerender';
        const source = isRerender ? record.html : (activeImage || record.html);
        if (!source) return;

        const busyLabel = isRerender
            ? (labels.rerendering || '正在重新截图并发送…')
            : (labels.retrying || '正在重新发送…');

        setFilesBusy(true);
        setSendMode(mode);
        setRecords(prev => prev.map(item => (item.id === record.id
            ? { ...item, notification: { status: 'sending', label: '通知中', detail: busyLabel } }
            : item)));

        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_retry_order_email_archive',
                nonce: config.nonce,
                mode,
                file: source.filename,
            });
            if (!ok || json?.success !== true || !json?.data) {
                notify(`#${record.orderNumber}：${getResponseMessage(json, labels.retryError || '重新发送失败。')}`, 'error');
            } else {
                notify(`#${record.orderNumber}：${json.data.message}`, json.data.status || 'success');
            }
        } catch {
            notify(`#${record.orderNumber}：${labels.retryUnknown || '请求中断，请稍后刷新查看。'}`, 'error');
        } finally {
            setSendMode('');
            setFilesBusy(false);
            loadRecords(record.id, 'image');
        }
    }

    async function executeDelete(record) {
        setFilesBusy(true);
        const preferredId = activeId !== record.id ? activeId : '';
        try {
            const { ok, json } = await postAjax(config.ajaxUrl, {
                action: 'oyiso_delete_order_email_archive',
                nonce: config.nonce,
                record: record.id,
            });
            if (!ok || json?.success !== true) {
                notify(getResponseMessage(json, labels.deleteError || '删除失败。'), 'error');
                return;
            }
            notify(json.data?.message || '订单文件已删除。', 'success');
            loadRecords(preferredId);
        } catch {
            notify(labels.deleteError || '删除失败。', 'error');
        } finally {
            setFilesBusy(false);
        }
    }

    function requestCleanup() {
        if (filesBusy) return;
        const retentionField = form?.querySelector('[name="oyiso[woo_new_order_email_file_retention]"]');
        const currentRetention = String(retentionField?.value || '');
        if (currentRetention !== savedRetention) {
            notify(labels.unsaved || '保留时间尚未保存，请先保存设置。', 'error');
            return;
        }
        if (isPermanent) {
            notify(labels.disabled || '永久保留模式下无需清理。', 'warning');
            return;
        }
        setConfirmState({
            title: '清理过期文件？',
            description: labels.confirmCleanup || '将按当前保留时间删除过期的邮件 HTML 和截图，是否继续？',
            confirmLabel: '确认清理',
            danger: false,
            onConfirm: async () => {
                setFilesBusy(true);
                try {
                    const { ok, json } = await postAjax(config.ajaxUrl, {
                        action: 'oyiso_cleanup_order_email_files_now',
                        nonce: config.cleanupNonce,
                    });
                    if (!ok || json?.success !== true) {
                        notify(getResponseMessage(json, labels.cleanupError || '清理失败。'), 'error');
                        return;
                    }
                    notify(json.data?.message || '清理完成。', 'success');
                    loadRecords(activeId);
                } catch {
                    notify(labels.cleanupError || '清理失败。', 'error');
                } finally {
                    setFilesBusy(false);
                }
            },
        });
    }

    function requestClearAll() {
        if (filesBusy) return;
        setConfirmState({
            title: '清空全部归档文件？',
            description: labels.confirmClear || '将永久删除当前站点的全部订单邮件 HTML 和截图，且无法恢复。',
            confirmLabel: '确认清空',
            danger: true,
            onConfirm: async () => {
                setFilesBusy(true);
                try {
                    const { ok, json } = await postAjax(config.ajaxUrl, {
                        action: 'oyiso_clear_order_email_files_now',
                        nonce: config.clearNonce,
                    });
                    if (!ok || json?.success !== true) {
                        notify(getResponseMessage(json, labels.clearError || '清空失败。'), 'error');
                        return;
                    }
                    setActiveId('');
                    setActivePreview('');
                    notify(json.data?.message || '已清空。', 'success');
                    loadRecords('');
                } catch {
                    notify(labels.clearError || '清空失败。', 'error');
                } finally {
                    setFilesBusy(false);
                }
            },
        });
    }

    const canScreenshotAct = activePreview === 'image' && !!activeImage && !copying;
    const canRetry = !filesBusy && !!activeRecord && !!(activeRecord.html || activeImage);
    const canRerender = !filesBusy && !!activeRecord && !!activeRecord.html;

    return (
        <>
            <Dialog.Root
                open={open}
                onOpenChange={nextOpen => {
                    if (!nextOpen) {
                        if (confirmState) return;
                        clearHtmlTimeout();
                        requestSeq.current += 1;
                    }
                    openRef.current = nextOpen;
                    setOpen(nextOpen);
                }}
                onOpenChangeComplete={nextOpen => {
                    if (!nextOpen) setFullscreen(false);
                }}
            >
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-archive-backdrop" />
                    <Dialog.Popup
                        id="oyiso-order-email-archive-modal"
                        className={'oyiso-archive-modal' + (fullscreen ? ' is-fullscreen' : '')}
                    >
                        <div className="oyiso-archive-dialog">
                            <header className="oyiso-archive-header">
                                <div>
                                    <Dialog.Title className="oyiso-archive-title">订单邮件文件管理</Dialog.Title>
                                    {config.siteDomain ? <p className="oyiso-archive-subtitle">{config.siteDomain}</p> : null}
                                </div>
                                <div className="oyiso-archive-header-actions">
                                    <SettingsTooltip content={fullscreen ? '取消全屏' : '全屏'} side="bottom">
                                        <button
                                            type="button"
                                            className="oyiso-archive-header-button"
                                            aria-label={fullscreen ? '取消全屏' : '全屏'}
                                            aria-pressed={fullscreen}
                                            onClick={() => setFullscreen(v => !v)}
                                        >
                                            {fullscreen ? <Minimize2 size={16} strokeWidth={1.8} aria-hidden="true" /> : <Maximize2 size={16} strokeWidth={1.8} aria-hidden="true" />}
                                        </button>
                                    </SettingsTooltip>
                                    <SettingsTooltip content="关闭" side="bottom">
                                        <Dialog.Close className="oyiso-archive-header-button" aria-label="关闭文件管理">
                                            <X size={17} strokeWidth={1.8} aria-hidden="true" />
                                        </Dialog.Close>
                                    </SettingsTooltip>
                                </div>
                            </header>

                            <div className="oyiso-archive-body">
                                <aside className="oyiso-archive-sidebar" aria-label="订单邮件归档列表">
                                    <div className="oyiso-archive-sidebar-header">
                                        <div className="oyiso-archive-sidebar-title">
                                            <strong>归档文件</strong>
                                            {records.length ? <span className="oyiso-archive-count">{records.length}</span> : null}
                                        </div>
                                        <Button
                                            className="oyiso-archive-btn oyiso-archive-btn-sm"
                                            disabled={listState.loading}
                                            onClick={() => loadRecords(activeId)}
                                        >
                                            <RefreshCw size={12.5} strokeWidth={1.8} className={listState.loading ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                                            刷新
                                        </Button>
                                    </div>
                                    <OverlayScrollBox
                                        className="oyiso-archive-list"
                                        viewportClassName="oyiso-archive-list-viewport"
                                        contentClassName="oyiso-archive-list-content"
                                    >
                                        {listState.loading ? (
                                            <SettingsEmptyState loading compact title={labels.listLoading || '正在读取归档文件…'} />
                                        ) : listState.error ? (
                                            <div className="oyiso-archive-list-empty is-error">
                                                <p>{listState.error}</p>
                                            </div>
                                        ) : !records.length ? (
                                            <SettingsEmptyState illustration="archive" compact title={labels.empty || '当前站点还没有邮件归档文件'} />
                                        ) : records.map(record => {
                                            const notification = record.notification || { status: 'unknown', label: '状态未知', detail: '' };
                                            const statusKey = KNOWN_STATUSES.has(notification.status) ? notification.status : 'unknown';
                                            const isSelected = record.id === activeId;
                                            return (
                                                <div key={record.id} className={'oyiso-archive-record' + (isSelected ? ' is-active' : '')}>
                                                    <button
                                                        type="button"
                                                        className="oyiso-archive-record-select"
                                                        aria-current={isSelected ? 'true' : 'false'}
                                                        onClick={() => handleSelectRecord(record)}
                                                    >
                                                        <span className="oyiso-archive-record-top">
                                                            <SettingsTooltip content={'#' + record.orderNumber} onlyWhenTruncated>
                                                                <span className="oyiso-archive-record-order" data-tooltip-ellipsis="">
                                                                    #{record.orderNumber}
                                                                </span>
                                                            </SettingsTooltip>
                                                            <SettingsTooltip content={notification.detail || ''}>
                                                                <span className={'oyiso-archive-notification is-' + statusKey}>
                                                                    {notification.label}
                                                                </span>
                                                            </SettingsTooltip>
                                                        </span>
                                                        <span className="oyiso-archive-record-bottom">
                                                            <span className="oyiso-archive-record-date">{record.createdAt}</span>
                                                            <span className="oyiso-archive-record-formats">
                                                                {record.html ? <span className="oyiso-archive-badge">HTML</span> : null}
                                                                {(record.images || []).map((item, idx) => (
                                                                    <span key={idx} className="oyiso-archive-badge">{item.format || 'IMG'}</span>
                                                                ))}
                                                            </span>
                                                        </span>
                                                    </button>
                                                    <SettingsTooltip content="删除该订单文件">
                                                        <button
                                                            type="button"
                                                            className="oyiso-archive-record-delete"
                                                            disabled={filesBusy}
                                                            aria-label={`删除订单 #${record.orderNumber} 的归档文件`}
                                                            onClick={event => {
                                                                event.stopPropagation();
                                                                if (filesBusy) return;
                                                                setConfirmState({
                                                                    title: `删除订单 #${record.orderNumber}？`,
                                                                    description: (labels.confirmDelete || '确定删除订单 #%s 的邮件 HTML 和全部截图吗？此操作无法恢复。').replace('%s', record.orderNumber),
                                                                    confirmLabel: '确认删除',
                                                                    danger: true,
                                                                    onConfirm: () => executeDelete(record),
                                                                });
                                                            }}
                                                        >
                                                            <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                                                        </button>
                                                    </SettingsTooltip>
                                                </div>
                                            );
                                        })}
                                    </OverlayScrollBox>
                                </aside>

                                <section className="oyiso-archive-preview">
                                    <div className="oyiso-archive-preview-toolbar">
                                        <div className="oyiso-archive-record-meta">
                                            {activeRecord ? (
                                                <>
                                                    <span className="oyiso-archive-record-meta-order">#{activeRecord.orderNumber}</span>
                                                    <span className="oyiso-archive-record-meta-time">{activeRecord.createdAt}</span>
                                                </>
                                            ) : (
                                                <span className="oyiso-archive-record-meta-placeholder">
                                                    {listState.loading ? (labels.listLoading || '正在读取归档文件…') : '未选择归档记录'}
                                                </span>
                                            )}
                                        </div>
                                        <div className="oyiso-archive-preview-actions" aria-label="截图操作">
                                            <div className="oyiso-btn-group oyiso-btn-group--sm">
                                                <Button className="oyiso-archive-btn oyiso-archive-btn-sm" disabled={!canScreenshotAct} onClick={handleCopyImage}>
                                                    <Copy size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                    <span>复制</span>
                                                </Button>
                                                <Button className="oyiso-archive-btn oyiso-archive-btn-sm" disabled={!canScreenshotAct} onClick={handleDownloadImage}>
                                                    <Download size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                    <span>下载</span>
                                                </Button>
                                            </div>
                                            <div className="oyiso-btn-group oyiso-btn-group--sm">
                                                <Button className="oyiso-archive-btn oyiso-archive-btn-sm" disabled={!canRetry} onClick={() => handleSendRecord('resend')}>
                                                    {sendMode === 'resend'
                                                        ? <LoaderCircle size={12.5} className="oyiso-settings-spinner" aria-hidden="true" />
                                                        : <Send size={12.5} strokeWidth={1.8} aria-hidden="true" />}
                                                    <span>{sendMode === 'resend' ? (labels.retrying || '正在重新发送…') : (labels.retry || '重新发送')}</span>
                                                </Button>
                                                <Button className="oyiso-archive-btn oyiso-archive-btn-sm" disabled={!canRerender} onClick={() => handleSendRecord('rerender')}>
                                                    {sendMode === 'rerender'
                                                        ? <LoaderCircle size={12.5} className="oyiso-settings-spinner" aria-hidden="true" />
                                                        : <Camera size={12.5} strokeWidth={1.8} aria-hidden="true" />}
                                                    <span>{sendMode === 'rerender' ? (labels.rerendering || '正在重新截图并发送…') : (labels.rerender || '重新截图并发送')}</span>
                                                </Button>
                                            </div>
                                        </div>
                                        <SettingsSegmentedControl
                                            className="oyiso-archive-tabs-root"
                                            ariaLabel="预览类型"
                                            size="sm"
                                            value={activePreview || 'image'}
                                            onValueChange={next => {
                                                if (activeRecord && (next === 'image' || next === 'html')) {
                                                    showPreview(activeRecord, next);
                                                }
                                            }}
                                            items={[
                                                {
                                                    value: 'image',
                                                    label: '截图',
                                                    icon: <ImageIcon size={12.5} strokeWidth={1.8} aria-hidden="true" />,
                                                    disabled: !activeImage,
                                                },
                                                {
                                                    value: 'html',
                                                    label: 'HTML',
                                                    icon: <FileCode size={12.5} strokeWidth={1.8} aria-hidden="true" />,
                                                    disabled: !activeRecord?.html,
                                                },
                                            ]}
                                        />
                                    </div>

                                    <OverlayScrollBox
                                        className="oyiso-archive-preview-stage"
                                        viewportClassName="oyiso-archive-preview-viewport"
                                        options={{ overflow: { x: 'scroll', y: 'scroll' } }}
                                    >
                                        {previewStatus.loading || !previewStatus.url ? (
                                            <div className="oyiso-archive-preview-message">
                                                {previewStatus.loading ? (
                                                    <LoaderCircle size={20} strokeWidth={1.8} className="oyiso-settings-spinner" aria-hidden="true" />
                                                ) : (
                                                    <span className="oyiso-archive-empty-icon oyiso-archive-empty-icon-lg" aria-hidden="true">
                                                        <ImageIcon size={20} strokeWidth={1.6} />
                                                    </span>
                                                )}
                                                <span>{previewStatus.message}</span>
                                            </div>
                                        ) : null}

                                        {activePreview === 'image' && previewStatus.url ? (
                                            <div className="oyiso-archive-image-preview" hidden={previewStatus.loading}>
                                                <img
                                                    key={previewStatus.url}
                                                    src={previewStatus.url}
                                                    alt="订单邮件截图"
                                                    referrerPolicy="no-referrer"
                                                    onLoad={() => setPreviewStatus(prev => ({ ...prev, loading: false }))}
                                                    onError={() => setPreviewStatus({ loading: false, message: labels.previewError || '无法加载文件预览。', url: '' })}
                                                />
                                            </div>
                                        ) : null}

                                        {activePreview === 'html' && previewStatus.url ? (
                                            <iframe
                                                key={previewStatus.url}
                                                id="oyiso-archive-html-preview"
                                                src={previewStatus.url}
                                                title="订单邮件 HTML 预览"
                                                sandbox=""
                                                referrerPolicy="no-referrer"
                                                hidden={previewStatus.loading}
                                                onLoad={() => {
                                                    clearHtmlTimeout();
                                                    setPreviewStatus(prev => ({ ...prev, loading: false }));
                                                }}
                                                onError={() => {
                                                    clearHtmlTimeout();
                                                    setPreviewStatus({ loading: false, message: labels.previewError || '无法加载文件预览。', url: '' });
                                                }}
                                            />
                                        ) : null}
                                    </OverlayScrollBox>
                                </section>
                            </div>

                            <footer className="oyiso-archive-footer">
                                <div className="oyiso-archive-footer-left">
                                    <Button className="oyiso-archive-btn oyiso-archive-btn-danger-outline" disabled={filesBusy || !records.length} onClick={requestClearAll}>
                                        <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                                        清空所有文件
                                    </Button>
                                    <Button className="oyiso-archive-btn" disabled={filesBusy || isPermanent || !records.length} onClick={requestCleanup}>
                                        清理过期文件
                                    </Button>
                                    {isPermanent ? (
                                        <span className="oyiso-archive-footer-note">{labels.disabled || '永久保留模式下无需清理'}</span>
                                    ) : null}
                                </div>
                                <div className="oyiso-archive-footer-actions">
                                    <Dialog.Close className="oyiso-archive-btn">关闭</Dialog.Close>
                                </div>
                            </footer>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>

            <AlertDialog.Root open={!!confirmState} onOpenChange={nextOpen => { if (!nextOpen) setConfirmState(null); }}>
                <AlertDialog.Portal>
                    <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                    <AlertDialog.Popup className="oyiso-settings-dialog">
                        <MobileSheetHandle onClose={() => setConfirmState(null)} />
                        <div className="oyiso-settings-dialog-head">
                            <AlertDialog.Title>{displayConfirm?.title}</AlertDialog.Title>
                            <AlertDialog.Close className="oyiso-dialog-close" aria-label="关闭">
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </AlertDialog.Close>
                        </div>
                        <div className="oyiso-settings-dialog-body">
                            <AlertDialog.Description>{displayConfirm?.description}</AlertDialog.Description>
                        </div>
                        <div className="oyiso-settings-dialog-footer">
                            <AlertDialog.Close className="oyiso-settings-dialog-cancel">取消</AlertDialog.Close>
                            <button
                                type="button"
                                className={displayConfirm?.danger ? 'oyiso-settings-dialog-confirm' : 'oyiso-settings-dialog-confirm oyiso-settings-dialog-confirm-primary'}
                                onClick={() => {
                                    const run = confirmState?.onConfirm;
                                    setConfirmState(null);
                                    run?.();
                                }}
                            >
                                {displayConfirm?.confirmLabel || '确定'}
                            </button>
                        </div>
                    </AlertDialog.Popup>
                </AlertDialog.Portal>
            </AlertDialog.Root>
        </>
    );
}
