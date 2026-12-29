import { createRoot, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import {
    ArrowDown,
    ArrowUp,
    BetweenHorizontalEnd,
    Check,
    ChevronDown,
    Copy,
    ExternalLink,
    LoaderCircle,
    Package,
    Plus,
    RotateCcw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import {
    SettingsInput,
    SettingsSelect,
    SettingsTooltip,
    SettingsTooltipProvider,
} from '../../../admin/ui/form-controls';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';

const PLACEMENT_OPTIONS = [
    { value: 'smart_inline', label: '智能穿插' },
    { value: 'after_content', label: '文章末尾' },
    { value: 'before_content', label: '文章开头' },
    { value: 'after_first_p', label: '首段之后' },
    { value: 'manual_only', label: '仅短代码' },
];

const SORT_OPTIONS = [
    { value: 'alpha_asc', label: '名称 A → Z' },
    { value: 'alpha_desc', label: '名称 Z → A' },
    { value: 'date_desc', label: '最新发布' },
    { value: 'price_asc', label: '价格从低到高' },
    { value: 'price_desc', label: '价格从高到低' },
];

const STOCK_FILTER_OPTIONS = [
    { value: '', label: '全部' },
    { value: 'instock', label: '仅有货' },
    { value: 'outofstock', label: '仅缺货' },
];

const TYPE_FILTER_OPTIONS = [
    { value: '', label: '全部类型' },
    { value: 'simple', label: '简单商品' },
    { value: 'variable', label: '可变商品' },
];

function serializePayload(placement, sectionTitle, items) {
    return JSON.stringify({
        placement,
        section_title: sectionTitle,
        items: items.map(item => ({
            product_id: Number(item.product_id) || 0,
            variation_id: Number(item.variation_id) || 0,
            badge: String(item.badge || '').trim(),
        })),
    });
}

export function buildItemShortcode(item) {
    const pid = Number(item?.product_id) || 0;
    const vid = Number(item?.variation_id) || 0;
    const badge = String(item?.badge || '').replace(/[\[\]"]/g, '').trim().slice(0, 24);
    if (!pid && !vid) return '[oyiso_product_cards]';
    const parts = ['oyiso_product_cards'];
    if (pid > 0) parts.push(`id="${pid}"`);
    if (vid > 0) parts.push(`variation="${vid}"`);
    if (badge) parts.push(`badge="${badge}"`);
    return `[${parts.join(' ')}]`;
}

export function insertShortcodeIntoEditor(shortcode, hintItems = null) {
    const code = String(shortcode || '').trim();
    if (!code) return false;

    // 1. Oyiso Post Editor (visual card preview node)
    if (typeof window.oyisoPostEditorApi?.insertProductCardShortcode === 'function') {
        const ok = window.oyisoPostEditorApi.insertProductCardShortcode(code, hintItems);
        if (ok !== false) return true;
    }

    // 2. Gutenberg Block Editor
    try {
        const blockEditor = window.wp?.data?.dispatch?.('core/block-editor');
        const createBlock = window.wp?.blocks?.createBlock;
        if (blockEditor && typeof blockEditor.insertBlocks === 'function' && typeof createBlock === 'function') {
            const block = createBlock('core/shortcode', { text: code });
            blockEditor.insertBlocks(block);
            return true;
        }
    } catch { /* fallback below */ }

    // 3. Classic TinyMCE visual mode
    try {
        const mce = window.tinymce?.get?.('content');
        if (mce && typeof mce.isHidden === 'function' && !mce.isHidden()) {
            mce.focus();
            mce.execCommand('mceInsertContent', false, `<p>${code}</p>`);
            return true;
        }
    } catch { /* fallback below */ }

    // 4. Classic / plain HTML textarea#content
    const textarea = document.getElementById('content');
    if (textarea && textarea.tagName === 'TEXTAREA') {
        const val = textarea.value || '';
        const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : val.length;
        const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
        const before = val.slice(0, start);
        const after = val.slice(end);
        const prefix = before && !before.endsWith('\n') ? '\n\n' : '';
        const suffix = after && !after.startsWith('\n') ? '\n\n' : '\n';
        const snippet = `${prefix}${code}${suffix}`;
        textarea.value = before + snippet + after;
        const nextPos = before.length + snippet.length;
        try {
            textarea.focus();
            textarea.setSelectionRange(nextPos, nextPos);
        } catch { /* ignore focus errors in headless DOM */ }
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        textarea.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    return false;
}

export function insertShortcodesIntoEditor(entries) {
    const valid = (Array.isArray(entries) ? entries : [])
        .map(entry => ({
            shortcode: String(entry?.shortcode || '').trim(),
            hintItems: Array.isArray(entry?.hintItems) ? entry.hintItems : null,
        }))
        .filter(entry => entry.shortcode);
    if (valid.length === 0) return false;
    if (valid.length === 1) {
        return insertShortcodeIntoEditor(valid[0].shortcode, valid[0].hintItems);
    }

    // 1. Oyiso Post Editor (batch insert independent visual card blocks)
    if (typeof window.oyisoPostEditorApi?.insertProductCardShortcodes === 'function') {
        const ok = window.oyisoPostEditorApi.insertProductCardShortcodes(valid);
        if (ok !== false) return true;
    }

    // 2. Gutenberg Block Editor (one core/shortcode block per product)
    try {
        const blockEditor = window.wp?.data?.dispatch?.('core/block-editor');
        const createBlock = window.wp?.blocks?.createBlock;
        if (blockEditor && typeof blockEditor.insertBlocks === 'function' && typeof createBlock === 'function') {
            const blocks = valid.map(entry => createBlock('core/shortcode', { text: entry.shortcode }));
            blockEditor.insertBlocks(blocks);
            return true;
        }
    } catch { /* fallback below */ }

    // 3. Classic TinyMCE visual mode
    try {
        const mce = window.tinymce?.get?.('content');
        if (mce && typeof mce.isHidden === 'function' && !mce.isHidden()) {
            mce.focus();
            mce.execCommand('mceInsertContent', false, valid.map(entry => `<p>${entry.shortcode}</p>`).join('\n'));
            return true;
        }
    } catch { /* fallback below */ }

    // 4. Plain textarea#content
    return insertShortcodeIntoEditor(valid.map(entry => entry.shortcode).join('\n\n'));
}

async function copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch { /* fallback below */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); }
    return ok;
}

function StockStatusBadge({ inStock, stockStatus, compact = false }) {
    const status = stockStatus === 'onbackorder'
        ? 'onbackorder'
        : (inStock ? 'instock' : 'outofstock');
    const cls = status === 'instock'
        ? 'is-in'
        : (status === 'onbackorder' ? 'is-backorder' : 'is-out');
    const label = status === 'instock'
        ? '有货'
        : (status === 'onbackorder' ? '可预订' : '缺货');
    return (
        <span className={`oyiso-ppc-mb-stock ${cls}${compact ? ' is-sm' : ''}`}>
            {label}
        </span>
    );
}

export function PostProductCardsMetaboxApp({ config = {}, hiddenInput }) {
    const maxItems = Number(config.maxItems) || 12;
    const [items, setItems] = useState(() => (Array.isArray(config.items) ? config.items : []));
    const [placement, setPlacement] = useState(() => String(config.placement || 'default'));
    const [sectionTitle, setSectionTitle] = useState(() => String(config.sectionTitle || ''));
    const [pickerOpen, setPickerOpen] = useState(false);
    const [popupEl, setPopupEl] = useState(null);
    const [query, setQuery] = useState('');
    const [stockFilter, setStockFilter] = useState('');
    const [typeFilter, setTypeFilter] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('');
    const [brandFilter, setBrandFilter] = useState('');
    const [sortBy, setSortBy] = useState('alpha_asc');
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [searchError, setSearchError] = useState('');
    const [loadMoreError, setLoadMoreError] = useState('');
    const [results, setResults] = useState([]);
    const [page, setPage] = useState(1);
    const [totalCount, setTotalCount] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loadedFilterKey, setLoadedFilterKey] = useState(null);
    const [expandedProductIds, setExpandedProductIds] = useState(() => new Set());
    const [copiedCode, setCopiedCode] = useState(false);
    const [insertedKey, setInsertedKey] = useState('');

    const searchInputRef = useRef(null);
    const resultsViewportRef = useRef(null);
    const requestSeqRef = useRef(0);
    const abortRef = useRef(null);
    const inFlightKeyRef = useRef(null);
    const errorKeyRef = useRef(null);
    const prevQueryRef = useRef('');
    const debounceRef = useRef(0);
    const insertFlashRef = useRef(0);
    const loadingMoreRef = useRef(false);

    const placementSelectItems = useMemo(() => [
        { value: 'default', label: `跟随全局（${config.globalPlacementLabel || '智能穿插'}）` },
        ...PLACEMENT_OPTIONS,
    ], [config.globalPlacementLabel]);

    const categorySelectItems = useMemo(() => {
        const raw = Array.isArray(config.categories) ? config.categories : [];
        if (raw.length === 0) return [];
        return [
            { value: '', label: '全部分类' },
            ...raw.map(c => {
                const indent = c.depth > 0 ? `${'— '.repeat(Math.min(3, Number(c.depth) || 0))}` : '';
                const countSuffix = typeof c.count === 'number' ? ` (${c.count})` : '';
                return { value: String(c.id), label: `${indent}${c.name}${countSuffix}` };
            }),
        ];
    }, [config.categories]);

    const brandSelectItems = useMemo(() => {
        const raw = Array.isArray(config.brands) ? config.brands : [];
        if (raw.length === 0) return [];
        return [
            { value: '', label: '全部品牌' },
            ...raw.map(b => ({
                value: String(b.id),
                label: typeof b.count === 'number' ? `${b.name} (${b.count})` : b.name,
            })),
        ];
    }, [config.brands]);

    const selectedKeys = useMemo(() => {
        const set = new Set();
        items.forEach(it => set.add(`${Number(it.product_id) || 0}:${Number(it.variation_id) || 0}`));
        return set;
    }, [items]);

    // Sync hidden input & notify Oyiso Post Editor live previews on every state update
    useEffect(() => {
        const nextVal = serializePayload(placement, sectionTitle, items);
        window.oyisoPostProductCardsItems = items;
        if (hiddenInput && hiddenInput.value !== nextVal) {
            hiddenInput.value = nextVal;
            hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
            hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        window.dispatchEvent(new CustomEvent('oyiso:ppc-meta-updated', {
            detail: { payload: nextVal, placement, sectionTitle, items },
        }));
    }, [hiddenInput, placement, sectionTitle, items]);

    useEffect(() => () => {
        if (insertFlashRef.current) window.clearTimeout(insertFlashRef.current);
        if (debounceRef.current) window.clearTimeout(debounceRef.current);
        abortRef.current?.abort?.();
    }, []);

    const normalizedQuery = query.trim();
    const activeFilters = useMemo(() => ({
        q: normalizedQuery,
        stock: stockFilter,
        type: typeFilter,
        category: categoryFilter,
        brand: brandFilter,
        sort: sortBy,
    }), [normalizedQuery, stockFilter, typeFilter, categoryFilter, brandFilter, sortBy]);
    const activeFilterKey = useMemo(() => JSON.stringify(activeFilters), [activeFilters]);

    const fetchProducts = useCallback(async (params, targetPage = 1, { append = false } = {}) => {
        if (!config.ajaxUrl || !config.searchAction || !config.searchNonce) return;
        const reqParams = {
            q: String(params?.q || '').trim(),
            stock: String(params?.stock || ''),
            type: String(params?.type || ''),
            category: String(params?.category || ''),
            brand: String(params?.brand || ''),
            sort: String(params?.sort || 'alpha_asc'),
        };
        const reqKey = JSON.stringify(reqParams);
        const nextPage = Math.max(1, Number(targetPage) || 1);

        if (append && loadingMoreRef.current) return;

        if (!append) {
            abortRef.current?.abort?.();
            inFlightKeyRef.current = reqKey;
            errorKeyRef.current = null;
            loadingMoreRef.current = false;
            setLoadingMore(false);
            setLoadMoreError('');
            setLoading(true);
            setSearchError('');
        } else {
            loadingMoreRef.current = true;
            setLoadingMore(true);
            setLoadMoreError('');
        }

        const seq = ++requestSeqRef.current;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        if (!append) {
            abortRef.current = controller;
        }

        try {
            const url = new URL(config.ajaxUrl, window.location.origin);
            url.searchParams.set('action', config.searchAction);
            url.searchParams.set('nonce', config.searchNonce);
            url.searchParams.set('page', String(nextPage));
            url.searchParams.set('per_page', '20');
            if (reqParams.q) url.searchParams.set('q', reqParams.q);
            if (reqParams.stock) url.searchParams.set('stock', reqParams.stock);
            if (reqParams.type) url.searchParams.set('type', reqParams.type);
            if (reqParams.category) url.searchParams.set('category', reqParams.category);
            if (reqParams.brand) url.searchParams.set('brand', reqParams.brand);
            if (reqParams.sort && reqParams.sort !== 'alpha_asc') url.searchParams.set('sort', reqParams.sort);

            const fetchOpts = { credentials: 'same-origin', cache: 'no-store' };
            if (controller) fetchOpts.signal = controller.signal;
            const res = await fetch(url.toString(), fetchOpts);
            const json = await res.json().catch(() => null);
            if (seq !== requestSeqRef.current) return;

            if (res.ok && json?.success && Array.isArray(json.data?.products)) {
                const incoming = json.data.products;
                const serverPage = Number(json.data.page) || nextPage;
                const serverHasMore = Boolean(json.data.hasMore);
                const serverTotal = typeof json.data.total === 'number' ? json.data.total : null;

                if (append) {
                    setResults(prev => {
                        const seen = new Set(prev.map(p => Number(p.id)));
                        const merged = prev.slice();
                        incoming.forEach(p => {
                            const id = Number(p.id);
                            if (!seen.has(id)) {
                                seen.add(id);
                                merged.push(p);
                            }
                        });
                        if (serverTotal === null) setTotalCount(merged.length);
                        return merged;
                    });
                } else {
                    setResults(incoming);
                    if (serverTotal === null) setTotalCount(incoming.length);
                    if (resultsViewportRef.current) {
                        resultsViewportRef.current.scrollTop = 0;
                    }
                }

                setPage(serverPage);
                setHasMore(serverHasMore);
                if (serverTotal !== null) setTotalCount(serverTotal);
                setLoadedFilterKey(reqKey);
            } else if (append) {
                setLoadMoreError(json?.data?.message || '加载更多失败，请重试。');
            } else {
                errorKeyRef.current = reqKey;
                setSearchError(json?.data?.message || '商品搜索失败，请重试。');
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            if (seq === requestSeqRef.current) {
                if (append) {
                    setLoadMoreError('网络异常，加载更多失败。');
                } else {
                    errorKeyRef.current = reqKey;
                    setSearchError('网络异常，商品搜索失败。');
                }
            }
        } finally {
            if (seq === requestSeqRef.current) {
                if (append) {
                    loadingMoreRef.current = false;
                    setLoadingMore(false);
                } else {
                    inFlightKeyRef.current = null;
                    setLoading(false);
                }
            }
        }
    }, [config.ajaxUrl, config.searchAction, config.searchNonce]);

    useEffect(() => {
        if (!pickerOpen) {
            errorKeyRef.current = null;
            return undefined;
        }
        if (loadedFilterKey === activeFilterKey || inFlightKeyRef.current === activeFilterKey) return undefined;
        if (searchError && errorKeyRef.current === activeFilterKey) return undefined;
        if (debounceRef.current) window.clearTimeout(debounceRef.current);

        const queryChanged = prevQueryRef.current !== normalizedQuery;
        prevQueryRef.current = normalizedQuery;
        const delay = loadedFilterKey === null || !queryChanged ? 0 : 220;

        debounceRef.current = window.setTimeout(() => {
            fetchProducts(activeFilters, 1, { append: false });
        }, delay);
        return () => {
            if (debounceRef.current) window.clearTimeout(debounceRef.current);
        };
    }, [pickerOpen, activeFilters, activeFilterKey, normalizedQuery, loadedFilterKey, searchError, fetchProducts]);

    const handleLoadMore = useCallback(() => {
        if (!hasMore || loading || loadingMoreRef.current) return;
        fetchProducts(activeFilters, page + 1, { append: true });
    }, [hasMore, loading, activeFilters, page, fetchProducts]);

    useEffect(() => {
        const vp = resultsViewportRef.current;
        if (!pickerOpen || !vp || !hasMore || loading || loadingMore || loadMoreError) return undefined;
        const onScroll = () => {
            if (!hasMore || loadingMoreRef.current) return;
            if (vp.clientHeight <= 0 || vp.scrollHeight <= vp.clientHeight) return;
            const remaining = vp.scrollHeight - vp.scrollTop - vp.clientHeight;
            if (remaining <= 80) {
                handleLoadMore();
            }
        };
        vp.addEventListener('scroll', onScroll, { passive: true });
        return () => vp.removeEventListener('scroll', onScroll);
    }, [pickerOpen, hasMore, loading, loadingMore, loadMoreError, results.length, handleLoadMore]);

    function addSelection(product, variation = null) {
        if (items.length >= maxItems) return;
        const pid = Number(product.id) || 0;
        const vid = variation ? Number(variation.id) || 0 : 0;
        const key = `${pid}:${vid}`;
        if (selectedKeys.has(key)) return;

        const nextItem = {
            product_id: pid,
            variation_id: vid,
            badge: '',
            type: product.type || 'simple',
            title: product.title || '',
            variationLabel: variation ? (variation.label || '') : '',
            sku: (variation && variation.sku) ? variation.sku : (product.sku || ''),
            priceText: variation ? (variation.priceText || product.priceText || '') : (product.priceText || ''),
            inStock: variation ? Boolean(variation.inStock) : Boolean(product.inStock),
            stockStatus: variation ? (variation.stockStatus || (variation.inStock ? 'instock' : 'outofstock')) : (product.stockStatus || (product.inStock ? 'instock' : 'outofstock')),
            thumb: (variation && variation.thumb) ? variation.thumb : (product.thumb || ''),
            parentSku: product.sku || '',
            parentPriceText: product.priceText || '',
            parentInStock: Boolean(product.inStock),
            parentStockStatus: product.stockStatus || (product.inStock ? 'instock' : 'outofstock'),
            parentThumb: product.thumb || '',
            permalink: product.permalink || '',
            variations: Array.isArray(product.variations) ? product.variations : [],
        };
        setItems(prev => [...prev, nextItem]);
    }

    function toggleSelection(product, variation = null) {
        const pid = Number(product.id) || 0;
        const vid = variation ? Number(variation.id) || 0 : 0;
        const key = `${pid}:${vid}`;
        if (selectedKeys.has(key)) {
            setItems(prev => prev.filter(it => `${Number(it.product_id) || 0}:${Number(it.variation_id) || 0}` !== key));
        } else {
            addSelection(product, variation);
        }
    }

    function resetFilters() {
        prevQueryRef.current = '';
        setQuery('');
        setStockFilter('');
        setTypeFilter('');
        setCategoryFilter('');
        setBrandFilter('');
        setSortBy('alpha_asc');
    }

    function removeItem(index) {
        setItems(prev => prev.filter((_, idx) => idx !== index));
    }

    function moveItem(index, delta) {
        setItems(prev => {
            const target = index + delta;
            if (target < 0 || target >= prev.length) return prev;
            const copy = prev.slice();
            const [moved] = copy.splice(index, 1);
            copy.splice(target, 0, moved);
            return copy;
        });
    }

    function updateItemBadge(index, nextBadge) {
        setItems(prev => prev.map((it, idx) => (idx === index ? { ...it, badge: nextBadge.slice(0, 24) } : it)));
    }

    function updateItemVariation(index, rawVariationId) {
        const nextVid = Number(rawVariationId) || 0;
        setItems(prev => {
            const current = prev[index];
            if (!current) return prev;
            const duplicate = prev.some((it, idx) => idx !== index && Number(it.product_id) === Number(current.product_id) && Number(it.variation_id) === nextVid);
            if (duplicate) return prev;
            const matchedVar = nextVid > 0
                ? (current.variations || []).find(v => Number(v.id) === nextVid) || null
                : null;
            return prev.map((it, idx) => {
                if (idx !== index) return it;
                return {
                    ...it,
                    variation_id: nextVid,
                    variationLabel: matchedVar ? matchedVar.label : '',
                    priceText: matchedVar ? matchedVar.priceText : (it.parentPriceText ?? it.priceText),
                    thumb: matchedVar && matchedVar.thumb ? matchedVar.thumb : (it.parentThumb || it.thumb),
                    inStock: matchedVar ? Boolean(matchedVar.inStock) : (it.parentInStock !== undefined ? Boolean(it.parentInStock) : it.inStock),
                    stockStatus: matchedVar
                        ? (matchedVar.stockStatus || (matchedVar.inStock ? 'instock' : 'outofstock'))
                        : (it.parentStockStatus || (it.parentInStock !== undefined ? (it.parentInStock ? 'instock' : 'outofstock') : it.stockStatus)),
                    sku: matchedVar && matchedVar.sku ? matchedVar.sku : (it.parentSku ?? it.sku),
                };
            });
        });
    }

    function toggleExpandVariations(productId) {
        setExpandedProductIds(prev => {
            const next = new Set(prev);
            if (next.has(productId)) next.delete(productId);
            else next.add(productId);
            return next;
        });
    }

    async function handleCopyShortcode() {
        const code = config.shortcode || '[oyiso_product_cards]';
        const ok = await copyToClipboard(code);
        if (ok) {
            setCopiedCode(true);
            window.setTimeout(() => setCopiedCode(false), 1800);
        }
    }

    function flashInserted(key) {
        setInsertedKey(key);
        if (insertFlashRef.current) window.clearTimeout(insertFlashRef.current);
        insertFlashRef.current = window.setTimeout(() => setInsertedKey(''), 1600);
    }

    async function handleInsertItem(item, idx) {
        const code = buildItemShortcode(item);
        const inserted = insertShortcodeIntoEditor(code, [item]);
        if (inserted) {
            flashInserted(`item-${idx}`);
        } else if (await copyToClipboard(code)) {
            flashInserted(`item-${idx}`);
        }
    }

    async function handleInsertAll() {
        if (items.length === 0) return;
        const entries = items.map(item => ({
            shortcode: buildItemShortcode(item),
            hintItems: [item],
        }));
        const inserted = insertShortcodesIntoEditor(entries);
        if (inserted) {
            flashInserted('all');
        } else if (await copyToClipboard(entries.map(e => e.shortcode).join('\n'))) {
            flashInserted('all');
        }
    }

    const reachedLimit = items.length >= maxItems;
    const isQueryPending = pickerOpen && (loading || (loadedFilterKey !== activeFilterKey && !(searchError && errorKeyRef.current === activeFilterKey)));
    const hasActiveFilters = Boolean(normalizedQuery || stockFilter || typeFilter || categoryFilter || brandFilter || sortBy !== 'alpha_asc');

    return (
        <SettingsTooltipProvider delay={260}>
            <div className="oyiso-ppc-mb" data-oyiso-ppc-metabox="ready">
                {/* Picker Trigger Bar */}
                <div className="oyiso-ppc-mb-picker-bar">
                    <button
                        type="button"
                        className="oyiso-ppc-mb-picker-btn"
                        aria-label="选择商品"
                        onClick={() => setPickerOpen(true)}
                    >
                        <Search size={14} strokeWidth={2} aria-hidden="true" />
                        <span>{reachedLimit ? `管理商品（已满 ${maxItems} 个）` : '搜索并选择商品…'}</span>
                    </button>
                    <span className="oyiso-ppc-mb-counter" aria-live="polite">
                        已选 <strong>{items.length}</strong> / {maxItems}
                    </span>
                </div>

                {/* Spacious Product Picker Modal */}
                <Dialog.Root open={pickerOpen} onOpenChange={setPickerOpen} modal={true}>
                    <Dialog.Portal>
                        <Dialog.Backdrop className="oyiso-ppc-modal-backdrop" />
                        <Dialog.Popup
                            ref={setPopupEl}
                            initialFocus={searchInputRef}
                            className="oyiso-ppc-modal-popup"
                            data-oyiso-ppc-modal="1"
                        >
                            <div className="oyiso-ppc-modal-header">
                                <div className="oyiso-ppc-modal-title-wrap">
                                    <Dialog.Title className="oyiso-ppc-modal-title">选择商品</Dialog.Title>
                                    <span className={`oyiso-ppc-modal-count-pill${reachedLimit ? ' is-full' : ''}`} aria-live="polite">
                                        已选 {items.length} / {maxItems}
                                    </span>
                                </div>
                                <Dialog.Close className="oyiso-ppc-modal-close" aria-label="关闭">
                                    <X size={16} strokeWidth={2} aria-hidden="true" />
                                </Dialog.Close>
                            </div>

                            <div className="oyiso-ppc-modal-toolbar">
                                <div className="oyiso-ppc-modal-search-row">
                                    <div className="oyiso-ppc-mb-search-box">
                                        <Search size={14} strokeWidth={2} className="oyiso-ppc-mb-search-icon" aria-hidden="true" />
                                        <SettingsInput
                                            ref={searchInputRef}
                                            type="text"
                                            className="oyiso-ppc-mb-search-input"
                                            placeholder="搜索商品名称、SKU 或商品 ID…"
                                            value={query}
                                            aria-label="搜索商品"
                                            onChange={e => setQuery(e.target.value)}
                                        />
                                        {loading ? (
                                            <LoaderCircle size={14} className="oyiso-ppc-mb-spin oyiso-ppc-mb-search-status" aria-hidden="true" />
                                        ) : query ? (
                                            <button
                                                type="button"
                                                className="oyiso-ppc-mb-search-clear"
                                                aria-label="清除搜索"
                                                onClick={() => setQuery('')}
                                            >
                                                <X size={13} aria-hidden="true" />
                                            </button>
                                        ) : null}
                                    </div>
                                    <SettingsSelect
                                        className="oyiso-ppc-modal-sort-select"
                                        items={SORT_OPTIONS}
                                        value={sortBy}
                                        container={popupEl}
                                        aria-label="排序方式"
                                        onValueChange={setSortBy}
                                    />
                                </div>

                                <div className="oyiso-ppc-modal-filters">
                                    <div className="oyiso-ppc-modal-seg" role="group" aria-label="按库存筛选">
                                        {STOCK_FILTER_OPTIONS.map(opt => (
                                            <button
                                                key={opt.value || 'all'}
                                                type="button"
                                                className="oyiso-ppc-modal-seg-btn"
                                                data-active={stockFilter === opt.value ? 'true' : undefined}
                                                aria-pressed={stockFilter === opt.value ? 'true' : 'false'}
                                                onClick={() => setStockFilter(opt.value)}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>

                                    <SettingsSelect
                                        className="oyiso-ppc-modal-filter-select"
                                        items={TYPE_FILTER_OPTIONS}
                                        value={typeFilter}
                                        container={popupEl}
                                        aria-label="按商品类型筛选"
                                        onValueChange={setTypeFilter}
                                    />

                                    {categorySelectItems.length > 0 ? (
                                        <SettingsSelect
                                            className="oyiso-ppc-modal-filter-select"
                                            items={categorySelectItems}
                                            value={categoryFilter}
                                            container={popupEl}
                                            searchable={categorySelectItems.length > 9}
                                            searchPlaceholder="搜索分类…"
                                            aria-label="按分类筛选"
                                            onValueChange={setCategoryFilter}
                                        />
                                    ) : null}

                                    {brandSelectItems.length > 0 ? (
                                        <SettingsSelect
                                            className="oyiso-ppc-modal-filter-select"
                                            items={brandSelectItems}
                                            value={brandFilter}
                                            container={popupEl}
                                            searchable={brandSelectItems.length > 9}
                                            searchPlaceholder="搜索品牌…"
                                            aria-label="按品牌筛选"
                                            onValueChange={setBrandFilter}
                                        />
                                    ) : null}

                                    <div className="oyiso-ppc-modal-filter-meta">
                                        {loadedFilterKey !== null && !searchError ? (
                                            <span className="oyiso-ppc-modal-total">共 {totalCount} 件</span>
                                        ) : null}
                                        {hasActiveFilters ? (
                                            <button
                                                type="button"
                                                className="oyiso-ppc-modal-reset-btn"
                                                onClick={resetFilters}
                                            >
                                                <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                                                <span>重置</span>
                                            </button>
                                        ) : null}
                                    </div>
                                </div>
                            </div>

                            <div className="oyiso-ppc-modal-body" role="region" aria-label="商品搜索结果">
                                {searchError ? (
                                    <div className="oyiso-ppc-mb-dropdown-empty is-error">
                                        <span>{searchError}</span>
                                        <button
                                            type="button"
                                            className="oyiso-ppc-mb-retry-btn"
                                            onClick={() => fetchProducts(activeFilters, 1, { append: false })}
                                        >
                                            重试
                                        </button>
                                    </div>
                                ) : isQueryPending && results.length === 0 ? (
                                    <div className="oyiso-ppc-mb-dropdown-empty">
                                        <LoaderCircle size={15} className="oyiso-ppc-mb-spin" aria-hidden="true" />
                                        <span>正在搜索商品…</span>
                                    </div>
                                ) : results.length === 0 ? (
                                    <div className="oyiso-ppc-mb-dropdown-empty">
                                        <span>未找到匹配的商品</span>
                                        {hasActiveFilters ? (
                                            <button
                                                type="button"
                                                className="oyiso-ppc-mb-retry-btn"
                                                onClick={resetFilters}
                                            >
                                                重置筛选
                                            </button>
                                        ) : null}
                                    </div>
                                ) : (
                                    <OverlayScrollBox
                                        className={`oyiso-ppc-modal-scroll${isQueryPending ? ' is-reloading' : ''}`}
                                        viewportClassName="oyiso-ppc-mb-results-viewport oyiso-ppc-modal-viewport"
                                        contentClassName="oyiso-ppc-mb-results-content oyiso-ppc-modal-content"
                                        viewportRef={resultsViewportRef}
                                    >
                                        {results.map(prod => {
                                            const isVariable = prod.type === 'variable' && Array.isArray(prod.variations) && prod.variations.length > 0;
                                            const parentAdded = selectedKeys.has(`${prod.id}:0`);
                                            const isExpanded = expandedProductIds.has(prod.id);
                                            const selectedVarCount = isVariable
                                                ? prod.variations.filter(v => selectedKeys.has(`${prod.id}:${v.id}`)).length
                                                : 0;
                                            return (
                                                <div key={prod.id} className="oyiso-ppc-mb-result-group">
                                                    <div className={`oyiso-ppc-mb-result-row${isVariable ? ' has-variations' : ''}${!prod.inStock ? ' is-oos' : ''}${parentAdded || selectedVarCount > 0 ? ' is-picked' : ''}`}>
                                                        <div className="oyiso-ppc-mb-thumb is-lg">
                                                            {prod.thumb ? <img src={prod.thumb} alt="" /> : <Package size={18} aria-hidden="true" />}
                                                        </div>
                                                        <div className="oyiso-ppc-mb-result-info">
                                                            <div className="oyiso-ppc-mb-result-head">
                                                                <span className="oyiso-ppc-mb-result-title">{prod.title}</span>
                                                                <StockStatusBadge inStock={prod.inStock} stockStatus={prod.stockStatus} compact />
                                                                {isVariable ? (
                                                                    <span className="oyiso-ppc-mb-tag">可变 · {prod.variationCount} 变体</span>
                                                                ) : null}
                                                            </div>
                                                            <div className="oyiso-ppc-mb-result-meta">
                                                                {prod.priceText ? <span className="oyiso-ppc-mb-price">{prod.priceText}</span> : null}
                                                                {prod.sku ? <span className="oyiso-ppc-mb-sku">SKU: {prod.sku}</span> : null}
                                                                {Array.isArray(prod.categories) && prod.categories.length > 0 ? (
                                                                    <span className="oyiso-ppc-mb-cats">{prod.categories.join(' / ')}</span>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                        <div className="oyiso-ppc-mb-result-actions">
                                                            {isVariable ? (
                                                                <button
                                                                    type="button"
                                                                    className={`oyiso-ppc-mb-mini-btn ${isExpanded ? 'is-active' : ''}`}
                                                                    onClick={() => toggleExpandVariations(prod.id)}
                                                                >
                                                                    {selectedVarCount > 0 ? `选变体 (${selectedVarCount})` : '选变体'}
                                                                    <ChevronDown size={12} className={`oyiso-ppc-mb-chev ${isExpanded ? 'is-open' : ''}`} aria-hidden="true" />
                                                                </button>
                                                            ) : null}
                                                            <button
                                                                type="button"
                                                                className={`oyiso-ppc-mb-mini-btn ${parentAdded ? 'is-added' : 'is-primary'}`}
                                                                disabled={!parentAdded && reachedLimit}
                                                                onClick={() => toggleSelection(prod, null)}
                                                            >
                                                                {parentAdded ? <><Check size={12} aria-hidden="true" /> 已选</> : <><Plus size={12} aria-hidden="true" /> {isVariable ? '整品' : '添加'}</>}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {isVariable && isExpanded ? (
                                                        <div className="oyiso-ppc-mb-var-list">
                                                            {prod.variations.map(v => {
                                                                const varAdded = selectedKeys.has(`${prod.id}:${v.id}`);
                                                                return (
                                                                    <div key={v.id} className={`oyiso-ppc-mb-var-row${!v.inStock ? ' is-oos' : ''}${varAdded ? ' is-picked' : ''}`}>
                                                                        <div className="oyiso-ppc-mb-thumb is-sm">
                                                                            {v.thumb ? <img src={v.thumb} alt="" /> : <Package size={13} aria-hidden="true" />}
                                                                        </div>
                                                                        <div className="oyiso-ppc-mb-var-info">
                                                                            <span className="oyiso-ppc-mb-var-label">{v.label}</span>
                                                                            <span className="oyiso-ppc-mb-var-meta">
                                                                                {v.priceText ? <span>{v.priceText}</span> : null}
                                                                                <StockStatusBadge inStock={v.inStock} stockStatus={v.stockStatus} compact />
                                                                                {v.sku && v.sku !== prod.sku ? <span className="oyiso-ppc-mb-sku">SKU: {v.sku}</span> : null}
                                                                            </span>
                                                                        </div>
                                                                        <button
                                                                            type="button"
                                                                            className={`oyiso-ppc-mb-mini-btn ${varAdded ? 'is-added' : 'is-primary'}`}
                                                                            disabled={!varAdded && reachedLimit}
                                                                            onClick={() => toggleSelection(prod, v)}
                                                                        >
                                                                            {varAdded ? <><Check size={12} aria-hidden="true" /> 已选</> : <><Plus size={12} aria-hidden="true" /> 添加</>}
                                                                        </button>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : null}
                                                </div>
                                            );
                                        })}

                                        {(loadingMore || loadMoreError || hasMore || totalCount > results.length || (totalCount > 0 && page > 1)) ? (
                                            <div className="oyiso-ppc-mb-results-footer">
                                                {loadingMore ? (
                                                    <span className="oyiso-ppc-mb-results-status">
                                                        <LoaderCircle size={13} className="oyiso-ppc-mb-spin" aria-hidden="true" />
                                                        正在加载更多…
                                                    </span>
                                                ) : loadMoreError ? (
                                                    <span className="oyiso-ppc-mb-results-status is-error">
                                                        <span>{loadMoreError}</span>
                                                        <button type="button" className="oyiso-ppc-mb-retry-btn" onClick={handleLoadMore}>
                                                            重试
                                                        </button>
                                                    </span>
                                                ) : hasMore ? (
                                                    <button
                                                        type="button"
                                                        className="oyiso-ppc-mb-load-more"
                                                        onClick={handleLoadMore}
                                                    >
                                                        加载更多（{results.length} / {totalCount > 0 ? totalCount : `${results.length}+`}）
                                                    </button>
                                                ) : (
                                                    <span className="oyiso-ppc-mb-results-status">
                                                        已显示全部 {totalCount || results.length} 个商品
                                                    </span>
                                                )}
                                            </div>
                                        ) : null}
                                    </OverlayScrollBox>
                                )}
                            </div>

                            <div className="oyiso-ppc-modal-footer">
                                <div className="oyiso-ppc-modal-footer-left">
                                    <span className="oyiso-ppc-mb-counter">
                                        已选 <strong>{items.length}</strong> / {maxItems}
                                    </span>
                                    {items.length > 0 ? (
                                        <button
                                            type="button"
                                            className="oyiso-ppc-modal-clear-btn"
                                            onClick={() => setItems([])}
                                        >
                                            清空已选
                                        </button>
                                    ) : null}
                                </div>
                                <Dialog.Close className="oyiso-ppc-modal-done-btn">完成</Dialog.Close>
                            </div>
                        </Dialog.Popup>
                    </Dialog.Portal>
                </Dialog.Root>

                {/* Selected Cards List */}
                {items.length === 0 ? (
                    <div className="oyiso-ppc-mb-empty">
                        <Package size={18} strokeWidth={1.7} aria-hidden="true" />
                        <span>点击「搜索并选择商品」挑选关联商品，支持筛选与指定变体。</span>
                    </div>
                ) : (
                    <div className="oyiso-ppc-mb-list" data-oyiso-ppc-list="">
                        {items.map((item, idx) => {
                            const hasVariations = item.type === 'variable' && Array.isArray(item.variations) && item.variations.length > 0;
                            const variationOptions = hasVariations
                                ? [
                                    { value: '0', label: '整个可变商品（默认）' },
                                    ...item.variations.map(v => ({
                                        value: String(v.id),
                                        label: [v.label, v.priceText, !v.inStock ? '缺货' : (v.stockStatus === 'onbackorder' ? '可预订' : '')].filter(Boolean).join(' · '),
                                    })),
                                ]
                                : [];

                            return (
                                <div key={`${item.product_id}-${item.variation_id}-${idx}`} className="oyiso-ppc-mb-item" data-oyiso-ppc-item="">
                                    <span className="oyiso-ppc-mb-index">{idx + 1}</span>
                                    <div className="oyiso-ppc-mb-thumb">
                                        {item.thumb ? <img src={item.thumb} alt="" /> : <Package size={16} aria-hidden="true" />}
                                    </div>
                                    <div className="oyiso-ppc-mb-item-main">
                                        <div className="oyiso-ppc-mb-item-head">
                                            <span className="oyiso-ppc-mb-item-title">{item.title}</span>
                                            {item.priceText ? <span className="oyiso-ppc-mb-item-price">{item.priceText}</span> : null}
                                            <StockStatusBadge inStock={item.inStock} stockStatus={item.stockStatus} />
                                        </div>
                                        <div className="oyiso-ppc-mb-item-controls">
                                            {hasVariations ? (
                                                <SettingsSelect
                                                    className="oyiso-ppc-mb-var-select"
                                                    items={variationOptions}
                                                    value={String(item.variation_id || 0)}
                                                    aria-label="选择商品变体"
                                                    onValueChange={val => updateItemVariation(idx, val)}
                                                />
                                            ) : null}
                                            <SettingsInput
                                                type="text"
                                                className="oyiso-ppc-mb-badge-input"
                                                placeholder="角标（可选，如 推荐）"
                                                value={item.badge || ''}
                                                aria-label="卡片角标"
                                                onChange={e => updateItemBadge(idx, e.target.value)}
                                            />
                                        </div>
                                    </div>
                                    <div className="oyiso-ppc-mb-item-actions">
                                        <SettingsTooltip content={insertedKey === `item-${idx}` ? '已插入正文' : '插入到正文光标处'}>
                                            <button
                                                type="button"
                                                className={`oyiso-ppc-mb-icon-btn is-insert ${insertedKey === `item-${idx}` ? 'is-inserted' : ''}`}
                                                aria-label="插入到正文光标处"
                                                onClick={() => handleInsertItem(item, idx)}
                                            >
                                                {insertedKey === `item-${idx}`
                                                    ? <Check size={13.5} strokeWidth={2.2} aria-hidden="true" />
                                                    : <BetweenHorizontalEnd size={13.5} strokeWidth={2} aria-hidden="true" />}
                                            </button>
                                        </SettingsTooltip>
                                        <SettingsTooltip content="上移">
                                            <button
                                                type="button"
                                                className="oyiso-ppc-mb-icon-btn"
                                                disabled={idx === 0}
                                                aria-label="上移"
                                                onClick={() => moveItem(idx, -1)}
                                            >
                                                <ArrowUp size={13.5} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        </SettingsTooltip>
                                        <SettingsTooltip content="下移">
                                            <button
                                                type="button"
                                                className="oyiso-ppc-mb-icon-btn"
                                                disabled={idx === items.length - 1}
                                                aria-label="下移"
                                                onClick={() => moveItem(idx, 1)}
                                            >
                                                <ArrowDown size={13.5} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        </SettingsTooltip>
                                        <SettingsTooltip content="移除">
                                            <button
                                                type="button"
                                                className="oyiso-ppc-mb-icon-btn is-danger"
                                                aria-label="移除"
                                                onClick={() => removeItem(idx)}
                                            >
                                                <Trash2 size={13.5} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        </SettingsTooltip>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Per-Post Placement & Quick Actions Footer */}
                <div className="oyiso-ppc-mb-footer">
                    <div className="oyiso-ppc-mb-footer-left">
                        <span className="oyiso-ppc-mb-footer-label">插入位置</span>
                        <SettingsSelect
                            className="oyiso-ppc-mb-placement-select"
                            items={placementSelectItems}
                            value={placement}
                            aria-label="本篇插入位置"
                            onValueChange={setPlacement}
                        />
                        <SettingsInput
                            type="text"
                            className="oyiso-ppc-mb-section-input"
                            placeholder="组合标题（可选）"
                            value={sectionTitle}
                            aria-label="组合标题"
                            onChange={e => setSectionTitle(e.target.value.slice(0, 60))}
                        />
                    </div>
                    <div className="oyiso-ppc-mb-footer-right">
                        {items.length > 0 ? (
                            <SettingsTooltip content={insertedKey === 'all' ? '已插入正文' : (items.length > 1 ? '将已选商品逐个插入为独立卡片（可分别拖拽和选样式）' : '将此商品独立插入正文光标处')}>
                                <button
                                    type="button"
                                    className={`oyiso-ppc-mb-insert-all-btn ${insertedKey === 'all' ? 'is-inserted' : ''}`}
                                    aria-label="全部插入正文"
                                    onClick={handleInsertAll}
                                >
                                    {insertedKey === 'all'
                                        ? <Check size={12.5} strokeWidth={2.2} aria-hidden="true" />
                                        : <BetweenHorizontalEnd size={12.5} strokeWidth={2} aria-hidden="true" />}
                                    <span>{insertedKey === 'all' ? '已插入' : (items.length > 1 ? '逐个插入' : '插入正文')}</span>
                                </button>
                            </SettingsTooltip>
                        ) : null}
                        <SettingsTooltip content="点击复制组合短代码（合并展示全部已选商品）">
                            <button
                                type="button"
                                className={`oyiso-ppc-mb-code-btn ${copiedCode ? 'is-copied' : ''}`}
                                onClick={handleCopyShortcode}
                            >
                                <code>{config.shortcode || '[oyiso_product_cards]'}</code>
                                {copiedCode ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                            </button>
                        </SettingsTooltip>
                        {config.settingsUrl ? (
                            <a href={config.settingsUrl} className="oyiso-ppc-mb-settings-link" target="_blank" rel="noopener noreferrer">
                                <span>模板设置</span>
                                <ExternalLink size={12} aria-hidden="true" />
                            </a>
                        ) : null}
                    </div>
                </div>
            </div>
        </SettingsTooltipProvider>
    );
}

function mountPostProductCardsMetabox() {
    const host = document.getElementById('oyiso-post-product-cards-root');
    const hiddenInput = document.getElementById('oyiso-ppc-payload');
    if (!host || !hiddenInput || host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';
    const root = createRoot(host);
    root.render(<PostProductCardsMetaboxApp config={window.oyisoPostProductCards || {}} hiddenInput={hiddenInput} />);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountPostProductCardsMetabox, { once: true });
} else {
    mountPostProductCardsMetabox();
}
