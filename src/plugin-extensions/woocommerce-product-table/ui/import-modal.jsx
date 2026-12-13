import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import {
    CheckCircle2,
    CircleAlert,
    FileJson,
    FileSpreadsheet,
    FolderOpen,
    LoaderCircle,
    Square,
    Upload,
} from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsSegmentedControl } from '../../../admin/ui/form-controls';
import { OptCheckbox, OptModalDialog, OptSelect, joinClasses } from './controls';
import {
    buildSampleCsvTemplate,
    buildSampleJsonTemplate,
    matchImportPreviewItems,
    parseImportContent,
    triggerFileDownload,
} from './exporters';

const CONFLICT_OPTIONS = [
    { value: 'update', label: '按 SKU/名称更新已有' },
    { value: 'skip', label: '跳过已有商品' },
    { value: 'create', label: '全部新建商品' },
];

const STATUS_OPTIONS = [
    { value: 'draft', label: '草稿' },
    { value: 'publish', label: '已发布' },
    { value: 'pending', label: '待审' },
];

async function postFormAjax(url, fields) {
    const body = new URLSearchParams();
    Object.entries(fields).forEach(([k, v]) => {
        if (v !== undefined && v !== null) body.append(k, String(v));
    });
    const resp = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: body.toString(),
    });
    let json = null;
    try {
        json = await resp.json();
    } catch {
        json = null;
    }
    return { ok: resp.ok && Boolean(json?.success), data: json?.data || null };
}

function ActionBadge({ item, result }) {
    if (result) {
        if (result.status === 'running') {
            return (
                <span className="oyiso-badge" data-tone="default">
                    <LoaderCircle size={11} strokeWidth={2.2} className="opt-spin" aria-hidden="true" />
                    <span>导入中</span>
                </span>
            );
        }
        if (result.status === 'created') {
            return (
                <span className="oyiso-badge" data-tone="success" title={result.message}>
                    <span className="oyiso-badge-dot" aria-hidden="true" />
                    <span>已创建 #{result.product_id}</span>
                </span>
            );
        }
        if (result.status === 'updated') {
            return (
                <span className="oyiso-badge" data-tone="default" title={result.message}>
                    <span className="oyiso-badge-dot" aria-hidden="true" />
                    <span>已更新 #{result.product_id}</span>
                </span>
            );
        }
        if (result.status === 'skipped') {
            return (
                <span className="oyiso-badge" data-tone="neutral" title={result.message}>
                    <span className="oyiso-badge-dot" aria-hidden="true" />
                    <span>已跳过</span>
                </span>
            );
        }
        return (
            <span className="oyiso-badge" data-tone="danger" title={result.message}>
                <span className="oyiso-badge-dot" aria-hidden="true" />
                <span>失败</span>
            </span>
        );
    }

    if (item.action === 'error') {
        return (
            <span className="oyiso-badge" data-tone="danger" title={item.error}>
                <span className="oyiso-badge-dot" aria-hidden="true" />
                <span>{item.error || '异常'}</span>
            </span>
        );
    }
    if (item.action === 'update') {
        return (
            <span className="oyiso-badge" data-tone="default" title={`按${item.matchBy}匹配现有商品 #${item.matchedRow?.product_id}`}>
                <span className="oyiso-badge-dot" aria-hidden="true" />
                <span>更新 #{item.matchedRow?.product_id}</span>
            </span>
        );
    }
    if (item.action === 'skip') {
        return (
            <span className="oyiso-badge" data-tone="neutral" title={`已有商品 #${item.matchedRow?.product_id}`}>
                <span className="oyiso-badge-dot" aria-hidden="true" />
                <span>跳过</span>
            </span>
        );
    }
    return (
        <span className="oyiso-badge" data-tone="success">
            <span className="oyiso-badge-dot" aria-hidden="true" />
            <span>新增</span>
        </span>
    );
}

