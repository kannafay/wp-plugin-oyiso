import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Check, CircleAlert, CircleCheck, Copy, LoaderCircle, RotateCcw, Trash2, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsSegmentedControl } from '../../../admin/ui/segmented-tabs';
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
    { value: 'manual', label: '手动输入' },
];

const SUFFIX_MODES_SINGLE = [
    { value: 'full', label: '完整属性' },
    { value: 'abbr', label: '首字母' },
    { value: 'manual', label: '手动输入' },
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
    const [manualBatchSkus, setManualBatchSkus] = useState({});
    const [manualDraftSkus, setManualDraftSkus] = useState({});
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
    const singleInputRef = useRef(null);
    const batchRowInputRefs = useRef({});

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
                mode: curSession.mode === 'manual' ? 'manual' : (initOverwrite ? 'all' : 'missing'),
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
        const initialManualMode = session.mode === 'manual';

        setPrefix(initialParentSku);
        setSuffixMode(initialManualMode ? 'manual' : 'full');
        setSeparator('-');
        setOverwriteExisting(initialOverwrite);
        setManualSku(initialManualMode && Number(session.variationId || 0) > 0 ? String(session.currentSku || '').trim() : null);
        setManualBatchSkus({});
        setManualDraftSkus({});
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
    const isManualMode = isGenerate && suffixMode === 'manual';

    const singlePreviewSku = useMemo(() => {
        if (!hasLocalAttrs || isManualMode) return '';
        return buildSkuValue({
            base: prefix,
            attrs: displaySession?.attrValues || [],
            suffixMode: suffixMode === 'seq' ? 'full' : suffixMode,
            separator,
        });
    }, [hasLocalAttrs, isManualMode, displaySession?.attrValues, prefix, suffixMode, separator]);

    const effectiveSingleSku = isManualMode
        ? (manualSku !== null ? manualSku : currentSingleSku)
        : (manualSku !== null ? manualSku : singlePreviewSku);

    const computedBatchPlan = useMemo(() => {
        if (!isGenerate || hasLocalAttrs || !previewRows.length) {
            return { rows: [], toUpdateCount: 0, skippedCount: 0, overwriteCount: 0, manualCount: 0, duplicateCount: 0 };
        }

        if (isManualMode) {
            const draftRows = previewRows.map(item => {
                const vid = item.variation_id;
                const existing = String(item.current_sku || '').trim();
                const hasDraft = Object.prototype.hasOwnProperty.call(manualDraftSkus, vid);
                const inputValue = hasDraft ? manualDraftSkus[vid] : existing;
                const normalized = String(inputValue || '').trim();
                const changed = normalized !== existing;
                const attrText = Array.isArray(item.attrs) ? item.attrs.filter(Boolean).join(' / ') : '';
                return {
                    variation_id: vid,
                    sku: normalized,
                    inputValue,
                    currentSku: existing,
                    attrText,
                    willOverwrite: changed && existing !== '' && normalized !== '',
                    changed,
                    isManual: changed,
                    isDuplicate: false,
                };
            });

            const counts = new Map();
            draftRows.forEach(row => {
                if (!row.sku) return;
                const key = row.sku.toUpperCase();
                counts.set(key, (counts.get(key) || 0) + 1);
            });
            let duplicateCount = 0;
            let changedCount = 0;
            draftRows.forEach(row => {
                if (row.sku && (counts.get(row.sku.toUpperCase()) || 0) > 1) {
                    row.isDuplicate = true;
                    duplicateCount += 1;
                }
                if (row.changed) changedCount += 1;
            });

            return {
                rows: draftRows,
                toUpdateCount: changedCount,
                skippedCount: 0,
                overwriteCount: draftRows.filter(r => r.willOverwrite).length,
                manualCount: changedCount,
                duplicateCount,
            };
        }

        const seqPad = Math.max(2, String(previewRows.length).length);
        const collisionSep = separator || '-';
        const reservedSkus = new Set();

        // Reserve SKUs of variations that will be skipped (not overwritten)
        previewRows.forEach(item => {
            const existing = String(item.current_sku || '').trim();
            if (!overwriteExisting && existing) {
                reservedSkus.add(existing.toUpperCase());
            }
        });

        const usedSkus = new Set(reservedSkus);
        const activeRows = [];
        let skippedCount = 0;

        previewRows.forEach((item, index) => {
            const vid = item.variation_id;
            const existing = String(item.current_sku || '').trim();
            const isSkipped = (!overwriteExisting && existing !== '');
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

            let resolved = pending;
            if (resolved) {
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
            }

            const hasManual = Object.prototype.hasOwnProperty.call(manualBatchSkus, vid);
            const inputValue = hasManual ? manualBatchSkus[vid] : resolved;
            const effectiveSku = String(inputValue || '').trim();

            if (!resolved && !hasManual) {
                skippedCount += 1;
                return;
            }

            const willOverwrite = effectiveSku !== '' && existing !== '' && existing.toUpperCase() !== effectiveSku.toUpperCase();
            const attrText = Array.isArray(item.attrs) ? item.attrs.filter(Boolean).join(' / ') : '';

            activeRows.push({
                variation_id: vid,
                sku: effectiveSku,
                inputValue,
                ruleSku: resolved,
                currentSku: existing,
                attrText,
                willOverwrite,
                changed: effectiveSku !== '',
                isManual: hasManual,
                isDuplicate: false,
            });
        });

        const counts = new Map();
        activeRows.forEach(row => {
            if (!row.sku) return;
            const key = row.sku.toUpperCase();
            counts.set(key, (counts.get(key) || 0) + 1);
        });

        let duplicateCount = 0;
        let toUpdateCount = 0;
        let overwriteCount = 0;
        let manualCount = 0;
        activeRows.forEach(row => {
            if (row.isManual) manualCount += 1;
            if (!row.sku) return;
            toUpdateCount += 1;
            if (row.willOverwrite) overwriteCount += 1;
            const upper = row.sku.toUpperCase();
            if ((counts.get(upper) || 0) > 1 || reservedSkus.has(upper)) {
                row.isDuplicate = true;
                duplicateCount += 1;
            }
        });

        return {
            rows: activeRows,
            toUpdateCount,
            skippedCount,
            overwriteCount,
            manualCount,
            duplicateCount,
        };
    }, [isGenerate, hasLocalAttrs, isManualMode, previewRows, prefix, suffixMode, separator, overwriteExisting, manualBatchSkus, manualDraftSkus]);

    const handlePrefixChange = event => {
        setPrefix(event.target.value);
        if (isSingle) setManualSku(null);
        else setManualBatchSkus({});
    };

    const handleSuffixModeChange = nextMode => {
        setSuffixMode(nextMode);
        if (nextMode === 'manual') {
            if (isSingle) {
                setManualSku(prev => (prev !== null ? prev : currentSingleSku));
                window.setTimeout(() => singleInputRef.current?.focus(), 0);
            }
            return;
        }
        if (isSingle) setManualSku(null);
        else setManualBatchSkus({});
    };

    const handleSeparatorChange = nextSep => {
        setSeparator(nextSep);
        if (isSingle) setManualSku(null);
        else setManualBatchSkus({});
    };

    const handleBatchRowChange = (vid, nextVal) => {
        if (isManualMode) {
            setManualDraftSkus(prev => ({ ...prev, [vid]: nextVal }));
        } else {
            setManualBatchSkus(prev => ({ ...prev, [vid]: nextVal }));
        }
    };

    const handleBatchRowReset = vid => {
        if (isManualMode) {
            setManualDraftSkus(prev => {
                if (!Object.prototype.hasOwnProperty.call(prev, vid)) return prev;
                const next = { ...prev };
                delete next[vid];
                return next;
            });
        } else {
            setManualBatchSkus(prev => {
                if (!Object.prototype.hasOwnProperty.call(prev, vid)) return prev;
                const next = { ...prev };
                delete next[vid];
                return next;
            });
        }
    };

    const handleBatchRowPaste = (event, rowIndex) => {
        const text = event.clipboardData?.getData('text/plain') || '';
        if (!text.includes('\n')) return;
        const lines = text.replace(/\r\n?/g, '\n').split('\n');
        while (lines.length > 1 && lines[lines.length - 1] === '') {
            lines.pop();
        }
        if (lines.length <= 1) return;
        event.preventDefault();

        const targetRows = computedBatchPlan.rows.slice(rowIndex, rowIndex + lines.length);
        if (!targetRows.length) return;
        const updater = prev => {
            const next = { ...prev };
            targetRows.forEach((row, offset) => {
                next[row.variation_id] = String(lines[offset] ?? '').trim();
            });
            return next;
        };
        if (isManualMode) {
            setManualDraftSkus(updater);
        } else {
            setManualBatchSkus(updater);
        }
    };

    const handleBatchRowKeyDown = (event, rowIndex) => {
        if (event.key !== 'Enter' || running) return;
        event.preventDefault();
        const nextRow = computedBatchPlan.rows[rowIndex + 1];
        if (nextRow) {
            const nextInput = batchRowInputRefs.current[nextRow.variation_id];
            if (nextInput) {
                nextInput.focus();
                nextInput.select?.();
                return;
            }
        }
        handleConfirm();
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
        const vid = Number(curSession.variationId || 0);
        const singleSkuText = opMode !== 'clear' && vid > 0 ? String(effectiveSingleSku || '').trim() : '';

        let batchCustomSkus = null;
        if (opMode !== 'clear' && !vid) {
            if (isManualMode) {
                const map = {};
                computedBatchPlan.rows.forEach(row => {
                    if (row.changed) {
                        map[row.variation_id] = row.sku;
                    }
                });
                batchCustomSkus = map;
            } else if (computedBatchPlan.rows.length > 0) {
                const map = {};
                computedBatchPlan.rows.forEach(row => {
                    if (row.sku) {
                        map[row.variation_id] = row.sku;
                    }
                });
                if (Object.keys(map).length > 0) {
                    batchCustomSkus = map;
                }
            }
        }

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
                suffix_mode: suffixMode === 'manual' ? 'full' : suffixMode,
                use_abbr: suffixMode === 'abbr' ? '1' : '',
                variation_id: vid,
                ...(singleSkuText !== '' ? { custom_sku: singleSkuText } : {}),
                ...(batchCustomSkus ? { custom_skus: JSON.stringify(batchCustomSkus) } : {}),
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
            if (computedBatchPlan.duplicateCount > 0 || computedBatchPlan.toUpdateCount === 0) return;
            submitSkuOp(isManualMode ? 'manual' : (overwriteExisting ? 'all' : 'missing'));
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
        || (!isSingle && isGenerate && (
            previewLoading
            || computedBatchPlan.duplicateCount > 0
            || (previewLoaded && computedBatchPlan.toUpdateCount === 0)
        ));

    const confirmLabel = running
        ? '处理中…'
        : clearing
            ? '确认清除'
            : isSingle
                ? '保存 SKU'
                : isManualMode
                    ? (previewLoaded && computedBatchPlan.toUpdateCount > 0
                        ? `保存 SKU (${computedBatchPlan.toUpdateCount})`
                        : '保存 SKU')
                    : (previewLoaded && computedBatchPlan.toUpdateCount > 0
                        ? `生成 SKU (${computedBatchPlan.toUpdateCount})`
                        : '生成 SKU');

    const skuStackHeightRef = useSmoothHeight(
        `${resultState ? 'r' : 'f'}|${suffixMode}|${previewLoading ? 1 : 0}|${previewLoaded ? 1 : 0}|${computedBatchPlan.toUpdateCount}|${computedBatchPlan.skippedCount}|${computedBatchPlan.duplicateCount}|${previewEmptyMessage}|${effectiveSingleSku}`,
        { resetKey: displaySession?.id || 0 }
    );

    const separatorItems = useMemo(() => SEPARATORS.map(item => ({
        value: item.value || 'none',
        label: item.label,
        disabled: running,
        itemProps: { 'data-sku-separator': item.value || 'none' },
    })), [running]);

    const suffixItems = useMemo(() => (isSingle ? SUFFIX_MODES_SINGLE : SUFFIX_MODES_BATCH).map(item => ({
        value: item.value,
        label: item.label,
        disabled: running,
        itemProps: { 'data-sku-suffix': item.value },
    })), [isSingle, running]);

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
                                    {!isManualMode ? (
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
                                                                else setManualBatchSkus({});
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
                                                                else setManualBatchSkus({});
                                                            }}
                                                        >
                                                            <X size={12.5} strokeWidth={2.2} aria-hidden="true" />
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>

                                            <div className="oyiso-wc-field oyiso-wc-sku-sep-field">
                                                <span className="oyiso-wc-field-label">分隔符</span>
                                                <SettingsSegmentedControl
                                                    className="oyiso-wc-sku-sep-seg"
                                                    ariaLabel="SKU 分隔符"
                                                    value={separator || 'none'}
                                                    onValueChange={next => handleSeparatorChange(next === 'none' ? '' : next)}
                                                    items={separatorItems}
                                                />
                                            </div>
                                        </div>
                                    ) : null}

                                    <div className="oyiso-wc-sku-options-row">
                                        <SettingsSegmentedControl
                                            className="oyiso-wc-sku-suffix-seg"
                                            ariaLabel="SKU 生成方式"
                                            value={suffixMode}
                                            onValueChange={handleSuffixModeChange}
                                            items={suffixItems}
                                        />

                                        {!isSingle && !isManualMode ? (
                                            <label className={joinClasses('oyiso-wc-checkbox-label oyiso-wc-sku-overwrite-toggle', running && 'is-disabled')}>
                                                <WcCheckbox
                                                    id="oyiso-vi-sku-overwrite"
                                                    checked={overwriteExisting}
                                                    disabled={running}
                                                    onCheckedChange={checked => {
                                                        setOverwriteExisting(Boolean(checked));
                                                        setManualBatchSkus({});
                                                    }}
                                                />
                                                <span>覆盖已有 SKU</span>
                                            </label>
                                        ) : null}
                                    </div>

                                    <div className="oyiso-wc-sku-preview">
                                        <div className="oyiso-wc-sku-preview-head">
                                            <span className="oyiso-wc-sku-preview-title">
                                                {isSingle
                                                    ? (isManualMode ? '手动 SKU' : 'SKU 预览')
                                                    : (isManualMode ? '批量编辑 SKU' : '生成预览')}
                                                {isSingle && !isManualMode && manualSku !== null ? (
                                                    <span className="oyiso-wc-sku-tag">手动</span>
                                                ) : null}
                                                {!isSingle && !isManualMode && computedBatchPlan.manualCount > 0 ? (
                                                    <span className="oyiso-wc-sku-tag">已改 {computedBatchPlan.manualCount}</span>
                                                ) : null}
                                                {!isSingle && computedBatchPlan.duplicateCount > 0 ? (
                                                    <span className="oyiso-wc-sku-dup-badge">重复 {computedBatchPlan.duplicateCount}</span>
                                                ) : null}
                                            </span>
                                            {isSingle ? (
                                                <span className="oyiso-wc-sku-preview-tools">
                                                    {currentSingleSku ? (
                                                        <button
                                                            type="button"
                                                            className="oyiso-wc-sku-tool-btn oyiso-wc-sku-current-btn"
                                                            disabled={running}
                                                            title={`点击填入当前 SKU：${currentSingleSku}`}
                                                            onClick={() => setManualSku(currentSingleSku)}
                                                        >
                                                            当前 {currentSingleSku}
                                                        </button>
                                                    ) : null}
                                                    {!isManualMode && manualSku !== null ? (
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
                                                <span className="oyiso-wc-sku-preview-tools">
                                                    {computedBatchPlan.manualCount > 0 ? (
                                                        <button
                                                            type="button"
                                                            className="oyiso-wc-sku-tool-btn"
                                                            disabled={running}
                                                            onClick={() => (isManualMode ? setManualDraftSkus({}) : setManualBatchSkus({}))}
                                                        >
                                                            <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                                                            {isManualMode ? '重置修改' : '恢复规则'}
                                                        </button>
                                                    ) : null}
                                                    <span className="oyiso-wc-sku-preview-stats">
                                                        {isManualMode
                                                            ? `已修改 ${computedBatchPlan.toUpdateCount} / ${computedBatchPlan.rows.length} 个`
                                                            : (
                                                                <>
                                                                    将更新 {computedBatchPlan.toUpdateCount} 个
                                                                    {computedBatchPlan.skippedCount > 0 ? ` · 跳过 ${computedBatchPlan.skippedCount} 个` : ''}
                                                                </>
                                                            )}
                                                    </span>
                                                </span>
                                            ) : null}
                                        </div>

                                        {hasLocalAttrs ? (
                                            <div className="oyiso-wc-sku-preview-body">
                                                <div className="oyiso-wc-sku-input-wrap">
                                                    <input
                                                        ref={singleInputRef}
                                                        id="oyiso-vi-sku-single-input"
                                                        type="text"
                                                        className="oyiso-wc-input oyiso-wc-sku-preview-single"
                                                        value={effectiveSingleSku}
                                                        placeholder={isManualMode ? '手动输入变体 SKU' : '输入或由规则自动生成 SKU'}
                                                        disabled={running}
                                                        onChange={e => setManualSku(e.target.value)}
                                                        onKeyDown={handleInputKeyDown}
                                                    />
                                                    {effectiveSingleSku ? (
                                                        <button
                                                            type="button"
                                                            className="oyiso-wc-sku-input-clear"
                                                            aria-label="清空 SKU"
                                                            disabled={running}
                                                            onClick={() => {
                                                                setManualSku('');
                                                                singleInputRef.current?.focus();
                                                            }}
                                                        >
                                                            <X size={12.5} strokeWidth={2.2} aria-hidden="true" />
                                                        </button>
                                                    ) : null}
                                                </div>
                                            </div>
                                        ) : previewLoading ? (
                                            <div className="oyiso-wc-sku-preview-body">
                                                <div className="oyiso-wc-sku-preview-empty" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                    <LoaderCircle size={13.5} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                                    <span>正在加载变体列表…</span>
                                                </div>
                                            </div>
                                        ) : computedBatchPlan.rows.length > 0 ? (
                                            <OverlayScrollBox
                                                className="oyiso-wc-sku-preview-scroll"
                                                viewportClassName="oyiso-wc-sku-preview-viewport"
                                                contentClassName="oyiso-wc-sku-preview-list"
                                            >
                                                {computedBatchPlan.rows.map((item, rowIndex) => (
                                                    <div
                                                        key={item.variation_id}
                                                        className={joinClasses(
                                                            'oyiso-wc-sku-preview-row',
                                                            item.isDuplicate && 'is-duplicate',
                                                            item.isManual && 'is-manual'
                                                        )}
                                                    >
                                                        <div className="oyiso-wc-sku-preview-meta">
                                                            <span className="oyiso-wc-sku-preview-id">#{item.variation_id}</span>
                                                            {item.attrText ? (
                                                                <span className="oyiso-wc-sku-preview-attr" title={item.attrText}>
                                                                    {item.attrText}
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                        <input
                                                            ref={el => {
                                                                if (el) batchRowInputRefs.current[item.variation_id] = el;
                                                                else delete batchRowInputRefs.current[item.variation_id];
                                                            }}
                                                            type="text"
                                                            className="oyiso-wc-sku-preview-val"
                                                            data-sku-row-input={item.variation_id}
                                                            aria-label={`变体 #${item.variation_id} SKU`}
                                                            value={item.inputValue}
                                                            placeholder={isManualMode ? '输入 SKU（留空清空）' : '留空跳过'}
                                                            disabled={running}
                                                            onChange={e => handleBatchRowChange(item.variation_id, e.target.value)}
                                                            onPaste={e => handleBatchRowPaste(e, rowIndex)}
                                                            onKeyDown={e => handleBatchRowKeyDown(e, rowIndex)}
                                                        />
                                                        <div className="oyiso-wc-sku-preview-row-end">
                                                            {item.isDuplicate ? (
                                                                <span className="oyiso-wc-sku-dup-badge">重复</span>
                                                            ) : item.isManual ? (
                                                                <>
                                                                    <span className="oyiso-wc-sku-tag">
                                                                        {isManualMode ? (item.sku ? '已改' : '清空') : '手动'}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        className="oyiso-wc-sku-row-reset"
                                                                        aria-label={isManualMode ? '恢复原 SKU' : '恢复规则'}
                                                                        title={isManualMode ? '恢复原 SKU' : '恢复规则'}
                                                                        disabled={running}
                                                                        onClick={() => handleBatchRowReset(item.variation_id)}
                                                                    >
                                                                        <RotateCcw size={11.5} strokeWidth={2} aria-hidden="true" />
                                                                    </button>
                                                                </>
                                                            ) : item.willOverwrite ? (
                                                                <span className="oyiso-wc-sku-overwrite-badge" title={`将覆盖原 SKU：${item.currentSku}`}>
                                                                    覆盖
                                                                </span>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                ))}
                                            </OverlayScrollBox>
                                        ) : (
                                            <div className="oyiso-wc-sku-preview-body">
                                                <span className="oyiso-wc-sku-preview-empty">
                                                    {previewLoaded && computedBatchPlan.skippedCount > 0 && !overwriteExisting
                                                        ? '目标变体均已有 SKU，勾选「覆盖已有 SKU」或切换到「手动输入」可直接编辑。'
                                                        : (previewEmptyMessage || '没有可处理的变体')}
                                                </span>
                                            </div>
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
