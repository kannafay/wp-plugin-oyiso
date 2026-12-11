import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { FolderOpen, Image as ImageIcon, Images, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsSegmentedControl, useAnimatedTabPanels } from '../../../admin/ui/segmented-tabs';
import { WcCheckbox, WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

function ImageThumb({ url, alt, placeholderLabel }) {
    if (url) {
        return <img className="oyiso-wc-vim-thumb" loading="lazy" src={url} alt={alt || ''} />;
    }
    return (
        <span className="oyiso-wc-vim-thumb-placeholder" role="img" aria-label={placeholderLabel} title={placeholderLabel}>
            <ImageIcon size={16} strokeWidth={1.7} aria-hidden="true" />
        </span>
    );
}

function evaluateRow(row, targetId, gallery, overwrite, bridge) {
    const target = gallery.find(item => item.id === targetId) || null;
    const candidate = row.candidates.find(item => item.id === targetId) || null;
    let blockReason = '';
    if (bridge?.isNativeCoverChanged?.(row)) {
        blockReason = '封面有未保存的更改';
    } else if (!target) {
        blockReason = row.separator_invalid
            ? '分隔符不适用，待选图'
            : row.candidates.length
                ? '待确认图片'
                : row.value
                    ? '未匹配'
                    : '任意属性，待选图';
    } else if (row.current_image_id === targetId) {
        blockReason = '封面已是该图片';
    } else if (row.current_image_id && !overwrite) {
        blockReason = '已有封面，跳过';
    }

    const eligible = blockReason === '';
    const choiceStatus = candidate
        ? (candidate.ambiguous ? '手动选择（可能匹配）' : '已匹配')
        : '手动选择';

    return {
        target,
        eligible,
        status: blockReason || choiceStatus,
    };
}

export function ImageMatchModal({ session, onClose }) {
    const open = Boolean(session);
    const [source, setSource] = useState('gallery');
    const [mediaImages, setMediaImages] = useState([]);
    const [pickingMedia, setPickingMedia] = useState(false);
    const [attributes, setAttributes] = useState([]);
    const [attribute, setAttribute] = useState('');
    const [attributeStatus, setAttributeStatus] = useState('');
    const [overwrite, setOverwrite] = useState(false);
    const [multiFlavor, setMultiFlavor] = useState(false);
    const [separator, setSeparator] = useState('');
    const [separatorInvalidAll, setSeparatorInvalidAll] = useState(false);
    const [rows, setRows] = useState([]);
    const [gallery, setGallery] = useState([]);
    const [picks, setPicks] = useState({});
    const [checkedIds, setCheckedIds] = useState(() => new Set());
    const [rowResults, setRowResults] = useState({});
    const [savedCovers, setSavedCovers] = useState({});
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [finished, setFinished] = useState(false);
    const [banner, setBanner] = useState({ text: '', error: false });
    const [emptyState, setEmptyState] = useState({ title: '', description: '', pending: false });

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const sourceRef = useRef(source);
    sourceRef.current = source;
    const mediaImagesRef = useRef(mediaImages);
    mediaImagesRef.current = mediaImages;
    const attributeRef = useRef(attribute);
    attributeRef.current = attribute;
    const overwriteRef = useRef(overwrite);
    overwriteRef.current = overwrite;
    const multiFlavorRef = useRef(multiFlavor);
    multiFlavorRef.current = multiFlavor;
    const separatorRef = useRef(separator);
    separatorRef.current = separator;

    const previewMetaRef = useRef({ ids: [], options: { multi_flavor: '0', separator: '' } });
    const sequenceRef = useRef(0);
    const scanRequestRef = useRef(null);
    const mediaFrameRef = useRef(null);
    const selectMediaBtnRef = useRef(null);
    const sourcePanelsRef = useRef(null);

    const lastSessionIdRef = useRef(0);
    if (session?.id) lastSessionIdRef.current = session.id;

    const mediaStackHeightRef = useSmoothHeight(
        `${mediaImages.length}|${mediaImages.map(item => item.id).join(',')}`,
        { resetKey: lastSessionIdRef.current, enabled: source === 'media' }
    );
    const bannerHeightRef = useSmoothHeight(
        `${banner.text}|${banner.error ? 1 : 0}`,
        { resetKey: lastSessionIdRef.current }
    );
    const sourceIndex = source === 'media' ? 1 : 0;
    const attachSourcePanels = useAnimatedTabPanels({
        keyId: 'oyiso-wc-vim-source',
        active: sourceIndex,
        panelsWrapRef: sourcePanelsRef,
        panelCount: 2,
        resetKey: lastSessionIdRef.current,
    });

    const getMatchingIds = useCallback((nextSource = sourceRef.current, nextMedia = mediaImagesRef.current) => {
        if (nextSource === 'media') {
            return nextMedia.map(item => item.id);
        }
        return sessionRef.current?.bridge?.getGalleryIds?.() || [];
    }, []);

    const getMatchOptions = useCallback((nextMulti = multiFlavorRef.current, nextSep = separatorRef.current) => ({
        multi_flavor: nextMulti ? '1' : '0',
        separator: nextMulti ? String(nextSep || '').trim() : '',
    }), []);

    const cancelScan = useCallback(() => {
        sequenceRef.current += 1;
        if (scanRequestRef.current) {
            scanRequestRef.current.abort();
            scanRequestRef.current = null;
        }
    }, []);

    const runScan = useCallback(async (overrides = {}) => {
        const curSession = sessionRef.current;
        if (!curSession || busy) return;

        const nextSource = overrides.source ?? sourceRef.current;
        const nextMedia = overrides.mediaImages ?? mediaImagesRef.current;
        const nextAttr = overrides.attribute !== undefined ? overrides.attribute : attributeRef.current;
        const nextMulti = overrides.multiFlavor !== undefined ? overrides.multiFlavor : multiFlavorRef.current;
        const nextSep = overrides.separator !== undefined ? overrides.separator : separatorRef.current;
        const nextOverwrite = overrides.overwrite !== undefined ? overrides.overwrite : overwriteRef.current;

        const currentSeq = ++sequenceRef.current;
        if (scanRequestRef.current) {
            scanRequestRef.current.abort();
            scanRequestRef.current = null;
        }

        const previewIds = getMatchingIds(nextSource, nextMedia);
        const previewOptions = getMatchOptions(nextMulti, nextSep);
        previewMetaRef.current = { ids: previewIds, options: previewOptions };

        setFinished(false);
        setRows([]);
        setGallery([]);
        setPicks({});
        setCheckedIds(new Set());
        setRowResults({});
        setSavedCovers({});
        setSeparatorInvalidAll(false);

        if (nextSource === 'media' && !previewIds.length) {
            setLoading(false);
            setBanner({ text: '', error: false });
            setEmptyState({
                title: '请先选择图片',
                description: '点击上方「选择图片」，从媒体库多选用于匹配的图片。',
                pending: false,
            });
            return;
        }

        setLoading(true);
        setBanner({ text: '', error: false });
        if (!nextAttr) {
            setAttributeStatus('loading');
        }
        setEmptyState({
            title: '正在加载匹配结果…',
            description: nextSource === 'media'
                ? '正在使用所选图片匹配全部变体，请稍候。'
                : '正在读取产品图库与全部变体，请稍候。',
            pending: true,
        });

        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.preview_action,
                nonce: curSession.config.nonce,
                product_id: curSession.bridge?.getProductId?.() || 0,
                attribute: nextAttr || '',
                gallery_ids: previewIds,
                ...previewOptions,
            },
        });
        scanRequestRef.current = req;

        const result = await req.promise;
        if (currentSeq !== sequenceRef.current || sessionRef.current?.id !== curSession.id) {
            return;
        }
        scanRequestRef.current = null;
        setLoading(false);

        if (result.aborted) return;

        const resp = result.resp;
        let attributesLoaded = false;
        if (resp && resp.data && Array.isArray(resp.data.attributes)) {
            setAttributes(resp.data.attributes);
            const resolvedAttr = resp.data.attribute || resp.data.attributes[0]?.id || '';
            setAttribute(resolvedAttr);
            attributeRef.current = resolvedAttr;
            setAttributeStatus('');
            attributesLoaded = true;
        }

        if (!result.ok || !resp || !resp.success) {
            const detail = result.ok
                ? responseMessage(resp, '识别失败，请重试。')
                : requestErrorMessage(result.xhr, result.status, '识别失败，请检查网络后点击「重新识别」重试。');
            if (!attributesLoaded && !nextAttr) {
                setAttributeStatus('error');
            }
            setEmptyState({ title: '暂无匹配数据', description: detail, pending: false });
            setBanner({ text: '', error: false });
            return;
        }

        const nextRows = Array.isArray(resp.data.rows) ? resp.data.rows : [];
        const nextGallery = Array.isArray(resp.data.gallery) ? resp.data.gallery : [];
        const nextPicks = {};
        const nextChecked = new Set();

        nextRows.forEach(row => {
            const suggested = Number(row.suggested_image_id || 0);
            nextPicks[row.id] = suggested;
            const evalResult = evaluateRow(row, suggested, nextGallery, nextOverwrite, curSession.bridge);
            if (evalResult.eligible) {
                nextChecked.add(row.id);
            }
        });

        setRows(nextRows);
        setGallery(nextGallery);
        setPicks(nextPicks);
        setCheckedIds(nextChecked);

        if (!nextRows.length) {
            setEmptyState({ title: '暂无变体', description: '请先生成或添加变体，再进行匹配。', pending: false });
            setBanner({ text: '', error: false });
            return;
        }

        const withValueCount = nextRows.filter(row => row.value).length;
        const invalidCount = nextRows.filter(row => row.separator_invalid).length;
        setSeparatorInvalidAll(invalidCount > 0 && invalidCount === withValueCount);

        const detail = invalidCount
            ? `${invalidCount} 个变体无法按分隔符「${previewOptions.separator}」拆分，未自动匹配。请修改分隔符、留空使用预设或手动选图。`
            : previewOptions.separator
                ? `使用分隔符「${previewOptions.separator}」拆分口味，组合顺序不限。未匹配的可手动选图。`
                : '未匹配的可手动选图。';
        const sourceUnit = nextSource === 'media' ? ' 张所选图片。' : ' 张图库图片。';
        setBanner({
            text: `共 ${nextRows.length} 个变体、${nextGallery.length}${sourceUnit}${detail}`,
            error: invalidCount > 0,
        });
    }, [busy, getMatchingIds, getMatchOptions]);

    // Trigger initial scan on each new modal open
    useEffect(() => {
        if (!session) {
            cancelScan();
            return undefined;
        }
        setOverwrite(false);
        overwriteRef.current = false;
        setPickingMedia(false);
        runScan({ overwrite: false });
        return undefined;
    }, [session?.id]);

    useEffect(() => cancelScan, [cancelScan]);

    const handleClose = useCallback(() => {
        if (busy || pickingMedia) return;
        cancelScan();
        onClose?.();
    }, [busy, pickingMedia, cancelScan, onClose]);

    const handleSourceChange = useCallback(nextSource => {
        if (busy || pickingMedia || sourceRef.current === nextSource) return;
        setSource(nextSource);
        sourceRef.current = nextSource;
        runScan({ source: nextSource });
    }, [busy, pickingMedia, runScan]);

    const handleSelectMedia = useCallback(() => {
        if (busy || loading || pickingMedia || sourceRef.current !== 'media') return;
        if (!window.wp || !window.wp.media) {
            setBanner({ text: '媒体库暂不可用，请刷新页面后重试。', error: true });
            return;
        }

        if (!mediaFrameRef.current) {
            const frame = window.wp.media({
                title: '选择用于匹配的图片',
                library: { type: 'image' },
                button: { text: '使用所选图片匹配' },
                multiple: 'add',
            });
            frame.on('open', () => {
                setPickingMedia(true);
                const selection = frame.state().get('selection');
                selection.reset();
                mediaImagesRef.current.forEach(item => {
                    const attachment = window.wp.media.attachment(item.id);
                    attachment.fetch();
                    selection.add(attachment);
                });
            });
            frame.on('close', () => {
                setPickingMedia(false);
                window.setTimeout(() => {
                    selectMediaBtnRef.current?.focus({ preventScroll: true });
                }, 40);
            });
            frame.on('select', () => {
                const picked = new Map();
                frame.state().get('selection').each(attachment => {
                    const item = attachment.toJSON();
                    const id = Number(item.id);
                    if (!Number.isInteger(id) || id <= 0) return;
                    picked.set(id, {
                        id,
                        filename: item.filename || item.title || `图片 #${id}`,
                        url: item.sizes?.thumbnail?.url || item.url || '',
                    });
                });
                const nextMedia = [...picked.values()];
                setMediaImages(nextMedia);
                mediaImagesRef.current = nextMedia;
                runScan({ source: 'media', mediaImages: nextMedia });
            });
            mediaFrameRef.current = frame;
        }

        mediaFrameRef.current.open();
    }, [busy, loading, pickingMedia, runScan]);

    const handleClearMedia = () => {
        if (busy || loading) return;
        setMediaImages([]);
        mediaImagesRef.current = [];
        runScan({ source: 'media', mediaImages: [] });
    };

    const handleAttributeChange = event => {
        const nextAttr = event.target.value;
        setAttribute(nextAttr);
        attributeRef.current = nextAttr;
        runScan({ attribute: nextAttr });
    };

    const handleOverwriteChange = nextChecked => {
        const checked = Boolean(nextChecked);
        setOverwrite(checked);
        overwriteRef.current = checked;
        const bridge = sessionRef.current?.bridge;
        const nextCheckedSet = new Set();
        rows.forEach(row => {
            const targetId = Number(picks[row.id] || 0);
            const ev = evaluateRow(row, targetId, gallery, checked, bridge);
            if (ev.eligible) {
                nextCheckedSet.add(row.id);
            }
        });
        setCheckedIds(nextCheckedSet);
    };

    const handleMultiFlavorChange = nextChecked => {
        const checked = Boolean(nextChecked);
        setMultiFlavor(checked);
        multiFlavorRef.current = checked;
        runScan({ multiFlavor: checked });
    };

    const handlePickChange = (row, nextImageId) => {
        const id = Number(nextImageId || 0);
        setPicks(prev => ({ ...prev, [row.id]: id }));
        const ev = evaluateRow(row, id, gallery, overwriteRef.current, sessionRef.current?.bridge);
        setCheckedIds(prev => {
            const next = new Set(prev);
            if (ev.eligible) next.add(row.id);
            else next.delete(row.id);
            return next;
        });
    };

    const evaluatedRows = useMemo(() => {
        const bridge = session?.bridge;
        return rows.map(row => {
            const targetId = Number(picks[row.id] || 0);
            const evalInfo = evaluateRow(row, targetId, gallery, overwrite, bridge);
            return {
                row,
                targetId,
                ...evalInfo,
            };
        });
    }, [rows, picks, gallery, overwrite, session]);

    const eligibleIds = useMemo(
        () => evaluatedRows.filter(item => item.eligible).map(item => item.row.id),
        [evaluatedRows]
    );

    const selectedEligibleIds = useMemo(
        () => eligibleIds.filter(id => checkedIds.has(id)),
        [eligibleIds, checkedIds]
    );

    const allEligibleSelected = eligibleIds.length > 0 && selectedEligibleIds.length === eligibleIds.length;
    const someEligibleSelected = selectedEligibleIds.length > 0 && !allEligibleSelected;

    const handleToggleAll = nextChecked => {
        if (nextChecked) {
            setCheckedIds(new Set(eligibleIds));
        } else {
            setCheckedIds(new Set());
        }
    };

    const handleToggleRow = (rowId, nextChecked) => {
        setCheckedIds(prev => {
            const next = new Set(prev);
            if (nextChecked) next.add(rowId);
            else next.delete(rowId);
            return next;
        });
    };

    const handleApply = async () => {
        const curSession = sessionRef.current;
        if (!curSession || busy || loading || finished) return;

        const currentIds = getMatchingIds();
        const currentOpts = getMatchOptions();
        const optionsChanged = JSON.stringify(currentOpts) !== JSON.stringify(previewMetaRef.current.options);
        if (currentIds.join(',') !== previewMetaRef.current.ids.join(',') || optionsChanged) {
            await runScan();
            if (sessionRef.current?.id === curSession.id) {
                setBanner(prev => prev.text ? {
                    text: optionsChanged
                        ? '匹配设置已更新，请确认新的匹配结果后再应用。'
                        : sourceRef.current === 'media'
                            ? '所选图片已更新，请确认新的匹配结果后再应用。'
                            : '产品图库已更新，请确认新的匹配结果后再应用。',
                    error: false,
                } : prev);
            }
            return;
        }

        if (curSession.bridge?.hasActiveInlineEdit?.()) {
            setBanner({ text: '请先完成当前的快速编辑，再批量应用封面。', error: true });
            return;
        }

        const selections = evaluatedRows
            .filter(item => item.eligible && checkedIds.has(item.row.id))
            .map(item => ({
                variation_id: item.row.id,
                image_id: item.targetId,
                expected_image_id: item.row.current_image_id,
            }));

        if (!selections.length) return;

        setBusy(true);
        curSession.bridge?.lockEditor?.(true);

        let saved = 0;
        let failed = 0;
        let processed = 0;
        let requestError = '';
        const nextResults = {};
        const nextSavedCovers = {};

        try {
            for (let start = 0; start < selections.length; start += 20) {
                setBanner({ text: `正在保存封面：${processed} / ${selections.length}`, error: false });
                const req = sendAjax({
                    url: curSession.config.ajaxurl,
                    timeout: 30000,
                    data: {
                        action: curSession.config.apply_action,
                        nonce: curSession.config.nonce,
                        product_id: curSession.bridge?.getProductId?.() || 0,
                        attribute: attributeRef.current,
                        gallery_ids: previewMetaRef.current.ids,
                        overwrite: overwriteRef.current ? '1' : '0',
                        ...previewMetaRef.current.options,
                        selections: JSON.stringify(selections.slice(start, start + 20)),
                    },
                });
                const res = await req.promise;
                if (!res.ok || !res.resp || !res.resp.success) {
                    throw new Error(
                        res.ok
                            ? responseMessage(res.resp, '保存失败，请重试。')
                            : requestErrorMessage(res.xhr, res.status, '请求失败，请重新识别后重试。')
                    );
                }

                const batchResults = Array.isArray(res.resp.data?.results) ? res.resp.data.results : [];
                batchResults.forEach(item => {
                    const vid = Number(item.variation_id);
                    nextResults[vid] = { message: item.message, error: !item.success };
                    if (item.success) {
                        saved += 1;
                        curSession.bridge?.syncCover?.(item);
                        if (item.url) {
                            nextSavedCovers[vid] = item.url;
                        }
                    } else {
                        failed += 1;
                    }
                    processed += 1;
                });
                setRowResults({ ...nextResults });
                setSavedCovers({ ...nextSavedCovers });
            }
        } catch (error) {
            requestError = error?.message || '请求失败，请重新识别后重试。';
        } finally {
            curSession.bridge?.lockEditor?.(false);
            const unprocessed = selections.length - processed;
            if (unprocessed > 0) {
                selections.forEach(sel => {
                    if (!nextResults[sel.variation_id]) {
                        nextResults[sel.variation_id] = { message: '未处理，请重新识别', error: true };
                    }
                });
                setRowResults({ ...nextResults });
            }
            setBusy(false);
            setFinished(true);
            setBanner({
                text: `已保存 ${saved} 个封面${failed + unprocessed ? `，${failed + unprocessed} 个未应用` : ''}。${requestError}`,
                error: Boolean(requestError) || failed > 0,
            });
        }
    };

    const sourceTabs = useMemo(() => [
        {
            value: 'gallery',
            label: '产品画廊',
            icon: <Images size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: busy || pickingMedia,
        },
        {
            value: 'media',
            label: '媒体库选图',
            icon: <FolderOpen size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: busy || pickingMedia,
        },
    ], [busy, pickingMedia]);

    return (
        <WcModalDialog
            open={open}
            onRequestClose={handleClose}
            title="匹配变体封面"
            size="xl"
            busy={busy || pickingMedia}
            inert={pickingMedia}
            modal={!pickingMedia}
            id="oyiso-vim-modal"
            bodyClassName="oyiso-wc-modal-body--flex"
            footer={(
                <>
                    <span className="oyiso-wc-modal-footer-meta">
                        {!finished && !loading && rows.length > 0
                            ? `已选择 ${selectedEligibleIds.length} / ${rows.length} 个变体`
                            : ''}
                    </span>
                    <button
                        type="button"
                        className="oyiso-wc-btn"
                        disabled={busy}
                        onClick={handleClose}
                    >
                        {finished ? '关闭' : '取消'}
                    </button>
                    {!finished ? (
                        <button
                            type="button"
                            className="oyiso-wc-btn oyiso-wc-btn--primary"
                            disabled={!selectedEligibleIds.length || loading || busy}
                            onClick={handleApply}
                        >
                            {busy ? <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" /> : null}
                            {busy
                                ? '正在应用…'
                                : selectedEligibleIds.length > 0
                                    ? `批量应用并保存 (${selectedEligibleIds.length})`
                                    : '批量应用并保存'}
                        </button>
                    ) : null}
                </>
            )}
        >
            <div className="oyiso-wc-vim-source-bar">
                <div className="oyiso-wc-vim-source-top">
                    <SettingsSegmentedControl
                        items={sourceTabs}
                        value={source}
                        onValueChange={handleSourceChange}
                        ariaLabel="匹配图片来源"
                    />
                </div>

                <div
                    ref={attachSourcePanels}
                    className="oyiso-settings-tab-panels oyiso-wc-vim-source-panels"
                    data-settings-tab-panels="oyiso-wc-vim-source"
                >
                    <div
                        className="oyiso-settings-tab-content"
                        role="tabpanel"
                        data-settings-tab="oyiso-wc-vim-source"
                        data-tab-index={0}
                    >
                        <p className="oyiso-wc-vim-source-hint">
                            使用右侧产品画廊中的图片，按文件名匹配变体属性值。
                        </p>
                    </div>

                    <div
                        className="oyiso-settings-tab-content"
                        role="tabpanel"
                        data-settings-tab="oyiso-wc-vim-source"
                        data-tab-index={1}
                    >
                        <div ref={mediaStackHeightRef} className="oyiso-wc-vim-source-panel-stack">
                            <p className="oyiso-wc-vim-source-hint">
                                从媒体库多选图片用于匹配，无需添加到产品画廊。
                            </p>
                            <div className="oyiso-wc-vim-media-row">
                                <button
                                    ref={selectMediaBtnRef}
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm"
                                    disabled={loading || busy}
                                    onClick={handleSelectMedia}
                                >
                                    <FolderOpen size={13.5} strokeWidth={2} aria-hidden="true" />
                                    {mediaImages.length ? '重新选择图片' : '选择图片'}
                                </button>
                                <span className="oyiso-wc-vim-media-count" role="status" aria-live="polite">
                                    {mediaImages.length ? `已选择 ${mediaImages.length} 张图片` : '尚未选择图片'}
                                </span>
                                {mediaImages.length > 0 ? (
                                    <button
                                        type="button"
                                        className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-wc-btn--ghost"
                                        disabled={loading || busy}
                                        onClick={handleClearMedia}
                                    >
                                        <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                                        清空
                                    </button>
                                ) : null}
                            </div>
                            {mediaImages.length > 0 ? (
                                <ul className="oyiso-wc-vim-thumbs" aria-label="用于匹配的所选图片">
                                    {mediaImages.map(item => (
                                        <li key={item.id}>
                                            <ImageThumb url={item.url} alt={item.filename} placeholderLabel={item.filename} />
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                    </div>
                </div>
            </div>

            <div className="oyiso-wc-vim-controls">
                <label className="oyiso-wc-vim-attr-field" htmlFor="oyiso-vim-attribute">
                    <span>匹配属性</span>
                    <select
                        id="oyiso-vim-attribute"
                        className="oyiso-wc-select"
                        value={attribute}
                        disabled={loading || busy || !attributes.length}
                        onChange={handleAttributeChange}
                    >
                        {!attributes.length ? (
                            <option value="">
                                {attributeStatus === 'loading'
                                    ? '正在加载属性…'
                                    : attributeStatus === 'error'
                                        ? '属性加载失败'
                                        : '暂无可用属性'}
                            </option>
                        ) : (
                            attributes.map(item => (
                                <option key={item.id} value={item.id}>{item.label}</option>
                            ))
                        )}
                    </select>
                </label>

                <label className={joinClasses('oyiso-wc-checkbox-label', (loading || busy) && 'is-disabled')}>
                    <WcCheckbox
                        checked={overwrite}
                        disabled={loading || busy}
                        onCheckedChange={handleOverwriteChange}
                    />
                    <span>覆盖已有封面</span>
                </label>

                <label className={joinClasses('oyiso-wc-checkbox-label', (loading || busy) && 'is-disabled')}>
                    <WcCheckbox
                        checked={multiFlavor}
                        disabled={loading || busy}
                        onCheckedChange={handleMultiFlavorChange}
                    />
                    <span>多口味</span>
                    <span className="oyiso-wc-vim-hint-inline">（多口味无法匹配时开启）</span>
                </label>

                <div className="oyiso-wc-vim-controls-end">
                    <button
                        type="button"
                        className="oyiso-wc-btn oyiso-wc-btn--sm"
                        disabled={loading || busy}
                        onClick={() => runScan()}
                    >
                        <RefreshCw size={13} strokeWidth={2} className={loading ? 'oyiso-wc-spinner' : undefined} aria-hidden="true" />
                        重新识别
                    </button>
                </div>
            </div>

            <div className={joinClasses('oyiso-wc-collapsible', multiFlavor && 'is-open')} aria-hidden={!multiFlavor}>
                <div className="oyiso-wc-collapsible-clip">
                    <div className="oyiso-wc-vim-sep-bar">
                        <label className="oyiso-wc-vim-sep-label" htmlFor="oyiso-vim-separator">
                            <span>自定义分隔符</span>
                            <input
                                id="oyiso-vim-separator"
                                type="text"
                                className="oyiso-wc-input"
                                value={separator}
                                placeholder="留空使用预设"
                                autoComplete="off"
                                disabled={!multiFlavor || loading || busy}
                                tabIndex={multiFlavor ? undefined : -1}
                                aria-invalid={separatorInvalidAll ? 'true' : 'false'}
                                onChange={event => {
                                    const val = event.target.value;
                                    setSeparator(val);
                                    separatorRef.current = val;
                                }}
                                onBlur={() => { if (multiFlavor) runScan(); }}
                                onKeyDown={event => {
                                    if (event.key === 'Enter') {
                                        event.preventDefault();
                                        runScan();
                                    }
                                }}
                            />
                        </label>
                        <span className="oyiso-wc-vim-sep-hint">
                            预设 <code>/</code>、<code>|</code>、<code>+</code>、<code>&amp;</code>、<code>,</code>、<code>;</code>、<code>、</code>（含全角）；填写后仅按该分隔符拆分，组合顺序不限。
                        </span>
                    </div>
                </div>
            </div>

            <div className={joinClasses('oyiso-wc-collapsible', Boolean(banner.text) && 'is-open')} aria-hidden={!banner.text}>
                <div className="oyiso-wc-collapsible-clip">
                    <p
                        ref={bannerHeightRef}
                        className={joinClasses('oyiso-wc-vim-banner', banner.error && 'is-error')}
                        role="status"
                        aria-live="polite"
                    >
                        {banner.text}
                    </p>
                </div>
            </div>

            <OverlayScrollBox
                className="oyiso-wc-vim-table-box"
                viewportClassName="oyiso-wc-vim-table-viewport"
            >
                <table className="oyiso-wc-vim-table" aria-busy={loading ? 'true' : 'false'}>
                    <thead>
                        <tr>
                            <th className="oyiso-wc-vim-check-col" scope="col">
                                <WcCheckbox
                                    aria-label="选择全部可应用的变体"
                                    checked={allEligibleSelected}
                                    indeterminate={someEligibleSelected}
                                    disabled={!eligibleIds.length || loading || busy || finished}
                                    onCheckedChange={next => handleToggleAll(Boolean(next))}
                                />
                            </th>
                            <th scope="col">变体</th>
                            <th scope="col">当前封面</th>
                            <th scope="col">选择封面</th>
                        </tr>
                    </thead>
                    <tbody>
                        {!evaluatedRows.length ? (
                            <tr className="is-empty-row">
                                <td colSpan={4} className="oyiso-wc-vim-empty-cell">
                                    <div className="oyiso-wc-vim-empty-state" role="status" aria-live="polite">
                                        {emptyState.pending ? (
                                            <LoaderCircle size={20} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        ) : null}
                                        <strong>{emptyState.title || '暂无数据'}</strong>
                                        {emptyState.description ? <p>{emptyState.description}</p> : null}
                                    </div>
                                </td>
                            </tr>
                        ) : (
                            evaluatedRows.map(({ row, targetId, target, eligible, status }) => {
                                const resultInfo = rowResults[row.id];
                                const displayCover = savedCovers[row.id] || row.current_image_url;
                                const candidateIds = new Set(row.candidates.map(item => item.id));
                                const groups = [
                                    { label: '推荐匹配', images: row.candidates.filter(item => !item.ambiguous) },
                                    { label: '可能匹配', images: row.candidates.filter(item => item.ambiguous) },
                                    {
                                        label: row.candidates.length ? '其他图片' : (source === 'media' ? '所选图片' : '产品画廊'),
                                        images: gallery.filter(item => !candidateIds.has(item.id)),
                                    },
                                ];
                                return (
                                    <tr key={row.id} data-variation-id={row.id}>
                                        <td className="oyiso-wc-vim-check-col">
                                            <WcCheckbox
                                                aria-label={`选择变体 #${row.id}`}
                                                checked={eligible && checkedIds.has(row.id)}
                                                disabled={!eligible || loading || busy || finished}
                                                onCheckedChange={next => handleToggleRow(row.id, Boolean(next))}
                                            />
                                        </td>
                                        <td>
                                            <strong className="oyiso-wc-vim-name">{row.label || `变体 #${row.id}`}</strong>
                                            <div className="oyiso-wc-vim-meta">
                                                <span>#{row.id}</span>
                                                <span
                                                    className={joinClasses(
                                                        'oyiso-wc-vim-status',
                                                        resultInfo ? (resultInfo.error ? 'is-error' : 'is-success') : ''
                                                    )}
                                                >
                                                    {resultInfo ? resultInfo.message : status}
                                                </span>
                                            </div>
                                        </td>
                                        <td>
                                            <ImageThumb
                                                url={displayCover}
                                                alt="当前封面"
                                                placeholderLabel={row.current_image_id ? '暂无预览' : '未设置封面'}
                                            />
                                        </td>
                                        <td>
                                            <div className="oyiso-wc-vim-target">
                                                <ImageThumb
                                                    url={target?.url || ''}
                                                    alt="所选封面"
                                                    placeholderLabel={target ? '暂无预览' : '请选择图片'}
                                                />
                                                <select
                                                    className="oyiso-wc-select"
                                                    aria-label={`变体 #${row.id} 的封面`}
                                                    value={String(targetId)}
                                                    disabled={loading || busy || finished}
                                                    onChange={event => handlePickChange(row, event.target.value)}
                                                >
                                                    <option value="0">请选择图片</option>
                                                    {groups.map(group => (
                                                        group.images.length ? (
                                                            <optgroup key={group.label} label={group.label}>
                                                                {group.images.map(img => (
                                                                    <option key={img.id} value={String(img.id)}>{img.filename}</option>
                                                                ))}
                                                            </optgroup>
                                                        ) : null
                                                    ))}
                                                </select>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </OverlayScrollBox>
        </WcModalDialog>
    );
}
