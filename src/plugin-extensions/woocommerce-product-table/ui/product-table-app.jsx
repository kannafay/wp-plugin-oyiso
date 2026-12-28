import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Popover } from '@base-ui/react/popover';
import { Toast } from '@base-ui/react/toast';
import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ArrowUpRight,
    Box,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Columns3,
    Copy,
    Download,
    FileJson,
    FileSpreadsheet,
    FileText,
    Filter,
    FolderTree,
    Image as ImageIcon,
    KeyRound,
    Layers,
    LoaderCircle,
    Lock,
    Pencil,
    RefreshCw,
    RotateCcw,
    Search,
    SlidersHorizontal,
    Tag,
    Upload,
    X,
} from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsEmptyState, SettingsTooltip } from '../../../admin/ui/form-controls';
import { OptCheckbox, OptFilterDropdown, OptHoverPreview, OptToasts, joinClasses } from './controls';
import {
    buildCsvTable,
    buildMarkdownTable,
    buildVariationsMarkdownTable,
    copyToClipboard,
    formatDownloadTimestamp,
    triggerFileDownload,
} from './exporters';
import { ImportModal } from './import-modal';
import { SpecsModal } from './specs-modal';

const STORAGE_KEY = 'oyiso_wc_product_table_columns_v2';
const PAGE_SIZE_STORAGE_KEY = 'oyiso_wc_product_table_page_size_v1';
const PAGE_SIZE_OPTIONS = [
    { value: 25, label: '25 条/页' },
    { value: 50, label: '50 条/页' },
    { value: 100, label: '100 条/页' },
    { value: 0, label: '全部' },
];
const SORTABLE_COLUMNS = new Set(['name', 'type', 'regular_price', 'sale_price', 'sku', 'stock_status']);
const NUMERIC_RIGHT_COLUMNS = new Set(['regular_price', 'sale_price']);

function loadSavedPageSize() {
    try {
        const stored = window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY);
        if (stored == null || stored === '') return 50;
        const raw = Number(stored);
        if (PAGE_SIZE_OPTIONS.some(opt => opt.value === raw)) return raw;
    } catch {
        // Ignore storage errors
    }
    return 50;
}

function buildPageTokens(current, total) {
    if (total <= 7) {
        return Array.from({ length: total }, (_, idx) => idx + 1);
    }
    const pages = new Set([1, total]);
    if (current <= 3) {
        pages.add(2);
        pages.add(3);
        pages.add(4);
    } else if (current >= total - 2) {
        pages.add(total - 3);
        pages.add(total - 2);
        pages.add(total - 1);
    } else {
        pages.add(current - 1);
        pages.add(current);
        pages.add(current + 1);
    }
    const sorted = [...pages].filter(p => p >= 1 && p <= total).sort((a, b) => a - b);
    const tokens = [];
    sorted.forEach((p, idx) => {
        if (idx > 0 && p - sorted[idx - 1] > 1) {
            tokens.push(`ellipsis-${idx}`);
        }
        tokens.push(p);
    });
    return tokens;
}

const STOCK_DOT_COLORS = {
    instock: '#10b981',
    onbackorder: '#f59e0b',
    outofstock: '#f43f5e',
};

const STOCK_TONES = {
    instock: 'success',
    onbackorder: 'warning',
    outofstock: 'danger',
};

const STATUS_TONES = {
    draft: 'warning',
    pending: 'default',
    private: 'danger',
    future: 'neutral',
};

function loadSavedColumns(columns) {
    const defaults = new Set(columns.map(c => c.key));
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem('oyiso_wc_product_table_columns_v1');
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return defaults;
        const next = new Set();
        columns.forEach(col => {
            if (col.locked || parsed[col.key] !== false) {
                next.add(col.key);
            }
        });
        return next;
    } catch {
        return defaults;
    }
}

function saveColumns(columns, visibleSet) {
    const state = {};
    columns.forEach(col => {
        if (!col.locked) {
            state[col.key] = visibleSet.has(col.key);
        }
    });
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Ignore private browsing quota errors
    }
}

function formatCompactLinkLabel(rawUrl) {
    if (!rawUrl) return '';
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        const path = parsed.pathname.replace(/\/+$/, '');
        if (!path || path === '/') {
            return parsed.search ? `/${parsed.search}` : parsed.host;
        }
        const segments = path.split('/').filter(Boolean);
        const last = segments[segments.length - 1] || '';
        const decoded = decodeURIComponent(last);
        return `/${decoded}${parsed.search || ''}`;
    } catch {
        return rawUrl.replace(/^https?:\/\//i, '');
    }
}

function SpecsTriggerCell({ row, onOpenSpecs, onCopy }) {
    const [copied, setCopied] = useState(false);
    const items = row.specs_items || [];

    if (!items.length) {
        return <span className="opt-empty-dash">-</span>;
    }

    const handleCopy = async event => {
        event.stopPropagation();
        const text = items.map(it => it.raw).join('；');
        const ok = await copyToClipboard(text);
        if (ok) {
            setCopied(true);
            onCopy?.('已复制产品规格');
            window.setTimeout(() => setCopied(false), 1400);
        }
    };

    return (
        <div className="opt-specs-cell">
            <button
                type="button"
                className="opt-specs-trigger"
                data-action="open-specs"
                aria-label={`查看 ${row.name} 规格 (${items.length})`}
                onClick={() => onOpenSpecs(row)}
            >
                <SlidersHorizontal size={12} strokeWidth={2} className="opt-specs-trigger-icon" aria-hidden="true" />
                <span className="opt-specs-trigger-label">查看规格</span>
                <span className="opt-specs-count opt-tabular">{items.length}</span>
            </button>
            <SettingsTooltip content={copied ? '已复制' : '复制规格'} side="top">
                <button
                    type="button"
                    className={joinClasses('opt-cell-icon-btn', copied && 'is-copied')}
                    aria-label="复制规格"
                    onClick={handleCopy}
                >
                    {copied
                        ? <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                        : <Copy size={12} strokeWidth={1.9} aria-hidden="true" />}
                </button>
            </SettingsTooltip>
        </div>
    );
}

function formatVariationLinkLabel(rawUrl) {
    if (!rawUrl) return '';
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        const parts = [];
        parsed.searchParams.forEach((val, key) => {
            const cleanKey = key.replace(/^attribute_(?:pa_)?/i, '');
            parts.push(`${cleanKey}=${val}`);
        });
        if (parts.length) {
            return `?${parts.join('&')}`;
        }
        return formatCompactLinkLabel(rawUrl);
    } catch {
        return formatCompactLinkLabel(rawUrl);
    }
}

function LinkCell({ url, label = '', muted = false, onCopy }) {
    const [copied, setCopied] = useState(false);

    if (!url) {
        return <span className="opt-empty-dash">-</span>;
    }

    const compactLabel = label || formatCompactLinkLabel(url);

    const handleCopy = async event => {
        event.stopPropagation();
        const ok = await copyToClipboard(url);
        if (ok) {
            setCopied(true);
            onCopy?.('已复制产品链接');
            window.setTimeout(() => setCopied(false), 1400);
        }
    };

    return (
        <div className="opt-link-cell">
            <SettingsTooltip content={url} side="top">
                <a
                    className={joinClasses('opt-link', muted && 'opt-link--muted')}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <span>{compactLabel}</span>
                    <ArrowUpRight size={12} strokeWidth={2} aria-hidden="true" />
                </a>
            </SettingsTooltip>
            <SettingsTooltip content={copied ? '已复制' : '复制链接'} side="top">
                <button
                    type="button"
                    className={joinClasses('opt-cell-icon-btn opt-cell-icon-btn--hover', copied && 'is-copied')}
                    aria-label="复制产品链接"
                    onClick={handleCopy}
                >
                    {copied
                        ? <Check size={12} strokeWidth={2.4} aria-hidden="true" />
                        : <Copy size={12} strokeWidth={1.9} aria-hidden="true" />}
                </button>
            </SettingsTooltip>
        </div>
    );
}

function filterVariationItems(items, query) {
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter(v => {
        const hay = [
            `#${v.id}`,
            v.label,
            v.sku,
            v.inherited_sku,
            v.stock_status,
            ...(v.attributes || []).map(a => `${a.label} ${a.value}`),
        ].join(' ').toLowerCase();
        return hay.includes(term);
    });
}

/**
 * Shared-column tree rows rendered directly inside the parent <tbody>.
 * Zero nested card or secondary <thead>: every cell aligns column-for-column with its parent product.
 */
