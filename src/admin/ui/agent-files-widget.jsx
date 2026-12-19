import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog } from '@base-ui/react/dialog';
import {
    Download,
    Eye,
    FileCode,
    FileText,
    Image as ImageIcon,
    LoaderCircle,
    RefreshCw,
    Search,
    Trash2,
    Video,
    X,
} from 'lucide-react';
import { SettingsButton, SettingsCheckbox, SettingsEmptyState, SettingsInput, SettingsSelect, SettingsTooltip } from './form-controls';
import { MobileSheetHandle } from './mobile-sheet';
import { OverlayScrollBox } from './scrollbar';

const IMAGE_MIME = /^image\/(png|jpeg|webp|gif)$/;
const VIDEO_MIME = /^video\/(mp4|webm|quicktime|ogg)$/;
const TYPE_OPTIONS = [
    { value: '', label: '全部类型' },
    { value: 'image', label: '图片' },
    { value: 'video', label: '视频' },
    { value: 'pdf', label: 'PDF' },
    { value: 'text', label: '文本与代码' },
];

export function canPreviewAgentFile(file) {
    if (!file || file.deleted || typeof file.mime !== 'string') return false;
    return IMAGE_MIME.test(file.mime) || VIDEO_MIME.test(file.mime);
}

function formatBytes(bytes) {
    return bytes < 1048576
        ? `${Math.max(1, Math.round(bytes / 1024))} KB`
        : `${(bytes / 1048576).toFixed(1)} MB`;
}

function fileTypeLabel(mime) {
    if (mime.startsWith('image/')) return '图片';
    if (mime.startsWith('video/')) return '视频';
    if (mime === 'application/pdf') return 'PDF';
    return '文本与代码';
}

function FileTypeIcon({ mime }) {
    if (mime.startsWith('image/')) return <ImageIcon size={17} strokeWidth={1.7} aria-hidden="true" />;
    if (mime.startsWith('video/')) return <Video size={17} strokeWidth={1.7} aria-hidden="true" />;
    if (mime === 'application/pdf') return <FileText size={17} strokeWidth={1.7} aria-hidden="true" />;
    return <FileCode size={17} strokeWidth={1.7} aria-hidden="true" />;
}

