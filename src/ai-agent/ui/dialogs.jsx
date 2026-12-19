import { flushSync, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog } from '@base-ui/react/dialog';
import { LoaderCircle, X } from 'lucide-react';
import { MobileSheetHandle } from '../../admin/ui/mobile-sheet';
import { AgentTooltip } from './panel-layout';

const SUPPORTED_MIME = /^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm))$/;
const EXT_MIME = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
};

function supportedMime(mime) {
    return typeof mime === 'string' && SUPPORTED_MIME.test(mime);
}

function localMime(file) {
    if (supportedMime(file?.type)) return file.type;
    const ext = file?.name?.split('.').pop()?.toLowerCase() || '';
    return EXT_MIME[ext] || '';
}

function formatSize(bytes) {
    return bytes < 1048576
        ? `${Math.max(1, Math.round(bytes / 1024))} KB`
        : `${(bytes / 1048576).toFixed(1)} MB`;
}

function syncUpdate(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

function handleDialogKeyDown(event, onClose, busy = false) {
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onClose();
    } else if (event.key === 'Tab') {
        event.stopPropagation();
    }
}

function createDialogStore() {
    let state = {
        delete: { open: false, description: '', error: '', busy: false, onConfirm: null, onClose: null },
        answer: { open: false, onConfirm: null, onClose: null },
        product: { open: false, description: '', onConfirm: null, onClose: null },
        refill: { open: false, description: '', onConfirm: null, onClose: null },
        preview: {
            open: false,
            title: '',
            meta: '',
            status: '',
            loading: false,
            canRetry: false,
            url: '',
            mediaKind: '',
            fileName: '',
        },
    };
    const listeners = new Set();
    const getSnapshot = () => state;
    const subscribe = listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    };
    const emit = () => {
        syncUpdate(() => {
            listeners.forEach(listener => listener());
        });
    };
    const setSection = (key, patch) => {
        state = { ...state, [key]: { ...state[key], ...patch } };
        emit();
    };

    // Imperative file preview lifecycle (abort controller, sequence, blob URL, active entry)
    let previewCurrent = null;
    let previewSequence = 0;
    let previewUrl = '';
    let previewController = null;
    let previewVideoNode = null;

    function releasePreviewMedia() {
        previewController?.abort();
        previewController = null;
        if (previewVideoNode) {
            try { previewVideoNode.pause(); } catch { /* ignore */ }
            previewVideoNode.removeAttribute('src');
            try { previewVideoNode.load(); } catch { /* ignore */ }
            previewVideoNode = null;
        }
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            previewUrl = '';
        }
    }

    function closePreview() {
        if (!state.preview.open) return;
        previewSequence += 1;
        previewController?.abort();
        previewController = null;
        if (previewVideoNode) {
            try { previewVideoNode.pause(); } catch { /* ignore */ }
        }
        const trigger = previewCurrent?.trigger;
        previewCurrent = null;
        setSection('preview', { open: false });
        if (trigger?.isConnected && !trigger.disabled) {
            trigger.focus({ preventScroll: true });
        }
    }

    function finishClosePreview() {
        if (state.preview.open) return;
        releasePreviewMedia();
        setSection('preview', {
            loading: false,
            status: '',
            canRetry: false,
            url: '',
            mediaKind: '',
        });
    }

    async function loadPreview() {
        if (!previewCurrent) return;
        const active = ++previewSequence;
        const entry = previewCurrent;
        releasePreviewMedia();
        previewController = new AbortController();
        setSection('preview', {
            loading: true,
            status: '正在加载预览…',
            canRetry: false,
            url: '',
            mediaKind: '',
        });
        try {
            let blob = entry.blob;
            let name = entry.file.name;
            let mime = blob?.type;
            if (!blob) {
                const data = await entry.api(`files/${entry.file.id}`, { signal: previewController.signal });
                name = data.name;
                mime = data.mime;
                if (!supportedMime(mime)) {
                    throw new Error('此文件暂不支持在线预览，请下载后查看。');
                }
                const bytes = Uint8Array.from(atob(data.data), char => char.charCodeAt(0));
                blob = new Blob([bytes], { type: mime });
            }
            if (active !== previewSequence || !state.preview.open) return;
            if (!supportedMime(mime)) {
                throw new Error('此文件暂不支持在线预览，请下载后查看。');
            }
            const nextUrl = URL.createObjectURL(blob);
            previewUrl = nextUrl;
            previewCurrent = { ...entry, file: { ...entry.file, name } };
            setSection('preview', {
                title: name,
                fileName: name,
                meta: `${mime.startsWith('video/') ? '视频' : '图片'} · ${formatSize(blob.size)}`,
                mediaKind: mime.startsWith('video/') ? 'video' : 'image',
                url: nextUrl,
                loading: false,
                status: '',
                canRetry: false,
            });
        } catch (error) {
            if (active !== previewSequence || error?.name === 'AbortError') return;
            setSection('preview', {
                loading: false,
                status: error?.message || '预览加载失败，请重试。',
                canRetry: true,
                url: '',
                mediaKind: '',
            });
        }
    }

    function downloadPreview() {
        if (!previewUrl || !previewCurrent) return;
        const link = document.createElement('a');
        link.href = previewUrl;
        link.download = previewCurrent.file.name;
        document.body.append(link);
        link.click();
        link.remove();
    }

    const filePreviewApi = {
        can: file => !!file && !file.deleted && supportedMime(file.mime),
        canLocal: file => file instanceof Blob && supportedMime(localMime(file)),
        openLocal(file, trigger) {
            const mime = localMime(file);
            if (!(file instanceof Blob) || !supportedMime(mime)) return;
            this.open({ name: file.name, size: file.size, mime }, null, trigger, new Blob([file], { type: mime }));
        },
        open(file, api, trigger, blob) {
            if (!file || file.deleted || !supportedMime(file.mime)) return;
            previewCurrent = { file, api, trigger, blob };
            setSection('preview', {
                open: true,
                title: file.name,
                fileName: file.name,
                meta: formatSize(file.size),
                loading: true,
                status: '正在加载预览…',
                canRetry: false,
                url: '',
                mediaKind: '',
            });
            loadPreview();
        },
        close: closePreview,
    };

    function closeConfirm(key) {
        const current = state[key];
        if (!current?.open) return;
        if (key === 'delete' && current.busy) return;
        const onClose = current.onClose;
        setSection(key, {
            open: false,
            onConfirm: null,
            onClose: null,
            ...(key === 'delete' ? { busy: false } : {}),
        });
        onClose?.();
    }

    function finishCloseConfirm(key) {
        if (state[key]?.open) return;
        if (key === 'delete' && (state.delete.error || state.delete.busy)) {
            setSection('delete', { error: '', busy: false });
        }
    }

    const dialogsApi = {
        isOpen: key => !!state[key]?.open,
        anyOpen: () => state.delete.open || state.answer.open || state.product.open || state.refill.open || state.preview.open,
        openDelete({ description, onConfirm, onClose }) {
            setSection('delete', { open: true, description: description || '', error: '', busy: false, onConfirm, onClose });
        },
        setDeleteBusy(busy) {
            setSection('delete', { busy: !!busy });
        },
        setDeleteError(error) {
            setSection('delete', { error: error || '' });
        },
        closeDelete() {
            closeConfirm('delete');
        },
        openAnswer({ onConfirm, onClose }) {
            setSection('answer', { open: true, onConfirm, onClose });
        },
        closeAnswer() {
            closeConfirm('answer');
        },
        openProduct({ description, onConfirm, onClose }) {
            setSection('product', { open: true, description: description || '', onConfirm, onClose });
        },
        closeProduct() {
            closeConfirm('product');
        },
        openRefill({ description, onConfirm, onClose }) {
            setSection('refill', { open: true, description: description || '', onConfirm, onClose });
        },
        closeRefill() {
            closeConfirm('refill');
        },
    };

    return {
        getSnapshot,
        subscribe,
        dialogsApi,
        filePreviewApi,
        closeConfirm,
        finishCloseConfirm,
        closePreview,
        finishClosePreview,
        loadPreview,
        downloadPreview,
        setPreviewVideoNode: node => { if (node) previewVideoNode = node; },
        getPreviewFileId: () => previewCurrent?.file?.id,
        handlePreviewMediaError: () => {
            if (!state.preview.open) return;
            setSection('preview', {
                loading: false,
                status: '浏览器无法显示这个文件，可能是不支持的编码，请下载后查看。',
            });
        },
        handlePreviewMediaReady: () => {
            if (!state.preview.open) return;
            setSection('preview', { loading: false, status: '' });
        },
    };
}

