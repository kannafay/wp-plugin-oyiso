import { createPortal, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Popover } from '@base-ui/react/popover';
import {
    ArrowRight,
    Check,
    ChevronDown,
    CircleAlert,
    CircleCheck,
    FolderOpen,
    Image as ImageIcon,
    Images,
    LoaderCircle,
    RefreshCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsSegmentedControl } from '../../../admin/ui/segmented-tabs';
import {
    WcCheckbox,
    WcModalDialog,
    WcSelect,
    joinClasses,
    requestErrorMessage,
    responseMessage,
    sendAjax,
} from './modal-shell';

const PRESET_SEPARATORS = ['/', '|', '+', '&', ',', ';', '、'];

function ImageThumb({
    url,
    previewUrl,
    alt,
    placeholderLabel,
    size = 'md',
    onPreviewEnter,
    onPreviewLeave,
}) {
    const iconSize = size === 'sm' ? 14 : 16;
    if (url) {
        return (
            <img
                className={joinClasses('oyiso-wc-vim-thumb', size === 'sm' && 'is-sm')}
                loading="lazy"
                src={url}
                alt={alt || ''}
                onMouseEnter={onPreviewEnter
                    ? event => onPreviewEnter(event.currentTarget, {
                        url: previewUrl || url,
                        label: alt || placeholderLabel || '',
                    })
                    : undefined}
                onMouseLeave={onPreviewLeave || undefined}
            />
        );
    }
    return (
        <span
            className={joinClasses('oyiso-wc-vim-thumb-placeholder', size === 'sm' && 'is-sm')}
            role="img"
            aria-label={placeholderLabel}
            title={placeholderLabel}
        >
            <ImageIcon size={iconSize} strokeWidth={1.7} aria-hidden="true" />
        </span>
    );
}

function ImageHoverPreview({ preview }) {
    if (!preview || typeof document === 'undefined' || !document.body) {
        return null;
    }
    return createPortal(
        <div
            className={joinClasses('oyiso-wc-vim-preview-pop', preview.below && 'is-below')}
            style={{ left: `${preview.left}px`, top: `${preview.top}px` }}
            aria-hidden="true"
        >
            <img src={preview.url} alt="" />
            {preview.label ? <span className="oyiso-wc-vim-preview-name">{preview.label}</span> : null}
        </div>,
        document.body
    );
}