function decodeBase64ToBlobUrl(base64, mime) {
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function FileThumbnail({ file, previewable, onPreview, registerThumb }) {
    const [src, setSrc] = useState('');
    const [loaded, setLoaded] = useState(false);
    const ref = useRef(null);
    const isImage = IMAGE_MIME.test(file.mime);

    useEffect(() => {
        setSrc('');
        setLoaded(false);
        if (!isImage || !ref.current) return;
        return registerThumb(ref.current, file, url => setSrc(url));
    }, [file, isImage, registerThumb]);

    const content = (
        <>
            <span className="oyiso-agent-files-thumb-icon" hidden={loaded}>
                <FileTypeIcon mime={file.mime} />
            </span>
            {src ? (
                <img
                    src={src}
                    alt=""
                    width={40}
                    height={40}
                    decoding="async"
                    hidden={!loaded}
                    onLoad={() => setLoaded(true)}
                    onError={() => {
                        setLoaded(false);
                        setSrc('');
                    }}
                />
            ) : null}
        </>
    );

    if (previewable) {
        return (
            <button
                ref={ref}
                type="button"
                className="oyiso-agent-files-thumb"
                aria-label={`预览缩略图：${file.name}`}
                onClick={event => onPreview(file, event.currentTarget)}
            >
                {content}
            </button>
        );
    }

    return <span ref={ref} className="oyiso-agent-files-thumb">{content}</span>;
}

function stopBubble(event) {
    event.stopPropagation();
}

export function AgentFilesWidget() {
    const config = window.oyisoAgentFiles;
    const [items, setItems] = useState([]);
    const [page, setPage] = useState(1);
    const [pages, setPages] = useState(1);
    const [summary, setSummary] = useState('');
    const [directory, setDirectory] = useState('');
    const [notice, setNotice] = useState('');
    const [migration, setMigration] = useState({ remaining: 0, failed: 0 });
    const [loading, setLoading] = useState(false);
    const [migrating, setMigrating] = useState(false);
    const [downloadingId, setDownloadingId] = useState(0);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState('');
    const [appliedFilter, setAppliedFilter] = useState(false);

    // Delete confirm dialog state
    const [deleteDialog, setDeleteDialog] = useState({ open: false, ids: [], error: '', busy: false });
    const deleteTriggerRef = useRef(null);

    // Preview dialog state
    const [preview, setPreview] = useState({
        open: false,
        file: null,
        loading: false,
        error: '',
        mediaKind: '',
        url: '',
        name: '',
    });
    const previewTriggerRef = useRef(null);
    const previewAbortRef = useRef(null);
    const previewUrlRef = useRef('');
    const previewVideoRef = useRef(null);
    const previewOpenRef = useRef(false);
    previewOpenRef.current = preview.open;
    const previewSeqRef = useRef(0);

    const sequenceRef = useRef(0);
    const searchRef = useRef('');
    const typeRef = useRef('');
    const pageRef = useRef(1);

    // Thumbnail manager (queue + AbortController + blob URL cleanup)
    const thumbManagerRef = useRef(null);

    const api = useCallback(async (route, options = {}) => {
        if (!config?.url) throw new Error('附件接口未初始化。');
        const response = await fetch(config.url + route, {
            credentials: 'same-origin',
            ...options,
            headers: {
                'Content-Type': 'application/json',
                'X-WP-Nonce': config.nonce,
                ...(options.headers || {}),
            },
        });
        let data = null;
        try { data = await response.json(); } catch { /* Non-JSON response */ }
        if (!response.ok || !data || typeof data !== 'object') {
            throw new Error(data?.message || `请求失败（HTTP ${response.status}）`);
        }
        return data;
    }, [config]);

    const releaseThumbnails = useCallback(() => {
        const manager = thumbManagerRef.current;
        if (!manager) return;
        manager.controller.abort();
        manager.observer?.disconnect();
        manager.queue.length = 0;
        manager.urls.forEach(url => URL.revokeObjectURL(url));
        manager.urls.clear();
        thumbManagerRef.current = null;
    }, []);

    const ensureThumbManager = useCallback(() => {
        if (thumbManagerRef.current) return thumbManagerRef.current;
        const controller = new AbortController();
        const urls = new Set();
        const queue = [];
        let active = 0;
        const workMap = new WeakMap();

        function drain() {
            if (controller.signal.aborted) return;
            while (active < 3 && queue.length) {
                const run = queue.shift();
                active++;
                run().finally(() => {
                    active--;
                    drain();
                });
            }
        }

        const observer = typeof window.IntersectionObserver === 'function'
            ? new window.IntersectionObserver(entries => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    observer.unobserve(entry.target);
                    const work = workMap.get(entry.target);
                    if (work) queue.push(work);
                }
                drain();
            }, { rootMargin: '80px' })
            : null;

        const manager = { controller, urls, queue, observer, workMap, drain };
        thumbManagerRef.current = manager;
        return manager;
    }, []);

    const registerThumb = useCallback((node, file, onReady) => {
        const manager = ensureThumbManager();
        const work = async () => {
            try {
                const data = await api(`files/${file.id}`, { signal: manager.controller.signal });
                if (manager.controller.signal.aborted || !node.isConnected || !IMAGE_MIME.test(data.mime)) return;
                const url = decodeBase64ToBlobUrl(data.data, data.mime);
                manager.urls.add(url);
                onReady(url);
            } catch {
                // Keep icon fallback when thumbnail cannot load.
            }
        };
        manager.workMap.set(node, work);
        if (manager.observer) {
            manager.observer.observe(node);
        } else {
            manager.queue.push(work);
            Promise.resolve().then(manager.drain);
        }
        return () => {
            manager.observer?.unobserve(node);
            manager.workMap.delete(node);
        };
    }, [api, ensureThumbManager]);

    const loadFiles = useCallback(async (nextPage = pageRef.current, nextSearch = searchRef.current, nextType = typeRef.current) => {
        if (!config?.url) return;
        const seq = ++sequenceRef.current;
        releaseThumbnails();
        setLoading(true);
        setSelectedIds(new Set());
        setNotice('');
        setAppliedFilter(Boolean(String(nextSearch || '').trim() || nextType));
        try {
            const query = new URLSearchParams({
                page: String(nextPage),
                search: nextSearch,
                type: nextType,
            });
            const data = await api(`files?${query.toString()}`);
            if (seq !== sequenceRef.current) return;
            const totalPages = Math.max(1, Number(data.pages) || 1);
            if (nextPage > totalPages) {
                pageRef.current = totalPages;
                setPage(totalPages);
                return loadFiles(totalPages, nextSearch, nextType);
            }
            pageRef.current = nextPage;
            setPage(nextPage);
            setPages(totalPages);
            setItems(Array.isArray(data.items) ? data.items : []);
            setSummary(`${data.total} 个文件 · ${data.total ? formatBytes(data.bytes) : '0 KB'}`);
            setDirectory(data.directory ? `私有附件目录：${data.directory}` : '');
            setNotice(data.error || '');
            setMigration(data.migration || { remaining: 0, failed: 0 });
        } catch (error) {
            if (seq === sequenceRef.current) setNotice(error.message || '加载失败。');
        } finally {
            if (seq === sequenceRef.current) setLoading(false);
        }
    }, [api, config, releaseThumbnails]);

    const releasePreviewResources = useCallback(() => {
        if (previewVideoRef.current) {
            try { previewVideoRef.current.pause(); } catch { /* ignore */ }
            previewVideoRef.current.removeAttribute('src');
            try { previewVideoRef.current.load(); } catch { /* ignore */ }
            previewVideoRef.current = null;
        }
        if (previewUrlRef.current) {
            URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = '';
        }
    }, []);

    const closePreview = useCallback(() => {
        previewSeqRef.current += 1;
        previewAbortRef.current?.abort();
        previewAbortRef.current = null;
        if (previewVideoRef.current) {
            try { previewVideoRef.current.pause(); } catch { /* ignore */ }
        }
        setPreview(prev => (prev.open ? { ...prev, open: false } : prev));
        const trigger = previewTriggerRef.current;
        if (trigger?.isConnected) {
            queueMicrotask(() => trigger.focus({ preventScroll: true }));
        }
    }, []);

    const finishClosePreview = useCallback(() => {
        if (previewOpenRef.current) return;
        releasePreviewResources();
        setPreview(prev => (prev.open
            ? prev
            : { open: false, file: null, loading: false, error: '', mediaKind: '', url: '', name: '' }));
    }, [releasePreviewResources]);

    const openPreview = useCallback(async (file, trigger) => {
        if (!canPreviewAgentFile(file)) return;
        const seq = ++previewSeqRef.current;
        previewAbortRef.current?.abort();
        releasePreviewResources();
        if (trigger) previewTriggerRef.current = trigger;

        const controller = new AbortController();
        previewAbortRef.current = controller;
        setPreview({
            open: true,
            file,
            loading: true,
            error: '',
            mediaKind: '',
            url: '',
            name: file.name,
        });

        try {
            const data = await api(`files/${file.id}`, { signal: controller.signal });
            if (seq !== previewSeqRef.current || controller.signal.aborted) return;
            const kind = IMAGE_MIME.test(data.mime) ? 'image' : VIDEO_MIME.test(data.mime) ? 'video' : '';
            if (!kind) {
                setPreview(prev => ({
                    ...prev,
                    loading: false,
                    error: '当前文件类型暂不支持在线预览，请下载后查看。',
                }));
                return;
            }
            const url = decodeBase64ToBlobUrl(data.data, data.mime);
            previewUrlRef.current = url;
            setPreview({
                open: true,
                file,
                loading: false,
                error: '',
                mediaKind: kind,
                url,
                name: data.name || file.name,
            });
        } catch (error) {
            if (seq !== previewSeqRef.current || controller.signal.aborted) return;
            setPreview(prev => ({
                ...prev,
                loading: false,
                error: error.message || '无法加载预览。',
            }));
        }
    }, [api, releasePreviewResources]);

    useEffect(() => {
        loadFiles(1, '', '');
        const onDeleted = event => {
            const ids = Array.isArray(event.detail) ? event.detail : [];
            setPreview(prev => {
                if (prev.open && prev.file && ids.includes(prev.file.id)) {
                    previewSeqRef.current += 1;
                    previewAbortRef.current?.abort();
                    previewAbortRef.current = null;
                    if (previewVideoRef.current) {
                        try { previewVideoRef.current.pause(); } catch { /* ignore */ }
                    }
                    return { ...prev, open: false };
                }
                return prev;
            });
        };
        document.addEventListener('oyiso-agent-files-deleted', onDeleted);
        return () => {
            document.removeEventListener('oyiso-agent-files-deleted', onDeleted);
            releaseThumbnails();
            previewAbortRef.current?.abort();
            releasePreviewResources();
        };
    }, [loadFiles, releasePreviewResources, releaseThumbnails]);

    async function handleDownload(file) {
        if (downloadingId) return;
        setDownloadingId(file.id);
        try {
            const data = await api(`files/${file.id}`);
            const url = decodeBase64ToBlobUrl(data.data, data.mime);
            const link = document.createElement('a');
            link.href = url;
            link.download = data.name || file.name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (error) {
            setNotice(error.message || '下载失败。');
        } finally {
            setDownloadingId(0);
        }
    }

    function openDeleteConfirm(ids, trigger) {
        if (deleteDialog.busy || loading || !ids.length) return;
        deleteTriggerRef.current = trigger || null;
        setDeleteDialog({ open: true, ids: [...ids], error: '', busy: false });
    }

    function closeDeleteConfirm() {
        if (deleteDialog.busy) return;
        setDeleteDialog(prev => ({ ...prev, open: false, busy: false }));
        const trigger = deleteTriggerRef.current;
        if (trigger?.isConnected) {
            queueMicrotask(() => trigger.focus({ preventScroll: true }));
        }
    }

    async function confirmDelete() {
        if (deleteDialog.busy || !deleteDialog.ids.length) return;
        setDeleteDialog(prev => ({ ...prev, busy: true, error: '' }));
        try {
            const result = await api('files', {
                method: 'DELETE',
                body: JSON.stringify({ ids: deleteDialog.ids }),
            });
            document.dispatchEvent(new CustomEvent('oyiso-agent-files-deleted', { detail: result.deleted }));
            setDeleteDialog(prev => ({ ...prev, open: false, busy: false }));
            await loadFiles(pageRef.current, searchRef.current, typeRef.current);
        } catch (error) {
            setDeleteDialog(prev => ({
                ...prev,
                busy: false,
                error: error.message || '删除失败。',
            }));
        }
    }

    async function handleMigrate() {
        if (migrating) return;
        setMigrating(true);
        try {
            await api('files/migrate', { method: 'POST', body: '{}' });
            await loadFiles(pageRef.current, searchRef.current, typeRef.current);
        } catch (error) {
            setNotice(error.message || '迁移失败。');
        } finally {
            setMigrating(false);
        }
    }

    const allChecked = items.length > 0 && items.every(item => selectedIds.has(item.id));
    const someChecked = !allChecked && selectedIds.size > 0;
    const busy = loading || deleteDialog.busy;

    return (
        <div
            id="oyiso-agent-files"
            className="oyiso-agent-files"
            onChange={stopBubble}
            onInput={stopBubble}
            onKeyPress={stopBubble}
        >
            <div className="oyiso-agent-files-heading">
                <p className="description">管理当前账号在 AI 对话中发送的图片、视频、PDF 和文本附件。图片和视频支持在线预览。</p>
                <SettingsButton
                    data-files-refresh=""
                    aria-busy={loading ? 'true' : 'false'}
                    onClick={() => loadFiles(pageRef.current, searchRef.current, typeRef.current)}
                >
                    <RefreshCw size={13} strokeWidth={1.8} className={loading ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                    刷新
                </SettingsButton>
            </div>

            <div className="oyiso-agent-files-filters">
                <label className="screen-reader-text" htmlFor="oyiso-agent-files-search">文件名</label>
                <SettingsInput
                    id="oyiso-agent-files-search"
                    type="search"
                    maxLength={180}
                    placeholder="搜索文件名"
                    value={search}
                    onChange={event => {
                        const value = event.target.value;
                        searchRef.current = value;
                        setSearch(value);
                    }}
                    onKeyDown={event => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            pageRef.current = 1;
                            loadFiles(1, searchRef.current, typeRef.current);
                        }
                    }}
                />
                <span id="oyiso-agent-files-type-label" className="screen-reader-text">文件类型</span>
                <SettingsSelect
                    id="oyiso-agent-files-type"
                    items={TYPE_OPTIONS}
                    value={typeFilter}
                    aria-labelledby="oyiso-agent-files-type-label"
                    onValueChange={next => {
                        const val = next ?? '';
                        typeRef.current = val;
                        pageRef.current = 1;
                        setTypeFilter(val);
                        loadFiles(1, searchRef.current, val);
                    }}
                />
                <SettingsButton
                    data-files-search=""
                    onClick={() => {
                        pageRef.current = 1;
                        loadFiles(1, searchRef.current, typeRef.current);
                    }}
                >
                    <Search size={13} strokeWidth={1.8} aria-hidden="true" />
                    搜索
                </SettingsButton>
                <span data-files-summary="">{summary}</span>
                <SettingsButton
                    data-files-delete-selected=""
                    disabled={!selectedIds.size || busy}
                    onClick={event => openDeleteConfirm([...selectedIds], event.currentTarget)}
                >
                    <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                    {selectedIds.size ? `删除所选（${selectedIds.size}）` : '删除所选'}
                </SettingsButton>
            </div>

            <p data-files-notice="" role="status" aria-live="polite">{notice}</p>

            <p data-files-migration="" hidden={!migration.remaining}>
                <span>
                    还有 {migration.remaining} 个旧附件待迁移
                    {migration.failed ? `，${migration.failed} 个迁移失败，原数据已保留` : '，后台会分批处理'}。
                </span>{' '}
                <SettingsButton
                    size="sm"
                    data-files-migrate=""
                    disabled={migrating}
                    onClick={handleMigrate}
                >
                    {migration.failed ? '重试迁移' : '迁移旧附件'}
                </SettingsButton>
            </p>

            <div className="oyiso-agent-files-table">
                <table className="widefat striped">
                    <thead>
                        <tr>
                            <td className="check-column">
                                <SettingsCheckbox
                                    data-files-all=""
                                    checked={allChecked}
                                    indeterminate={someChecked}
                                    disabled={!items.length || busy}
                                    aria-label="选择本页全部文件"
                                    onCheckedChange={checked => {
                                        setSelectedIds(checked ? new Set(items.map(item => item.id)) : new Set());
                                    }}
                                />
                            </td>
                            <th>文件名</th>
                            <th>类型</th>
                            <th>大小</th>
                            <th>所属对话</th>
                            <th>上传时间</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody data-files-body="">
                        {loading && !items.length ? (
                            <tr>
                                <td colSpan={7} className="oyiso-table-empty-cell">
                                    <SettingsEmptyState loading title="正在加载附件…" />
                                </td>
                            </tr>
                        ) : !items.length ? (
                            <tr>
                                <td colSpan={7} className="oyiso-table-empty-cell">
                                    <SettingsEmptyState illustration="files" title={appliedFilter ? '暂无匹配的附件' : '暂无附件'} />
                                </td>
                            </tr>
                        ) : items.map(file => {
                            const previewable = canPreviewAgentFile(file);
                            return (
                                <tr key={file.id}>
                                    <td className="check-column">
                                        <SettingsCheckbox
                                            data-files-pick={String(file.id)}
                                            checked={selectedIds.has(file.id)}
                                            disabled={busy}
                                            aria-label={`选择附件：${file.name}`}
                                            onCheckedChange={checked => {
                                                setSelectedIds(prev => {
                                                    const next = new Set(prev);
                                                    if (checked) next.add(file.id);
                                                    else next.delete(file.id);
                                                    return next;
                                                });
                                            }}
                                        />
                                    </td>
                                    <td>
                                        <div className="oyiso-agent-files-label">
                                            <FileThumbnail
                                                file={file}
                                                previewable={previewable}
                                                onPreview={openPreview}
                                                registerThumb={registerThumb}
                                            />
                                            <div>
                                                {previewable ? (
                                                    <button
                                                        type="button"
                                                        className="oyiso-agent-files-name"
                                                        aria-label={`预览附件：${file.name}`}
                                                        onClick={event => openPreview(file, event.currentTarget)}
                                                    >
                                                        {file.name}
                                                    </button>
                                                ) : (
                                                    <span className="oyiso-agent-files-name">{file.name}</span>
                                                )}
                                                {file.legacy ? <small>等待迁移到私有目录</small> : null}
                                            </div>
                                        </div>
                                    </td>
                                    <td>{fileTypeLabel(file.mime)}</td>
                                    <td>{formatBytes(file.size)}</td>
                                    <td>
                                        <SettingsTooltip content={file.run_title} onlyWhenTruncated>
                                            <span className="oyiso-agent-files-run" data-tooltip-ellipsis="">{file.run_title}</span>
                                        </SettingsTooltip>
                                    </td>
                                    <td>{file.created}</td>
                                    <td>
                                        <div className="oyiso-table-actions oyiso-agent-files-actions" role="group" aria-label="附件操作">
                                            {previewable ? (
                                                <SettingsButton
                                                    size="sm"
                                                    aria-label={`在线预览：${file.name}`}
                                                    onClick={event => openPreview(file, event.currentTarget)}
                                                >
                                                    <Eye size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                    预览
                                                </SettingsButton>
                                            ) : null}
                                            <SettingsButton
                                                size="sm"
                                                disabled={downloadingId === file.id}
                                                aria-label={`下载附件：${file.name}`}
                                                onClick={() => handleDownload(file)}
                                            >
                                                <Download size={12.5} strokeWidth={1.8} aria-hidden="true" />
                                                下载
                                            </SettingsButton>
                                            <SettingsTooltip content="删除附件">
                                                <button
                                                    type="button"
                                                    className="oyiso-table-icon-btn is-danger"
                                                    aria-label={`删除附件：${file.name}`}
                                                    onClick={event => openDeleteConfirm([file.id], event.currentTarget)}
                                                >
                                                    <Trash2 size={13.5} strokeWidth={1.8} aria-hidden="true" />
                                                </button>
                                            </SettingsTooltip>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <div className="oyiso-agent-files-footer">
                <p className="description" data-files-directory="">{directory}</p>
                <div>
                    <SettingsButton
                        data-files-prev=""
                        disabled={page <= 1 || busy}
                        onClick={() => {
                            if (page > 1 && !busy) loadFiles(page - 1, searchRef.current, typeRef.current);
                        }}
                    >
                        上一页
                    </SettingsButton>
                    <span data-files-page="">{page} / {pages}</span>
                    <SettingsButton
                        data-files-next=""
                        disabled={page >= pages || busy}
                        onClick={() => {
                            if (page < pages && !busy) loadFiles(page + 1, searchRef.current, typeRef.current);
                        }}
                    >
                        下一页
                    </SettingsButton>
                </div>
            </div>

            <AlertDialog.Root
                open={deleteDialog.open}
                onOpenChange={nextOpen => { if (!nextOpen) closeDeleteConfirm(); }}
                onOpenChangeComplete={nextOpen => {
                    if (!nextOpen) {
                        setDeleteDialog(prev => (prev.open ? prev : { open: false, ids: [], error: '', busy: false }));
                    }
                }}
            >
                <AlertDialog.Portal>
                    <AlertDialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                    <AlertDialog.Popup className="oyiso-settings-dialog oyiso-agent-files-confirm">
                        <MobileSheetHandle onClose={closeDeleteConfirm} disabled={deleteDialog.busy} />
                        <div className="oyiso-settings-dialog-head oyiso-agent-dialog-head">
                            <AlertDialog.Title>删除附件</AlertDialog.Title>
                            <button
                                type="button"
                                className="oyiso-dialog-close oyiso-agent-dialog-close"
                                data-files-delete-close=""
                                aria-label="关闭"
                                disabled={deleteDialog.busy}
                                onClick={closeDeleteConfirm}
                            >
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                        </div>
                        <div className="oyiso-settings-dialog-body">
                            <AlertDialog.Description data-files-delete-description="">
                                确定删除{deleteDialog.ids.length === 1 ? '这个' : `所选 ${deleteDialog.ids.length} 个`}附件？文件删除后无法恢复，所属对话会保留并标记附件已删除。
                            </AlertDialog.Description>
                            <p className="oyiso-setting-error" data-files-delete-error="" role="alert" hidden={!deleteDialog.error}>
                                {deleteDialog.error}
                            </p>
                        </div>
                        <div className="oyiso-settings-dialog-footer">
                            <AlertDialog.Close
                                className="oyiso-settings-dialog-cancel"
                                data-files-delete-cancel=""
                                disabled={deleteDialog.busy}
                            >
                                取消
                            </AlertDialog.Close>
                            <button
                                type="button"
                                className="oyiso-settings-dialog-confirm"
                                data-files-delete-confirm=""
                                disabled={deleteDialog.busy}
                                onClick={confirmDelete}
                            >
                                {deleteDialog.busy ? <LoaderCircle size={13} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                                删除
                            </button>
                        </div>
                    </AlertDialog.Popup>
                </AlertDialog.Portal>
            </AlertDialog.Root>

            <Dialog.Root
                open={preview.open}
                onOpenChange={nextOpen => { if (!nextOpen) closePreview(); }}
                onOpenChangeComplete={nextOpen => { if (!nextOpen) finishClosePreview(); }}
            >
                <Dialog.Portal>
                    <Dialog.Backdrop className="oyiso-settings-dialog-backdrop" />
                    <Dialog.Popup className="oyiso-settings-dialog oyiso-agent-file-preview-popup">
                        <MobileSheetHandle onClose={closePreview} />
                        <div className="oyiso-settings-dialog-head oyiso-agent-dialog-head">
                            <div className="oyiso-agent-file-preview-head-meta">
                                <Dialog.Title id="oyiso-agent-file-preview-title">{preview.name || preview.file?.name || '附件预览'}</Dialog.Title>
                                {preview.file ? (
                                    <p id="oyiso-agent-file-preview-meta" className="oyiso-agent-file-preview-meta">
                                        {fileTypeLabel(preview.file.mime)} · {formatBytes(preview.file.size)}
                                    </p>
                                ) : null}
                            </div>
                            <Dialog.Close className="oyiso-dialog-close oyiso-agent-dialog-close" aria-label="关闭预览">
                                <X size={16} strokeWidth={1.8} aria-hidden="true" />
                            </Dialog.Close>
                        </div>
                        <OverlayScrollBox
                            className="oyiso-agent-file-preview-body"
                            viewportClassName="oyiso-agent-file-preview-viewport"
                            contentClassName="oyiso-agent-file-preview-scroll-content"
                            options={{ overflow: { x: 'scroll', y: 'scroll' } }}
                        >
                            {preview.loading ? (
                                <div className="oyiso-agent-file-preview-status is-loading" role="status">
                                    <span>正在加载预览…</span>
                                </div>
                            ) : preview.error ? (
                                <div className="oyiso-agent-file-preview-status" role="status">
                                    <span>{preview.error}</span>
                                </div>
                            ) : null}
                            <div className="oyiso-agent-file-preview-content">
                                {!preview.loading && !preview.error && preview.url && preview.mediaKind === 'image' ? (
                                    <img src={preview.url} alt={preview.name} />
                                ) : null}
                                {!preview.loading && !preview.error && preview.url && preview.mediaKind === 'video' ? (
                                    <video ref={node => { if (node) previewVideoRef.current = node; }} src={preview.url} controls playsInline preload="metadata" />
                                ) : null}
                            </div>
                        </OverlayScrollBox>
                        <div className="oyiso-settings-dialog-footer oyiso-agent-file-preview-actions">
                            {preview.error && preview.file ? (
                                <SettingsButton
                                    className="oyiso-agent-file-preview-retry"
                                    onClick={() => openPreview(preview.file)}
                                >
                                    重试
                                </SettingsButton>
                            ) : null}
                            {preview.url && preview.file ? (
                                <a
                                    className="oyiso-settings-dialog-cancel oyiso-agent-file-preview-download"
                                    href={preview.url}
                                    download={preview.name || preview.file.name}
                                >
                                    <Download size={13.5} strokeWidth={1.8} aria-hidden="true" />下载
                                </a>
                            ) : null}
                            <Dialog.Close className="oyiso-settings-dialog-cancel">关闭</Dialog.Close>
                        </div>
                    </Dialog.Popup>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}
