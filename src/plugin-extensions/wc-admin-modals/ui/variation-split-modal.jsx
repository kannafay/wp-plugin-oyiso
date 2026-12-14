import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { ChevronDown, CircleAlert, CircleCheck, Image as ImageIcon, LoaderCircle, RefreshCw, Square } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { WcCheckbox, WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

const STATUS_LABELS = {
    publish: '发布',
    draft: '草稿',
    pending: '待审核',
    private: '私密',
};

const ORIGINAL_ACTION_LABELS = {
    keep: '保留原商品',
    draft: '原商品转草稿',
    trash: '原商品移入回收站',
};

function normalizeProducts(session) {
    if (Array.isArray(session?.products) && session.products.length > 0) {
        return session.products
            .map(item => ({
                id: Number(item?.id || 0),
                name: String(item?.name || '').trim(),
            }))
            .filter(item => item.id > 0);
    }
    const ids = Array.isArray(session?.productIds) ? session.productIds : [];
    return ids
        .map(id => ({ id: Number(id || 0), name: '' }))
        .filter(item => item.id > 0);
}

function createInitialQueueItem(item) {
    return {
        id: item.id,
        name: item.name,
        status: 'pending',
        message: '',
        errors: [],
        eligible: true,
        reason: '',
        createCount: 0,
        skipCount: 0,
        variations: [],
    };
}

export function VariationSplitModal({ session, onClose }) {
    const open = Boolean(session);
    const lastSessionRef = useRef(null);
    if (session) lastSessionRef.current = session;
    const displaySession = session || lastSessionRef.current;

    const products = useMemo(() => normalizeProducts(displaySession), [displaySession]);
    const total = products.length;
    const hasPreviewEndpoint = Boolean(displaySession?.config?.previewAction);

    const [phase, setPhase] = useState('ready'); // 'empty' | 'ready' | 'running' | 'stopped' | 'done'
    const [stopping, setStopping] = useState(false);
    const [processed, setProcessed] = useState(0);
    const [itemsState, setItemsState] = useState([]);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState('');
    const [previewData, setPreviewData] = useState(null);
    const [expandedIds, setExpandedIds] = useState(() => new Set());
    const [selectedVariationIds, setSelectedVariationIds] = useState(() => new Set());

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const stopFlagRef = useRef(false);
    const activeReqRef = useRef(null);
    const previewReqRef = useRef(null);
    const listViewportRef = useRef(null);

    const cancelPreview = useCallback(() => {
        if (previewReqRef.current) {
            previewReqRef.current.abort();
            previewReqRef.current = null;
        }
    }, []);

    const fetchPreview = useCallback(targetSession => {
        if (!targetSession?.config?.previewAction) return;
        const queue = normalizeProducts(targetSession);
        if (!queue.length) return;

        cancelPreview();
        setPreviewLoading(true);
        setPreviewError('');
        setPreviewData(null);

        const sessionId = targetSession.id;
        const req = sendAjax({
            url: targetSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: targetSession.config.previewAction,
                nonce: targetSession.config.nonce,
                product_ids: JSON.stringify(queue.map(item => item.id)),
            },
        });
        previewReqRef.current = req;

        req.promise.then(res => {
            if (previewReqRef.current !== req || sessionRef.current?.id !== sessionId) return;
            previewReqRef.current = null;
            setPreviewLoading(false);
            if (res.aborted) return;

            if (!res.ok || !res.resp || !res.resp.success) {
                setPreviewError(
                    res.ok
                        ? responseMessage(res.resp, '读取拆分预览失败，请重试。')
                        : requestErrorMessage(res.xhr, res.status, '读取拆分预览失败，请重试。')
                );
                return;
            }

            const data = res.resp.data || {};
            const previewProducts = Array.isArray(data.products) ? data.products : [];
            const byId = new Map(previewProducts.map(p => [Number(p.id), p]));

            setPreviewData(data);
            setItemsState(prev => prev.map(item => {
                const info = byId.get(item.id);
                if (!info) return item;
                return {
                    ...item,
                    name: String(info.name || '').trim() || item.name,
                    eligible: Boolean(info.eligible),
                    reason: String(info.reason || ''),
                    createCount: Number(info.create_count || 0),
                    skipCount: Number(info.skip_count || 0),
                    variations: Array.isArray(info.variations) ? info.variations : [],
                };
            }));

            const firstExpandable = previewProducts.find(
                p => Boolean(p.eligible) && Array.isArray(p.variations) && p.variations.length > 0
            );
            setExpandedIds(firstExpandable ? new Set([Number(firstExpandable.id)]) : new Set());

            const initialSelected = new Set();
            previewProducts.forEach(p => {
                if (!p.eligible || !Array.isArray(p.variations)) return;
                p.variations.forEach(v => {
                    const vid = Number(v.id || 0);
                    if (vid > 0 && !v.already_split) {
                        initialSelected.add(vid);
                    }
                });
            });
            setSelectedVariationIds(initialSelected);
        });
    }, [cancelPreview]);

    // Abort pending work on close without flashing UI during exit fade; reset cleanly on next open
    useEffect(() => {
        stopFlagRef.current = true;
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
        if (!session) {
            return undefined;
        }
        const nextProducts = normalizeProducts(session);
        setProcessed(0);
        setStopping(false);
        setPreviewLoading(false);
        setPreviewError('');
        setPreviewData(null);
        setExpandedIds(new Set());
        setSelectedVariationIds(new Set());
        setItemsState(nextProducts.map(createInitialQueueItem));
        setPhase(nextProducts.length > 0 ? 'ready' : 'empty');

        if (nextProducts.length > 0 && session.config?.previewAction) {
            fetchPreview(session);
        }
        return undefined;
    }, [session?.id, cancelPreview, fetchPreview]);

    useEffect(() => () => {
        stopFlagRef.current = true;
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
    }, [cancelPreview]);

    const handleClose = useCallback(() => {
        if (phase === 'running') return;
        cancelPreview();
        onClose?.();
    }, [phase, cancelPreview, onClose]);

    const updateItem = useCallback((index, patch) => {
        setItemsState(prev => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    }, []);

    const toggleExpand = useCallback(productId => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(productId)) next.delete(productId);
            else next.add(productId);
            return next;
        });
    }, []);

    const toggleVariation = useCallback(variationId => {
        const vid = Number(variationId || 0);
        if (!vid) return;
        setSelectedVariationIds(prev => {
            const next = new Set(prev);
            if (next.has(vid)) next.delete(vid);
            else next.add(vid);
            return next;
        });
    }, []);

    const toggleProductVariations = useCallback((item, nextChecked) => {
        const selectable = (Array.isArray(item.variations) ? item.variations : [])
            .filter(v => !v.already_split)
            .map(v => Number(v.id || 0))
            .filter(Boolean);
        if (!selectable.length) return;
        setSelectedVariationIds(prev => {
            const next = new Set(prev);
            selectable.forEach(vid => {
                if (nextChecked) next.add(vid);
                else next.delete(vid);
            });
            return next;
        });
    }, []);

    const toggleAllVariations = useCallback(nextChecked => {
        setSelectedVariationIds(() => {
            if (!nextChecked) return new Set();
            const next = new Set();
            itemsState.forEach(item => {
                if (!item.eligible || !Array.isArray(item.variations)) return;
                item.variations.forEach(v => {
                    const vid = Number(v.id || 0);
                    if (vid > 0 && !v.already_split) next.add(vid);
                });
            });
            return next;
        });
    }, [itemsState]);

    const handleStart = async () => {
        const curSession = sessionRef.current;
        if (!curSession || phase !== 'ready' || !total || previewLoading) return;

        cancelPreview();
        const queue = itemsState.length === total
            ? itemsState.map(item => ({ ...item }))
            : normalizeProducts(curSession).map(createInitialQueueItem);
        const hasLoadedPreview = Boolean(previewData);
        const selectedSnapshot = new Set(selectedVariationIds);

        stopFlagRef.current = false;
        setStopping(false);
        setPhase('running');
        setProcessed(0);
        setExpandedIds(new Set());
        setItemsState(queue.map(item => ({
            ...item,
            status: 'pending',
            message: '',
            errors: [],
        })));

        let completedCount = 0;

        for (let i = 0; i < queue.length; i += 1) {
            if (stopFlagRef.current || sessionRef.current?.id !== curSession.id) {
                break;
            }
            const item = queue[i];

            if (hasLoadedPreview && !item.eligible) {
                updateItem(i, {
                    status: 'skipped',
                    message: item.reason ? `${item.reason}，已跳过` : '不可拆分，已跳过',
                    errors: [],
                });
                completedCount += 1;
                setProcessed(completedCount);
                continue;
            }

            const itemSelectableIds = hasLoadedPreview && Array.isArray(item.variations)
                ? item.variations.filter(v => !v.already_split).map(v => Number(v.id || 0)).filter(Boolean)
                : [];
            const itemSelectedIds = itemSelectableIds.filter(vid => selectedSnapshot.has(vid));

            if (hasLoadedPreview && itemSelectableIds.length > 0 && itemSelectedIds.length === 0) {
                updateItem(i, {
                    status: 'skipped',
                    message: '未选择变体，已跳过',
                    errors: [],
                });
                completedCount += 1;
                setProcessed(completedCount);
                continue;
            }

            updateItem(i, { status: 'running', message: '正在拆分…', errors: [] });

            // Scroll active row into view smoothly when list overflows
            window.requestAnimationFrame(() => {
                const vp = listViewportRef.current;
                const activeRow = vp?.querySelector(`[data-split-item="${item.id}"]`);
                if (activeRow && typeof activeRow.scrollIntoView === 'function') {
                    activeRow.scrollIntoView({ block: 'nearest' });
                }
            });

            const ajaxData = {
                action: curSession.config.action,
                nonce: curSession.config.nonce,
                product_id: item.id,
            };
            if (hasLoadedPreview && itemSelectableIds.length > 0) {
                ajaxData.variation_ids = JSON.stringify(itemSelectedIds);
            }

            const req = sendAjax({
                url: curSession.config.ajaxurl,
                timeout: 120000,
                data: ajaxData,
            });
            activeReqRef.current = req;
            const res = await req.promise;
            activeReqRef.current = null;

            if (sessionRef.current?.id !== curSession.id) {
                return;
            }

            if (res.ok && res.resp && res.resp.success) {
                const data = res.resp.data || {};
                const errs = Array.isArray(data.errors) ? data.errors.filter(Boolean) : [];
                updateItem(i, {
                    status: errs.length > 0 ? 'warn' : 'success',
                    message: data.message || '处理完成',
                    errors: errs,
                });
            } else if (!res.aborted) {
                const errMsg = res.ok
                    ? responseMessage(res.resp, '未知错误')
                    : requestErrorMessage(res.xhr, res.status, '请求失败');
                updateItem(i, {
                    status: 'error',
                    message: errMsg,
                    errors: [],
                });
            }

            completedCount += 1;
            setProcessed(completedCount);

            if (stopFlagRef.current) {
                setStopping(false);
                setPhase('stopped');
                return;
            }
        }

        if (sessionRef.current?.id !== curSession.id) return;

        setStopping(false);
        setPhase(stopFlagRef.current ? 'stopped' : 'done');
    };

    const handleStop = () => {
        if (phase !== 'running' || stopping) return;
        stopFlagRef.current = true;
        setStopping(true);
    };

    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    const isRunning = phase === 'running';
    const isFinished = phase === 'done' || phase === 'stopped';
    const hasStarted = phase !== 'ready' && phase !== 'empty';
    const failCount = useMemo(
        () => itemsState.filter(it => it.status === 'error').length,
        [itemsState]
    );

    const previewSummary = previewData?.summary || null;
    const previewConfig = previewData?.config || null;
    const permissionError = String(previewData?.permission_error || '');
    const copyImage = Boolean(previewConfig?.copy_image);

    const selectionStats = useMemo(() => {
        let totalSelectable = 0;
        let totalSelected = 0;
        let productsWithSelectable = 0;
        let selectedProducts = 0;

        itemsState.forEach(item => {
            if (!item.eligible) return;
            const selectable = (Array.isArray(item.variations) ? item.variations : [])
                .filter(v => !v.already_split)
                .map(v => Number(v.id || 0))
                .filter(Boolean);
            if (selectable.length > 0) {
                productsWithSelectable += 1;
                totalSelectable += selectable.length;
                const picked = selectable.filter(vid => selectedVariationIds.has(vid)).length;
                totalSelected += picked;
                if (picked > 0) selectedProducts += 1;
            } else if (item.skipCount > 0 && previewConfig?.original_product_action && previewConfig.original_product_action !== 'keep') {
                selectedProducts += 1;
            }
        });

        return {
            totalSelectable,
            totalSelected,
            productsWithSelectable,
            selectedProducts,
            allSelected: totalSelectable > 0 && totalSelected === totalSelectable,
            someSelected: totalSelected > 0 && totalSelected < totalSelectable,
            isPartial: totalSelectable > 0 && totalSelected > 0 && totalSelected < totalSelectable,
        };
    }, [itemsState, selectedVariationIds, previewConfig?.original_product_action]);

    const canProcessOriginalOnly = Boolean(
        previewSummary
        && previewSummary.eligible_products > 0
        && selectionStats.totalSelectable === 0
        && previewConfig?.original_product_action
        && previewConfig.original_product_action !== 'keep'
    );

    const nothingToDo = Boolean(
        previewSummary
        && selectionStats.totalSelected === 0
        && !canProcessOriginalOnly
    );

    const startDisabled = previewLoading || Boolean(permissionError) || nothingToDo;

    const startLabel = previewLoading
        ? '加载预览…'
        : previewSummary
            ? (selectionStats.totalSelected > 0
                ? `开始拆分 (${selectionStats.totalSelected})`
                : canProcessOriginalOnly
                    ? `开始处理 (${previewSummary.eligible_products})`
                    : selectionStats.totalSelectable > 0
                        ? '请选择变体'
                        : '无可拆分项')
            : `开始拆分 (${total})`;

    const splitStackHeightRef = useSmoothHeight(
        `${phase}|${itemsState.length}|${processed}|${previewLoading ? 1 : 0}|${previewData ? 1 : 0}|${previewError ? 1 : 0}|${expandedIds.size}`,
        { resetKey: displaySession?.id || 0 }
    );

    const modalSize = phase === 'empty' ? 'sm' : (hasPreviewEndpoint ? 'lg' : 'md');

    return (
        <WcModalDialog
            open={open}
            onRequestClose={handleClose}
            title="拆分变体为单品"
            size={modalSize}
            busy={isRunning}
            id="oyiso-split-modal"
            footer={phase === 'empty' ? (
                <button
                    type="button"
                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                    onClick={handleClose}
                >
                    知道了
                </button>
            ) : (
                <>
                    {!hasStarted && previewSummary ? (
                        <span className="oyiso-wc-modal-footer-meta">
                            {selectionStats.productsWithSelectable > 0
                                ? `已选 ${selectionStats.selectedProducts} / ${previewSummary.total_products} 个产品`
                                : `可拆分 ${previewSummary.eligible_products} / ${previewSummary.total_products} 个产品`}
                        </span>
                    ) : null}
                    {isRunning ? (
                        <button
                            type="button"
                            className="oyiso-wc-btn oyiso-wc-btn--danger-ghost"
                            disabled={stopping}
                            onClick={handleStop}
                        >
                            {stopping
                                ? <LoaderCircle size={13} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                : <Square size={12} strokeWidth={2.2} aria-hidden="true" />}
                            {stopping ? '正在停止…' : '停止'}
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="oyiso-wc-btn"
                                onClick={handleClose}
                            >
                                {isFinished ? '关闭' : '取消'}
                            </button>
                            {isFinished ? (
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                                    onClick={() => window.location.reload()}
                                >
                                    <RefreshCw size={13.5} strokeWidth={2} aria-hidden="true" />
                                    刷新页面
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                                    disabled={startDisabled}
                                    onClick={handleStart}
                                >
                                    {previewLoading ? <LoaderCircle size={13.5} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" /> : null}
                                    {startLabel}
                                </button>
                            )}
                        </>
                    )}
                </>
            )}
        >
            {phase === 'empty' ? (
                <p className="oyiso-wc-modal-desc">请先勾选需要拆分的可变产品。</p>
            ) : (
                <div ref={splitStackHeightRef} className="oyiso-wc-split-stack">
                    {!hasStarted ? (
                        hasPreviewEndpoint ? (
                            <>
                                {previewLoading ? (
                                    <div className="oyiso-wc-split-preview-bar is-loading" role="status">
                                        <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        <span>正在生成拆分预览…</span>
                                    </div>
                                ) : previewError ? (
                                    <div className="oyiso-wc-split-preview-bar is-error" role="alert">
                                        <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
                                        <span>{previewError}</span>
                                        <button
                                            type="button"
                                            className="oyiso-wc-btn oyiso-wc-btn--sm"
                                            onClick={() => fetchPreview(sessionRef.current)}
                                        >
                                            <RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
                                            重试
                                        </button>
                                    </div>
                                ) : previewSummary ? (
                                    <>
                                        {permissionError ? (
                                            <div className="oyiso-wc-split-preview-bar is-error" role="alert">
                                                <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
                                                <span>{permissionError}</span>
                                            </div>
                                        ) : null}
                                        <div className="oyiso-wc-split-summary-bar" data-split-preview-summary="">
                                            <span className="oyiso-wc-split-summary-left">
                                                {selectionStats.productsWithSelectable > 1 ? (
                                                    <label className="oyiso-wc-checkbox-label oyiso-wc-split-select-all">
                                                        <WcCheckbox
                                                            checked={selectionStats.allSelected}
                                                            indeterminate={selectionStats.someSelected}
                                                            aria-label="全选所有可拆分变体"
                                                            onCheckedChange={checked => toggleAllVariations(Boolean(checked))}
                                                        />
                                                        <span>全选</span>
                                                    </label>
                                                ) : null}
                                                <span className="oyiso-wc-split-summary-stats">
                                                    {selectionStats.totalSelectable > 0 && !selectionStats.allSelected ? (
                                                        <>已选 <strong>{selectionStats.totalSelected}</strong> / {selectionStats.totalSelectable} 个单品</>
                                                    ) : (
                                                        <>预计新建 <strong>{selectionStats.totalSelected}</strong> 个单品</>
                                                    )}
                                                    {previewSummary.skip_variations > 0 ? ` · 跳过 ${previewSummary.skip_variations} 个已拆分` : ''}
                                                    {previewSummary.skipped_products > 0 ? ` · ${previewSummary.skipped_products} 个不可拆分` : ''}
                                                </span>
                                            </span>
                                            {previewConfig ? (
                                                <span className="oyiso-wc-split-summary-pills">
                                                    <span className="oyiso-wc-split-pill">
                                                        状态：{STATUS_LABELS[previewConfig.new_product_status] || previewConfig.new_product_status}
                                                    </span>
                                                    <span
                                                        className={joinClasses(
                                                            'oyiso-wc-split-pill',
                                                            !selectionStats.isPartial && previewConfig.original_product_action === 'trash' && 'is-danger',
                                                            !selectionStats.isPartial && previewConfig.original_product_action === 'draft' && 'is-warn'
                                                        )}
                                                        title={selectionStats.isPartial && previewConfig.original_product_action !== 'keep'
                                                            ? '仅拆分部分变体时将保留原商品，全部变体拆完后才按原策略处理'
                                                            : undefined}
                                                    >
                                                        {selectionStats.isPartial && previewConfig.original_product_action !== 'keep'
                                                            ? '部分拆分保留原商品'
                                                            : (ORIGINAL_ACTION_LABELS[previewConfig.original_product_action] || previewConfig.original_product_action)}
                                                    </span>
                                                </span>
                                            ) : null}
                                        </div>
                                    </>
                                ) : null}
                            </>
                        ) : (
                            <p className="oyiso-wc-modal-desc">
                                即将拆分 {total} 个产品（仅可变产品会被处理）。
                            </p>
                        )
                    ) : (
                        <div className="oyiso-wc-split-progress-card">
                            <div className="oyiso-wc-split-progress-meta">
                                <span className="oyiso-wc-split-progress-status">
                                    {phase === 'running' ? (
                                        <>
                                            <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                            <span>{stopping ? '等待当前项完成后停止…' : '正在拆分…'}</span>
                                        </>
                                    ) : phase === 'done' ? (
                                        <>
                                            <CircleCheck size={14} strokeWidth={2} color={failCount > 0 ? '#d97706' : '#16a34a'} aria-hidden="true" />
                                            <span>{failCount > 0 ? `处理完成（${failCount} 项失败）` : '全部完成'}</span>
                                        </>
                                    ) : (
                                        <>
                                            <CircleAlert size={14} strokeWidth={2} color="#d97706" aria-hidden="true" />
                                            <span>已手动停止</span>
                                        </>
                                    )}
                                </span>
                                <span className="oyiso-wc-split-progress-count">
                                    {processed} / {total} ({pct}%)
                                </span>
                            </div>
                            <div className="oyiso-wc-split-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                                <div
                                    className={joinClasses(
                                        'oyiso-wc-split-bar',
                                        phase === 'done' && (failCount > 0 ? 'is-stopped' : 'is-done'),
                                        phase === 'stopped' && 'is-stopped'
                                    )}
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                        </div>
                    )}

                    <OverlayScrollBox
                        className="oyiso-wc-split-queue-box"
                        viewportClassName="oyiso-wc-split-queue-viewport"
                        contentClassName="oyiso-wc-split-queue-list"
                        viewportRef={listViewportRef}
                        role="log"
                        aria-live="polite"
                    >
                        {itemsState.map(item => {
                            const hasVariations = Array.isArray(item.variations) && item.variations.length > 0;
                            const isExpanded = hasVariations && expandedIds.has(item.id);
                            const selectableIds = hasVariations
                                ? item.variations.filter(v => !v.already_split).map(v => Number(v.id || 0)).filter(Boolean)
                                : [];
                            const selectedForItem = selectableIds.filter(vid => selectedVariationIds.has(vid)).length;
                            const canSelectProduct = !hasStarted && Boolean(previewData) && item.eligible && selectableIds.length > 0;
                            const productAllChecked = canSelectProduct && selectedForItem === selectableIds.length;
                            const productSomeChecked = canSelectProduct && selectedForItem > 0 && selectedForItem < selectableIds.length;
                            const isIneligiblePreview = !hasStarted && Boolean(previewData) && (!item.eligible || (selectableIds.length > 0 && selectedForItem === 0));

                            return (
                                <div
                                    key={item.id}
                                    data-split-item={item.id}
                                    className={joinClasses(
                                        'oyiso-wc-split-queue-item',
                                        item.status === 'running' && 'is-running',
                                        item.status === 'success' && 'is-success',
                                        item.status === 'warn' && 'is-warn',
                                        item.status === 'error' && 'is-error',
                                        (item.status === 'skipped' || isIneligiblePreview) && 'is-skipped',
                                        isExpanded && 'is-expanded'
                                    )}
                                >
                                    <div
                                        className={joinClasses('oyiso-wc-split-item-row', hasVariations && 'is-expandable')}
                                        role={hasVariations ? 'button' : undefined}
                                        tabIndex={hasVariations ? 0 : undefined}
                                        aria-expanded={hasVariations ? isExpanded : undefined}
                                        onClick={hasVariations ? () => toggleExpand(item.id) : undefined}
                                        onKeyDown={hasVariations ? event => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                toggleExpand(item.id);
                                            }
                                        } : undefined}
                                    >
                                        {canSelectProduct ? (
                                            <span
                                                className="oyiso-wc-split-check-wrap"
                                                onClick={event => event.stopPropagation()}
                                                onKeyDown={event => event.stopPropagation()}
                                            >
                                                <WcCheckbox
                                                    checked={productAllChecked}
                                                    indeterminate={productSomeChecked}
                                                    aria-label={`选择 ${item.name || `产品 #${item.id}`} 的全部变体`}
                                                    onCheckedChange={checked => toggleProductVariations(item, Boolean(checked))}
                                                />
                                            </span>
                                        ) : (
                                            <span className="oyiso-wc-split-item-icon" aria-hidden="true">
                                                {item.status === 'running' ? (
                                                    <LoaderCircle size={13.5} strokeWidth={2.1} className="oyiso-wc-spinner" />
                                                ) : item.status === 'success' ? (
                                                    <CircleCheck size={14} strokeWidth={2} />
                                                ) : item.status === 'warn' || item.status === 'error' ? (
                                                    <CircleAlert size={14} strokeWidth={2} />
                                                ) : (
                                                    <span className="oyiso-wc-split-item-dot" />
                                                )}
                                            </span>
                                        )}
                                        <div className="oyiso-wc-split-item-body">
                                            <div className="oyiso-wc-split-item-head">
                                                <span className="oyiso-wc-split-item-title-wrap">
                                                    <span className="oyiso-wc-split-item-name">
                                                        {item.name || `产品 #${item.id}`}
                                                    </span>
                                                    <span className="oyiso-wc-split-item-id">#{item.id}</span>
                                                </span>
                                                <span className="oyiso-wc-split-item-end">
                                                    {!hasStarted && previewData ? (
                                                        !item.eligible ? (
                                                            <span className="oyiso-wc-split-count-badge is-muted">
                                                                {item.reason || '不可拆分'}
                                                            </span>
                                                        ) : selectableIds.length === 0 && item.skipCount > 0 ? (
                                                            <span className="oyiso-wc-split-count-badge is-muted">
                                                                已全部分拆 ({item.skipCount})
                                                            </span>
                                                        ) : selectedForItem === 0 ? (
                                                            <span className="oyiso-wc-split-count-badge is-muted">
                                                                未选变体
                                                            </span>
                                                        ) : selectedForItem < selectableIds.length ? (
                                                            <span className="oyiso-wc-split-count-badge is-primary">
                                                                已选 {selectedForItem} / {selectableIds.length}
                                                            </span>
                                                        ) : (
                                                            <span className="oyiso-wc-split-count-badge is-primary">
                                                                拆为 {selectedForItem} 个
                                                                {item.skipCount > 0 ? ` · 跳过 ${item.skipCount}` : ''}
                                                            </span>
                                                        )
                                                    ) : null}
                                                    {hasVariations ? (
                                                        <ChevronDown
                                                            size={14}
                                                            strokeWidth={2}
                                                            className={joinClasses('oyiso-wc-split-chevron', isExpanded && 'is-open')}
                                                            aria-hidden="true"
                                                        />
                                                    ) : null}
                                                </span>
                                            </div>
                                            {item.message ? (
                                                <div className="oyiso-wc-split-item-msg">{item.message}</div>
                                            ) : null}
                                            {item.errors.length > 0 ? (
                                                <div className="oyiso-wc-split-item-errors">
                                                    {item.errors.map((err, idx) => (
                                                        <div key={idx} className="oyiso-wc-split-item-err">{err}</div>
                                                    ))}
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>

                                    {hasVariations ? (
                                        <div
                                            className={joinClasses('oyiso-wc-collapsible oyiso-wc-split-sublist-wrap', isExpanded && 'is-open')}
                                            aria-hidden={!isExpanded}
                                        >
                                            <div className="oyiso-wc-collapsible-clip">
                                                <div className="oyiso-wc-split-sublist" data-split-preview-list={item.id}>
                                                    {item.variations.map(v => {
                                                        const statusLabel = STATUS_LABELS[v.status] || v.status;
                                                        const hasSale = Boolean(v.sale_price && v.regular_price && v.sale_price !== v.regular_price);
                                                        const displayPrice = v.sale_price || v.regular_price || '';
                                                        const varId = Number(v.id || 0);
                                                        const canPickVar = !hasStarted && !v.already_split;
                                                        const isVarChecked = !v.already_split && selectedVariationIds.has(varId);
                                                        return (
                                                            <div
                                                                key={v.id}
                                                                data-split-var={v.id}
                                                                className={joinClasses(
                                                                    'oyiso-wc-split-subrow',
                                                                    canPickVar && 'is-selectable',
                                                                    !v.already_split && !isVarChecked && 'is-unchecked',
                                                                    v.already_split && 'is-already-split'
                                                                )}
                                                                onClick={canPickVar ? () => toggleVariation(varId) : undefined}
                                                            >
                                                                <span
                                                                    className="oyiso-wc-split-subcheck"
                                                                    onClick={event => event.stopPropagation()}
                                                                >
                                                                    <WcCheckbox
                                                                        checked={isVarChecked}
                                                                        disabled={!canPickVar}
                                                                        aria-label={`选择变体 ${v.name}`}
                                                                        onCheckedChange={() => toggleVariation(varId)}
                                                                    />
                                                                </span>
                                                                {copyImage ? (
                                                                    <span className="oyiso-wc-split-subthumb" aria-hidden="true">
                                                                        {v.image_url ? (
                                                                            <img src={v.image_url} alt="" loading="lazy" />
                                                                        ) : (
                                                                            <ImageIcon size={13} strokeWidth={1.8} />
                                                                        )}
                                                                    </span>
                                                                ) : null}
                                                                <div className="oyiso-wc-split-submain">
                                                                    <span className="oyiso-wc-split-subname" title={v.name}>{v.name}</span>
                                                                    <span className="oyiso-wc-split-submeta">
                                                                        <span className="oyiso-wc-split-subid">#{v.id}</span>
                                                                        {v.sku ? (
                                                                            <span className="oyiso-wc-split-subsku">{v.sku}</span>
                                                                        ) : null}
                                                                        {v.sku_conflict ? (
                                                                            <span className="oyiso-wc-split-subwarn" title="SKU 已存在，拆分时将自动追加随机后缀">
                                                                                SKU 冲突将加后缀
                                                                            </span>
                                                                        ) : null}
                                                                    </span>
                                                                </div>
                                                                <div className="oyiso-wc-split-subend">
                                                                    {displayPrice ? (
                                                                        <span className="oyiso-wc-split-subprice">
                                                                            {hasSale ? <del>{v.regular_price}</del> : null}
                                                                            <span>{displayPrice}</span>
                                                                        </span>
                                                                    ) : null}
                                                                    {v.already_split ? (
                                                                        <span className="oyiso-wc-split-status-pill is-muted">
                                                                            已拆分 #{v.existing_product_id}
                                                                        </span>
                                                                    ) : (
                                                                        <span
                                                                            className={joinClasses(
                                                                                'oyiso-wc-split-status-pill',
                                                                                v.status === 'publish' && 'is-publish',
                                                                                v.status === 'pending' && 'is-pending'
                                                                            )}
                                                                            title={v.status_forced_draft ? '变体已禁用，强制设为草稿' : undefined}
                                                                        >
                                                                            {statusLabel}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            );
                        })}
                    </OverlayScrollBox>
                </div>
            )}
        </WcModalDialog>
    );
}