function AutoFocusOnMount({ open, targetRef }) {
    useLayoutEffect(() => {
        if (open) targetRef.current?.focus({ preventScroll: true });
    }, [open, targetRef]);
    return null;
}

function ConfirmModal({
    open,
    busy = false,
    title,
    titleId,
    description,
    descriptionId,
    note,
    noteId,
    error,
    confirmLabel,
    confirmDanger = false,
    dialogAttr,
    closeAttr,
    cancelAttr,
    confirmAttr,
    descriptionAttr,
    errorAttr,
    onClose,
    onConfirm,
    onOpenChangeComplete,
}) {
    const cancelRef = useRef(null);

    const popupProps = {
        [dialogAttr]: '',
        'aria-labelledby': titleId,
        'aria-describedby': noteId ? `${descriptionId} ${noteId}` : descriptionId,
    };
    const closeProps = { [closeAttr]: '' };
    const cancelProps = { [cancelAttr]: '' };
    const confirmProps = { [confirmAttr]: '' };
    const descProps = descriptionAttr ? { [descriptionAttr]: '' } : {};
    const errProps = errorAttr ? { [errorAttr]: '' } : {};

    return (
        <AlertDialog.Root
            open={open}
            onOpenChange={nextOpen => { if (!nextOpen && !busy) onClose(); }}
            onOpenChangeComplete={onOpenChangeComplete}
        >
            <AlertDialog.Portal>
                <AlertDialog.Backdrop className="oyiso-confirm-backdrop" />
                <AlertDialog.Popup
                    className="oyiso-agent-confirm oyiso-confirm-dialog oyiso-confirm-popup"
                    initialFocus={cancelRef}
                    finalFocus={false}
                    onKeyDown={event => handleDialogKeyDown(event, onClose, busy)}
                    {...popupProps}
                >
                    <MobileSheetHandle onClose={onClose} disabled={busy} />
                    <div className="oyiso-confirm-dialog__heading">
                        <AlertDialog.Title id={titleId}>{title}</AlertDialog.Title>
                        <button
                            type="button"
                            className="oyiso-confirm-dialog__close"
                            aria-label="关闭"
                            disabled={busy}
                            onClick={onClose}
                            {...closeProps}
                        >
                            <X size={16} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                    </div>
                    <div className="oyiso-confirm-dialog__body">
                        <AlertDialog.Description id={descriptionId} {...descProps}>
                            {description}
                        </AlertDialog.Description>
                        {note ? <p className="description" id={noteId}>{note}</p> : null}
                        {errorAttr ? (
                            <p className="oyiso-confirm-dialog__error" role="alert" hidden={!error} {...errProps}>
                                {error}
                            </p>
                        ) : null}
                    </div>
                    <div className="oyiso-confirm-dialog__footer">
                        <button
                            ref={cancelRef}
                            type="button"
                            className="button"
                            disabled={busy}
                            onClick={onClose}
                            {...cancelProps}
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            className={confirmDanger ? 'button oyiso-button-danger' : 'button button-primary'}
                            disabled={busy}
                            onClick={() => onConfirm?.()}
                            {...confirmProps}
                        >
                            {busy ? <LoaderCircle size={13} className="oyiso-agent-spinner" aria-hidden="true" /> : null}
                            {confirmLabel}
                        </button>
                    </div>
                    <AutoFocusOnMount open={open} targetRef={cancelRef} />
                </AlertDialog.Popup>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}

export function createAgentDialogs() {
    const store = createDialogStore();

    function AgentDialogsHost() {
        const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
        const previewCloseRef = useRef(null);

        useEffect(() => {
            const onFilesDeleted = event => {
                const fileId = store.getPreviewFileId();
                if (fileId && Array.isArray(event.detail) && event.detail.includes(fileId)) {
                    store.closePreview();
                }
            };
            document.addEventListener('oyiso-agent-files-deleted', onFilesDeleted);
            return () => document.removeEventListener('oyiso-agent-files-deleted', onFilesDeleted);
        }, []);

        return (
            <>
                <ConfirmModal
                    open={view.delete.open}
                    busy={view.delete.busy}
                    title="删除对话"
                    titleId="oyiso-agent-delete-title"
                    description={view.delete.description}
                    descriptionId="oyiso-agent-delete-description"
                    error={view.delete.error}
                    confirmLabel="删除"
                    confirmDanger
                    dialogAttr="data-agent-delete-dialog"
                    closeAttr="data-agent-delete-close"
                    cancelAttr="data-agent-delete-cancel"
                    confirmAttr="data-agent-delete-confirm"
                    descriptionAttr="data-agent-delete-description"
                    errorAttr="data-agent-delete-error"
                    onClose={() => store.closeConfirm('delete')}
                    onOpenChangeComplete={nextOpen => { if (!nextOpen) store.finishCloseConfirm('delete'); }}
                    onConfirm={() => view.delete.onConfirm?.()}
                />

                <ConfirmModal
                    open={view.answer.open}
                    title="重新回答"
                    titleId="oyiso-agent-answer-title"
                    description="将重新生成本轮回答，并移除后续消息。已执行的站点修改会保留。"
                    descriptionId="oyiso-agent-answer-description"
                    confirmLabel="重新回答"
                    dialogAttr="data-agent-answer-dialog"
                    closeAttr="data-agent-answer-close"
                    cancelAttr="data-agent-answer-cancel"
                    confirmAttr="data-agent-answer-confirm"
                    descriptionAttr="data-agent-answer-description"
                    onClose={() => store.closeConfirm('answer')}
                    onConfirm={() => view.answer.onConfirm?.()}
                />

                <ConfirmModal
                    open={view.product.open}
                    title="商品移入回收站"
                    titleId="oyiso-agent-product-title"
                    description={view.product.description}
                    descriptionId="oyiso-agent-product-description"
                    note="商品及其关联变体会从前台下架，图片和历史订单保留。可在回收站保留期间恢复。"
                    confirmLabel="移入回收站"
                    confirmDanger
                    dialogAttr="data-agent-product-dialog"
                    closeAttr="data-agent-product-close"
                    cancelAttr="data-agent-product-cancel"
                    confirmAttr="data-agent-product-confirm"
                    descriptionAttr="data-agent-product-description"
                    onClose={() => store.closeConfirm('product')}
                    onConfirm={() => view.product.onConfirm?.()}
                />

                <ConfirmModal
                    open={view.refill.open}
                    title="重新填入编辑器"
                    titleId="oyiso-agent-refill-title"
                    description={view.refill.description}
                    descriptionId="oyiso-agent-refill-description"
                    note="将重新载入该方案涉及的内容，填入后仍需使用 WordPress 的保存按钮手动保存。"
                    noteId="oyiso-agent-refill-note"
                    confirmLabel="确认重新填入"
                    dialogAttr="data-agent-refill-dialog"
                    closeAttr="data-agent-refill-close"
                    cancelAttr="data-agent-refill-cancel"
                    confirmAttr="data-agent-refill-confirm"
                    descriptionAttr="data-agent-refill-description"
                    onClose={() => store.closeConfirm('refill')}
                    onConfirm={() => view.refill.onConfirm?.()}
                />

                <Dialog.Root
                    open={view.preview.open}
                    onOpenChange={nextOpen => { if (!nextOpen) store.closePreview(); }}
                    onOpenChangeComplete={nextOpen => { if (!nextOpen) store.finishClosePreview(); }}
                >
                    <Dialog.Portal>
                        <Dialog.Backdrop className="oyiso-confirm-backdrop" />
                        <Dialog.Popup
                            className="oyiso-agent-file-preview oyiso-confirm-dialog oyiso-confirm-popup"
                            aria-labelledby="oyiso-agent-file-preview-title"
                            aria-describedby="oyiso-agent-file-preview-meta"
                            aria-busy={String(view.preview.loading)}
                            initialFocus={previewCloseRef}
                            finalFocus={false}
                            onKeyDown={event => handleDialogKeyDown(event, store.closePreview)}
                        >
                            <MobileSheetHandle onClose={store.closePreview} />
                            <div className="oyiso-agent-file-preview-header oyiso-confirm-dialog__heading">
                                <div>
                                    <AgentTooltip content={view.preview.title} side="bottom" disabled={!view.preview.title} onlyWhenTruncated>
                                        <Dialog.Title id="oyiso-agent-file-preview-title">
                                            {view.preview.title}
                                        </Dialog.Title>
                                    </AgentTooltip>
                                    <p id="oyiso-agent-file-preview-meta">{view.preview.meta}</p>
                                </div>
                                <AgentTooltip content="关闭预览" side="bottom">
                                    <button
                                        type="button"
                                        className="oyiso-agent-file-preview-close oyiso-confirm-dialog__close"
                                        aria-label="关闭预览"
                                        onClick={store.closePreview}
                                    >
                                        <X size={16} strokeWidth={1.8} aria-hidden="true" />
                                    </button>
                                </AgentTooltip>
                            </div>
                            <div className="oyiso-agent-file-preview-body oyiso-confirm-dialog__body">
                                <div
                                    className={`oyiso-agent-file-preview-status${view.preview.loading ? ' is-loading' : ''}`}
                                    role="status"
                                    aria-live="polite"
                                    hidden={!view.preview.status}
                                >
                                    {view.preview.status}
                                </div>
                                <div className="oyiso-agent-file-preview-content">
                                    {view.preview.url && view.preview.mediaKind === 'image' ? (
                                        <img
                                            src={view.preview.url}
                                            alt={view.preview.fileName}
                                            onLoad={store.handlePreviewMediaReady}
                                            onError={store.handlePreviewMediaError}
                                        />
                                    ) : null}
                                    {view.preview.url && view.preview.mediaKind === 'video' ? (
                                        <video
                                            ref={store.setPreviewVideoNode}
                                            src={view.preview.url}
                                            controls
                                            playsInline
                                            preload="metadata"
                                            onLoadedMetadata={store.handlePreviewMediaReady}
                                            onError={store.handlePreviewMediaError}
                                        />
                                    ) : null}
                                </div>
                            </div>
                            <div className="oyiso-agent-file-preview-actions oyiso-confirm-dialog__footer">
                                <button
                                    type="button"
                                    className="button oyiso-agent-file-preview-retry"
                                    hidden={!view.preview.canRetry}
                                    onClick={store.loadPreview}
                                >
                                    重试
                                </button>
                                <button
                                    ref={previewCloseRef}
                                    type="button"
                                    className="button"
                                    onClick={store.closePreview}
                                >
                                    关闭
                                </button>
                                <button
                                    type="button"
                                    className="button button-primary"
                                    disabled={!view.preview.url}
                                    onClick={store.downloadPreview}
                                >
                                    下载
                                </button>
                            </div>
                            <AutoFocusOnMount open={view.preview.open} targetRef={previewCloseRef} />
                        </Dialog.Popup>
                    </Dialog.Portal>
                </Dialog.Root>
            </>
        );
    }

    return {
        AgentDialogsHost,
        dialogsApi: store.dialogsApi,
        filePreviewApi: store.filePreviewApi,
    };
}