function VariationTreeRows({
    product,
    state,
    activeColumns,
    parentSelected,
    onRetry,
    onRefresh,
    onHoverPreview,
    onClearHoverPreview,
    onToast,
}) {
    const [query, setQuery] = useState('');
    const [copiedKey, setCopiedKey] = useState('');

    const items = state?.items || [];
    const loading = Boolean(state?.loading);
    const error = state?.error || '';
    const searchable = items.length > 8;
    const filtered = useMemo(() => filterVariationItems(items, query), [items, query]);
    const colSpan = activeColumns.length;
    const rowBaseClass = joinClasses(parentSelected && 'is-parent-selected');

    const handleCopyText = async (key, text, message) => {
        const ok = await copyToClipboard(text);
        if (ok) {
            setCopiedKey(key);
            onToast?.(message, 'success');
            window.setTimeout(() => setCopiedKey(prev => (prev === key ? '' : prev)), 1400);
        } else {
            onToast?.('复制失败，请检查剪贴板权限', 'error');
        }
    };

    const handleCopyMarkdown = () => {
        if (!filtered.length) return;
        const md = buildVariationsMarkdownTable(product.name, filtered);
        handleCopyText('__md__', md, `已复制 ${filtered.length} 个变体 Markdown`);
    };

    if (loading && !items.length) {
        return (
            <tr
                data-variations-panel={product.product_id}
                className={joinClasses('opt-tree-state-row', 'is-last', rowBaseClass)}
            >
                <td className="opt-td-check" />
                <td className="opt-td-branch is-last" />
                <td colSpan={colSpan} className="opt-tree-state-cell">
                    <div className="opt-tree-state">
                        <LoaderCircle size={14} strokeWidth={2} className="opt-spin" aria-hidden="true" />
                        <span>正在加载变体…</span>
                    </div>
                </td>
            </tr>
        );
    }

    if (error && !items.length) {
        return (
            <tr
                data-variations-panel={product.product_id}
                className={joinClasses('opt-tree-state-row', 'is-last', rowBaseClass)}
            >
                <td className="opt-td-check" />
                <td className="opt-td-branch is-last" />
                <td colSpan={colSpan} className="opt-tree-state-cell">
                    <div className="opt-tree-state is-error">
                        <span>{error}</span>
                        <button type="button" className="opt-tree-action" onClick={onRetry}>
                            <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
                            <span>重试</span>
                        </button>
                    </div>
                </td>
            </tr>
        );
    }

    if (!items.length) {
        return (
            <tr
                data-variations-panel={product.product_id}
                className={joinClasses('opt-tree-state-row', 'is-last', rowBaseClass)}
            >
                <td className="opt-td-check" />
                <td className="opt-td-branch is-last" />
                <td colSpan={colSpan} className="opt-tree-state-cell">
                    <div className="opt-tree-state">
                        <span>暂无可用变体</span>
                    </div>
                </td>
            </tr>
        );
    }

    const renderTreeCell = (colKey, v) => {
        switch (colKey) {
            case 'cover':
                if (!v.cover_url) {
                    return (
                        <span className="opt-tree-thumb opt-tree-thumb--empty" aria-hidden="true">
                            <ImageIcon size={12.5} strokeWidth={1.6} />
                        </span>
                    );
                }
                return (
                    <div
                        className="opt-tree-thumb"
                        onMouseEnter={e => onHoverPreview?.(e.currentTarget, v.cover_url, `${product.name} - ${v.label}`)}
                        onMouseLeave={onClearHoverPreview}
                    >
                        <img src={v.cover_thumb_url || v.cover_url} alt={v.label} loading="lazy" decoding="async" />
                    </div>
                );

            case 'name': {
                const attrs = Array.isArray(v.attributes) ? v.attributes : [];
                return (
                    <div className="opt-tree-name-cell">
                        <span className="opt-tree-name-text">
                            {attrs.length > 0 ? attrs.map((a, idx) => (
                                <Fragment key={idx}>
                                    {idx > 0 ? <span className="opt-tree-attr-sep">/</span> : null}
                                    <span>{a.value}</span>
                                </Fragment>
                            )) : v.label}
                        </span>
                        <span className="opt-id">#{v.id}</span>
                        {!v.enabled ? (
                            <span className="oyiso-badge opt-badge--xs" data-tone="neutral">已禁用</span>
                        ) : null}
                    </div>
                );
            }

            case 'link':
                if (!v.link) return null;
                return (
                    <LinkCell
                        url={v.link}
                        label={formatVariationLinkLabel(v.link)}
                        muted
                        onCopy={msg => onToast?.(msg, 'success')}
                    />
                );

            case 'type':
                return <span className="opt-tree-muted">变体</span>;

            case 'regular_price':
                return v.regular_price
                    ? <span className="opt-tree-price">{v.regular_price}</span>
                    : <span className="opt-empty-dash">-</span>;

            case 'sale_price':
                return v.sale_price
                    ? <span className="opt-tree-price is-sale">{v.sale_price}</span>
                    : <span className="opt-empty-dash">-</span>;

            case 'sku': {
                if (!v.sku) return <span className="opt-empty-dash">-</span>;
                const skuCopied = copiedKey === `sku-${v.id}`;
                return (
                    <SettingsTooltip content={skuCopied ? '已复制 SKU' : '点击复制 SKU'} side="top">
                        <button
                            type="button"
                            className={joinClasses('opt-code opt-code-btn', skuCopied && 'is-copied')}
                            onClick={() => handleCopyText(`sku-${v.id}`, v.sku, `已复制 SKU: ${v.sku}`)}
                        >
                            {v.sku}
                        </button>
                    </SettingsTooltip>
                );
            }

            case 'stock_status':
                if (!v.stock_status) return <span className="opt-empty-dash">-</span>;
                return (
                    <span className="oyiso-badge" data-tone={STOCK_TONES[v.stock_status_key] || 'neutral'}>
                        <span className="oyiso-badge-dot" aria-hidden="true" />
                        <span>
                            {v.stock_status}
                            {v.manage_stock && v.stock_quantity != null ? ` · ${v.stock_quantity}` : ''}
                        </span>
                    </span>
                );

            // Inherited parent-level metadata stays cleanly blank to avoid visual repetition
            default:
                return null;
        }
    };

    return (
        <>
            <tr
                data-variations-panel={product.product_id}
                className={joinClasses('opt-tree-bar-row', rowBaseClass)}
            >
                <td className="opt-td-check" />
                <td className={joinClasses('opt-td-branch', 'is-bar', filtered.length === 0 && 'is-last')} />
                <td colSpan={colSpan} className="opt-tree-bar-cell">
                    <div className="opt-tree-bar">
                        <div className="opt-tree-bar-start">
                            {searchable ? (
                                <div className="opt-var-search">
                                    <Search size={12.5} strokeWidth={2} aria-hidden="true" />
                                    <input
                                        type="text"
                                        className="opt-var-search-input"
                                        value={query}
                                        placeholder={`筛选 ${items.length} 个变体…`}
                                        aria-label={`筛选 ${product.name} 的变体`}
                                        onChange={e => setQuery(e.target.value)}
                                    />
                                    {query ? (
                                        <button
                                            type="button"
                                            className="opt-var-search-clear"
                                            aria-label="清空变体筛选"
                                            onClick={() => setQuery('')}
                                        >
                                            <X size={12} strokeWidth={2} aria-hidden="true" />
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}
                            {!searchable || query ? (
                                <span className="opt-tree-bar-count opt-tabular">
                                    {query ? `匹配 ${filtered.length} / ${items.length}` : `${items.length} 个变体`}
                                </span>
                            ) : null}
                        </div>
                        <div className="opt-tree-bar-end">
                            <button
                                type="button"
                                className="opt-tree-action"
                                disabled={!filtered.length}
                                onClick={handleCopyMarkdown}
                            >
                                {copiedKey === '__md__'
                                    ? <Check size={12} strokeWidth={2.3} aria-hidden="true" />
                                    : <Copy size={12} strokeWidth={1.9} aria-hidden="true" />}
                                <span>{copiedKey === '__md__' ? '已复制' : '复制变体 Markdown'}</span>
                            </button>
                            <SettingsTooltip content="刷新变体" side="top">
                                <button
                                    type="button"
                                    className="opt-tree-action opt-tree-action--icon"
                                    aria-label="刷新变体"
                                    disabled={loading}
                                    onClick={onRefresh}
                                >
                                    <RefreshCw size={12} strokeWidth={2} className={loading ? 'opt-spin' : undefined} aria-hidden="true" />
                                </button>
                            </SettingsTooltip>
                        </div>
                    </div>
                </td>
            </tr>

            {filtered.length === 0 ? (
                <tr className={joinClasses('opt-tree-state-row', 'is-last', rowBaseClass)}>
                    <td className="opt-td-check" />
                    <td className="opt-td-branch is-last" />
                    <td colSpan={colSpan} className="opt-tree-state-cell">
                        <div className="opt-tree-state">
                            <span>没有匹配的变体</span>
                        </div>
                    </td>
                </tr>
            ) : filtered.map((v, idx) => {
                const isLast = idx === filtered.length - 1;
                return (
                    <tr
                        key={v.id}
                        data-variation-row={v.id}
                        data-parent-product={product.product_id}
                        style={{ '--opt-tree-i': Math.min(idx, 8) }}
                        className={joinClasses(
                            'opt-tree-row',
                            isLast && 'is-last',
                            !v.enabled && 'is-disabled',
                            rowBaseClass
                        )}
                    >
                        <td className="opt-td-check" />
                        <td className={joinClasses('opt-td-branch', isLast && 'is-last')} />
                        {activeColumns.map(col => (
                            <td
                                key={col.key}
                                data-column-key={col.key}
                                className={joinClasses(NUMERIC_RIGHT_COLUMNS.has(col.key) && 'is-num')}
                            >
                                {renderTreeCell(col.key, v)}
                            </td>
                        ))}
                    </tr>
                );
            })}
        </>
    );
}

function VariationsMobilePanel({
    product,
    state,
    onRetry,
    onToast,
}) {
    const [query, setQuery] = useState('');
    const [copiedKey, setCopiedKey] = useState('');

    const items = state?.items || [];
    const loading = Boolean(state?.loading);
    const error = state?.error || '';
    const searchable = items.length > 8;
    const filtered = useMemo(() => filterVariationItems(items, query), [items, query]);

    const handleCopyText = async (key, text, message) => {
        const ok = await copyToClipboard(text);
        if (ok) {
            setCopiedKey(key);
            onToast?.(message, 'success');
            window.setTimeout(() => setCopiedKey(prev => (prev === key ? '' : prev)), 1400);
        } else {
            onToast?.('复制失败，请检查剪贴板权限', 'error');
        }
    };

    const handleCopyMarkdown = () => {
        if (!filtered.length) return;
        const md = buildVariationsMarkdownTable(product.name, filtered);
        handleCopyText('__md__', md, `已复制 ${filtered.length} 个变体 Markdown`);
    };

    if (loading && !items.length) {
        return (
            <div className="opt-tree-state">
                <LoaderCircle size={14} strokeWidth={2} className="opt-spin" aria-hidden="true" />
                <span>正在加载变体…</span>
            </div>
        );
    }

    if (error && !items.length) {
        return (
            <div className="opt-tree-state is-error">
                <span>{error}</span>
                <button type="button" className="opt-btn opt-btn--sm" onClick={onRetry}>
                    <RotateCcw size={12.5} strokeWidth={2} aria-hidden="true" />
                    <span>重试</span>
                </button>
            </div>
        );
    }

    if (!items.length) {
        return (
            <div className="opt-tree-state">
                <span>暂无可用变体</span>
            </div>
        );
    }

    return (
        <div className="opt-var-mobile-panel">
            <div className="opt-var-mobile-head">
                <span className="opt-tree-bar-count opt-tabular">
                    变体明细 ({filtered.length}{query ? ` / ${items.length}` : ''})
                </span>
                <button
                    type="button"
                    className="opt-tree-action"
                    disabled={!filtered.length}
                    onClick={handleCopyMarkdown}
                >
                    {copiedKey === '__md__'
                        ? <Check size={12} strokeWidth={2.3} aria-hidden="true" />
                        : <Copy size={12} strokeWidth={2} aria-hidden="true" />}
                    <span>复制</span>
                </button>
            </div>
            {searchable ? (
                <div className="opt-var-search">
                    <Search size={13} strokeWidth={2} aria-hidden="true" />
                    <input
                        type="text"
                        className="opt-var-search-input"
                        value={query}
                        placeholder="筛选变体属性、SKU…"
                        aria-label={`筛选 ${product.name} 的变体`}
                        onChange={e => setQuery(e.target.value)}
                    />
                    {query ? (
                        <button type="button" className="opt-var-search-clear" aria-label="清空" onClick={() => setQuery('')}>
                            <X size={12} strokeWidth={2} aria-hidden="true" />
                        </button>
                    ) : null}
                </div>
            ) : null}
            <div className="opt-var-mobile-list">
                {filtered.map(v => (
                    <div key={v.id} className={joinClasses('opt-var-mobile-item', !v.enabled && 'is-disabled')}>
                        {v.cover_url ? (
                            <div className="opt-tree-thumb">
                                <img src={v.cover_thumb_url || v.cover_url} alt={v.label} loading="lazy" decoding="async" />
                            </div>
                        ) : (
                            <span className="opt-tree-thumb opt-tree-thumb--empty" aria-hidden="true">
                                <ImageIcon size={12} strokeWidth={1.7} />
                            </span>
                        )}
                        <div className="opt-var-mobile-main">
                            <div className="opt-var-mobile-top">
                                <span className="opt-var-attr-text">{v.label}</span>
                                {v.stock_status ? (
                                    <span className="oyiso-badge opt-badge--xs" data-tone={STOCK_TONES[v.stock_status_key] || 'neutral'}>
                                        <span className="oyiso-badge-dot" aria-hidden="true" />
                                        <span>{v.stock_status}{v.manage_stock && v.stock_quantity != null ? ` (${v.stock_quantity})` : ''}</span>
                                    </span>
                                ) : null}
                            </div>
                            <div className="opt-var-mobile-meta">
                                <span className="opt-id">#{v.id}</span>
                                {!v.enabled ? <span className="oyiso-badge opt-badge--xs" data-tone="neutral">已禁用</span> : null}
                                {v.sku ? (
                                    <button
                                        type="button"
                                        className={joinClasses('opt-code opt-code-btn', copiedKey === `sku-${v.id}` && 'is-copied')}
                                        onClick={() => handleCopyText(`sku-${v.id}`, v.sku, `已复制 SKU: ${v.sku}`)}
                                    >
                                        {v.sku}
                                    </button>
                                ) : null}
                                {v.regular_price ? <span className="opt-tree-price">{v.regular_price}</span> : null}
                                {v.sale_price ? <span className="opt-tree-price is-sale">{v.sale_price}</span> : null}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function OptPagination({
    page,
    totalPages,
    pageSize,
    totalItems,
    pageStart,
    pageEnd,
    onPageChange,
    onPageSizeChange,
}) {
    const [sizeOpen, setSizeOpen] = useState(false);
    const activeSizeOption = PAGE_SIZE_OPTIONS.find(o => o.value === pageSize) || PAGE_SIZE_OPTIONS[1];
    const pageTokens = useMemo(() => buildPageTokens(page, totalPages), [page, totalPages]);

    return (
        <nav className="opt-pagination" aria-label="分页导航" data-pagination>
            <div className="opt-pagination-start">
                <span className="opt-pagination-info opt-tabular">
                    第 {pageStart}-{pageEnd} 项，共 {totalItems} 项
                </span>
                <Popover.Root open={sizeOpen} onOpenChange={setSizeOpen} modal={false}>
                    <Popover.Trigger type="button" className="opt-btn opt-btn--filter opt-page-size-btn" data-action="page-size-trigger">
                        <span>{activeSizeOption.label}</span>
                        <ChevronDown size={12.5} strokeWidth={2} className="opt-btn-caret" aria-hidden="true" />
                    </Popover.Trigger>
                    <Popover.Portal>
                        <Popover.Positioner
                            className="opt-popover-positioner"
                            side="top"
                            sideOffset={5}
                            collisionPadding={10}
                            align="start"
                            positionMethod="fixed"
                        >
                            <Popover.Popup className="opt-popover-popup opt-page-size-popup">
                                <div className="opt-popover-list">
                                    {PAGE_SIZE_OPTIONS.map(opt => {
                                        const selected = opt.value === pageSize;
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                className={joinClasses('opt-popover-option', selected && 'is-selected')}
                                                data-page-size={opt.value}
                                                onClick={() => {
                                                    setSizeOpen(false);
                                                    onPageSizeChange(opt.value);
                                                }}
                                            >
                                                <span className="opt-popover-option-label">{opt.label}</span>
                                                {selected ? (
                                                    <span className="opt-popover-check" aria-hidden="true">
                                                        <Check size={13} strokeWidth={2.3} />
                                                    </span>
                                                ) : null}
                                            </button>
                                        );
                                    })}
                                </div>
                            </Popover.Popup>
                        </Popover.Positioner>
                    </Popover.Portal>
                </Popover.Root>
            </div>

            {totalPages > 1 ? (
                <div className="opt-pagination-pages">
                    <button
                        type="button"
                        className="opt-page-btn opt-page-btn--nav"
                        aria-label="上一页"
                        disabled={page <= 1}
                        onClick={() => onPageChange(page - 1)}
                    >
                        <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <span className="opt-pagination-mobile-num opt-tabular">
                        {page} / {totalPages}
                    </span>
                    <div className="opt-pagination-nums">
                        {pageTokens.map(token => {
                            if (typeof token === 'string') {
                                return <span key={token} className="opt-page-ellipsis" aria-hidden="true">…</span>;
                            }
                            const isActive = token === page;
                            return (
                                <button
                                    key={token}
                                    type="button"
                                    className={joinClasses('opt-page-btn opt-tabular', isActive && 'is-active')}
                                    aria-label={`第 ${token} 页`}
                                    aria-current={isActive ? 'page' : undefined}
                                    onClick={() => onPageChange(token)}
                                >
                                    {token}
                                </button>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        className="opt-page-btn opt-page-btn--nav"
                        aria-label="下一页"
                        disabled={page >= totalPages}
                        onClick={() => onPageChange(page + 1)}
                    >
                        <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                </div>
            ) : null}
        </nav>
    );
}

export function ProductTableApp({ initialData }) {
    const columns = useMemo(() => initialData.columns || [], [initialData.columns]);
    const isAdmin = Boolean(initialData.is_admin);
    const hasWoo = Boolean(initialData.summary?.has_woo);
    const toastManager = Toast.useToastManager();

    const [summary, setSummary] = useState(() => initialData.summary || {});
    const [rows, setRows] = useState(() => initialData.rows || []);
    const [visibleCols, setVisibleCols] = useState(() => loadSavedColumns(columns));
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [stockFilter, setStockFilter] = useState('all');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [brandFilter, setBrandFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
    const [pageSize, setPageSize] = useState(() => loadSavedPageSize());
    const [page, setPage] = useState(1);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [exportMenuOpen, setExportMenuOpen] = useState(false);
    const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
    const [exportingJson, setExportingJson] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [specsProduct, setSpecsProduct] = useState(null);
    const [hoverPreview, setHoverPreview] = useState(null);
    const [expandedIds, setExpandedIds] = useState(() => new Set());
    const [variationsMap, setVariationsMap] = useState(() => {
        const init = {};
        (initialData.rows || []).forEach(r => {
            if (Array.isArray(r.variations) && r.variations.length > 0) {
                init[r.product_id] = { items: r.variations, loading: false, loaded: true, error: '' };
            }
        });
        return init;
    });

    const lastCheckedIdRef = useRef(0);
    const previewTimerRef = useRef(0);
    const searchInputRef = useRef(null);
    const workspaceCardRef = useRef(null);
    const variationsMapRef = useRef(variationsMap);
    variationsMapRef.current = variationsMap;

    const showToast = useCallback((title, tone = 'success') => {
        if (!title) return;
        const type = tone === 'error' ? 'error' : (tone === 'warn' || tone === 'warning' ? 'warning' : 'success');
        toastManager.add({
            title,
            type,
            timeout: type === 'error' ? 4600 : 2800,
        });
    }, [toastManager]);

    const clearHoverPreview = useCallback(() => {
        if (previewTimerRef.current) {
            window.clearTimeout(previewTimerRef.current);
            previewTimerRef.current = 0;
        }
        setHoverPreview(null);
    }, []);

    const showHoverPreview = useCallback((el, url, label) => {
        if (!el || !url) return;
        if (typeof window !== 'undefined' && !window.matchMedia?.('(pointer: fine)').matches) return;
        if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = window.setTimeout(() => {
            previewTimerRef.current = 0;
            const rect = el.getBoundingClientRect();
            const cardWidth = 216;
            const cardHeight = 252;
            const vw = window.innerWidth || 1024;
            const left = Math.max(12, Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2));
            const below = rect.top < cardHeight + 16;
            const top = below ? rect.bottom + 8 : rect.top - 8;
            setHoverPreview({ url, label, left, top, below });
        }, 180);
    }, []);

    useEffect(() => {
        if (!hoverPreview) return undefined;
        const dismiss = () => clearHoverPreview();
        window.addEventListener('scroll', dismiss, true);
        window.addEventListener('wheel', dismiss, { passive: true });
        return () => {
            window.removeEventListener('scroll', dismiss, true);
            window.removeEventListener('wheel', dismiss);
        };
    }, [hoverPreview, clearHoverPreview]);

    const activeColumns = useMemo(
        () => columns.filter(col => col.locked || visibleCols.has(col.key)),
        [columns, visibleCols]
    );

    const hasColumn = useCallback(key => columns.some(c => c.key === key), [columns]);

    // Filter option sets with live counts
    const statusOptions = useMemo(() => {
        if (!isAdmin) return [];
        const labels = initialData.status_filters || {};
        const counts = {};
        rows.forEach(r => {
            counts[r.status_key] = (counts[r.status_key] || 0) + 1;
        });
        return [
            { value: 'all', label: '全部', count: rows.length },
            ...Object.entries(labels).map(([k, lbl]) => ({
                value: k,
                label: lbl,
                count: counts[k] || 0,
            })),
        ];
    }, [isAdmin, initialData.status_filters, rows]);

    const stockOptions = useMemo(() => {
        if (!hasColumn('stock_status')) return [];
        const labels = initialData.stock_filters || { instock: '有货', onbackorder: '预售', outofstock: '缺货' };
        const counts = {};
        rows.forEach(r => {
            counts[r.stock_status_key] = (counts[r.stock_status_key] || 0) + 1;
        });
        return [
            { value: 'all', label: '全部', count: rows.length },
            ...Object.entries(labels).map(([k, lbl]) => ({
                value: k,
                label: lbl,
                count: counts[k] || 0,
                dotColor: STOCK_DOT_COLORS[k],
            })),
        ];
    }, [hasColumn, initialData.stock_filters, rows]);

    const categoryOptions = useMemo(() => {
        if (!hasColumn('categories')) return [];
        const map = new Map();
        rows.forEach(r => {
            (r.category_list || []).forEach(cat => map.set(cat, (map.get(cat) || 0) + 1));
        });
        if (!map.size) return [];
        const sorted = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-CN', { numeric: true }));
        return [
            { value: 'all', label: '全部', count: rows.length },
            ...sorted.map(([name, count]) => ({ value: name, label: name, count })),
        ];
    }, [hasColumn, rows]);

    const brandOptions = useMemo(() => {
        if (!hasColumn('brand')) return [];
        const map = new Map();
        rows.forEach(r => {
            (r.brands || []).forEach(b => map.set(b, (map.get(b) || 0) + 1));
        });
        if (!map.size) return [];
        const sorted = [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-CN', { numeric: true }));
        return [
            { value: 'all', label: '全部', count: rows.length },
            ...sorted.map(([name, count]) => ({ value: name, label: name, count })),
        ];
    }, [hasColumn, rows]);

    const typeOptions = useMemo(() => {
        const map = new Map();
        rows.forEach(r => {
            const key = r.type_key || 'simple';
            const prev = map.get(key);
            map.set(key, { label: r.type || key, count: (prev?.count || 0) + 1 });
        });
        if (map.size <= 1) return [];
        return [
            { value: 'all', label: '全部', count: rows.length },
            ...[...map.entries()].map(([value, meta]) => ({ value, label: meta.label, count: meta.count })),
        ];
    }, [rows]);

    const hasActiveFilters = Boolean(
        search.trim()
        || statusFilter !== 'all'
        || stockFilter !== 'all'
        || categoryFilter !== 'all'
        || brandFilter !== 'all'
        || typeFilter !== 'all'
    );

    const resetFilters = () => {
        setSearch('');
        setStatusFilter('all');
        setStockFilter('all');
        setCategoryFilter('all');
        setBrandFilter('all');
        setTypeFilter('all');
    };

    const filteredAndSortedRows = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        const filtered = rows.filter(row => {
            if (isAdmin && statusFilter !== 'all' && row.status_key !== statusFilter) return false;
            if (stockFilter !== 'all' && row.stock_status_key !== stockFilter) return false;
            if (categoryFilter !== 'all' && !(row.category_list || []).includes(categoryFilter)) return false;
            if (brandFilter !== 'all' && !(row.brands || []).includes(brandFilter)) return false;
            if (typeFilter !== 'all' && row.type_key !== typeFilter) return false;
            if (keyword && !String(row.search_text || '').includes(keyword)) return false;
            return true;
        });

        const dir = sort.dir === 'desc' ? -1 : 1;
        return [...filtered].sort((a, b) => {
            let cmp = 0;
            if (sort.key === 'regular_price' || sort.key === 'sale_price') {
                const field = sort.key === 'regular_price' ? 'regular_price_num' : 'sale_price_num';
                const av = a[field];
                const bv = b[field];
                if (av == null && bv == null) cmp = 0;
                else if (av == null) return 1;
                else if (bv == null) return -1;
                else cmp = av - bv;
            } else if (sort.key === 'name') {
                cmp = String(a.sort_name || a.name).localeCompare(String(b.sort_name || b.name), 'zh-CN', { numeric: true });
            } else {
                cmp = String(a[sort.key] || '').localeCompare(String(b[sort.key] || ''), 'zh-CN', { numeric: true });
            }
            if (cmp !== 0) return cmp * dir;
            return (a.product_id - b.product_id) * dir;
        });
    }, [rows, isAdmin, statusFilter, stockFilter, categoryFilter, brandFilter, typeFilter, search, sort]);

    const visibleIdSet = useMemo(
        () => new Set(filteredAndSortedRows.map(r => r.product_id)),
        [filteredAndSortedRows]
    );

    const totalFiltered = filteredAndSortedRows.length;
    const effectivePageSize = pageSize > 0 ? pageSize : Math.max(totalFiltered, 1);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / effectivePageSize));
    const safePage = Math.min(page, totalPages);
    const pageStartIndex = (safePage - 1) * effectivePageSize;
    const paginatedRows = useMemo(
        () => (pageSize > 0
            ? filteredAndSortedRows.slice(pageStartIndex, pageStartIndex + effectivePageSize)
            : filteredAndSortedRows),
        [filteredAndSortedRows, pageSize, pageStartIndex, effectivePageSize]
    );
    const showPagination = totalFiltered > 25;

    useEffect(() => {
        setPage(1);
    }, [search, statusFilter, stockFilter, categoryFilter, brandFilter, typeFilter, sort, pageSize]);

    useEffect(() => {
        if (page > totalPages) {
            setPage(totalPages);
        }
    }, [page, totalPages]);

    const handlePageChange = useCallback(nextPage => {
        const clamped = Math.max(1, Math.min(totalPages, nextPage));
        setPage(clamped);
        const cardEl = workspaceCardRef.current;
        if (cardEl && typeof cardEl.getBoundingClientRect === 'function' && typeof cardEl.scrollIntoView === 'function') {
            const top = cardEl.getBoundingClientRect().top;
            if (top < 96) {
                cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    }, [totalPages]);

    const handlePageSizeChange = useCallback(nextSize => {
        setPageSize(nextSize);
        setPage(1);
        try {
            window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(nextSize));
        } catch {
            // Ignore private browsing quota errors
        }
    }, []);

    const selectedVisibleRows = useMemo(
        () => filteredAndSortedRows.filter(r => selectedIds.has(r.product_id)),
        [filteredAndSortedRows, selectedIds]
    );

    const selectedPageCount = useMemo(
        () => paginatedRows.reduce((acc, r) => acc + (selectedIds.has(r.product_id) ? 1 : 0), 0),
        [paginatedRows, selectedIds]
    );

    const exportTargetRows = selectedVisibleRows.length > 0 ? selectedVisibleRows : filteredAndSortedRows;

    const allPageChecked = paginatedRows.length > 0 && selectedPageCount === paginatedRows.length;
    const somePageChecked = selectedPageCount > 0 && !allPageChecked;
    const hasSelection = selectedVisibleRows.length > 0;
    const canSelectAllFiltered = hasSelection && totalFiltered > paginatedRows.length && selectedVisibleRows.length < totalFiltered;
    const showDock = hasSelection && !importOpen && !specsProduct;

    // Global `/` shortcut to focus search & `Escape` to clear selection when idle
    useEffect(() => {
        const onKeyDown = event => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const tag = event.target?.tagName;
            const inEditable = tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable;
            const hasModal = importOpen || Boolean(specsProduct);

            if (event.key === '/' && !inEditable && !hasModal) {
                event.preventDefault();
                searchInputRef.current?.focus();
            } else if (
                event.key === 'Escape'
                && !event.defaultPrevented
                && !inEditable
                && !hasModal
                && !exportMenuOpen
                && !columnsMenuOpen
                && !document.querySelector('.opt-popover-popup[data-open], [role="dialog"]:not(.oyiso-settings-toast):not([hidden]):not([data-closed]), [role="menu"]:not([hidden]):not([data-closed])')
                && hasSelection
            ) {
                setSelectedIds(new Set());
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [importOpen, specsProduct, exportMenuOpen, columnsMenuOpen, hasSelection]);

    const toggleSort = key => {
        if (!SORTABLE_COLUMNS.has(key)) return;
        setSort(prev => (
            prev.key === key
                ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
                : { key, dir: 'asc' }
        ));
    };

    const toggleRowSelect = useCallback((productId, shiftKey = false) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            const willCheck = !next.has(productId);
            const orderedIds = paginatedRows.map(r => r.product_id);
            const lastId = lastCheckedIdRef.current;

            if (shiftKey && lastId && orderedIds.includes(lastId) && orderedIds.includes(productId)) {
                const a = orderedIds.indexOf(lastId);
                const b = orderedIds.indexOf(productId);
                const start = Math.min(a, b);
                const end = Math.max(a, b);
                for (let i = start; i <= end; i += 1) {
                    if (willCheck) next.add(orderedIds[i]);
                    else next.delete(orderedIds[i]);
                }
            } else if (willCheck) {
                next.add(productId);
            } else {
                next.delete(productId);
            }
            return next;
        });
        lastCheckedIdRef.current = productId;
    }, [paginatedRows]);

    const toggleAllPage = nextChecked => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            paginatedRows.forEach(r => {
                if (nextChecked) next.add(r.product_id);
                else next.delete(r.product_id);
            });
            return next;
        });
    };

    const selectAllFiltered = () => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            filteredAndSortedRows.forEach(r => next.add(r.product_id));
            return next;
        });
    };

    const toggleColumn = key => {
        const col = columns.find(c => c.key === key);
        if (!col || col.locked) return;
        setVisibleCols(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            saveColumns(columns, next);
            return next;
        });
    };

    const handleCopyMarkdown = async () => {
        if (!exportTargetRows.length) {
            showToast('当前没有可复制的产品数据', 'warning');
            return;
        }
        const md = buildMarkdownTable(activeColumns, exportTargetRows);
        const ok = await copyToClipboard(md);
        if (ok) {
            showToast(
                hasSelection
                    ? `已复制选中的 ${exportTargetRows.length} 条 Markdown`
                    : `已复制 ${exportTargetRows.length} 条 Markdown`,
                'success'
            );
        } else {
            showToast('复制失败，请检查浏览器剪贴板权限', 'error');
        }
    };

    const handleExportCsv = () => {
        setExportMenuOpen(false);
        if (!exportTargetRows.length) {
            showToast('当前没有可导出的产品数据', 'warning');
            return;
        }
        const csv = '\uFEFF' + buildCsvTable(activeColumns, exportTargetRows);
        const filePrefix = String(initialData.slug || 'catalog').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'catalog';
        const filename = `${filePrefix}-${formatDownloadTimestamp()}.csv`;
        triggerFileDownload(filename, csv, 'text/csv;charset=utf-8;');
        showToast(`已导出 ${exportTargetRows.length} 条 CSV`, 'success');
    };

    const handleExportMarkdown = () => {
        setExportMenuOpen(false);
        if (!exportTargetRows.length) {
            showToast('当前没有可导出的产品数据', 'warning');
            return;
        }
        const md = buildMarkdownTable(activeColumns, exportTargetRows);
        const filePrefix = String(initialData.slug || 'catalog').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'catalog';
        const filename = `${filePrefix}-${formatDownloadTimestamp()}.md`;
        triggerFileDownload(filename, md, 'text/markdown;charset=utf-8;');
        showToast(`已导出 ${exportTargetRows.length} 条 Markdown`, 'success');
    };

    const handleExportJson = async () => {
        setExportMenuOpen(false);
        if (!exportTargetRows.length || exportingJson) {
            if (!exportTargetRows.length) showToast('当前没有可导出的产品数据', 'warning');
            return;
        }
        const ajax = initialData.ajax;
        if (!ajax?.url || !ajax?.export_json_action) return;

        setExportingJson(true);
        try {
            const body = new URLSearchParams();
            body.append('action', ajax.export_json_action);
            body.append('nonce', ajax.export_nonce);
            if (ajax.access_key) body.append('access_key', ajax.access_key);
            body.append('product_ids', JSON.stringify(exportTargetRows.map(r => r.product_id)));

            const resp = await fetch(ajax.url, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body.toString(),
            });
            const json = await resp.json();
            if (!resp.ok || !json?.success) {
                showToast(json?.data?.message || 'JSON 导出失败，请重试', 'error');
                return;
            }
            const filePrefix = String(initialData.slug || 'catalog').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'catalog';
            const filename = `${filePrefix}-${formatDownloadTimestamp()}.json`;
            triggerFileDownload(filename, JSON.stringify(json.data, null, 2), 'application/json;charset=utf-8;');
            showToast(`已导出 ${(json.data?.products || []).length} 件完整 JSON`, 'success');
        } catch {
            showToast('网络异常，JSON 导出失败', 'error');
        } finally {
            setExportingJson(false);
        }
    };

    const loadVariations = useCallback(async (productId, force = false) => {
        const current = variationsMapRef.current[productId];
        if (!force && (current?.loading || current?.loaded)) return;

        const ajax = initialData.ajax;
        if (!ajax?.url || !ajax?.variations_action) return;

        setVariationsMap(prev => ({
            ...prev,
            [productId]: {
                items: prev[productId]?.items || [],
                loading: true,
                loaded: Boolean(prev[productId]?.loaded),
                error: '',
            },
        }));

        try {
            const body = new URLSearchParams();
            body.append('action', ajax.variations_action);
            body.append('nonce', ajax.export_nonce);
            if (ajax.access_key) body.append('access_key', ajax.access_key);
            body.append('product_id', String(productId));

            const resp = await fetch(ajax.url, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body.toString(),
            });
            const json = await resp.json();
            if (!resp.ok || !json?.success || !Array.isArray(json.data?.variations)) {
                setVariationsMap(prev => ({
                    ...prev,
                    [productId]: {
                        items: prev[productId]?.items || [],
                        loading: false,
                        loaded: false,
                        error: json?.data?.message || '变体信息加载失败，请重试',
                    },
                }));
                return;
            }
            setVariationsMap(prev => ({
                ...prev,
                [productId]: {
                    items: json.data.variations,
                    loading: false,
                    loaded: true,
                    error: '',
                },
            }));
        } catch {
            setVariationsMap(prev => ({
                ...prev,
                [productId]: {
                    items: prev[productId]?.items || [],
                    loading: false,
                    loaded: false,
                    error: '网络异常，无法获取变体信息',
                },
            }));
        }
    }, [initialData.ajax]);

    const toggleExpandVariations = useCallback(productId => {
        let shouldLoad = false;
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(productId)) {
                next.delete(productId);
            } else {
                next.add(productId);
                shouldLoad = true;
            }
            return next;
        });
        if (shouldLoad) {
            loadVariations(productId, false);
        }
    }, [loadVariations]);

    const handleRefreshRows = useCallback(async () => {
        const ajax = initialData.ajax;
        if (!isAdmin || !ajax?.url || !ajax?.refresh_action) return;
        try {
            const body = new URLSearchParams();
            body.append('action', ajax.refresh_action);
            body.append('nonce', ajax.import_nonce);
            const resp = await fetch(ajax.url, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                body: body.toString(),
            });
            const json = await resp.json();
            if (resp.ok && json?.success && Array.isArray(json.data?.rows)) {
                setRows(json.data.rows);
                if (json.data.summary) setSummary(json.data.summary);
                setSelectedIds(new Set());
                setExpandedIds(new Set());
                setVariationsMap({});
            }
        } catch {
            // Non-fatal: user can manually refresh
        }
    }, [initialData.ajax, isAdmin]);

    const renderCell = (colKey, row) => {
        switch (colKey) {
            case 'cover':
                if (!row.cover_url) {
                    return (
                        <span className="opt-thumb-empty" aria-hidden="true">
                            <ImageIcon size={14} strokeWidth={1.6} />
                        </span>
                    );
                }
                return (
                    <div
                        className="opt-thumb"
                        onMouseEnter={e => showHoverPreview(e.currentTarget, row.cover_url, row.name)}
                        onMouseLeave={clearHoverPreview}
                    >
                        <img src={row.cover_thumb_url || row.cover_url} alt={row.name} loading="lazy" decoding="async" />
                    </div>
                );

            case 'name':
                return (
                    <div className="opt-name-cell">
                        <div className="opt-name-row">
                            <span className="opt-name-title">{row.name}</span>
                            {isAdmin && row.edit_url ? (
                                <SettingsTooltip content="在后台编辑" side="top">
                                    <a
                                        href={row.edit_url}
                                        className="opt-row-edit"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`编辑 ${row.name}`}
                                    >
                                        <Pencil size={12} strokeWidth={2} aria-hidden="true" />
                                    </a>
                                </SettingsTooltip>
                            ) : null}
                        </div>
                        <div className="opt-name-meta">
                            <span className="opt-id">#{row.product_id}</span>
                            {row.variation_count > 0 ? (() => {
                                const isExpanded = expandedIds.has(row.product_id);
                                return (
                                    <button
                                        type="button"
                                        className={joinClasses('opt-var-count-btn', isExpanded && 'is-open')}
                                        data-action="toggle-variations"
                                        aria-expanded={isExpanded}
                                        onClick={() => toggleExpandVariations(row.product_id)}
                                    >
                                        <ChevronRight size={11} strokeWidth={2.3} className="opt-var-count-caret" aria-hidden="true" />
                                        <span>{row.variation_count} 变体</span>
                                    </button>
                                );
                            })() : null}
                            {isAdmin && row.status_key && row.status_key !== 'publish' ? (
                                <span className="oyiso-badge opt-badge--xs" data-tone={STATUS_TONES[row.status_key] || 'neutral'}>
                                    <span className="oyiso-badge-dot" aria-hidden="true" />
                                    <span>{row.status_label}</span>
                                </span>
                            ) : null}
                        </div>
                    </div>
                );

            case 'link':
                return <LinkCell url={row.link} onCopy={msg => showToast(msg, 'success')} />;

            case 'brand':
                if (!row.brands?.length) return <span className="opt-empty-dash">-</span>;
                return (
                    <div className="opt-chip-list">
                        {row.brands.map((b, i) => <span key={i} className="opt-chip">{b}</span>)}
                    </div>
                );

            case 'type':
                return (
                    <span className="oyiso-badge" data-tone="neutral">
                        <span>{row.type || '-'}</span>
                    </span>
                );

            case 'regular_price':
            case 'sale_price':
                if (!row[colKey]) return <span className="opt-empty-dash">-</span>;
                return (
                    <span className={joinClasses('opt-price', colKey === 'sale_price' && 'is-sale')}>
                        {row[colKey]}
                    </span>
                );

            case 'specs':
                return (
                    <SpecsTriggerCell
                        row={row}
                        onOpenSpecs={setSpecsProduct}
                        onCopy={msg => showToast(msg, 'success')}
                    />
                );

            case 'sku':
                if (!row.sku) return <span className="opt-empty-dash">-</span>;
                return <code className="opt-code">{row.sku}</code>;

            case 'categories':
                if (!row.category_list?.length) return <span className="opt-empty-dash">-</span>;
                return (
                    <div className="opt-chip-list">
                        {row.category_list.map((c, i) => <span key={i} className="opt-chip">{c}</span>)}
                    </div>
                );

            case 'tags':
                if (!row.tag_list?.length) return <span className="opt-empty-dash">-</span>;
                return (
                    <div className="opt-chip-list">
                        {row.tag_list.map((t, i) => <span key={i} className="opt-chip">{t}</span>)}
                    </div>
                );

            case 'stock_status':
                if (!row.stock_status) return <span className="opt-empty-dash">-</span>;
                return (
                    <span className="oyiso-badge" data-tone={STOCK_TONES[row.stock_status_key] || 'neutral'}>
                        <span className="oyiso-badge-dot" aria-hidden="true" />
                        <span>{row.stock_status}</span>
                    </span>
                );

            default:
                return <span className="opt-empty-dash">-</span>;
        }
    };

    const hasToolbar = hasWoo && rows.length > 0;

    return (
        <div
            className={joinClasses('opt', showDock && 'has-selection')}
            data-oyiso-product-table
            data-table-slug={initialData.slug || 'catalog'}
        >
            <header className="opt-header">
                <div className="opt-header__inner">
                    <div className="opt-header__top">
                        <div className="opt-header__left">
                            <h1 className="opt-header__title">商品目录</h1>
                            <div className="opt-header__meta">
                                <span className="opt-meta-tag opt-tabular">
                                    {summary.product_count ?? 0} 已发布
                                </span>
                                {isAdmin && (summary.total_count ?? 0) !== (summary.product_count ?? 0) ? (
                                    <span className="opt-meta-tag opt-tabular">
                                        共 {summary.total_count}
                                    </span>
                                ) : null}
                                {summary.generated_short ? (
                                    <SettingsTooltip
                                        content={summary.generated_at ? `数据生成于 ${summary.generated_at}` : undefined}
                                        side="bottom"
                                    >
                                        <span className="opt-meta-date opt-tabular">{summary.generated_short}</span>
                                    </SettingsTooltip>
                                ) : null}
                                {summary.access_mode === 'admin' ? (
                                    <span className="oyiso-badge opt-badge--xs" data-tone="default">
                                        <Lock size={10.5} strokeWidth={2.2} aria-hidden="true" />
                                        <span>仅管理员</span>
                                    </span>
                                ) : summary.access_mode === 'token' ? (
                                    <span className="oyiso-badge opt-badge--xs" data-tone="warning">
                                        <KeyRound size={10.5} strokeWidth={2.2} aria-hidden="true" />
                                        <span>密钥保护</span>
                                    </span>
                                ) : null}
                            </div>
                        </div>

                        <a
                            href={summary.site_url || '/'}
                            className="opt-header-site-link"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <span>{summary.site_name || '返回站点'}</span>
                            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                        </a>
                    </div>

                    {hasWoo ? (
                        <div className="opt-header__actions">
                            <span className="opt-header-sep" aria-hidden="true" />
                            {isAdmin ? (
                                <button
                                    type="button"
                                    className="opt-btn"
                                    data-action="open-import"
                                    onClick={() => setImportOpen(true)}
                                >
                                    <Upload size={14} strokeWidth={1.9} aria-hidden="true" />
                                    <span>导入</span>
                                </button>
                            ) : null}

                            <Popover.Root open={exportMenuOpen} onOpenChange={setExportMenuOpen} modal={false}>
                                <Popover.Trigger
                                    type="button"
                                    className="opt-btn"
                                    data-action="export-trigger"
                                    disabled={!exportTargetRows.length || exportingJson}
                                >
                                    {exportingJson
                                        ? <LoaderCircle size={14} strokeWidth={2} className="opt-spin" aria-hidden="true" />
                                        : <Download size={14} strokeWidth={1.9} aria-hidden="true" />}
                                    <span>导出</span>
                                    <ChevronDown size={13} strokeWidth={2} className="opt-btn-caret" aria-hidden="true" />
                                </Popover.Trigger>
                                <Popover.Portal>
                                    <Popover.Positioner
                                        className="opt-popover-positioner"
                                        sideOffset={5}
                                        collisionPadding={10}
                                        align="end"
                                        positionMethod="fixed"
                                    >
                                        <Popover.Popup className="opt-popover-popup opt-export-popup">
                                            <div className="opt-popover-list">
                                                <button
                                                    type="button"
                                                    className="opt-popover-option"
                                                    data-action="export-json"
                                                    onClick={handleExportJson}
                                                >
                                                    <span className="opt-popover-option-main">
                                                        <FileJson size={14} strokeWidth={1.85} className="opt-menu-icon" aria-hidden="true" />
                                                        <span className="opt-popover-option-label">导出 JSON (含变体)</span>
                                                    </span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="opt-popover-option"
                                                    data-action="export-csv"
                                                    onClick={handleExportCsv}
                                                >
                                                    <span className="opt-popover-option-main">
                                                        <FileSpreadsheet size={14} strokeWidth={1.85} className="opt-menu-icon" aria-hidden="true" />
                                                        <span className="opt-popover-option-label">导出 CSV</span>
                                                    </span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="opt-popover-option"
                                                    data-action="export-markdown"
                                                    onClick={handleExportMarkdown}
                                                >
                                                    <span className="opt-popover-option-main">
                                                        <FileText size={14} strokeWidth={1.85} className="opt-menu-icon" aria-hidden="true" />
                                                        <span className="opt-popover-option-label">导出 Markdown</span>
                                                    </span>
                                                </button>
                                            </div>
                                        </Popover.Popup>
                                    </Popover.Positioner>
                                </Popover.Portal>
                            </Popover.Root>

                            <button
                                type="button"
                                className="opt-btn opt-btn--primary"
                                data-action="copy-markdown"
                                disabled={!exportTargetRows.length}
                                onClick={handleCopyMarkdown}
                            >
                                <Copy size={14} strokeWidth={1.9} aria-hidden="true" />
                                <span>复制 Markdown</span>
                            </button>
                        </div>
                    ) : null}
                </div>
            </header>

            <main className="opt-main">
                {!hasWoo ? (
                    <div className="opt-workspace-card opt-empty-wrap">
                        <SettingsEmptyState
                            illustration="archive"
                            title="未检测到 WooCommerce"
                            description="当前站点暂未启用 WooCommerce，无法生成商品目录。"
                        />
                        {initialData.fallback_url ? <code className="opt-code">{initialData.fallback_url}</code> : null}
                    </div>
                ) : rows.length === 0 ? (
                    <div className="opt-workspace-card opt-empty-wrap">
                        <SettingsEmptyState
                            illustration="files"
                            title="暂无产品数据"
                            description={isAdmin ? '可直接点击「导入」批量创建商品，或在 WooCommerce 发布产品。' : '当前站点尚未发现已发布商品。'}
                        />
                        {isAdmin ? (
                            <button type="button" className="opt-btn opt-btn--primary" onClick={() => setImportOpen(true)}>
                                <Upload size={14} strokeWidth={2} aria-hidden="true" />
                                <span>导入商品</span>
                            </button>
                        ) : null}
                    </div>
                ) : (
                    <section ref={workspaceCardRef} className="opt-workspace-card" aria-label="商品目录列表">
                        {hasToolbar ? (
                            <div className="opt-toolbar">
                                <div className="opt-toolbar-start">
                                    <div className="opt-search">
                                        <Search size={14.5} strokeWidth={2} className="opt-search__icon" aria-hidden="true" />
                                        <input
                                            ref={searchInputRef}
                                            type="text"
                                            className="opt-search__input"
                                            value={search}
                                            placeholder="搜索名称、SKU、分类、规格…"
                                            aria-label="搜索产品"
                                            onChange={e => setSearch(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Escape' && search) {
                                                    e.preventDefault();
                                                    setSearch('');
                                                }
                                            }}
                                        />
                                        {search ? (
                                            <button
                                                type="button"
                                                className="opt-search__clear"
                                                aria-label="清空搜索"
                                                onClick={() => {
                                                    setSearch('');
                                                    searchInputRef.current?.focus();
                                                }}
                                            >
                                                <X size={13} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        ) : (
                                            <kbd className="opt-search__kbd" aria-hidden="true">/</kbd>
                                        )}
                                    </div>

                                    <div className="opt-filters">
                                        {statusOptions.length > 0 ? (
                                            <OptFilterDropdown
                                                icon={Filter}
                                                label="状态"
                                                value={statusFilter}
                                                items={statusOptions}
                                                onChange={setStatusFilter}
                                            />
                                        ) : null}

                                        {categoryOptions.length > 0 ? (
                                            <OptFilterDropdown
                                                icon={FolderTree}
                                                label="分类"
                                                value={categoryFilter}
                                                items={categoryOptions}
                                                onChange={setCategoryFilter}
                                            />
                                        ) : null}

                                        {brandOptions.length > 0 ? (
                                            <OptFilterDropdown
                                                icon={Tag}
                                                label="品牌"
                                                value={brandFilter}
                                                items={brandOptions}
                                                onChange={setBrandFilter}
                                            />
                                        ) : null}

                                        {stockOptions.length > 0 ? (
                                            <OptFilterDropdown
                                                icon={Box}
                                                label="库存"
                                                value={stockFilter}
                                                items={stockOptions}
                                                onChange={setStockFilter}
                                            />
                                        ) : null}

                                        {typeOptions.length > 0 ? (
                                            <OptFilterDropdown
                                                icon={Layers}
                                                label="类型"
                                                value={typeFilter}
                                                items={typeOptions}
                                                onChange={setTypeFilter}
                                            />
                                        ) : null}

                                        {hasActiveFilters ? (
                                            <button type="button" className="opt-btn-reset" onClick={resetFilters}>
                                                <RotateCcw size={12.5} strokeWidth={2} aria-hidden="true" />
                                                <span>重置</span>
                                            </button>
                                        ) : null}
                                    </div>
                                </div>

                                <div className="opt-toolbar-end">
                                    <Popover.Root open={columnsMenuOpen} onOpenChange={setColumnsMenuOpen} modal={false}>
                                        <Popover.Trigger type="button" className="opt-btn opt-btn--filter">
                                            <Columns3 size={13.5} strokeWidth={1.9} className="opt-btn-icon" aria-hidden="true" />
                                            <span>显示字段</span>
                                            <span className="opt-filter-count opt-tabular">{activeColumns.length}/{columns.length}</span>
                                        </Popover.Trigger>
                                        <Popover.Portal>
                                            <Popover.Positioner
                                                className="opt-popover-positioner"
                                                sideOffset={5}
                                                collisionPadding={10}
                                                align="end"
                                                positionMethod="fixed"
                                            >
                                                <Popover.Popup className="opt-popover-popup opt-cols-popup">
                                                    <OverlayScrollBox
                                                        className="opt-popover-scroll"
                                                        viewportClassName="opt-popover-scroll-viewport"
                                                        contentClassName="opt-popover-scroll-content"
                                                        options={{ scrollbars: { autoHide: 'never' } }}
                                                    >
                                                        <div className="opt-popover-list">
                                                            {columns.map(col => {
                                                                const isChecked = col.locked || visibleCols.has(col.key);
                                                                return (
                                                                    <label
                                                                        key={col.key}
                                                                        className={joinClasses('opt-col-item', col.locked && 'is-locked')}
                                                                    >
                                                                        <OptCheckbox
                                                                            checked={isChecked}
                                                                            disabled={col.locked}
                                                                            ariaLabel={`显示${col.label}`}
                                                                            onCheckedChange={() => toggleColumn(col.key)}
                                                                        />
                                                                        <span className="opt-col-label">{col.label}</span>
                                                                        {col.locked ? <span className="opt-col-lock">固定</span> : null}
                                                                    </label>
                                                                );
                                                            })}
                                                        </div>
                                                    </OverlayScrollBox>
                                                </Popover.Popup>
                                            </Popover.Positioner>
                                        </Popover.Portal>
                                    </Popover.Root>

                                    <span className="opt-toolbar-count opt-tabular">
                                        {hasActiveFilters
                                            ? `${filteredAndSortedRows.length} / ${rows.length}`
                                            : `共 ${rows.length} 项`}
                                    </span>
                                </div>
                            </div>
                        ) : null}

                        {filteredAndSortedRows.length === 0 ? (
                            <div className="opt-empty-wrap">
                                <SettingsEmptyState
                                    illustration="default"
                                    title="未找到匹配产品"
                                    description="请调整关键词或清空当前筛选条件。"
                                    compact
                                />
                                <button type="button" className="opt-btn" onClick={resetFilters}>
                                    <RotateCcw size={13.5} strokeWidth={2} aria-hidden="true" />
                                    <span>重置筛选</span>
                                </button>
                            </div>
                        ) : (
                            <>
                                {/* Desktop / Tablet Editorial Table */}
                                {(() => {
                                    const variableVisibleRows = paginatedRows.filter(r => r.variation_count > 0);
                                    const hasAnyVariable = variableVisibleRows.length > 0;
                                    const allVarsExpanded = hasAnyVariable && variableVisibleRows.every(r => expandedIds.has(r.product_id));

                                    const toggleAllVariations = () => {
                                        if (allVarsExpanded) {
                                            setExpandedIds(prev => {
                                                const next = new Set(prev);
                                                variableVisibleRows.forEach(r => next.delete(r.product_id));
                                                return next;
                                            });
                                        } else {
                                            setExpandedIds(prev => {
                                                const next = new Set(prev);
                                                variableVisibleRows.forEach(r => next.add(r.product_id));
                                                return next;
                                            });
                                            variableVisibleRows.forEach(r => loadVariations(r.product_id, false));
                                        }
                                    };

                                    return (
                                        <div className="opt-table-wrap">
                                            <OverlayScrollBox
                                                className="opt-table-scroll"
                                                viewportClassName="opt-table-viewport"
                                                contentClassName="opt-table-content"
                                                options={{ overflow: { x: 'scroll', y: 'hidden' } }}
                                            >
                                                <table className="opt-table">
                                                    <thead>
                                                        <tr>
                                                            <th className="opt-th-check">
                                                                <div
                                                                    className="opt-check-zone"
                                                                    onClick={e => {
                                                                        e.preventDefault();
                                                                        toggleAllPage(!allPageChecked);
                                                                    }}
                                                                >
                                                                    <OptCheckbox
                                                                        checked={allPageChecked}
                                                                        indeterminate={somePageChecked}
                                                                        ariaLabel="全选当前页商品"
                                                                        onClick={e => e.stopPropagation()}
                                                                        onCheckedChange={toggleAllPage}
                                                                    />
                                                                </div>
                                                            </th>
                                                            {hasAnyVariable ? (
                                                                <th className="opt-th-expand" aria-label="展开变体">
                                                                    {variableVisibleRows.length > 1 ? (
                                                                        <SettingsTooltip content={allVarsExpanded ? '收起全部变体' : '展开全部变体'} side="top">
                                                                            <button
                                                                                type="button"
                                                                                className={joinClasses('opt-expand-btn', allVarsExpanded && 'is-open')}
                                                                                aria-label={allVarsExpanded ? '收起全部变体' : '展开全部变体'}
                                                                                aria-expanded={allVarsExpanded}
                                                                                onClick={toggleAllVariations}
                                                                            >
                                                                                <ChevronRight size={14} strokeWidth={2.1} aria-hidden="true" />
                                                                            </button>
                                                                        </SettingsTooltip>
                                                                    ) : null}
                                                                </th>
                                                            ) : null}
                                                            {activeColumns.map(col => {
                                                                const sortable = SORTABLE_COLUMNS.has(col.key);
                                                                const isSorted = sort.key === col.key;
                                                                const isRight = NUMERIC_RIGHT_COLUMNS.has(col.key);
                                                                return (
                                                                    <th
                                                                        key={col.key}
                                                                        data-column-key={col.key}
                                                                        className={joinClasses(isRight && 'is-num')}
                                                                        aria-sort={isSorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                                                                    >
                                                                        {sortable ? (
                                                                            <button
                                                                                type="button"
                                                                                className={joinClasses('opt-th-sort', isSorted && 'is-sorted')}
                                                                                onClick={() => toggleSort(col.key)}
                                                                            >
                                                                                <span>{col.label}</span>
                                                                                {isSorted
                                                                                    ? (sort.dir === 'asc'
                                                                                        ? <ArrowUp size={12.5} strokeWidth={2.2} aria-hidden="true" />
                                                                                        : <ArrowDown size={12.5} strokeWidth={2.2} aria-hidden="true" />)
                                                                                    : <ArrowUpDown size={12} strokeWidth={1.8} className="opt-th-sort-idle" aria-hidden="true" />}
                                                                            </button>
                                                                        ) : (
                                                                            col.label
                                                                        )}
                                                                    </th>
                                                                );
                                                            })}
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {paginatedRows.map(row => {
                                                            const isSelected = visibleIdSet.has(row.product_id) && selectedIds.has(row.product_id);
                                                            const isVariable = row.variation_count > 0;
                                                            const isExpanded = isVariable && expandedIds.has(row.product_id);
                                                            const varState = variationsMap[row.product_id];

                                                            return (
                                                                <Fragment key={row.product_id}>
                                                                    <tr
                                                                        data-product-row={row.product_id}
                                                                        className={joinClasses(
                                                                            isSelected && 'is-selected',
                                                                            isExpanded && 'is-expanded'
                                                                        )}
                                                                    >
                                                                        <td className="opt-td-check">
                                                                            <div
                                                                                className="opt-check-zone"
                                                                                onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }}
                                                                                onClick={e => {
                                                                                    e.preventDefault();
                                                                                    toggleRowSelect(row.product_id, e.shiftKey);
                                                                                }}
                                                                            >
                                                                                <OptCheckbox
                                                                                    checked={isSelected}
                                                                                    ariaLabel={`选择 ${row.name}`}
                                                                                    onClick={e => {
                                                                                        e.stopPropagation();
                                                                                        if (e.shiftKey) {
                                                                                            e.preventDefault();
                                                                                            e.preventBaseUIHandler?.();
                                                                                            toggleRowSelect(row.product_id, true);
                                                                                        }
                                                                                    }}
                                                                                    onCheckedChange={() => toggleRowSelect(row.product_id, false)}
                                                                                />
                                                                            </div>
                                                                        </td>
                                                                        {hasAnyVariable ? (
                                                                            <td className="opt-td-expand">
                                                                                {isVariable ? (
                                                                                    <SettingsTooltip content={isExpanded ? '收起变体' : `展开 ${row.variation_count} 个变体`} side="top">
                                                                                        <button
                                                                                            type="button"
                                                                                            className={joinClasses('opt-expand-btn', isExpanded && 'is-open')}
                                                                                            data-action="expand-variations"
                                                                                            aria-label={isExpanded ? `收起 ${row.name} 的变体` : `展开 ${row.name} 的变体`}
                                                                                            aria-expanded={isExpanded}
                                                                                            onClick={() => toggleExpandVariations(row.product_id)}
                                                                                        >
                                                                                            <ChevronRight size={14} strokeWidth={2.1} aria-hidden="true" />
                                                                                        </button>
                                                                                    </SettingsTooltip>
                                                                                ) : null}
                                                                            </td>
                                                                        ) : null}
                                                                        {activeColumns.map(col => (
                                                                            <td
                                                                                key={col.key}
                                                                                data-column-key={col.key}
                                                                                className={joinClasses(NUMERIC_RIGHT_COLUMNS.has(col.key) && 'is-num')}
                                                                            >
                                                                                {renderCell(col.key, row)}
                                                                            </td>
                                                                        ))}
                                                                    </tr>
                                                                    {isExpanded ? (
                                                                        <VariationTreeRows
                                                                            product={row}
                                                                            state={varState}
                                                                            activeColumns={activeColumns}
                                                                            parentSelected={isSelected}
                                                                            onRetry={() => loadVariations(row.product_id, true)}
                                                                            onRefresh={() => loadVariations(row.product_id, true)}
                                                                            onHoverPreview={showHoverPreview}
                                                                            onClearHoverPreview={clearHoverPreview}
                                                                            onToast={showToast}
                                                                        />
                                                                    ) : null}
                                                                </Fragment>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </OverlayScrollBox>
                                        </div>
                                    );
                                })()}

                                {/* Mobile Scannable Card List (<= 720px) */}
                                <div className="opt-cards" aria-label="产品列表">
                                    <div className="opt-cards-head">
                                        <label className="opt-cards-all">
                                            <OptCheckbox
                                                checked={allPageChecked}
                                                indeterminate={somePageChecked}
                                                ariaLabel="全选当前页商品"
                                                onCheckedChange={toggleAllPage}
                                            />
                                            <span>{totalPages > 1 ? `全选本页 (${paginatedRows.length})` : `全选 (${paginatedRows.length})`}</span>
                                        </label>
                                    </div>
                                    {paginatedRows.map(row => {
                                        const isSelected = selectedIds.has(row.product_id);
                                        return (
                                            <article
                                                key={row.product_id}
                                                className={joinClasses('opt-card', isSelected && 'is-selected')}
                                            >
                                                <div className="opt-card-top">
                                                    <OptCheckbox
                                                        checked={isSelected}
                                                        ariaLabel={`选择 ${row.name}`}
                                                        onCheckedChange={() => toggleRowSelect(row.product_id, false)}
                                                    />
                                                    {visibleCols.has('cover') ? renderCell('cover', row) : null}
                                                    <div className="opt-card-title-wrap">
                                                        {renderCell('name', row)}
                                                    </div>
                                                    {visibleCols.has('stock_status') && row.stock_status ? (
                                                        <div className="opt-card-stock">
                                                            {renderCell('stock_status', row)}
                                                        </div>
                                                    ) : null}
                                                </div>

                                                <div className="opt-card-grid">
                                                    {visibleCols.has('regular_price') && row.regular_price ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">常规价</span>
                                                            {renderCell('regular_price', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('sale_price') && row.sale_price ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">销售价</span>
                                                            {renderCell('sale_price', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('sku') && row.sku ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">SKU</span>
                                                            {renderCell('sku', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('type') && row.type ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">类型</span>
                                                            {renderCell('type', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('brand') && row.brands?.length ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">品牌</span>
                                                            {renderCell('brand', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('categories') && row.category_list?.length ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">分类</span>
                                                            {renderCell('categories', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('tags') && row.tag_list?.length ? (
                                                        <div className="opt-card-kv">
                                                            <span className="opt-card-k">标签</span>
                                                            {renderCell('tags', row)}
                                                        </div>
                                                    ) : null}
                                                    {visibleCols.has('link') && row.link ? (
                                                        <div className="opt-card-kv opt-card-kv--full">
                                                            <span className="opt-card-k">产品链接</span>
                                                            {renderCell('link', row)}
                                                        </div>
                                                    ) : null}
                                                </div>

                                                {visibleCols.has('specs') && row.specs_items?.length ? (
                                                    <div className="opt-card-specs">
                                                        {renderCell('specs', row)}
                                                    </div>
                                                ) : null}

                                                {row.variation_count > 0 ? (() => {
                                                    const isExpanded = expandedIds.has(row.product_id);
                                                    const varState = variationsMap[row.product_id];
                                                    return (
                                                        <div className={joinClasses('opt-card-vars', isExpanded && 'is-open')}>
                                                            <div className="opt-var-collapse">
                                                                <div className="opt-var-collapse-inner">
                                                                    {isExpanded || varState ? (
                                                                        <div className="opt-card-vars-body">
                                                                            <VariationsMobilePanel
                                                                                product={row}
                                                                                state={varState}
                                                                                onRetry={() => loadVariations(row.product_id, true)}
                                                                                onToast={showToast}
                                                                            />
                                                                        </div>
                                                                    ) : null}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })() : null}
                                            </article>
                                        );
                                    })}
                                </div>

                                {showPagination ? (
                                    <OptPagination
                                        page={safePage}
                                        totalPages={totalPages}
                                        pageSize={pageSize}
                                        totalItems={totalFiltered}
                                        pageStart={pageStartIndex + 1}
                                        pageEnd={Math.min(pageStartIndex + paginatedRows.length, totalFiltered)}
                                        onPageChange={handlePageChange}
                                        onPageSizeChange={handlePageSizeChange}
                                    />
                                ) : null}
                            </>
                        )}
                    </section>
                )}
            </main>

            <footer className="opt-footer">
                <span>{summary.site_name || ''}</span>
                {summary.generated_at ? <span>{summary.generated_at}</span> : null}
            </footer>

            {/* Zero-layout-shift floating selection dock */}
            <div
                className={joinClasses('opt-selection-dock', showDock && 'is-open')}
                role="region"
                aria-label="已选操作栏"
                aria-hidden={!showDock}
            >
                <div className="opt-selection-dock__inner">
                    <span className="opt-selection-count opt-tabular">
                        已选 {selectedVisibleRows.length} / {filteredAndSortedRows.length} 项
                    </span>
                    {canSelectAllFiltered ? (
                        <button
                            type="button"
                            className="opt-dock-link"
                            tabIndex={showDock ? 0 : -1}
                            onClick={selectAllFiltered}
                        >
                            全选全部 {filteredAndSortedRows.length} 项
                        </button>
                    ) : null}
                    <span className="opt-dock-sep" aria-hidden="true" />
                    <div className="opt-selection-actions">
                        <button
                            type="button"
                            className="opt-dock-btn opt-dock-btn--primary"
                            tabIndex={showDock ? 0 : -1}
                            onClick={handleCopyMarkdown}
                        >
                            <Copy size={13} strokeWidth={2} aria-hidden="true" />
                            <span>复制 Markdown</span>
                        </button>
                        <button
                            type="button"
                            className="opt-dock-btn"
                            disabled={exportingJson}
                            tabIndex={showDock ? 0 : -1}
                            onClick={handleExportJson}
                        >
                            <FileJson size={13} strokeWidth={2} aria-hidden="true" />
                            <span>导出 JSON</span>
                        </button>
                        <button
                            type="button"
                            className="opt-dock-btn"
                            tabIndex={showDock ? 0 : -1}
                            onClick={handleExportCsv}
                        >
                            <FileSpreadsheet size={13} strokeWidth={2} aria-hidden="true" />
                            <span>导出 CSV</span>
                        </button>
                    </div>
                    <span className="opt-dock-sep" aria-hidden="true" />
                    <SettingsTooltip content="取消选择 (Esc)" side="top">
                        <button
                            type="button"
                            className="opt-selection-clear"
                            aria-label="取消选择"
                            tabIndex={showDock ? 0 : -1}
                            onClick={() => setSelectedIds(new Set())}
                        >
                            <X size={14} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                    </SettingsTooltip>
                </div>
            </div>

            {isAdmin ? (
                <ImportModal
                    open={importOpen}
                    onClose={() => setImportOpen(false)}
                    existingRows={rows}
                    ajax={initialData.ajax}
                    onImported={handleRefreshRows}
                    onToast={showToast}
                />
            ) : null}

            <SpecsModal
                product={specsProduct}
                isAdmin={isAdmin}
                onClose={() => setSpecsProduct(null)}
                onToast={showToast}
            />

            <OptHoverPreview preview={hoverPreview} />
            <OptToasts lifted={showDock} />
        </div>
    );
}