export function ImportModal({
    open,
    onClose,
    existingRows,
    ajax,
    onImported,
    onToast,
}) {
    const fileInputRef = useRef(null);
    const cancelRef = useRef(false);

    const [dragActive, setDragActive] = useState(false);
    const [fileName, setFileName] = useState('');
    const [fileFormat, setFileFormat] = useState('');
    const [rawItems, setRawItems] = useState([]);
    const [parseError, setParseError] = useState('');
    const [conflictMode, setConflictMode] = useState('update');
    const [defaultStatus, setDefaultStatus] = useState('draft');
    const [importImages, setImportImages] = useState(true);
    const [filter, setFilter] = useState('all');
    const [checkedUids, setCheckedUids] = useState(() => new Set());
    const [busy, setBusy] = useState(false);
    const [finished, setFinished] = useState(false);
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const [results, setResults] = useState({});
    const [banner, setBanner] = useState({ text: '', tone: 'info' });

    const resetFileState = useCallback(() => {
        setFileName('');
        setFileFormat('');
        setRawItems([]);
        setParseError('');
        setFilter('all');
        setCheckedUids(new Set());
        setFinished(false);
        setProgress({ done: 0, total: 0 });
        setResults({});
        setBanner({ text: '', tone: 'info' });
        if (fileInputRef.current) fileInputRef.current.value = '';
    }, []);

    useEffect(() => {
        if (open) return undefined;
        cancelRef.current = true;
        setDragActive(false);
        if (busy) return undefined;
        // Wait for the dialog exit transition (200ms) before clearing preview state
        // so the modal does not shrink or swap content mid-close.
        const timer = window.setTimeout(resetFileState, 220);
        return () => window.clearTimeout(timer);
    }, [open, busy, resetFileState]);

    const previewItems = useMemo(
        () => matchImportPreviewItems(rawItems, existingRows, conflictMode),
        [rawItems, existingRows, conflictMode]
    );

    useEffect(() => {
        if (!rawItems.length || finished || busy) return;
        const next = new Set();
        previewItems.forEach(item => {
            if (item.action === 'create' || item.action === 'update') {
                next.add(item.uid);
            }
        });
        setCheckedUids(next);
    }, [rawItems, conflictMode, previewItems, finished, busy]);

    const counts = useMemo(() => {
        const c = { all: previewItems.length, create: 0, update: 0, skip: 0, error: 0 };
        previewItems.forEach(item => {
            if (c[item.action] !== undefined) c[item.action] += 1;
        });
        return c;
    }, [previewItems]);

    const visibleItems = useMemo(() => {
        if (filter === 'all') return previewItems;
        return previewItems.filter(item => item.action === filter);
    }, [previewItems, filter]);

    const visibleSelectable = useMemo(
        () => visibleItems.filter(item => item.action === 'create' || item.action === 'update'),
        [visibleItems]
    );
    const allVisibleSelected = visibleSelectable.length > 0
        && visibleSelectable.every(item => checkedUids.has(item.uid));
    const someVisibleSelected = visibleSelectable.some(item => checkedUids.has(item.uid)) && !allVisibleSelected;

    const selectedRunnableItems = useMemo(
        () => previewItems.filter(item => (item.action === 'create' || item.action === 'update') && checkedUids.has(item.uid)),
        [previewItems, checkedUids]
    );

    const handleFile = useCallback(file => {
        if (!file) return;
        setParseError('');
        setFinished(false);
        setResults({});
        setBanner({ text: '', tone: 'info' });

        const reader = new FileReader();
        reader.onload = () => {
            const text = typeof reader.result === 'string' ? reader.result : '';
            const parsed = parseImportContent(file.name, text);
            if (parsed.error) {
                setRawItems([]);
                setFileName(file.name);
                setFileFormat(parsed.format);
                setParseError(parsed.error);
                return;
            }
            setFileName(file.name);
            setFileFormat(parsed.format);
            setRawItems(parsed.items);
            setFilter('all');
        };
        reader.onerror = () => {
            setParseError('文件读取失败，请重试。');
        };
        reader.readAsText(file, 'utf-8');
    }, []);

    const handleRunImport = async () => {
        if (!selectedRunnableItems.length || busy || !ajax?.url || !ajax?.import_action) return;
        cancelRef.current = false;
        setBusy(true);
        setFinished(false);
        setResults({});
        setBanner({ text: '', tone: 'info' });
        setProgress({ done: 0, total: selectedRunnableItems.length });

        let created = 0;
        let updated = 0;
        let skipped = 0;
        let failed = 0;
        let stopped = false;

        for (let i = 0; i < selectedRunnableItems.length; i += 1) {
            if (cancelRef.current) {
                stopped = true;
                break;
            }
            const item = selectedRunnableItems[i];
            setResults(prev => ({ ...prev, [item.uid]: { status: 'running' } }));

            try {
                const res = await postFormAjax(ajax.url, {
                    action: ajax.import_action,
                    nonce: ajax.import_nonce,
                    conflict_mode: conflictMode,
                    default_status: defaultStatus,
                    import_images: importImages ? '1' : '0',
                    item: JSON.stringify(item.payload),
                });

                if (res.ok && res.data) {
                    const st = res.data.status || 'created';
                    if (st === 'created') created += 1;
                    else if (st === 'updated') updated += 1;
                    else if (st === 'skipped') skipped += 1;
                    setResults(prev => ({ ...prev, [item.uid]: res.data }));
                } else {
                    failed += 1;
                    setResults(prev => ({
                        ...prev,
                        [item.uid]: {
                            status: 'error',
                            message: res.data?.message || '导入失败，请重试。',
                        },
                    }));
                }
            } catch {
                failed += 1;
                setResults(prev => ({
                    ...prev,
                    [item.uid]: { status: 'error', message: '网络异常，请重试。' },
                }));
            }

            setProgress({ done: i + 1, total: selectedRunnableItems.length });
        }

        setBusy(false);
        setFinished(true);

        const parts = [];
        if (created > 0) parts.push(`新增 ${created}`);
        if (updated > 0) parts.push(`更新 ${updated}`);
        if (skipped > 0) parts.push(`跳过 ${skipped}`);
        if (failed > 0) parts.push(`失败 ${failed}`);
        const summaryText = (stopped ? '已停止导入：' : '导入完成：') + (parts.join('，') || '无变更');
        setBanner({
            text: summaryText,
            tone: failed > 0 ? 'warn' : 'success',
        });

        if (created > 0 || updated > 0) {
            onImported?.();
            onToast?.(summaryText, failed > 0 ? 'warning' : 'success');
        }
    };

    const progressPercent = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

    const filterItems = useMemo(() => ([
        { value: 'all', label: `全部 (${counts.all})`, disabled: false },
        { value: 'create', label: `新增 (${counts.create})`, disabled: counts.create === 0 && filter !== 'create' },
        { value: 'update', label: `更新 (${counts.update})`, disabled: counts.update === 0 && filter !== 'update' },
        { value: 'skip', label: `跳过 (${counts.skip})`, disabled: counts.skip === 0 && filter !== 'skip' },
        { value: 'error', label: `异常 (${counts.error})`, disabled: counts.error === 0 && filter !== 'error' },
    ]), [counts, filter]);

    const smoothKey = `${rawItems.length > 0 ? 'preview' : 'upload'}-${parseError ? 'err' : 'ok'}-${filter}-${busy ? 'busy' : finished ? 'done' : 'idle'}-${visibleItems.length}`;

    return (
        <OptModalDialog
            open={open}
            onRequestClose={onClose}
            title="导入商品"
            size="lg"
            busy={busy}
            smoothKey={smoothKey}
            id="oyiso-opt-import-modal"
            footer={(
                <>
                    <span className="opt-modal-footer-meta">
                        {rawItems.length > 0 && !busy && !finished
                            ? `已勾选 ${selectedRunnableItems.length} / ${rawItems.length} 件商品`
                            : ''}
                    </span>
                    {busy ? (
                        <button
                            type="button"
                            className="opt-btn opt-btn--danger"
                            onClick={() => { cancelRef.current = true; }}
                        >
                            <Square size={12} strokeWidth={2.2} aria-hidden="true" />
                            <span>停止导入</span>
                        </button>
                    ) : finished ? (
                        <>
                            <button type="button" className="opt-btn" onClick={resetFileState}>
                                继续导入
                            </button>
                            <button type="button" className="opt-btn opt-btn--primary" onClick={onClose}>
                                完成
                            </button>
                        </>
                    ) : (
                        <>
                            <button type="button" className="opt-btn" onClick={onClose}>
                                取消
                            </button>
                            <button
                                type="button"
                                className="opt-btn opt-btn--primary"
                                disabled={!selectedRunnableItems.length}
                                onClick={handleRunImport}
                            >
                                {selectedRunnableItems.length > 0
                                    ? `开始导入 (${selectedRunnableItems.length})`
                                    : '开始导入'}
                            </button>
                        </>
                    )}
                </>
            )}
        >
            <input
                ref={fileInputRef}
                type="file"
                accept=".json,.csv,application/json,text/csv"
                className="opt-sr-file"
                aria-label="选择 JSON 或 CSV 商品文件"
                onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                }}
            />

            {!rawItems.length ? (
                <div className="opt-import-stage">
                    <div
                        className={joinClasses('opt-dropzone', dragActive && 'is-drag')}
                        role="button"
                        tabIndex={0}
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                fileInputRef.current?.click();
                            }
                        }}
                        onDragOver={e => {
                            e.preventDefault();
                            setDragActive(true);
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={e => {
                            e.preventDefault();
                            setDragActive(false);
                            const file = e.dataTransfer?.files?.[0];
                            if (file) handleFile(file);
                        }}
                    >
                        <span className="opt-dropzone-icon" aria-hidden="true">
                            <Upload size={22} strokeWidth={1.8} />
                        </span>
                        <strong className="opt-dropzone-title">拖拽 JSON / CSV 文件到此处，或点击选择</strong>
                        <span className="opt-dropzone-hint">支持本表导出的 JSON (含变体、属性与封面图) 或 CSV 表格</span>
                    </div>

                    {parseError ? (
                        <div className="opt-banner is-error" role="alert">
                            <CircleAlert size={15} strokeWidth={2} aria-hidden="true" />
                            <span>{parseError}</span>
                        </div>
                    ) : null}

                    <div className="opt-template-row">
                        <button
                            type="button"
                            className="opt-btn opt-btn--sm"
                            onClick={() => triggerFileDownload('products-template.json', buildSampleJsonTemplate(), 'application/json;charset=utf-8;')}
                        >
                            <FileJson size={13.5} strokeWidth={1.9} aria-hidden="true" />
                            <span>下载 JSON 模板</span>
                        </button>
                        <button
                            type="button"
                            className="opt-btn opt-btn--sm"
                            onClick={() => triggerFileDownload('products-template.csv', '\uFEFF' + buildSampleCsvTemplate(), 'text/csv;charset=utf-8;')}
                        >
                            <FileSpreadsheet size={13.5} strokeWidth={1.9} aria-hidden="true" />
                            <span>下载 CSV 模板</span>
                        </button>
                    </div>
                </div>
            ) : (
                <div className="opt-import-preview">
                    <div className="opt-import-top">
                        <div className="opt-import-file-pill">
                            {fileFormat === 'json'
                                ? <FileJson size={14} strokeWidth={1.9} aria-hidden="true" />
                                : <FileSpreadsheet size={14} strokeWidth={1.9} aria-hidden="true" />}
                            <span className="opt-import-file-name" title={fileName}>{fileName}</span>
                            <span className="opt-import-file-tag">{fileFormat.toUpperCase()}</span>
                        </div>
                        <button
                            type="button"
                            className="opt-btn opt-btn--sm"
                            disabled={busy}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <FolderOpen size={13} strokeWidth={1.9} aria-hidden="true" />
                            <span>更换文件</span>
                        </button>
                    </div>

                    <div className="opt-import-options">
                        <div className="opt-import-field">
                            <span className="opt-import-field-label">冲突处理</span>
                            <OptSelect
                                value={conflictMode}
                                items={CONFLICT_OPTIONS}
                                disabled={busy || finished}
                                ariaLabel="冲突处理策略"
                                onValueChange={setConflictMode}
                            />
                        </div>

                        <div className="opt-import-field">
                            <span className="opt-import-field-label">新建状态</span>
                            <OptSelect
                                value={defaultStatus}
                                items={STATUS_OPTIONS}
                                disabled={busy || finished}
                                ariaLabel="新建商品默认状态"
                                onValueChange={setDefaultStatus}
                            />
                        </div>

                        <label className={joinClasses('opt-import-check-label', (busy || finished) && 'is-disabled')}>
                            <OptCheckbox
                                checked={importImages}
                                disabled={busy || finished}
                                ariaLabel="拉取远程图片"
                                onCheckedChange={setImportImages}
                            />
                            <span>拉取封面与变体图</span>
                        </label>
                    </div>

                    <div className="opt-import-filters">
                        <SettingsSegmentedControl
                            items={filterItems}
                            value={filter}
                            onValueChange={setFilter}
                            ariaLabel="按导入状态筛选"
                            size="sm"
                        />
                    </div>

                    {busy ? (
                        <div className="opt-import-progress" role="status" aria-live="polite">
                            <div className="opt-import-progress-meta">
                                <span>
                                    <LoaderCircle size={13.5} strokeWidth={2} className="opt-spin" aria-hidden="true" />
                                    正在导入商品…
                                </span>
                                <span className="opt-tabular">{progress.done} / {progress.total} ({progressPercent}%)</span>
                            </div>
                            <div className="opt-progress-track">
                                <div className="opt-progress-bar" style={{ width: `${progressPercent}%` }} />
                            </div>
                        </div>
                    ) : banner.text ? (
                        <div className={joinClasses('opt-banner', `is-${banner.tone}`)} role="status" aria-live="polite">
                            {banner.tone === 'success'
                                ? <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                                : <CircleAlert size={15} strokeWidth={2} aria-hidden="true" />}
                            <span>{banner.text}</span>
                        </div>
                    ) : null}

                    <div className="opt-import-table-box">
                        <div className="opt-import-table-head">
                            <table className="opt-import-table">
                                <colgroup>
                                    <col className="opt-imp-col-check" />
                                    <col className="opt-imp-col-name" />
                                    <col className="opt-imp-col-status" />
                                    <col className="opt-imp-col-price" />
                                    <col className="opt-imp-col-meta" />
                                </colgroup>
                                <thead>
                                    <tr>
                                        <th className="opt-imp-th-check">
                                            <OptCheckbox
                                                checked={allVisibleSelected}
                                                indeterminate={someVisibleSelected}
                                                disabled={!visibleSelectable.length || busy || finished}
                                                ariaLabel="全选可导入商品"
                                                onCheckedChange={checked => {
                                                    setCheckedUids(prev => {
                                                        const next = new Set(prev);
                                                        visibleSelectable.forEach(item => {
                                                            if (checked) next.add(item.uid);
                                                            else next.delete(item.uid);
                                                        });
                                                        return next;
                                                    });
                                                }}
                                            />
                                        </th>
                                        <th>商品</th>
                                        <th>状态</th>
                                        <th>价格 / SKU</th>
                                        <th>分类 / 规格</th>
                                    </tr>
                                </thead>
                            </table>
                        </div>
                        <OverlayScrollBox
                            className="opt-import-table-scroll"
                            viewportClassName="opt-import-table-viewport"
                            contentClassName="opt-import-table-content"
                        >
                            <table className="opt-import-table">
                                <colgroup>
                                    <col className="opt-imp-col-check" />
                                    <col className="opt-imp-col-name" />
                                    <col className="opt-imp-col-status" />
                                    <col className="opt-imp-col-price" />
                                    <col className="opt-imp-col-meta" />
                                </colgroup>
                                <tbody>
                                    {visibleItems.map(item => {
                                        const canSelect = item.action === 'create' || item.action === 'update';
                                        const isChecked = canSelect && checkedUids.has(item.uid);
                                        const res = results[item.uid] || null;
                                        return (
                                            <tr key={item.uid} className={joinClasses(!canSelect && 'is-muted')}>
                                                <td className="opt-imp-td-check">
                                                    <OptCheckbox
                                                        checked={isChecked}
                                                        disabled={!canSelect || busy || finished}
                                                        ariaLabel={`勾选 ${item.name || item.uid}`}
                                                        onCheckedChange={checked => {
                                                            setCheckedUids(prev => {
                                                                const next = new Set(prev);
                                                                if (checked) next.add(item.uid);
                                                                else next.delete(item.uid);
                                                                return next;
                                                            });
                                                        }}
                                                    />
                                                </td>
                                                <td>
                                                    <div className="opt-imp-name-cell">
                                                        <span className="opt-imp-name">{item.name || '(未命名)'}</span>
                                                        <span className="opt-imp-sub">
                                                            {item.typeLabel}
                                                            {item.variationCount > 0 ? ` · ${item.variationCount} 个变体` : ''}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td>
                                                    <ActionBadge item={item} result={res} />
                                                    {res?.warnings?.length ? (
                                                        <div className="opt-imp-warn" title={res.warnings.join('\n')}>
                                                            {res.warnings[0]}
                                                        </div>
                                                    ) : null}
                                                </td>
                                                <td>
                                                    <div className="opt-imp-price-cell">
                                                        {item.regularPrice ? (
                                                            <span className="opt-tabular">
                                                                {item.regularPrice}
                                                                {item.salePrice ? ` → ${item.salePrice}` : ''}
                                                            </span>
                                                        ) : (
                                                            <span className="opt-muted">-</span>
                                                        )}
                                                        {item.sku ? <code className="opt-code">{item.sku}</code> : null}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div className="opt-imp-meta-cell">
                                                        {item.categories.length > 0 ? (
                                                            <span className="opt-imp-meta-line">{item.categories.join(' / ')}</span>
                                                        ) : null}
                                                        {item.specsSummary ? (
                                                            <span className="opt-imp-meta-sub" title={item.specsSummary}>{item.specsSummary}</span>
                                                        ) : null}
                                                        {!item.categories.length && !item.specsSummary ? (
                                                            <span className="opt-muted">-</span>
                                                        ) : null}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </OverlayScrollBox>
                    </div>
                </div>
            )}
        </OptModalDialog>
    );
}
