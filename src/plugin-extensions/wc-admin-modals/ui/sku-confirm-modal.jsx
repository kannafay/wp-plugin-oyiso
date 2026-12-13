import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { CircleAlert, CircleCheck, LoaderCircle, Trash2 } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { WcAlertDialog, WcCheckbox, WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

function decodeHtmlEntities(value) {
    if (typeof document === 'undefined') return String(value ?? '');
    const textarea = document.createElement('textarea');
    textarea.innerHTML = String(value ?? '');
    return textarea.value;
}

function slugifyAttr(value) {
    return decodeHtmlEntities(value)
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function abbreviateSkuAttr(value) {
    const groups = [];
    const parts = decodeHtmlEntities(value).split(/[&+\/|,，、;；]+/);
    parts.forEach(part => {
        const initials = [];
        const words = part.split(/[^A-Za-z0-9\u4e00-\u9fff]+/);
        words.forEach(word => {
            const chars = Array.from(word || '');
            if (chars.length) {
                const initial = slugifyAttr(chars[0]);
                if (initial) initials.push(initial);
            }
        });
        const group = initials.join('');
        if (group) groups.push(group);
    });
    return groups.join('-');
}

function buildSkuFromAttrs(attrs, prefix, parentSku, useAbbr) {
    const base = String(prefix || '').trim() || String(parentSku || '').trim();
    const attrParts = (Array.isArray(attrs) ? attrs : [])
        .map(val => (useAbbr ? abbreviateSkuAttr(val) : slugifyAttr(val)))
        .filter(Boolean);
    const attrPart = attrParts.join('-');
    const sku = base ? (attrPart ? `${base}-${attrPart}` : base) : attrPart;
    return sku.replace(/^[-\s]+|[-\s]+$/g, '').toUpperCase();
}

export function SkuConfirmModal({ session, onClose }) {
    const open = Boolean(session);
    const lastSessionRef = useRef(null);
    if (session) lastSessionRef.current = session;
    const displaySession = session || lastSessionRef.current;
    const mode = displaySession?.mode || '';
    const variationId = Number(displaySession?.variationId || 0);
    const clearing = mode === 'clear' || mode === 'clear_covers';
    const isSingle = variationId > 0;
    const isGenerate = !clearing;

    const [prefix, setPrefix] = useState('');
    const [useAbbr, setUseAbbr] = useState(false);
    const [running, setRunning] = useState(false);
    const [progressMessage, setProgressMessage] = useState('');
    const [resultState, setResultState] = useState(null); // { success, title, message }
    const [deleteAlertOpen, setDeleteAlertOpen] = useState(false);

    // Remote batch preview state
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewRows, setPreviewRows] = useState([]);
    const [previewLoaded, setPreviewLoaded] = useState(false);
    const [previewEmptyMessage, setPreviewEmptyMessage] = useState('');

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const previewTimerRef = useRef(null);
    const previewReqRef = useRef(null);
    const activeReqRef = useRef(null);

    const cancelPreview = useCallback(() => {
        if (previewTimerRef.current) {
            clearTimeout(previewTimerRef.current);
            previewTimerRef.current = null;
        }
        if (previewReqRef.current) {
            previewReqRef.current.abort();
            previewReqRef.current = null;
        }
    }, []);

    const requestBatchPreview = useCallback((curSession, nextPrefix, nextUseAbbr, immediate = false) => {
        if (!curSession || curSession.mode === 'clear' || curSession.mode === 'clear_covers' || curSession.variationId) {
            return;
        }
        cancelPreview();
        setPreviewLoading(true);
        setPreviewEmptyMessage('');

        const sessionId = curSession.id;
        const dispatch = () => {
            previewTimerRef.current = null;
            const targetIds = Array.isArray(curSession.variationIds) && curSession.variationIds.length > 0
                ? curSession.variationIds
                : null;
            const req = sendAjax({
                url: curSession.config.ajaxurl,
                timeout: 30000,
                data: {
                    action: curSession.config.generate_sku_action,
                    nonce: curSession.config.nonce,
                    product_id: curSession.bridge?.getProductId?.() || 0,
                    mode: curSession.mode,
                    prefix: String(nextPrefix || '').trim(),
                    use_abbr: nextUseAbbr ? '1' : '',
                    preview: '1',
                    ...(targetIds ? { variation_ids: JSON.stringify(targetIds) } : {}),
                },
            });
            previewReqRef.current = req;

            req.promise.then(res => {
                if (previewReqRef.current !== req || sessionRef.current?.id !== sessionId) return;
                previewReqRef.current = null;
                setPreviewLoading(false);
                if (res.aborted) return;

                if (res.ok && res.resp && res.resp.success) {
                    setPreviewRows(Array.isArray(res.resp.data?.results) ? res.resp.data.results : []);
                    setPreviewLoaded(true);
                    setPreviewEmptyMessage(res.resp.data?.message || '');
                } else {
                    setPreviewRows([]);
                    setPreviewLoaded(false);
                    setPreviewEmptyMessage(
                        res.ok
                            ? responseMessage(res.resp, '预览生成失败')
                            : requestErrorMessage(res.xhr, res.status, '预览生成失败')
                    );
                }
            });
        };

        if (immediate) {
            dispatch();
        } else {
            previewTimerRef.current = window.setTimeout(dispatch, 200);
        }
    }, [cancelPreview]);

    // Abort pending work on close without flashing UI during exit fade; reset cleanly on next open
    useEffect(() => {
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
        if (!session) {
            setDeleteAlertOpen(false);
            return undefined;
        }
        setPrefix('');
        setUseAbbr(false);
        setRunning(false);
        setProgressMessage('');
        setResultState(null);
        setDeleteAlertOpen(false);
        setPreviewLoading(false);
        setPreviewRows([]);
        setPreviewLoaded(false);
        setPreviewEmptyMessage('');

        const isClearingMode = session.mode === 'clear' || session.mode === 'clear_covers';
        const hasLocalAttrs = Array.isArray(session.attrValues) && session.attrValues.length > 0;
        if (!isClearingMode && !hasLocalAttrs) {
            requestBatchPreview(session, '', false, true);
        }
        return undefined;
    }, [session?.id, cancelPreview, requestBatchPreview]);

    useEffect(() => () => {
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
    }, [cancelPreview]);

    const handleClose = useCallback(() => {
        if (running) return;
        cancelPreview();
        sessionRef.current?.bridge?.resetBulkDropdown?.();
        onClose?.();
    }, [running, cancelPreview, onClose]);

    const parentSku = displaySession?.bridge?.getParentSku?.() || '';
    const hasLocalAttrs = isGenerate && Array.isArray(displaySession?.attrValues) && displaySession.attrValues.length > 0;

    const singlePreviewSku = useMemo(() => {
        if (!hasLocalAttrs) return '';
        return buildSkuFromAttrs(displaySession.attrValues, prefix, parentSku, useAbbr);
    }, [hasLocalAttrs, displaySession?.attrValues, prefix, parentSku, useAbbr]);

    const computedBatchRows = useMemo(() => {
        if (!isGenerate || hasLocalAttrs) return [];
        return previewRows.map(item => ({
            variation_id: item.variation_id,
            sku: Array.isArray(item.attrs) && item.attrs.length
                ? buildSkuFromAttrs(item.attrs, prefix, parentSku, useAbbr)
                : (item.sku || ''),
        }));
    }, [isGenerate, hasLocalAttrs, previewRows, prefix, parentSku, useAbbr]);

    const handlePrefixChange = event => {
        const nextPrefix = event.target.value;
        setPrefix(nextPrefix);
        if (isGenerate && !hasLocalAttrs && !previewLoaded) {
            requestBatchPreview(sessionRef.current, nextPrefix, useAbbr);
        }
    };

    const handleAbbrChange = nextChecked => {
        const checked = Boolean(nextChecked);
        setUseAbbr(checked);
        if (isGenerate && !hasLocalAttrs && !previewLoaded) {
            requestBatchPreview(sessionRef.current, prefix, checked);
        }
    };

    const submitSkuOp = async opMode => {
        const curSession = sessionRef.current;
        if (!curSession || running) return;

        cancelPreview();
        setDeleteAlertOpen(false);
        setRunning(true);
        curSession.bridge?.lockEditor?.();

        const targetIds = Array.isArray(curSession.variationIds) && curSession.variationIds.length > 0
            ? curSession.variationIds
            : null;
        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.generate_sku_action,
                nonce: curSession.config.nonce,
                product_id: curSession.bridge?.getProductId?.() || 0,
                mode: opMode,
                prefix: prefix.trim(),
                use_abbr: useAbbr ? '1' : '',
                variation_id: Number(curSession.variationId || 0),
                ...(targetIds ? { variation_ids: JSON.stringify(targetIds) } : {}),
            },
        });
        activeReqRef.current = req;
        const res = await req.promise;
        activeReqRef.current = null;

        curSession.bridge?.unlockEditor?.();
        curSession.bridge?.resetBulkDropdown?.();
        setRunning(false);

        if (res.aborted || sessionRef.current?.id !== curSession.id) return;

        const vid = Number(curSession.variationId || 0);
        if (res.ok && res.resp && res.resp.success) {
            curSession.bridge?.onSkuResults?.(res.resp.data?.results || []);
            setResultState({
                success: true,
                title: vid ? (opMode === 'clear' ? '删除完成' : '生成完成') : 'SKU 操作完成',
                message: res.resp.data?.message || '操作完成',
            });
        } else {
            setResultState({
                success: false,
                title: vid ? (opMode === 'clear' ? '删除失败' : '生成失败') : 'SKU 操作失败',
                message: res.ok
                    ? responseMessage(res.resp, '未知错误')
                    : requestErrorMessage(res.xhr, res.status, '网络错误'),
            });
        }
    };

    const submitCoverClear = async () => {
        const curSession = sessionRef.current;
        if (!curSession || running) return;

        setRunning(true);
        setProgressMessage('');
        curSession.bridge?.lockEditor?.();

        let cleared = 0;
        let failed = 0;
        let skipped = 0;
        let pending = 0;
        let processed = 0;
        let selections = [];
        let requestError = '';

        const requestClear = async extra => {
            const req = sendAjax({
                url: curSession.config.ajaxurl,
                timeout: 30000,
                data: {
                    action: curSession.config.clear_covers_action,
                    nonce: curSession.config.nonce,
                    product_id: curSession.bridge?.getProductId?.() || 0,
                    ...extra,
                },
            });
            activeReqRef.current = req;
            const res = await req.promise;
            activeReqRef.current = null;
            if (!res.ok || !res.resp || !res.resp.success) {
                throw new Error(
                    res.ok
                        ? responseMessage(res.resp, '清除失败，请重试。')
                        : requestErrorMessage(res.xhr, res.status, '网络错误，请重试。')
                );
            }
            return res.resp.data;
        };

        try {
            if (curSession.bridge?.hasPendingInlineSaves?.()) {
                throw new Error('请等待当前快速编辑保存完成，再重试。');
            }
            const preview = await requestClear({ preview: '1' });
            (preview?.rows || []).forEach(row => {
                if (curSession.bridge?.isPendingCoverChange?.(row)) pending += 1;
                else if (!row.image_id) skipped += 1;
                else selections.push({ variation_id: row.variation_id, expected_image_id: row.image_id });
            });

            for (let start = 0; start < selections.length; start += 20) {
                setProgressMessage(`正在清除封面：${processed} / ${selections.length}`);
                const data = await requestClear({
                    selections: JSON.stringify(selections.slice(start, start + 20)),
                });
                (data?.results || []).forEach(item => {
                    if (item.success) {
                        cleared += 1;
                        curSession.bridge?.syncClearedCover?.(item);
                    } else {
                        failed += 1;
                    }
                    processed += 1;
                });
            }
        } catch (error) {
            requestError = error?.message || '网络错误，请重试。';
        }

        curSession.bridge?.unlockEditor?.();
        curSession.bridge?.resetBulkDropdown?.();
        curSession.bridge?.refreshVariationSaveButtons?.();
        setRunning(false);
        setProgressMessage('');

        if (sessionRef.current?.id !== curSession.id) return;

        const remaining = failed + selections.length - processed;
        let msg = `已清除 ${cleared} 个变体封面`;
        if (skipped) msg += `，${skipped} 个未设置封面`;
        if (pending) msg += `，${pending} 个有未保存的图片修改，已跳过`;
        if (remaining) msg += `，${remaining} 个未清除`;
        if (requestError) msg += `。${requestError}`;

        const success = !requestError && !remaining && !pending;
        setResultState({
            success,
            title: success ? '封面清除完成' : '封面清除未全部完成',
            message: msg,
        });
    };

    const handleConfirm = () => {
        if (!mode || running) return;
        if (mode === 'clear_covers') {
            submitCoverClear();
        } else {
            submitSkuOp(mode);
        }
    };

    const displayTitle = resultState?.title || displaySession?.title || '确认操作';
    const displayMessage = progressMessage || displaySession?.message || '';
    const showDeleteBtn = !resultState && isSingle && Boolean(displaySession?.hasSku);

    const skuStackHeightRef = useSmoothHeight(
        `${resultState ? 'r' : 'f'}|${previewLoading ? 1 : 0}|${previewLoaded ? 1 : 0}|${computedBatchRows.length}|${previewEmptyMessage}|${singlePreviewSku}`,
        { resetKey: displaySession?.id || 0 }
    );

    return (
        <>
            <WcModalDialog
                open={open}
                onRequestClose={handleClose}
                title={displayTitle}
                size={clearing ? 'sm' : 'md'}
                busy={running}
                id="oyiso-vi-sku-modal"
                footer={(
                    <>
                        {showDeleteBtn ? (
                            <div className="oyiso-wc-modal-footer-start">
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--danger-ghost"
                                    disabled={running}
                                    onClick={() => setDeleteAlertOpen(true)}
                                >
                                    <Trash2 size={13.5} strokeWidth={1.9} aria-hidden="true" />
                                    删除 SKU
                                </button>
                            </div>
                        ) : null}
                        <button
                            type="button"
                            className="oyiso-wc-btn"
                            disabled={running}
                            onClick={handleClose}
                        >
                            {resultState ? '关闭' : '取消'}
                        </button>
                        {!resultState ? (
                            <button
                                type="button"
                                className={joinClasses(
                                    'oyiso-wc-btn',
                                    clearing ? 'oyiso-wc-btn--danger' : 'oyiso-wc-btn--primary'
                                )}
                                disabled={running}
                                onClick={handleConfirm}
                            >
                                {running ? <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" /> : null}
                                {running ? '处理中…' : '确认'}
                            </button>
                        ) : null}
                    </>
                )}
            >
                <div ref={skuStackHeightRef} className="oyiso-wc-sku-stack">
                    {resultState ? (
                        <div className={joinClasses('oyiso-wc-result-card', resultState.success ? 'is-success' : 'is-error')} role="status">
                            {resultState.success
                                ? <CircleCheck size={16} strokeWidth={2} aria-hidden="true" />
                                : <CircleAlert size={16} strokeWidth={2} aria-hidden="true" />}
                            <span>{resultState.message}</span>
                        </div>
                    ) : (
                        <>
                            {displayMessage ? (
                                <p className="oyiso-wc-modal-desc">{displayMessage}</p>
                            ) : null}

                            {isGenerate ? (
                                <>
                                    <div className="oyiso-wc-field">
                                        <label className="oyiso-wc-field-label" htmlFor="oyiso-vi-sku-prefix">
                                            SKU 前缀
                                        </label>
                                        <input
                                            id="oyiso-vi-sku-prefix"
                                            type="text"
                                            className="oyiso-wc-input"
                                            placeholder={parentSku ? `留空默认使用父 SKU (${parentSku})` : '输入自定义前缀，留空则无前缀'}
                                            value={prefix}
                                            disabled={running}
                                            onChange={handlePrefixChange}
                                        />
                                    </div>

                                    <label className={joinClasses('oyiso-wc-checkbox-label', running && 'is-disabled')}>
                                        <WcCheckbox
                                            id="oyiso-vi-sku-use-abbr"
                                            checked={useAbbr}
                                            disabled={running}
                                            onCheckedChange={handleAbbrChange}
                                        />
                                        <span>按单词首字母缩写属性值</span>
                                    </label>

                                    <div className="oyiso-wc-sku-preview">
                                        <div className="oyiso-wc-sku-preview-head">
                                            <span>生成预览</span>
                                            {!hasLocalAttrs && previewLoaded && computedBatchRows.length > 0 ? (
                                                <span>共 {computedBatchRows.length} 个</span>
                                            ) : null}
                                        </div>

                                        {hasLocalAttrs ? (
                                            <code className={joinClasses('oyiso-wc-sku-preview-single', !singlePreviewSku && 'oyiso-wc-sku-preview-empty')}>
                                                {singlePreviewSku || '（缺少属性值，无法生成）'}
                                            </code>
                                        ) : previewLoading ? (
                                            <div className="oyiso-wc-sku-preview-empty" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <LoaderCircle size={13.5} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                                <span>正在生成预览…</span>
                                            </div>
                                        ) : computedBatchRows.length > 0 ? (
                                            <OverlayScrollBox
                                                className="oyiso-wc-sku-preview-scroll"
                                                viewportClassName="oyiso-wc-sku-preview-viewport"
                                            >
                                                <div className="oyiso-wc-sku-preview-list">
                                                    {computedBatchRows.map(item => (
                                                        <div key={item.variation_id} className="oyiso-wc-sku-preview-row">
                                                            <span className="oyiso-wc-sku-preview-id">#{item.variation_id}</span>
                                                            <span className="oyiso-wc-sku-preview-val">{item.sku || '-'}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </OverlayScrollBox>
                                        ) : (
                                            <span className="oyiso-wc-sku-preview-empty">
                                                {previewEmptyMessage || '没有可处理的变体'}
                                            </span>
                                        )}
                                    </div>
                                </>
                            ) : null}
                        </>
                    )}
                </div>
            </WcModalDialog>

            <WcAlertDialog
                open={deleteAlertOpen}
                onOpenChange={setDeleteAlertOpen}
                title={`删除变体 SKU（#${variationId}）`}
                description="确认删除当前变体 SKU？此操作不可撤销。"
                cancelLabel="取消"
                confirmLabel="确认删除"
                danger
                busy={running}
                onConfirm={() => submitSkuOp('clear')}
            />
        </>
    );
}