function CoverPicker({
    row,
    targetId,
    target,
    groups,
    galleryCount,
    disabled,
    onPick,
    onPreviewEnter,
    onPreviewLeave,
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const searchInputRef = useRef(null);
    const listViewportRef = useRef(null);

    const searchable = galleryCount > 5;
    const trimmedQuery = query.trim().toLowerCase();

    const visibleGroups = useMemo(() => {
        return groups
            .map(group => {
                const images = trimmedQuery
                    ? group.images.filter(img => String(img.filename || '').toLowerCase().includes(trimmedQuery))
                    : group.images;
                return { ...group, images };
            })
            .filter(group => group.images.length > 0);
    }, [groups, trimmedQuery]);

    const flatOptions = useMemo(() => {
        const list = [];
        if (targetId > 0 && !trimmedQuery) {
            list.push({ type: 'clear', id: 0, filename: '暂不选择' });
        }
        visibleGroups.forEach(group => {
            group.images.forEach(img => {
                list.push({ type: 'image', id: img.id, img, groupLabel: group.label });
            });
        });
        return list;
    }, [visibleGroups, targetId, trimmedQuery]);

    useEffect(() => {
        if (!open) return;
        const idx = flatOptions.findIndex(opt => opt.type === 'image' && opt.id === targetId);
        setHighlightedIndex(idx >= 0 ? idx : 0);
    }, [open, trimmedQuery, flatOptions, targetId]);

    useEffect(() => {
        if (!open) return undefined;
        const frame = window.requestAnimationFrame(() => {
            if (searchable) {
                searchInputRef.current?.focus({ preventScroll: true });
            }
            const selectedEl = listViewportRef.current?.querySelector('[data-selected]');
            selectedEl?.scrollIntoView?.({ block: 'nearest' });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, searchable]);

    const handleOpenChange = nextOpen => {
        if (disabled && nextOpen) return;
        if (nextOpen) {
            onPreviewLeave?.();
        }
        setOpen(nextOpen);
        if (!nextOpen) {
            setQuery('');
        }
    };

    const chooseImage = nextId => {
        onPreviewLeave?.();
        onPick(row, nextId);
        setOpen(false);
        setQuery('');
    };

    const handleKeyDown = event => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!flatOptions.length) return;
            setHighlightedIndex(prev => {
                const next = (prev + 1) % flatOptions.length;
                listViewportRef.current?.querySelectorAll('[data-picker-opt]')[next]?.scrollIntoView?.({ block: 'nearest' });
                return next;
            });
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!flatOptions.length) return;
            setHighlightedIndex(prev => {
                const next = (prev - 1 + flatOptions.length) % flatOptions.length;
                listViewportRef.current?.querySelectorAll('[data-picker-opt]')[next]?.scrollIntoView?.({ block: 'nearest' });
                return next;
            });
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const chosen = flatOptions[highlightedIndex] || flatOptions[0];
            if (chosen) {
                chooseImage(chosen.id);
            }
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (query) {
                setQuery('');
                return;
            }
            setOpen(false);
        }
    };

    let runningIndex = 0;

    return (
        <div className={joinClasses('oyiso-wc-vim-picker-wrap', target && !disabled && 'has-clear')}>
            <Popover.Root open={open} onOpenChange={handleOpenChange} modal={false}>
                <Popover.Trigger
                    type="button"
                    disabled={disabled}
                    aria-label={`变体 #${row.id} 的封面`}
                    className={joinClasses(
                        'oyiso-wc-vim-picker-trigger',
                        !target && 'is-placeholder'
                    )}
                >
                    <ImageThumb
                        url={target?.url || ''}
                        previewUrl={target?.preview_url || target?.url || ''}
                        alt={target?.filename || '所选封面'}
                        placeholderLabel={target ? '暂无预览' : '选择图片'}
                        size="sm"
                        onPreviewEnter={target ? onPreviewEnter : undefined}
                        onPreviewLeave={target ? onPreviewLeave : undefined}
                    />
                    <span className="oyiso-wc-vim-picker-label" title={target ? target.filename : undefined}>
                        {target ? target.filename : '选择图片'}
                    </span>
                    <span className="oyiso-wc-vim-picker-chevron" aria-hidden="true">
                        <ChevronDown size={14} strokeWidth={1.9} />
                    </span>
                </Popover.Trigger>
                <Popover.Portal>
                    <Popover.Positioner
                        className="oyiso-wc-popover-positioner"
                        sideOffset={5}
                        collisionPadding={10}
                        align="start"
                        positionMethod="fixed"
                    >
                        <Popover.Popup
                            className="oyiso-wc-popover-popup oyiso-wc-vim-picker-popup"
                            onKeyDown={!searchable ? handleKeyDown : undefined}
                        >
                            {searchable ? (
                                <div className="oyiso-wc-picker-search">
                                    <Search size={13.5} strokeWidth={2} className="oyiso-wc-picker-search-icon" aria-hidden="true" />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        className="oyiso-wc-picker-search-input"
                                        value={query}
                                        placeholder="搜索文件名…"
                                        aria-label="搜索封面文件名"
                                        onChange={event => setQuery(event.target.value)}
                                        onKeyDown={handleKeyDown}
                                    />
                                    {query ? (
                                        <button
                                            type="button"
                                            className="oyiso-wc-picker-search-clear"
                                            aria-label="清除搜索"
                                            onClick={() => {
                                                setQuery('');
                                                searchInputRef.current?.focus({ preventScroll: true });
                                            }}
                                        >
                                            <X size={12} strokeWidth={2} aria-hidden="true" />
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}

                            <OverlayScrollBox
                                className="oyiso-wc-picker-scroll"
                                viewportClassName="oyiso-wc-picker-scroll-viewport"
                                contentClassName="oyiso-wc-picker-scroll-content"
                                viewportRef={listViewportRef}
                            >
                                {flatOptions.length ? (
                                    <div role="listbox" className="oyiso-wc-picker-list">
                                        {targetId > 0 && !trimmedQuery ? (() => {
                                            const idx = runningIndex++;
                                            return (
                                                <div className="oyiso-wc-picker-group">
                                                    <button
                                                        type="button"
                                                        role="option"
                                                        aria-selected={false}
                                                        data-picker-opt=""
                                                        data-highlighted={idx === highlightedIndex ? '' : undefined}
                                                        className="oyiso-wc-picker-option is-clear"
                                                        onMouseEnter={() => setHighlightedIndex(idx)}
                                                        onClick={() => chooseImage(0)}
                                                    >
                                                        <span className="oyiso-wc-picker-clear-icon" aria-hidden="true">
                                                            <X size={13} strokeWidth={2} />
                                                        </span>
                                                        <span className="oyiso-wc-picker-option-name">暂不选择</span>
                                                    </button>
                                                </div>
                                            );
                                        })() : null}

                                        {visibleGroups.map(group => (
                                            <div key={group.label} className="oyiso-wc-picker-group">
                                                <div className="oyiso-wc-picker-group-label">{group.label}</div>
                                                {group.images.map(img => {
                                                    const idx = runningIndex++;
                                                    const isSelected = img.id === targetId;
                                                    return (
                                                        <button
                                                            key={img.id}
                                                            type="button"
                                                            role="option"
                                                            aria-selected={isSelected}
                                                            data-picker-opt=""
                                                            data-image-id={img.id}
                                                            data-selected={isSelected ? '' : undefined}
                                                            data-highlighted={idx === highlightedIndex ? '' : undefined}
                                                            className="oyiso-wc-picker-option"
                                                            onMouseEnter={() => setHighlightedIndex(idx)}
                                                            onClick={() => chooseImage(img.id)}
                                                        >
                                                            <ImageThumb
                                                                url={img.url}
                                                                previewUrl={img.preview_url || img.url}
                                                                alt={img.filename}
                                                                placeholderLabel={img.filename}
                                                                size="sm"
                                                            />
                                                            <span className="oyiso-wc-picker-option-name" title={img.filename}>
                                                                {img.filename}
                                                            </span>
                                                            {isSelected ? (
                                                                <span className="oyiso-wc-select-check" aria-hidden="true">
                                                                    <Check size={14} strokeWidth={2.2} />
                                                                </span>
                                                            ) : null}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="oyiso-wc-picker-empty">没有匹配的图片</div>
                                )}
                            </OverlayScrollBox>
                        </Popover.Popup>
                    </Popover.Positioner>
                </Popover.Portal>
            </Popover.Root>

            {target && !disabled ? (
                <button
                    type="button"
                    className="oyiso-wc-vim-picker-clear"
                    aria-label={`清除变体 #${row.id} 的选择`}
                    title="清除选择"
                    onClick={() => {
                        onPreviewLeave?.();
                        onPick(row, 0);
                    }}
                >
                    <X size={12.5} strokeWidth={2} aria-hidden="true" />
                </button>
            ) : null}
        </div>
    );
}

function evaluateRow(row, targetId, gallery, overwrite, bridge) {
    const target = gallery.find(item => item.id === targetId) || null;
    const candidate = row.candidates.find(item => item.id === targetId) || null;
    let blockReason = '';
    let tone = 'muted';
    let bucket = 'eligible';

    if (bridge?.isNativeCoverChanged?.(row)) {
        blockReason = '封面有未保存更改';
        tone = 'error';
        bucket = 'skipped';
    } else if (!target) {
        bucket = 'pending';
        if (row.separator_invalid) {
            blockReason = '分隔符不适用';
            tone = 'warn';
        } else if (row.candidates.length) {
            blockReason = '待确认';
            tone = 'warn';
        } else if (row.value) {
            blockReason = '未匹配';
            tone = 'muted';
        } else {
            blockReason = '任意属性';
            tone = 'muted';
        }
    } else if (row.current_image_id === targetId) {
        blockReason = '已是当前封面';
        tone = 'muted';
        bucket = 'skipped';
    } else if (row.current_image_id && !overwrite) {
        blockReason = '已有封面';
        tone = 'muted';
        bucket = 'skipped';
    }

    const eligible = blockReason === '';
    if (eligible) {
        bucket = 'eligible';
        if (candidate) {
            tone = candidate.ambiguous ? 'warn' : 'matched';
        } else {
            tone = 'manual';
        }
    }

    const choiceStatus = candidate
        ? (candidate.ambiguous ? '手动确认' : '已匹配')
        : '手动选择';

    return {
        target,
        eligible,
        tone,
        bucket,
        status: blockReason || choiceStatus,
    };
}

function buildCacheKey(ids, attribute, options) {
    return `${ids.join(',')}|${attribute || ''}|${options.multi_flavor}|${options.separator}`;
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
    const [filter, setFilter] = useState('all'); // 'all' | 'eligible' | 'pending' | 'skipped'
    const [rows, setRows] = useState([]);
    const [gallery, setGallery] = useState([]);
    const [picks, setPicks] = useState({});
    const [checkedIds, setCheckedIds] = useState(() => new Set());
    const [rowResults, setRowResults] = useState({});
    const [savedCovers, setSavedCovers] = useState({});
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [finished, setFinished] = useState(false);
    const [applyProgress, setApplyProgress] = useState(null); // { done, total }
    const [banner, setBanner] = useState({ text: '', tone: 'info' }); // tone: 'info' | 'success' | 'warn' | 'error'
    const [emptyState, setEmptyState] = useState({ kind: 'loading', title: '', description: '' });
    const [hoverPreview, setHoverPreview] = useState(null);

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
    const sourceCacheRef = useRef({ gallery: null, media: null });
    const sequenceRef = useRef(0);
    const scanRequestRef = useRef(null);
    const mediaFrameRef = useRef(null);
    const selectMediaBtnRef = useRef(null);
    const previewTimerRef = useRef(0);

    const clearHoverPreview = useCallback(() => {
        if (previewTimerRef.current) {
            clearTimeout(previewTimerRef.current);
            previewTimerRef.current = 0;
        }
        setHoverPreview(null);
    }, []);

    const showHoverPreview = useCallback((el, info) => {
        if (!el || !info?.url) return;
        if (typeof window !== 'undefined' && !window.matchMedia?.('(pointer: fine)').matches) {
            return;
        }
        if (previewTimerRef.current) {
            clearTimeout(previewTimerRef.current);
        }
        previewTimerRef.current = window.setTimeout(() => {
            previewTimerRef.current = 0;
            const rect = el.getBoundingClientRect();
            const cardWidth = 204;
            const cardHeight = 224;
            const vw = window.innerWidth || 1024;
            const left = Math.max(12, Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2));
            const showBelow = rect.top < cardHeight + 16;
            const top = showBelow ? rect.bottom + 8 : rect.top - 8;
            setHoverPreview({
                url: info.url,
                label: info.label,
                left,
                top,
                below: showBelow,
            });
        }, 180);
    }, []);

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

    const syncCache = useCallback((targetSource, patch) => {
        const existing = sourceCacheRef.current[targetSource];
        if (!existing) return;
        sourceCacheRef.current[targetSource] = { ...existing, ...patch };
    }, []);

    const runScan = useCallback(async (overrides = {}) => {
        const curSession = sessionRef.current;
        if (!curSession || busy) return;

        clearHoverPreview();

        const nextSource = overrides.source ?? sourceRef.current;
        const nextMedia = overrides.mediaImages ?? mediaImagesRef.current;
        const nextAttr = overrides.attribute !== undefined ? overrides.attribute : attributeRef.current;
        const nextMulti = overrides.multiFlavor !== undefined ? overrides.multiFlavor : multiFlavorRef.current;
        const nextSep = overrides.separator !== undefined ? overrides.separator : separatorRef.current;
        const nextOverwrite = overrides.overwrite !== undefined ? overrides.overwrite : overwriteRef.current;
        const force = Boolean(overrides.force);

        const previewIds = getMatchingIds(nextSource, nextMedia);
        const previewOptions = getMatchOptions(nextMulti, nextSep);
        const cacheKey = buildCacheKey(previewIds, nextAttr, previewOptions);

        // Reuse cached snapshot when toggling back to an unchanged source tab
        const cached = !force ? sourceCacheRef.current[nextSource] : null;
        if (cached && cached.key === cacheKey && !finished) {
            cancelScan();
            previewMetaRef.current = { ids: previewIds, options: previewOptions };
            const restoredChecked = new Set();
            const cachedSet = new Set(cached.checkedIds);
            cached.rows.forEach(row => {
                const targetId = Number(cached.picks[row.id] || 0);
                const wasEligible = evaluateRow(row, targetId, cached.gallery, cached.overwrite, curSession.bridge).eligible;
                const nowEligible = evaluateRow(row, targetId, cached.gallery, nextOverwrite, curSession.bridge).eligible;
                if (nowEligible && (cachedSet.has(row.id) || !wasEligible)) {
                    restoredChecked.add(row.id);
                }
            });
            sourceCacheRef.current[nextSource] = {
                ...cached,
                overwrite: nextOverwrite,
                checkedIds: [...restoredChecked],
            };
            setLoading(false);
            setRows(cached.rows);
            setGallery(cached.gallery);
            setPicks(cached.picks);
            setCheckedIds(restoredChecked);
            setRowResults({});
            setSavedCovers({});
            setSeparatorInvalidAll(cached.separatorInvalidAll);
            setBanner(cached.banner);
            setEmptyState(cached.emptyState);
            setFilter('all');
            return;
        }

        const currentSeq = ++sequenceRef.current;
        if (scanRequestRef.current) {
            scanRequestRef.current.abort();
            scanRequestRef.current = null;
        }

        previewMetaRef.current = { ids: previewIds, options: previewOptions };

        setFinished(false);
        setApplyProgress(null);
        setFilter('all');
        setRows([]);
        setGallery([]);
        setPicks({});
        setCheckedIds(new Set());
        setRowResults({});
        setSavedCovers({});
        setSeparatorInvalidAll(false);

        if (nextSource === 'media' && !previewIds.length) {
            setLoading(false);
            setBanner({ text: '', tone: 'info' });
            setEmptyState({
                kind: 'media-empty',
                title: '选择用于匹配的媒体库图片',
                description: '支持多选，无需添加到产品画廊。',
            });
            return;
        }

        if (nextSource === 'gallery' && !previewIds.length && attributes.length > 0) {
            setLoading(false);
            setBanner({ text: '', tone: 'info' });
            setEmptyState({
                kind: 'gallery-empty',
                title: '产品画廊暂无图片',
                description: '先在右侧添加产品画廊图片，或直接切换至媒体库选图。',
            });
            return;
        }

        setLoading(true);
        setBanner({ text: '', tone: 'info' });
        if (!nextAttr) {
            setAttributeStatus('loading');
        }
        setEmptyState({
            kind: 'loading',
            title: '正在识别变体封面…',
            description: '',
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
        let resolvedAttr = nextAttr || '';
        if (resp && resp.data && Array.isArray(resp.data.attributes)) {
            setAttributes(resp.data.attributes);
            resolvedAttr = resp.data.attribute || resp.data.attributes[0]?.id || '';
            setAttribute(resolvedAttr);
            attributeRef.current = resolvedAttr;
            setAttributeStatus('');
            attributesLoaded = true;
        }

        if (!result.ok || !resp || !resp.success) {
            const detail = result.ok
                ? responseMessage(resp, '识别失败，请重试。')
                : requestErrorMessage(result.xhr, result.status, '网络异常，请重试。');
            if (!attributesLoaded && !nextAttr) {
                setAttributeStatus('error');
            }
            const isGalleryEmpty = nextSource === 'gallery' && !previewIds.length;
            setEmptyState({
                kind: isGalleryEmpty ? 'gallery-empty' : 'error',
                title: isGalleryEmpty ? '产品画廊暂无图片' : '无法获取匹配数据',
                description: isGalleryEmpty
                    ? '先在右侧添加产品画廊图片，或直接切换至媒体库选图。'
                    : detail,
            });
            setBanner({ text: '', tone: 'info' });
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
            const emptyObj = {
                kind: 'no-variations',
                title: '暂无可匹配的变体',
                description: '请先生成或添加变体后再试。',
            };
            setEmptyState(emptyObj);
            setBanner({ text: '', tone: 'info' });
            return;
        }

        const withValueCount = nextRows.filter(row => row.value).length;
        const invalidCount = nextRows.filter(row => row.separator_invalid).length;
        const nextInvalidAll = invalidCount > 0 && invalidCount === withValueCount;
        setSeparatorInvalidAll(nextInvalidAll);

        const nextBanner = invalidCount > 0
            ? {
                text: `${invalidCount} 个变体无法按「${previewOptions.separator}」拆分，可修改分隔符、留空按预设拆分或手动选图。`,
                tone: 'warn',
            }
            : { text: '', tone: 'info' };

        setBanner(nextBanner);
        setEmptyState({ kind: 'none', title: '', description: '' });

        sourceCacheRef.current[nextSource] = {
            key: buildCacheKey(previewIds, resolvedAttr, previewOptions),
            overwrite: nextOverwrite,
            rows: nextRows,
            gallery: nextGallery,
            picks: nextPicks,
            checkedIds: [...nextChecked],
            separatorInvalidAll: nextInvalidAll,
            banner: nextBanner,
            emptyState: { kind: 'none', title: '', description: '' },
        };
    }, [busy, finished, attributes.length, cancelScan, clearHoverPreview, getMatchingIds, getMatchOptions]);

    // Trigger initial scan on each new modal open
    useEffect(() => {
        if (!session) {
            cancelScan();
            clearHoverPreview();
            return undefined;
        }
        sourceCacheRef.current = { gallery: null, media: null };
        setOverwrite(false);
        overwriteRef.current = false;
        setPickingMedia(false);
        setFilter('all');
        setApplyProgress(null);

        // If returning to modal with no selected media images, default back to product gallery
        const initialSource = sourceRef.current === 'media' && !mediaImagesRef.current.length
            ? 'gallery'
            : sourceRef.current;
        if (initialSource !== sourceRef.current) {
            setSource(initialSource);
            sourceRef.current = initialSource;
        }
        runScan({ source: initialSource, overwrite: false, force: true });
        return undefined;
    }, [session?.id]);

    useEffect(() => () => {
        cancelScan();
        clearHoverPreview();
    }, [cancelScan, clearHoverPreview]);

    const handleClose = useCallback(() => {
        if (busy || pickingMedia) return;
        cancelScan();
        clearHoverPreview();
        onClose?.();
    }, [busy, pickingMedia, cancelScan, clearHoverPreview, onClose]);

    const handleSourceChange = useCallback(nextSource => {
        if (busy || pickingMedia || sourceRef.current === nextSource) return;
        setSource(nextSource);
        sourceRef.current = nextSource;
        runScan({ source: nextSource });
    }, [busy, pickingMedia, runScan]);

    const handleSelectMedia = useCallback(() => {
        if (busy || loading || pickingMedia) return;
        if (sourceRef.current !== 'media') {
            setSource('media');
            sourceRef.current = 'media';
        }
        if (!window.wp || !window.wp.media) {
            setBanner({ text: '媒体库暂不可用，请刷新页面后重试。', tone: 'error' });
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
                    const thumbUrl = item.sizes?.thumbnail?.url || item.url || '';
                    const previewUrl = item.sizes?.medium?.url || item.url || thumbUrl;
                    picked.set(id, {
                        id,
                        filename: item.filename || item.title || `图片 #${id}`,
                        url: thumbUrl,
                        preview_url: previewUrl,
                    });
                });
                const nextMedia = [...picked.values()];
                sourceCacheRef.current.media = null;
                setMediaImages(nextMedia);
                mediaImagesRef.current = nextMedia;
                runScan({ source: 'media', mediaImages: nextMedia, force: true });
            });
            mediaFrameRef.current = frame;
        }

        mediaFrameRef.current.open();
    }, [busy, loading, pickingMedia, runScan]);

    const handleClearMedia = () => {
        if (busy || loading) return;
        sourceCacheRef.current.media = null;
        setMediaImages([]);
        mediaImagesRef.current = [];
        runScan({ source: 'media', mediaImages: [], force: true });
    };

    const handleRemoveMediaImage = removeId => {
        if (busy || loading) return;
        clearHoverPreview();
        const nextMedia = mediaImagesRef.current.filter(item => item.id !== removeId);
        sourceCacheRef.current.media = null;
        setMediaImages(nextMedia);
        mediaImagesRef.current = nextMedia;
        runScan({ source: 'media', mediaImages: nextMedia, force: true });
    };

    const handleAttributeChange = nextAttr => {
        if (!nextAttr || nextAttr === attributeRef.current) return;
        sourceCacheRef.current = { gallery: null, media: null };
        setAttribute(nextAttr);
        attributeRef.current = nextAttr;
        runScan({ attribute: nextAttr, force: true });
    };

    const handleOverwriteChange = nextChecked => {
        const checked = Boolean(nextChecked);
        const prevOverwrite = overwriteRef.current;
        setOverwrite(checked);
        overwriteRef.current = checked;
        const bridge = sessionRef.current?.bridge;

        setCheckedIds(prev => {
            const nextSet = new Set(prev);
            rows.forEach(row => {
                const targetId = Number(picks[row.id] || 0);
                const wasEligible = evaluateRow(row, targetId, gallery, prevOverwrite, bridge).eligible;
                const nowEligible = evaluateRow(row, targetId, gallery, checked, bridge).eligible;
                if (!nowEligible) {
                    nextSet.delete(row.id);
                } else if (!wasEligible && nowEligible) {
                    nextSet.add(row.id);
                }
            });
            syncCache(sourceRef.current, { overwrite: checked, checkedIds: [...nextSet] });
            return nextSet;
        });
    };

    const handleMultiFlavorChange = nextChecked => {
        const checked = Boolean(nextChecked);
        sourceCacheRef.current = { gallery: null, media: null };
        setMultiFlavor(checked);
        multiFlavorRef.current = checked;
        runScan({ multiFlavor: checked, force: true });
    };

    const applySeparatorValue = nextVal => {
        setSeparator(nextVal);
        separatorRef.current = nextVal;
        sourceCacheRef.current = { gallery: null, media: null };
        if (multiFlavorRef.current) {
            runScan({ separator: nextVal, force: true });
        }
    };

    const handlePickChange = useCallback((row, nextImageId) => {
        const id = Number(nextImageId || 0);
        setPicks(prev => {
            const next = { ...prev, [row.id]: id };
            syncCache(sourceRef.current, { picks: next });
            return next;
        });
        const ev = evaluateRow(row, id, gallery, overwriteRef.current, sessionRef.current?.bridge);
        setCheckedIds(prev => {
            const next = new Set(prev);
            if (ev.eligible) next.add(row.id);
            else next.delete(row.id);
            syncCache(sourceRef.current, { checkedIds: [...next] });
            return next;
        });
    }, [gallery, syncCache]);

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

    const counts = useMemo(() => {
        let eligible = 0;
        let pending = 0;
        let skipped = 0;
        evaluatedRows.forEach(item => {
            if (item.bucket === 'eligible') eligible += 1;
            else if (item.bucket === 'pending') pending += 1;
            else skipped += 1;
        });
        return { total: evaluatedRows.length, eligible, pending, skipped };
    }, [evaluatedRows]);

    const filteredRows = useMemo(() => {
        if (filter === 'all') return evaluatedRows;
        return evaluatedRows.filter(item => item.bucket === filter);
    }, [evaluatedRows, filter]);

    const eligibleIds = useMemo(
        () => evaluatedRows.filter(item => item.eligible).map(item => item.row.id),
        [evaluatedRows]
    );

    const visibleEligibleIds = useMemo(
        () => filteredRows.filter(item => item.eligible).map(item => item.row.id),
        [filteredRows]
    );

    const selectedEligibleIds = useMemo(
        () => eligibleIds.filter(id => checkedIds.has(id)),
        [eligibleIds, checkedIds]
    );

    const visibleSelectedEligibleIds = useMemo(
        () => visibleEligibleIds.filter(id => checkedIds.has(id)),
        [visibleEligibleIds, checkedIds]
    );

    const allVisibleEligibleSelected = visibleEligibleIds.length > 0
        && visibleSelectedEligibleIds.length === visibleEligibleIds.length;
    const someVisibleEligibleSelected = visibleSelectedEligibleIds.length > 0 && !allVisibleEligibleSelected;

    const handleToggleAllVisible = nextChecked => {
        setCheckedIds(prev => {
            const next = new Set(prev);
            if (nextChecked) {
                visibleEligibleIds.forEach(id => next.add(id));
            } else {
                visibleEligibleIds.forEach(id => next.delete(id));
            }
            syncCache(sourceRef.current, { checkedIds: [...next] });
            return next;
        });
    };

    const handleToggleRow = (rowId, nextChecked) => {
        setCheckedIds(prev => {
            const next = new Set(prev);
            if (nextChecked) next.add(rowId);
            else next.delete(rowId);
            syncCache(sourceRef.current, { checkedIds: [...next] });
            return next;
        });
    };

    const handleApply = async () => {
        const curSession = sessionRef.current;
        if (!curSession || busy || loading || finished) return;

        clearHoverPreview();

        const currentIds = getMatchingIds();
        const currentOpts = getMatchOptions();
        const optionsChanged = JSON.stringify(currentOpts) !== JSON.stringify(previewMetaRef.current.options);
        if (currentIds.join(',') !== previewMetaRef.current.ids.join(',') || optionsChanged) {
            sourceCacheRef.current[sourceRef.current] = null;
            await runScan({ force: true });
            if (sessionRef.current?.id === curSession.id) {
                setBanner({
                    text: optionsChanged
                        ? '匹配规则已更新，请确认结果后再应用。'
                        : sourceRef.current === 'media'
                            ? '所选图片已变更，请确认结果后再应用。'
                            : '产品画廊已变更，请确认结果后再应用。',
                    tone: 'warn',
                });
            }
            return;
        }

        if (curSession.bridge?.hasActiveInlineEdit?.()) {
            setBanner({ text: '请先完成当前的变体行内编辑，再批量应用封面。', tone: 'error' });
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
        setApplyProgress({ done: 0, total: selections.length });
        setBanner({ text: '', tone: 'info' });
        curSession.bridge?.lockEditor?.(true);

        let saved = 0;
        let failed = 0;
        let processed = 0;
        let requestError = '';
        const nextResults = {};
        const nextSavedCovers = {};

        try {
            for (let start = 0; start < selections.length; start += 20) {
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
                setApplyProgress({ done: processed, total: selections.length });
                setRowResults({ ...nextResults });
                setSavedCovers({ ...nextSavedCovers });
            }
        } catch (error) {
            requestError = error?.message || '请求失败，请重新识别后重试。';
        } finally {
            curSession.bridge?.lockEditor?.(false);
            sourceCacheRef.current = { gallery: null, media: null };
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
            setApplyProgress(null);
            setFinished(true);
            const hasFailure = Boolean(requestError) || failed > 0 || unprocessed > 0;
            setBanner({
                text: `已保存 ${saved} 个封面${failed + unprocessed ? `，${failed + unprocessed} 个未应用` : ''}。${requestError}`,
                tone: hasFailure ? 'error' : 'success',
            });
        }
    };

    const galleryLiveCount = useMemo(() => {
        if (!open) return 0;
        if (source === 'gallery' && gallery.length > 0) return gallery.length;
        return session?.bridge?.getGalleryIds?.().length || 0;
    }, [open, source, gallery.length, session]);

    const sourceTabs = useMemo(() => [
        {
            value: 'gallery',
            label: galleryLiveCount > 0 ? `产品画廊 (${galleryLiveCount})` : '产品画廊',
            icon: <Images size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: busy || pickingMedia,
        },
        {
            value: 'media',
            label: mediaImages.length > 0 ? `媒体库选图 (${mediaImages.length})` : '媒体库选图',
            icon: <FolderOpen size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: busy || pickingMedia,
        },
    ], [busy, pickingMedia, galleryLiveCount, mediaImages.length]);

    const attributeItems = useMemo(
        () => attributes.map(item => ({ value: item.id, label: item.label })),
        [attributes]
    );

    const attributePlaceholder = attributeStatus === 'loading'
        ? '加载属性…'
        : attributeStatus === 'error'
            ? '加载失败'
            : '暂无可用属性';

    const showMediaStrip = source === 'media' && mediaImages.length > 0;
    const showProgress = busy && applyProgress && applyProgress.total > 0;
    const progressPercent = showProgress
        ? Math.min(100, Math.round((applyProgress.done / applyProgress.total) * 100))
        : 0;
    const showBanner = Boolean(banner.text) || showProgress;

    const filterItems = useMemo(() => [
        { id: 'all', label: '全部', count: counts.total },
        { id: 'eligible', label: '可应用', count: counts.eligible },
        { id: 'pending', label: '待选图', count: counts.pending },
        { id: 'skipped', label: '已跳过', count: counts.skipped },
    ], [counts]);

    const trimmedSep = String(separator || '').trim();

    return (
        <>
            <WcModalDialog
                open={open}
                onRequestClose={handleClose}
                title="匹配变体封面"
                size="xl"
                busy={busy || pickingMedia}
                inert={pickingMedia}
                modal={!pickingMedia}
                id="oyiso-vim-modal"
                bodyClassName="oyiso-wc-modal-body--flex oyiso-wc-vim-body"
                footer={(
                    <>
                        <span className="oyiso-wc-modal-footer-meta">
                            {!finished && !loading && rows.length > 0
                                ? `已选择 ${selectedEligibleIds.length} / ${rows.length} 个变体`
                                : ''}
                        </span>
                        {finished ? (
                            <>
                                <button
                                    type="button"
                                    className="oyiso-wc-btn"
                                    disabled={loading || busy}
                                    onClick={() => runScan({ force: true })}
                                >
                                    <RefreshCw size={13.5} strokeWidth={2} aria-hidden="true" />
                                    继续匹配
                                </button>
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                                    disabled={busy}
                                    onClick={handleClose}
                                >
                                    完成
                                </button>
                            </>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    className="oyiso-wc-btn"
                                    disabled={busy}
                                    onClick={handleClose}
                                >
                                    取消
                                </button>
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
                            </>
                        )}
                    </>
                )}
            >
                <div className="oyiso-wc-vim-toolbar">
                    <div className="oyiso-wc-vim-bar">
                        <SettingsSegmentedControl
                            items={sourceTabs}
                            value={source}
                            onValueChange={handleSourceChange}
                            ariaLabel="匹配图片来源"
                        />

                        {source === 'media' ? (
                            <div className="oyiso-wc-vim-media-actions">
                                <button
                                    ref={selectMediaBtnRef}
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm"
                                    disabled={loading || busy}
                                    onClick={handleSelectMedia}
                                >
                                    <FolderOpen size={13.5} strokeWidth={2} aria-hidden="true" />
                                    {mediaImages.length ? '增删图片' : '选择图片'}
                                </button>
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
                        ) : null}

                        <div className="oyiso-wc-vim-bar-end">
                            <button
                                type="button"
                                className="oyiso-wc-btn oyiso-wc-btn--sm"
                                disabled={loading || busy || (source === 'media' && !mediaImages.length)}
                                onClick={() => runScan({ force: true })}
                            >
                                <RefreshCw size={13} strokeWidth={2} className={loading ? 'oyiso-wc-spinner' : undefined} aria-hidden="true" />
                                重新识别
                            </button>
                        </div>
                    </div>

                    <div className={joinClasses('oyiso-wc-collapsible', showMediaStrip && 'is-open')} aria-hidden={!showMediaStrip}>
                        <div className="oyiso-wc-collapsible-clip">
                            <div className="oyiso-wc-vim-media-strip">
                                <ul className="oyiso-wc-vim-thumbs" aria-label="用于匹配的所选图片">
                                    {mediaImages.map(item => (
                                        <li key={item.id} className="oyiso-wc-vim-thumb-chip">
                                            <ImageThumb
                                                url={item.url}
                                                previewUrl={item.preview_url || item.url}
                                                alt={item.filename}
                                                placeholderLabel={item.filename}
                                                size="sm"
                                                onPreviewEnter={showHoverPreview}
                                                onPreviewLeave={clearHoverPreview}
                                            />
                                            <button
                                                type="button"
                                                className="oyiso-wc-vim-thumb-remove"
                                                aria-label={`移除 ${item.filename}`}
                                                disabled={loading || busy}
                                                tabIndex={showMediaStrip ? undefined : -1}
                                                onClick={() => handleRemoveMediaImage(item.id)}
                                            >
                                                <X size={10} strokeWidth={2.5} aria-hidden="true" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </div>

                    <div className="oyiso-wc-vim-controls">
                        <div className="oyiso-wc-vim-controls-group">
                            <div className="oyiso-wc-vim-attr-field">
                                <span id="oyiso-vim-attribute-label" className="oyiso-wc-vim-attr-label">匹配属性</span>
                                <WcSelect
                                    id="oyiso-vim-attribute"
                                    aria-label="匹配属性"
                                    items={attributeItems}
                                    value={attribute}
                                    placeholder={attributePlaceholder}
                                    disabled={loading || busy || !attributeItems.length}
                                    onValueChange={handleAttributeChange}
                                />
                            </div>

                            <label className={joinClasses('oyiso-wc-checkbox-label', (loading || busy || finished) && 'is-disabled')}>
                                <WcCheckbox
                                    checked={overwrite}
                                    disabled={loading || busy || finished}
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
                                <span>多口味拆分</span>
                            </label>
                        </div>

                        {rows.length > 0 && !loading ? (
                            <div className="oyiso-wc-vim-filters" role="group" aria-label="按匹配状态筛选">
                                {filterItems.map(item => {
                                    const active = filter === item.id;
                                    const disabledFilter = item.count === 0 && !active;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className={joinClasses(
                                                'oyiso-wc-vim-filter-pill',
                                                active && 'is-active',
                                                item.id === 'pending' && item.count > 0 && 'is-attention'
                                            )}
                                            aria-pressed={active}
                                            disabled={disabledFilter}
                                            onClick={() => setFilter(item.id)}
                                        >
                                            <span>{item.label}</span>
                                            <span className="oyiso-wc-vim-filter-count">{item.count}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : null}
                    </div>

                    <div className={joinClasses('oyiso-wc-collapsible', multiFlavor && 'is-open')} aria-hidden={!multiFlavor}>
                        <div className="oyiso-wc-collapsible-clip">
                            <div className="oyiso-wc-vim-sep-bar">
                                <label className="oyiso-wc-vim-sep-label" htmlFor="oyiso-vim-separator">
                                    <span>分隔符</span>
                                    <span className="oyiso-wc-vim-sep-input-wrap">
                                        <input
                                            id="oyiso-vim-separator"
                                            type="text"
                                            className="oyiso-wc-input"
                                            value={separator}
                                            placeholder="留空按预设"
                                            autoComplete="off"
                                            disabled={!multiFlavor || loading || busy}
                                            tabIndex={multiFlavor ? undefined : -1}
                                            aria-invalid={separatorInvalidAll ? 'true' : 'false'}
                                            onChange={event => {
                                                const val = event.target.value;
                                                setSeparator(val);
                                                separatorRef.current = val;
                                            }}
                                            onBlur={() => {
                                                if (!multiFlavor) return;
                                                const trimmed = String(separatorRef.current || '').trim();
                                                if (trimmed !== previewMetaRef.current.options.separator) {
                                                    sourceCacheRef.current = { gallery: null, media: null };
                                                    runScan({ separator: trimmed, force: true });
                                                }
                                            }}
                                            onKeyDown={event => {
                                                if (event.key === 'Enter') {
                                                    event.preventDefault();
                                                    sourceCacheRef.current = { gallery: null, media: null };
                                                    runScan({ force: true });
                                                }
                                            }}
                                        />
                                        {separator ? (
                                            <button
                                                type="button"
                                                className="oyiso-wc-search-clear"
                                                aria-label="清空分隔符"
                                                tabIndex={multiFlavor ? undefined : -1}
                                                disabled={loading || busy}
                                                onClick={() => applySeparatorValue('')}
                                            >
                                                <X size={12} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        ) : null}
                                    </span>
                                </label>
                                <div className="oyiso-wc-vim-sep-presets" role="group" aria-label="快捷分隔符">
                                    {PRESET_SEPARATORS.map(sym => {
                                        const isActive = trimmedSep === sym;
                                        return (
                                            <button
                                                key={sym}
                                                type="button"
                                                className={joinClasses('oyiso-wc-vim-sep-chip', isActive && 'is-active')}
                                                disabled={!multiFlavor || loading || busy}
                                                tabIndex={multiFlavor ? undefined : -1}
                                                onClick={() => applySeparatorValue(isActive ? '' : sym)}
                                            >
                                                {sym}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className={joinClasses('oyiso-wc-collapsible', showBanner && 'is-open')} aria-hidden={!showBanner}>
                    <div className="oyiso-wc-collapsible-clip">
                        {showProgress ? (
                            <div className="oyiso-wc-vim-progress" role="status" aria-live="polite">
                                <div className="oyiso-wc-vim-progress-meta">
                                    <span className="oyiso-wc-vim-progress-label">
                                        <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        正在保存封面…
                                    </span>
                                    <span className="oyiso-wc-vim-progress-count">
                                        {applyProgress.done} / {applyProgress.total} ({progressPercent}%)
                                    </span>
                                </div>
                                <div className="oyiso-wc-split-track">
                                    <div className="oyiso-wc-split-bar" style={{ width: `${progressPercent}%` }} />
                                </div>
                            </div>
                        ) : (
                            <div
                                className={joinClasses('oyiso-wc-vim-banner', `is-${banner.tone}`)}
                                role="status"
                                aria-live="polite"
                            >
                                {banner.tone === 'success' ? (
                                    <CircleCheck size={15} strokeWidth={2} aria-hidden="true" />
                                ) : banner.tone === 'error' || banner.tone === 'warn' ? (
                                    <CircleAlert size={15} strokeWidth={2} aria-hidden="true" />
                                ) : null}
                                <span>{banner.text}</span>
                            </div>
                        )}
                    </div>
                </div>

                <OverlayScrollBox
                    className="oyiso-wc-vim-table-box"
                    viewportClassName="oyiso-wc-vim-table-viewport"
                >
                    {!evaluatedRows.length ? (
                        <div className="oyiso-wc-vim-empty-state" role="status" aria-live="polite">
                            {emptyState.kind === 'loading' ? (
                                <>
                                    <span className="oyiso-wc-vim-empty-icon is-loading" aria-hidden="true">
                                        <LoaderCircle size={20} strokeWidth={2} className="oyiso-wc-spinner" />
                                    </span>
                                    <strong>{emptyState.title || '正在识别变体封面…'}</strong>
                                </>
                            ) : (
                                <>
                                    <span
                                        className={joinClasses(
                                            'oyiso-wc-vim-empty-icon',
                                            emptyState.kind === 'error' && 'is-error'
                                        )}
                                        aria-hidden="true"
                                    >
                                        {emptyState.kind === 'media-empty' ? (
                                            <FolderOpen size={20} strokeWidth={1.8} />
                                        ) : emptyState.kind === 'gallery-empty' ? (
                                            <Images size={20} strokeWidth={1.8} />
                                        ) : (
                                            <CircleAlert size={20} strokeWidth={1.8} />
                                        )}
                                    </span>
                                    <strong>{emptyState.title || '暂无匹配数据'}</strong>
                                    {emptyState.description ? <p>{emptyState.description}</p> : null}
                                    <div className="oyiso-wc-vim-empty-actions">
                                        {emptyState.kind === 'media-empty' ? (
                                            <button
                                                type="button"
                                                className="oyiso-wc-btn oyiso-wc-btn--sm"
                                                disabled={busy}
                                                onClick={handleSelectMedia}
                                            >
                                                <FolderOpen size={13.5} strokeWidth={2} aria-hidden="true" />
                                                打开媒体库选图
                                            </button>
                                        ) : null}
                                        {emptyState.kind === 'gallery-empty' ? (
                                            <>
                                                <button
                                                    type="button"
                                                    className="oyiso-wc-btn oyiso-wc-btn--sm"
                                                    disabled={busy}
                                                    onClick={() => handleSourceChange('media')}
                                                >
                                                    <FolderOpen size={13.5} strokeWidth={2} aria-hidden="true" />
                                                    切换至媒体库选图
                                                </button>
                                                <button
                                                    type="button"
                                                    className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-wc-btn--ghost"
                                                    disabled={busy}
                                                    onClick={() => runScan({ force: true })}
                                                >
                                                    <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
                                                    重新检查
                                                </button>
                                            </>
                                        ) : null}
                                        {emptyState.kind === 'error' ? (
                                            <button
                                                type="button"
                                                className="oyiso-wc-btn oyiso-wc-btn--sm"
                                                disabled={busy}
                                                onClick={() => runScan({ force: true })}
                                            >
                                                <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
                                                重试
                                            </button>
                                        ) : null}
                                    </div>
                                </>
                            )}
                        </div>
                    ) : !filteredRows.length ? (
                        <div className="oyiso-wc-vim-empty-state" role="status" aria-live="polite">
                            <span className="oyiso-wc-vim-empty-icon is-success" aria-hidden="true">
                                <CircleCheck size={20} strokeWidth={1.9} />
                            </span>
                            <strong>{filter === 'pending' ? '没有待选图的变体' : '当前筛选下暂无变体'}</strong>
                            <div className="oyiso-wc-vim-empty-actions">
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm"
                                    onClick={() => setFilter('all')}
                                >
                                    查看全部 ({counts.total})
                                </button>
                            </div>
                        </div>
                    ) : (
                        <table className="oyiso-wc-vim-table" aria-busy={loading ? 'true' : 'false'}>
                            <colgroup>
                                <col className="oyiso-wc-vim-col-check" />
                                <col className="oyiso-wc-vim-col-name" />
                                <col className="oyiso-wc-vim-col-current" />
                                <col className="oyiso-wc-vim-col-target" />
                            </colgroup>
                            <thead>
                                <tr>
                                    <th className="oyiso-wc-vim-check-col" scope="col">
                                        <WcCheckbox
                                            aria-label="选择当前列表全部可应用的变体"
                                            checked={allVisibleEligibleSelected}
                                            indeterminate={someVisibleEligibleSelected}
                                            disabled={!visibleEligibleIds.length || loading || busy || finished}
                                            onCheckedChange={next => handleToggleAllVisible(Boolean(next))}
                                        />
                                    </th>
                                    <th scope="col">变体</th>
                                    <th scope="col">当前封面</th>
                                    <th scope="col">目标封面</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRows.map(({ row, targetId, target, eligible, tone, status }) => {
                                    const resultInfo = rowResults[row.id];
                                    const isChecked = eligible && checkedIds.has(row.id);
                                    const displayCover = savedCovers[row.id] || row.current_image_url;
                                    const displayPreviewCover = savedCovers[row.id]
                                        ? (target?.preview_url || savedCovers[row.id])
                                        : (row.current_image_preview_url || row.current_image_url);
                                    const candidateIds = new Set(row.candidates.map(item => item.id));
                                    const groups = [
                                        { label: '推荐匹配', images: row.candidates.filter(item => !item.ambiguous) },
                                        { label: '可能匹配', images: row.candidates.filter(item => item.ambiguous) },
                                        {
                                            label: row.candidates.length ? '其他图片' : (source === 'media' ? '所选图片' : '产品画廊'),
                                            images: gallery.filter(item => !candidateIds.has(item.id)),
                                        },
                                    ];
                                    const badgeTone = resultInfo
                                        ? (resultInfo.error ? 'error' : 'success')
                                        : tone;
                                    const badgeText = resultInfo ? resultInfo.message : status;
                                    const canToggleRow = eligible && !loading && !busy && !finished;

                                    return (
                                        <tr
                                            key={row.id}
                                            data-variation-id={row.id}
                                            className={joinClasses(
                                                isChecked && !finished && 'is-selected',
                                                !eligible && !resultInfo && 'is-ineligible'
                                            )}
                                        >
                                            <td className="oyiso-wc-vim-check-col">
                                                <WcCheckbox
                                                    aria-label={`选择变体 #${row.id}`}
                                                    checked={isChecked}
                                                    disabled={!canToggleRow}
                                                    onCheckedChange={next => handleToggleRow(row.id, Boolean(next))}
                                                />
                                            </td>
                                            <td
                                                className={joinClasses('oyiso-wc-vim-name-cell', canToggleRow && 'is-clickable')}
                                                onClick={canToggleRow ? () => handleToggleRow(row.id, !isChecked) : undefined}
                                            >
                                                <strong className="oyiso-wc-vim-name">{row.label || `变体 #${row.id}`}</strong>
                                                <div className="oyiso-wc-vim-meta">
                                                    <span className="oyiso-wc-vim-id">#{row.id}</span>
                                                    <span className={joinClasses('oyiso-wc-vim-badge', `is-${badgeTone}`)}>
                                                        {resultInfo && !resultInfo.error ? (
                                                            <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                                                        ) : null}
                                                        {badgeText}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="oyiso-wc-vim-current-cell">
                                                <div className="oyiso-wc-vim-current-flow">
                                                    <ImageThumb
                                                        url={displayCover}
                                                        previewUrl={displayPreviewCover}
                                                        alt={row.label || `变体 #${row.id}`}
                                                        placeholderLabel={row.current_image_id ? '暂无预览' : '未设置封面'}
                                                        onPreviewEnter={displayCover ? showHoverPreview : undefined}
                                                        onPreviewLeave={displayCover ? clearHoverPreview : undefined}
                                                    />
                                                    <ArrowRight
                                                        size={14}
                                                        strokeWidth={1.8}
                                                        className={joinClasses(
                                                            'oyiso-wc-vim-arrow',
                                                            isChecked && 'is-active'
                                                        )}
                                                        aria-hidden="true"
                                                    />
                                                </div>
                                            </td>
                                            <td className="oyiso-wc-vim-target-cell">
                                                <CoverPicker
                                                    row={row}
                                                    targetId={targetId}
                                                    target={target}
                                                    groups={groups}
                                                    galleryCount={gallery.length}
                                                    disabled={loading || busy || finished}
                                                    onPick={handlePickChange}
                                                    onPreviewEnter={showHoverPreview}
                                                    onPreviewLeave={clearHoverPreview}
                                                />
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </OverlayScrollBox>
            </WcModalDialog>
            <ImageHoverPreview preview={hoverPreview} />
        </>
    );
}
