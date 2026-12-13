import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Check, CircleAlert, CircleCheck, Copy, LoaderCircle, RotateCcw, Trash2, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { WcAlertDialog, WcCheckbox, WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

const SEPARATORS = [
    { value: '-', label: '-' },
    { value: '_', label: '_' },
    { value: '', label: '无' },
];

const SUFFIX_MODES_BATCH = [
    { value: 'full', label: '完整属性' },
    { value: 'abbr', label: '首字母' },
    { value: 'seq', label: '数字序号' },
];

const SUFFIX_MODES_SINGLE = [
    { value: 'full', label: '完整属性' },
    { value: 'abbr', label: '首字母' },
];

function decodeHtmlEntities(value) {
    if (typeof document === 'undefined') return String(value ?? '');
    const textarea = document.createElement('textarea');
    textarea.innerHTML = String(value ?? '');
    return textarea.value;
}

function slugifyAttr(value, separator = '-') {
    const slug = decodeHtmlEntities(value)
        .toLowerCase()
        .replace(/[\s_]+/g, '-')
        .replace(/[^a-z0-9\u4e00-\u9fff-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
    return separator === '-' ? slug : slug.replace(/-/g, separator);
}

function abbreviateSkuAttr(value, separator = '-') {
    const groups = [];
    const parts = decodeHtmlEntities(value).split(/[&+\/|,，、;；]+/);
    parts.forEach(part => {
        const initials = [];
        const words = part.split(/[^A-Za-z0-9\u4e00-\u9fff]+/);
        words.forEach(word => {
            const chars = Array.from(word || '');
            if (chars.length) {
                const initial = slugifyAttr(chars[0], '-');
                if (initial) initials.push(initial);
            }
        });
        const group = initials.join('');
        if (group) groups.push(group);
    });
    return groups.join(separator);
}

function buildSkuValue({ base, attrs, suffixMode, separator, seqIndex = 0, seqPad = 2 }) {
    const cleanBase = String(base || '').trim();
    let suffixPart = '';
    if (suffixMode === 'seq') {
        suffixPart = String(seqIndex + 1).padStart(seqPad, '0');
    } else {
        const parts = (Array.isArray(attrs) ? attrs : [])
            .map(val => (suffixMode === 'abbr' ? abbreviateSkuAttr(val, separator) : slugifyAttr(val, separator)))
            .filter(Boolean);
        suffixPart = parts.join(separator);
    }
    const combined = cleanBase ? (suffixPart ? `${cleanBase}${separator}${suffixPart}` : cleanBase) : suffixPart;
    return combined.replace(/^[-_\s]+|[-_\s]+$/g, '').toUpperCase();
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
    const [suffixMode, setSuffixMode] = useState('full');
    const [separator, setSeparator] = useState('-');
    const [overwriteExisting, setOverwriteExisting] = useState(true);
    const [manualSku, setManualSku] = useState(null);
    const [copied, setCopied] = useState(false);

    const [running, setRunning] = useState(false);
    const [progressMessage, setProgressMessage] = useState('');
    const [resultState, setResultState] = useState(null); // { success, title, message }
    const [deleteAlertOpen, setDeleteAlertOpen] = useState(false);

    // Remote batch preview state (stores all target rows with attrs + current_sku for instant client recompute)
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewRows, setPreviewRows] = useState([]);
    const [previewLoaded, setPreviewLoaded] = useState(false);
    const [previewEmptyMessage, setPreviewEmptyMessage] = useState('');

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const previewReqRef = useRef(null);
    const activeReqRef = useRef(null);
    const copyTimerRef = useRef(null);

    const cancelPreview = useCallback(() => {
        if (previewReqRef.current) {
            previewReqRef.current.abort();
            previewReqRef.current = null;
        }
    }, []);

    const fetchBatchPreview = useCallback((curSession, initPrefix, initOverwrite) => {
        if (!curSession || curSession.mode === 'clear' || curSession.mode === 'clear_covers' || curSession.variationId) {
            return;
        }
        cancelPreview();
        setPreviewLoading(true);
        setPreviewEmptyMessage('');

        const sessionId = curSession.id;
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
                mode: initOverwrite ? 'all' : 'missing',
                prefix: String(initPrefix || '').trim(),
                prefix_explicit: '1',
                separator: '-',
                suffix_mode: 'full',
                use_abbr: '',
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
    }, [cancelPreview]);

    // Abort pending work on close without flashing UI during exit fade; reset cleanly on next open
    useEffect(() => {
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
        if (copyTimerRef.current) {
            clearTimeout(copyTimerRef.current);
            copyTimerRef.current = null;
        }
        if (!session) {
            setDeleteAlertOpen(false);
            return undefined;
        }
        const initialParentSku = String(session.bridge?.getParentSku?.() || '').trim();
        const initialOverwrite = session.mode !== 'missing';

        setPrefix(initialParentSku);
        setSuffixMode('full');
        setSeparator('-');
        setOverwriteExisting(initialOverwrite);
        setManualSku(null);
        setCopied(false);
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
            fetchBatchPreview(session, initialParentSku, initialOverwrite);
        }
        return undefined;
    }, [session?.id, cancelPreview, fetchBatchPreview]);

    useEffect(() => () => {
        cancelPreview();
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
        if (copyTimerRef.current) {
            clearTimeout(copyTimerRef.current);
            copyTimerRef.current = null;
        }
    }, [cancelPreview]);

    const handleClose = useCallback(() => {
        if (running) return;
        cancelPreview();
        sessionRef.current?.bridge?.resetBulkDropdown?.();
        onClose?.();
    }, [running, cancelPreview, onClose]);

    const parentSku = String(displaySession?.bridge?.getParentSku?.() || '').trim();
    const currentSingleSku = String(displaySession?.currentSku || '').trim();
    const hasLocalAttrs = isGenerate && isSingle;

    const singlePreviewSku = useMemo(() => {
        if (!hasLocalAttrs) return '';
        return buildSkuValue({
            base: prefix,
            attrs: displaySession?.attrValues || [],
            suffixMode: suffixMode === 'seq' ? 'full' : suffixMode,
            separator,
        });
    }, [hasLocalAttrs, displaySession?.attrValues, prefix, suffixMode, separator]);

    const effectiveSingleSku = manualSku !== null ? manualSku : singlePreviewSku;

    const computedBatchPlan = useMemo(() => {
        if (!isGenerate || hasLocalAttrs || !previewRows.length) {
            return { rows: [], toUpdateCount: 0, skippedCount: 0, overwriteCount: 0 };
        }

        const seqPad = Math.max(2, String(previewRows.length).length);
        const collisionSep = separator || '-';
        const usedSkus = new Set();

        // Reserve SKUs of variations that will be skipped (not overwritten)
        previewRows.forEach(item => {
            const existing = String(item.current_sku || '').trim();
            if (!overwriteExisting && existing) {
                usedSkus.add(existing.toUpperCase());
            }
        });

        const activeRows = [];
        let skippedCount = 0;
        let overwriteCount = 0;

        previewRows.forEach((item, index) => {
            const existing = String(item.current_sku || '').trim();
            const isSkipped = (!overwriteExisting && (existing !== '' || item.skipped === true));
            if (isSkipped) {
                skippedCount += 1;
                return;
            }

            const hasAttrs = Array.isArray(item.attrs) && item.attrs.length > 0;
            let pending = '';
            if (suffixMode === 'seq' || hasAttrs) {
                pending = buildSkuValue({
                    base: prefix,
                    attrs: item.attrs || [],
                    suffixMode,
                    separator,
                    seqIndex: index,
                    seqPad,
                });
            } else {
                pending = String(item.sku || '').trim();
            }

            if (!pending) {
                skippedCount += 1;
                return;
            }

            let resolved = pending;
            if (usedSkus.has(resolved.toUpperCase())) {
                for (let n = 2; n <= 99; n += 1) {
                    const candidate = `${pending}${collisionSep}${n}`;
                    if (!usedSkus.has(candidate.toUpperCase())) {
                        resolved = candidate;
                        break;
                    }
                }
            }
            usedSkus.add(resolved.toUpperCase());

            const willOverwrite = existing !== '' && existing.toUpperCase() !== resolved.toUpperCase();
            if (willOverwrite) overwriteCount += 1;

            activeRows.push({
                variation_id: item.variation_id,
                sku: resolved,
                currentSku: existing,
                willOverwrite,
            });
        });

        return {
            rows: activeRows,
            toUpdateCount: activeRows.length,
            skippedCount,
            overwriteCount,
        };
    }, [isGenerate, hasLocalAttrs, previewRows, prefix, suffixMode, separator, overwriteExisting]);

    const handlePrefixChange = event => {
        setPrefix(event.target.value);
        if (isSingle) setManualSku(null);
    };

    const handleSuffixModeChange = nextMode => {
        setSuffixMode(nextMode);
        if (isSingle) setManualSku(null);
    };

    const handleSeparatorChange = nextSep => {
        setSeparator(nextSep);
        if (isSingle) setManualSku(null);
    };

    const handleCopySingleSku = () => {
        const val = String(effectiveSingleSku || '').trim();
        if (!val) return;
        const done = () => {
            setCopied(true);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
        };
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(val).then(done).catch(() => {});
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
        const isManualOverride = opMode !== 'clear' && Number(curSession.variationId || 0) > 0 && manualSku !== null;

        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.generate_sku_action,
                nonce: curSession.config.nonce,
                product_id: curSession.bridge?.getProductId?.() || 0,
                mode: opMode,
                prefix: prefix.trim(),
                prefix_explicit: '1',
                separator,
                suffix_mode: suffixMode,
                use_abbr: suffixMode === 'abbr' ? '1' : '',
                variation_id: Number(curSession.variationId || 0),
                ...(isManualOverride ? { custom_sku: manualSku.trim() } : {}),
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
                title: vid ? (opMode === 'clear' ? '删除完成' : '保存完成') : 'SKU 操作完成',
                message: res.resp.data?.message || '操作完成',
            });
        } else {
            setResultState({
                success: false,
                title: vid ? (opMode === 'clear' ? '删除失败' : '保存失败') : 'SKU 操作失败',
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
        } else if (mode === 'clear') {
            submitSkuOp('clear');
        } else if (isSingle) {
            if (!String(effectiveSingleSku || '').trim()) return;
            submitSkuOp('all');
        } else {
            if (computedBatchPlan.toUpdateCount === 0) return;
            submitSkuOp(overwriteExisting ? 'all' : 'missing');
        }
    };

    const handleInputKeyDown = event => {
        if (event.key === 'Enter' && !running) {
            event.preventDefault();
            handleConfirm();
        }
    };

    const displayTitle = resultState?.title || displaySession?.title || '确认操作';
    const displayMessage = progressMessage || (clearing ? (displaySession?.message || '') : '');
    const showDeleteBtn = !resultState && isSingle && Boolean(displaySession?.hasSku);
    const confirmDisabled = running
        || (isSingle && isGenerate && !String(effectiveSingleSku || '').trim())
        || (!isSingle && isGenerate && (previewLoading || (previewLoaded && computedBatchPlan.toUpdateCount === 0)));

    const confirmLabel = running
        ? '处理中…'
        : clearing
            ? '确认清除'
            : isSingle
                ? '保存 SKU'
                : (previewLoaded && computedBatchPlan.toUpdateCount > 0
                    ? `生成 SKU (${computedBatchPlan.toUpdateCount})`
                    : '生成 SKU');

    const skuStackHeightRef = useSmoothHeight(
        `${resultState ? 'r' : 'f'}|${previewLoading ? 1 : 0}|${previewLoaded ? 1 : 0}|${computedBatchPlan.toUpdateCount}|${computedBatchPlan.skippedCount}|${previewEmptyMessage}|${effectiveSingleSku}`,
        { resetKey: displaySession?.id || 0 }
    );

    const suffixOptions = isSingle ? SUFFIX_MODES_SINGLE : SUFFIX_MODES_BATCH;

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
                                disabled={confirmDisabled}
                                onClick={handleConfirm}
                            >
                                {running ? <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" /> : null}
                                {confirmLabel}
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
                                    <div className="oyiso-wc-sku-grid">
                                        <div className="oyiso-wc-field oyiso-wc-sku-prefix-field">
                                            <div className="oyiso-wc-field-label-row">
                                                <label className="oyiso-wc-field-label" htmlFor="oyiso-vi-sku-prefix">
                                                    前缀
                                                </label>
                                                {parentSku && prefix !== parentSku ? (
                                                    <button
                                                        type="button"
                                                        className="oyiso-wc-sku-link-btn"
                                                        disabled={running}
                                                        onClick={() => {
                                                            setPrefix(parentSku);
                                                            if (isSingle) setManualSku(null);
                                                        }}
                                                    >
                                                        恢复父 SKU
                                                    </button>
                                                ) : null}
                                            </div>
                                            <div className="oyiso-wc-sku-input-wrap">
                                                <input
                                                    id="oyiso-vi-sku-prefix"
                                                    type="text"
                                                    className="oyiso-wc-input oyiso-wc-sku-prefix-input"
                                                    placeholder="留空则无前缀"
                                                    value={prefix}
                                                    disabled={running}
                                                    onChange={handlePrefixChange}
                                                    onKeyDown={handleInputKeyDown}
                                                />
                                                {prefix ? (
                                                    <button
                                                        type="button"
                                                        className="oyiso-wc-sku-input-clear"
                                                        aria-label="清空前缀"
                                                        disabled={running}
                                                        onClick={() => {
                                                            setPrefix('');
                                                            if (isSingle) setManualSku(null);
                                                        }}
                                                    >
                                                        <X size={12.5} strokeWidth={2.2} aria-hidden="true" />
                                                    </button>
                                                ) : null}
                                            </div>
                                        </div>

                                        <div className="oyiso-wc-field oyiso-wc-sku-sep-field">
                                            <span className="oyiso-wc-field-label">分隔符</span>
                                            <div className="oyiso-wc-sku-seg" role="group" aria-label="SKU 分隔符">
                                                {SEPARATORS.map(item => (
                                                    <button
                                                        key={item.value || 'none'}
                                                        type="button"
                                                        className={joinClasses(
                                                            'oyiso-wc-sku-seg-btn',
                                                            separator === item.value && 'is-active'
                                                        )}
                                                        aria-pressed={separator === item.value}
                                                        disabled={running}
                                                        onClick={() => handleSeparatorChange(item.value)}
                                                    >
                                                        {item.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="oyiso-wc-sku-options-row">
                                        <div className="oyiso-wc-sku-seg" role="group" aria-label="后缀格式">
                                            {suffixOptions.map(item => (
                                                <button
                                                    key={item.value}
                                                    type="button"
                                                    data-sku-suffix={item.value}
                                                    className={joinClasses(
                                                        'oyiso-wc-sku-seg-btn',
                                                        suffixMode === item.value && 'is-active'
                                                    )}
                                                    aria-pressed={suffixMode === item.value}
                                                    disabled={running}
                                                    onClick={() => handleSuffixModeChange(item.value)}
                                                >
                                                    {item.label}
                                                </button>
                                            ))}
                                        </div>

                                        {!isSingle ? (
                                            <label className={joinClasses('oyiso-wc-checkbox-label oyiso-wc-sku-overwrite-toggle', running && 'is-disabled')}>
                                                <WcCheckbox
                                                    id="oyiso-vi-sku-overwrite"
                                                    checked={overwriteExisting}
                                                    disabled={running}
                                                    onCheckedChange={checked => setOverwriteExisting(Boolean(checked))}
                                                />
                                                <span>覆盖已有 SKU</span>
                                            </label>
                                        ) : null}
                                    </div>

                                    <div className="oyiso-wc-sku-preview">
                                        <div className="oyiso-wc-sku-preview-head">
                                            <span className="oyiso-wc-sku-preview-title">
                                                {isSingle ? 'SKU 预览' : '生成预览'}
                                                {isSingle && manualSku !== null ? (
                                                    <span className="oyiso-wc-sku-tag">手动</span>
                                                ) : null}
                                            </span>
                                            {isSingle ? (
                                                <span className="oyiso-wc-sku-preview-tools">
                                                    {currentSingleSku ? (
                                                        <span className="oyiso-wc-sku-current" title={currentSingleSku}>
                                                            当前 {currentSingleSku}
                                                        </span>
                                                    ) : null}
                                                    {manualSku !== null ? (
                                                        <button
                                                            type="button"
                                                            className="oyiso-wc-sku-tool-btn"
                                                            disabled={running}
                                                            onClick={() => setManualSku(null)}
                                                        >
                                                            <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                                                            恢复规则
                                                        </button>
                                                    ) : null}
                                                    {effectiveSingleSku ? (
                                                        <button
                                                            type="button"
                                                            className="oyiso-wc-sku-tool-btn"
                                                            disabled={running}
                                                            onClick={handleCopySingleSku}
                                                        >
                                                            {copied
                                                                ? <Check size={12} strokeWidth={2.2} aria-hidden="true" />
                                                                : <Copy size={12} strokeWidth={2} aria-hidden="true" />}
                                                            {copied ? '已复制' : '复制'}
                                                        </button>
                                                    ) : null}
                                                </span>
                                            ) : previewLoaded ? (
                                                <span className="oyiso-wc-sku-preview-stats">
                                                    将更新 {computedBatchPlan.toUpdateCount} 个
                                                    {computedBatchPlan.skippedCount > 0 ? ` · 跳过 ${computedBatchPlan.skippedCount} 个` : ''}
                                                </span>
                                            ) : null}
                                        </div>

                                        {hasLocalAttrs ? (
                                            <input
                                                id="oyiso-vi-sku-single-input"
                                                type="text"
                                                className="oyiso-wc-input oyiso-wc-sku-preview-single"
                                                value={effectiveSingleSku}
                                                placeholder="输入或由规则自动生成 SKU"
                                                disabled={running}
                                                onChange={e => setManualSku(e.target.value)}
                                                onKeyDown={handleInputKeyDown}
                                            />
                                        ) : previewLoading ? (
                                            <div className="oyiso-wc-sku-preview-empty" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                <LoaderCircle size={13.5} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                                <span>正在生成预览…</span>
                                            </div>
                                        ) : computedBatchPlan.rows.length > 0 ? (
                                            <OverlayScrollBox
                                                className="oyiso-wc-sku-preview-scroll"
                                                viewportClassName="oyiso-wc-sku-preview-viewport"
                                            >
                                                <div className="oyiso-wc-sku-preview-list">
                                                    {computedBatchPlan.rows.map(item => (
                                                        <div key={item.variation_id} className="oyiso-wc-sku-preview-row">
                                                            <span className="oyiso-wc-sku-preview-id">#{item.variation_id}</span>
                                                            <span className="oyiso-wc-sku-preview-val">{item.sku || '-'}</span>
                                                            {item.willOverwrite ? (
                                                                <span className="oyiso-wc-sku-overwrite-badge" title={`将覆盖原 SKU：${item.currentSku}`}>
                                                                    覆盖
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    ))}
                                                </div>
                                            </OverlayScrollBox>
                                        ) : (
                                            <span className="oyiso-wc-sku-preview-empty">
                                                {previewLoaded && computedBatchPlan.skippedCount > 0 && !overwriteExisting
                                                    ? '目标变体均已有 SKU，勾选「覆盖已有 SKU」可重新生成。'
                                                    : (previewEmptyMessage || '没有可处理的变体')}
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
                title={`删除变体 SKU (#${variationId})`}
                description="确认删除当前变体 SKU？此操作不可撤销。"
                cancelLabel="取消"
                confirmLabel="确认删除"
                danger
                onConfirm={() => submitSkuOp('clear')}
            />
        </>
    );
}
