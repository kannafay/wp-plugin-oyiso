import { useMemo, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import {
    AlertTriangle,
    ArrowUpRight,
    CheckCircle2,
    ChevronDown,
    Compass,
    Download,
    FileText,
    LayoutTemplate,
    Package,
    RefreshCw,
    Server,
    ShoppingBag,
    Sparkles,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import { SettingsSegmentedControl, SettingsSegmentedTabs, SettingsTooltip } from './form-controls';
import { categoryIcons } from './settings-navigation';

const PERIOD_ITEMS = [
    { key: 'today', value: 'today', label: '今日' },
    { key: 'days7', value: 'days7', label: '近 7 天' },
    { key: 'month', value: 'month', label: '本月' },
];

function StoreSparkline({ daily }) {
    const items = Array.isArray(daily) ? daily : [];
    const maxRev = useMemo(
        () => items.reduce((max, item) => Math.max(max, Number(item.revenue) || 0), 0),
        [items]
    );
    if (!items.length) return null;

    return (
        <div className="oyiso-store-spark" aria-label="近 7 天销售趋势">
            {items.map((item, idx) => {
                const rev = Number(item.revenue) || 0;
                const ratio = maxRev > 0 ? Math.max(0.14, rev / maxRev) : 0.14;
                const isToday = idx === items.length - 1;
                return (
                    <SettingsTooltip
                        key={item.date || idx}
                        content={`${item.label}：${item.revenueFormatted}（${item.orders} 单）`}
                        side="top"
                    >
                        <span
                            className="oyiso-store-spark-bar"
                            data-today={isToday ? 'true' : undefined}
                            data-empty={rev <= 0 ? 'true' : undefined}
                            style={{ '--bar-scale': ratio.toFixed(3) }}
                        />
                    </SettingsTooltip>
                );
            })}
        </div>
    );
}

function SalesMetricsPanel({ store, periodKey, showCatalog }) {
    const period = store.periods?.[periodKey] || store.periods?.today || {
        revenueFormatted: '0',
        orders: 0,
        aovFormatted: '—',
        deltaPct: null,
        deltaDirection: 'flat',
        compareLabel: '较昨日',
    };
    const queue = store.queue || { processing: 0, onHold: 0, pending: 0, actionable: 0 };
    const catalog = store.catalog || { published: 0, outOfStock: 0, lowStock: 0 };
    const links = store.links || {};

    const deltaText = period.deltaPct !== null && period.deltaPct !== undefined
        ? `${period.deltaPct > 0 ? '+' : ''}${period.deltaPct}%`
        : period.deltaDirection === 'up'
            ? '新增'
            : null;

    return (
        <div className="oyiso-store-metrics" data-columns={showCatalog ? '4' : '3'}>
            <a className="oyiso-store-metric" href={links.revenue || links.orders || '#'} data-metric="revenue">
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">销售额</span>
                    {deltaText ? (
                        <span className="oyiso-store-delta" data-direction={period.deltaDirection}>
                            {period.deltaDirection === 'up' ? <TrendingUp size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                            {period.deltaDirection === 'down' ? <TrendingDown size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                            <span>{deltaText}</span>
                        </span>
                    ) : null}
                </div>
                <div className="oyiso-store-metric-value-row">
                    <strong className="oyiso-store-metric-value">{period.revenueFormatted}</strong>
                    <StoreSparkline daily={store.daily7} />
                </div>
                <span className="oyiso-store-metric-sub">
                    {period.compareLabel} · 含处理中与已完成
                </span>
            </a>

            <a className="oyiso-store-metric" href={links.ordersReport || links.orders || '#'} data-metric="orders">
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">成交订单</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                </div>
                <strong className="oyiso-store-metric-value">
                    {period.orders}
                    <small>单</small>
                </strong>
                <span className="oyiso-store-metric-sub">
                    客单价 {period.aovFormatted}
                </span>
            </a>

            <a
                className="oyiso-store-metric"
                href={
                    links.queue
                    || (queue.processing > 0 && queue.onHold === 0
                        ? links.processing
                        : queue.onHold > 0 && queue.processing === 0
                            ? links.onHold
                            : links.orders)
                    || '#'
                }
                data-metric="queue"
            >
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">待处理订单</span>
                    {queue.actionable > 0 ? (
                        <span className="oyiso-badge" data-tone="warning">待跟进</span>
                    ) : (
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    )}
                </div>
                <strong className="oyiso-store-metric-value" data-attention={queue.actionable > 0 ? 'true' : undefined}>
                    {queue.actionable}
                    <small>单</small>
                </strong>
                <span className="oyiso-store-metric-sub">
                    处理中 {queue.processing} · 保留 {queue.onHold}
                    {queue.pending > 0 ? ` · 待付款 ${queue.pending}` : ''}
                </span>
            </a>

            {showCatalog ? (
                <a
                    className="oyiso-store-metric"
                    href={
                        catalog.outOfStock > 0 && links.outOfStock
                            ? links.outOfStock
                            : catalog.lowStock > 0 && links.lowStock
                                ? links.lowStock
                                : (links.products || '#')
                    }
                    data-metric="catalog"
                >
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">在售商品</span>
                        {catalog.outOfStock > 0 ? (
                            <span className="oyiso-badge" data-tone="warning">缺货 {catalog.outOfStock}</span>
                        ) : catalog.lowStock > 0 ? (
                            <span className="oyiso-badge" data-tone="warning">低库存 {catalog.lowStock}</span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">
                        {catalog.published}
                        <small>件</small>
                    </strong>
                    <span className="oyiso-store-metric-sub">
                        {catalog.outOfStock > 0
                            ? `缺货 ${catalog.outOfStock} 件${catalog.lowStock > 0 ? ` · 低库存 ${catalog.lowStock} 件` : ''}`
                            : catalog.lowStock > 0
                                ? `低库存预警 ${catalog.lowStock} 件`
                                : '已发布商品库存健康'}
                    </span>
                </a>
            ) : null}
        </div>
    );
}

function ProductsMetricsPanel({ products, onGo }) {
    const links = products.links || {};
    const outOfStock = Number(products.outOfStock) || 0;
    const lowStock = Number(products.lowStock) || 0;
    const onBackorder = Number(products.onBackorder) || 0;
    const stockAlerts = Number(products.stockAlerts ?? (outOfStock + lowStock)) || 0;
    const draft = Number(products.draft) || 0;
    const pending = Number(products.pending) || 0;
    const onSale = Number(products.onSale) || 0;
    const recent7d = Number(products.recent7d) || 0;
    const viewsEnabled = products.viewsEnabled !== false;

    const publishedSubParts = [];
    if (draft > 0) publishedSubParts.push(`草稿 ${draft}`);
    if (pending > 0) publishedSubParts.push(`待审 ${pending}`);
    if (onSale > 0 && publishedSubParts.length < 2) publishedSubParts.push(`特价 ${onSale}`);
    if (recent7d > 0 && publishedSubParts.length < 2) publishedSubParts.push(`近 7 天 +${recent7d}`);
    const publishedSub = publishedSubParts.length ? publishedSubParts.join(' · ') : '已上架销售';

    const stockSub = stockAlerts > 0
        ? `缺货 ${outOfStock} · 低库存 ${lowStock}${onBackorder > 0 ? ` · 预售 ${onBackorder}` : ''}`
        : onBackorder > 0
            ? `预售 ${onBackorder} 件`
            : '缺货 0 · 低库存 0';

    const stockHref = outOfStock > 0 && links.outOfStock
        ? links.outOfStock
        : lowStock > 0 && links.lowStock
            ? links.lowStock
            : (links.published || links.all || '#');

    return (
        <div className="oyiso-store-metrics" data-columns="3" data-oyiso-products-overview="">
            <a className="oyiso-store-metric" href={links.published || links.all || '#'} data-metric="products-published">
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">在售商品</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                </div>
                <strong className="oyiso-store-metric-value">
                    {products.published ?? 0}
                    <small>件</small>
                </strong>
                <span className="oyiso-store-metric-sub">{publishedSub}</span>
            </a>

            <a className="oyiso-store-metric" href={stockHref} data-metric="products-stock">
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">库存预警</span>
                    {outOfStock > 0 ? (
                        <span className="oyiso-badge" data-tone="warning">缺货 {outOfStock}</span>
                    ) : lowStock > 0 ? (
                        <span className="oyiso-badge" data-tone="warning">低库存 {lowStock}</span>
                    ) : (
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    )}
                </div>
                <strong className="oyiso-store-metric-value" data-attention={stockAlerts > 0 ? 'true' : undefined}>
                    {stockAlerts}
                    <small>件</small>
                </strong>
                <span className="oyiso-store-metric-sub">{stockSub}</span>
            </a>

            <a
                className="oyiso-store-metric"
                href={viewsEnabled ? (links.views || links.published || '#') : '#tab=code-analytics/content-view-metrics'}
                onClick={!viewsEnabled && onGo ? event => onGo(event, 'code-analytics/content-view-metrics') : undefined}
                data-metric="products-views"
            >
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">商品浏览</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                </div>
                <strong className="oyiso-store-metric-value">
                    {products.viewsTotalFormatted ?? String(products.viewsTotal ?? 0)}
                    <small>次</small>
                </strong>
                <span className="oyiso-store-metric-sub">
                    {viewsEnabled ? `近 7 天 +${products.views7dFormatted ?? String(products.views7d ?? 0)}` : '未开启统计'}
                </span>
            </a>
        </div>
    );
}

function MetricLatestRow({ item, emptyLabel, dataRole }) {
    if (!item || !item.title) {
        return (
            <span className="oyiso-store-metric-latest-empty" data-latest={dataRole}>
                {emptyLabel}
            </span>
        );
    }
    const tooltip = item.dateFull ? `${item.title}（${item.dateFull}）` : item.title;
    const content = (
        <>
            <span className="oyiso-store-metric-latest-tag">最新</span>
            <span className="oyiso-store-metric-latest-title">{item.title}</span>
            {item.date ? <span className="oyiso-store-metric-latest-date">{item.date}</span> : null}
        </>
    );
    if (item.url) {
        return (
            <SettingsTooltip content={tooltip} side="bottom">
                <a className="oyiso-store-metric-latest" href={item.url} data-latest={dataRole}>
                    {content}
                </a>
            </SettingsTooltip>
        );
    }
    return (
        <SettingsTooltip content={tooltip} side="bottom">
            <span className="oyiso-store-metric-latest" data-latest={dataRole}>
                {content}
            </span>
        </SettingsTooltip>
    );
}

function PostsMetricsPanel({ posts, onGo }) {
    const links = posts.links || {};
    const draft = Number(posts.draft) || 0;
    const pending = Number(posts.pending) || 0;
    const scheduled = Number(posts.scheduled) || 0;
    const pendingComments = Number(posts.pendingComments) || 0;
    const viewsEnabled = posts.viewsEnabled !== false;

    const publishedMeta = [`草稿 ${draft}`];
    if (pending > 0) publishedMeta.push(`待审 ${pending}`);

    return (
        <div className="oyiso-store-metrics" data-columns="3" data-oyiso-posts-overview="">
            <div className="oyiso-store-metric oyiso-store-metric--split" data-metric="posts-published">
                <a className="oyiso-store-metric-main" href={links.published || links.all || '#'}>
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">已发布文章</span>
                        {!posts.commentsDisabled && pendingComments > 0 ? (
                            <span className="oyiso-badge" data-tone="warning">待审评论 {pendingComments}</span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <div className="oyiso-store-metric-value-row">
                        <strong className="oyiso-store-metric-value">
                            {posts.published ?? 0}
                            <small>篇</small>
                        </strong>
                        <span className="oyiso-store-metric-meta">{publishedMeta.join(' · ')}</span>
                    </div>
                </a>
                <MetricLatestRow
                    item={posts.latestPublished}
                    emptyLabel="暂无已发布文章"
                    dataRole="posts-published"
                />
            </div>

            <div className="oyiso-store-metric oyiso-store-metric--split" data-metric="posts-scheduled">
                <a className="oyiso-store-metric-main" href={links.scheduled || links.all || '#'}>
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">计划文章</span>
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    </div>
                    <div className="oyiso-store-metric-value-row">
                        <strong className="oyiso-store-metric-value">
                            {scheduled}
                            <small>篇</small>
                        </strong>
                    </div>
                </a>
                <MetricLatestRow
                    item={posts.latestScheduled}
                    emptyLabel="暂无计划文章"
                    dataRole="posts-scheduled"
                />
            </div>

            <a
                className="oyiso-store-metric"
                href={viewsEnabled ? (links.views || links.published || '#') : '#tab=code-analytics/content-view-metrics'}
                onClick={!viewsEnabled && onGo ? event => onGo(event, 'code-analytics/content-view-metrics') : undefined}
                data-metric="posts-views"
            >
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">文章浏览</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                </div>
                <strong className="oyiso-store-metric-value">
                    {posts.viewsTotalFormatted ?? String(posts.viewsTotal ?? 0)}
                    <small>次</small>
                </strong>
                <span className="oyiso-store-metric-sub">
                    {viewsEnabled ? `近 7 天 +${posts.views7dFormatted ?? String(posts.views7d ?? 0)}` : '未开启统计'}
                </span>
            </a>
        </div>
    );
}

function PagesMetricsPanel({ pages, onGo }) {
    const links = pages.links || {};
    const draft = Number(pages.draft) || 0;
    const pending = Number(pages.pending) || 0;
    const scheduled = Number(pages.scheduled) || 0;
    const viewsEnabled = pages.viewsEnabled !== false;

    const draftMeta = [];
    if (scheduled > 0) draftMeta.push(`计划 ${scheduled}`);
    if (pending > 0) draftMeta.push(`待审 ${pending}`);

    return (
        <div className="oyiso-store-metrics" data-columns="3" data-oyiso-pages-overview="">
            <div className="oyiso-store-metric oyiso-store-metric--split" data-metric="pages-published">
                <a className="oyiso-store-metric-main" href={links.published || links.all || '#'}>
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">已发布页面</span>
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    </div>
                    <div className="oyiso-store-metric-value-row">
                        <strong className="oyiso-store-metric-value">
                            {pages.published ?? 0}
                            <small>个</small>
                        </strong>
                    </div>
                </a>
                <MetricLatestRow
                    item={pages.latestPublished}
                    emptyLabel="暂无已发布页面"
                    dataRole="pages-published"
                />
            </div>

            <div className="oyiso-store-metric oyiso-store-metric--split" data-metric="pages-draft">
                <a className="oyiso-store-metric-main" href={links.draft || links.all || '#'}>
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">草稿页面</span>
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    </div>
                    <div className="oyiso-store-metric-value-row">
                        <strong className="oyiso-store-metric-value">
                            {draft}
                            <small>个</small>
                        </strong>
                        {draftMeta.length ? <span className="oyiso-store-metric-meta">{draftMeta.join(' · ')}</span> : null}
                    </div>
                </a>
                <MetricLatestRow
                    item={pages.latestDraft}
                    emptyLabel="暂无草稿页面"
                    dataRole="pages-draft"
                />
            </div>

            <a
                className="oyiso-store-metric"
                href={viewsEnabled ? (links.views || links.published || '#') : '#tab=code-analytics/content-view-metrics'}
                onClick={!viewsEnabled && onGo ? event => onGo(event, 'code-analytics/content-view-metrics') : undefined}
                data-metric="pages-views"
            >
                <div className="oyiso-store-metric-head">
                    <span className="oyiso-store-metric-label">页面浏览</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                </div>
                <strong className="oyiso-store-metric-value">
                    {pages.viewsTotalFormatted ?? String(pages.viewsTotal ?? 0)}
                    <small>次</small>
                </strong>
                <span className="oyiso-store-metric-sub">
                    {viewsEnabled ? `近 7 天 +${pages.views7dFormatted ?? String(pages.views7d ?? 0)}` : '未开启统计'}
                </span>
            </a>
        </div>
    );
}

function SiteDataCard({ store, products, posts, pages, refreshing, onRefresh, onGo }) {
    const productsAlerts = Number(products?.stockAlerts ?? ((Number(products?.outOfStock) || 0) + (Number(products?.lowStock) || 0))) || 0;
    const postsAlerts = posts && !posts.commentsDisabled ? (Number(posts.pendingComments) || 0) : 0;

    const tabs = useMemo(() => {
        const list = [];
        if (store) {
            list.push({
                value: 'sales',
                title: '销售',
                icon: <ShoppingBag size={13.5} strokeWidth={1.9} aria-hidden="true" />,
            });
        }
        if (products) {
            list.push({
                value: 'products',
                title: '商品',
                icon: <Package size={13.5} strokeWidth={1.9} aria-hidden="true" />,
                label: productsAlerts > 0
                    ? <span className="oyiso-overview-tab-label">商品<span className="oyiso-overview-tab-dot" aria-hidden="true" /></span>
                    : '商品',
            });
        }
        if (posts) {
            list.push({
                value: 'posts',
                title: '文章',
                icon: <FileText size={13.5} strokeWidth={1.9} aria-hidden="true" />,
                label: postsAlerts > 0
                    ? <span className="oyiso-overview-tab-label">文章<span className="oyiso-overview-tab-dot" aria-hidden="true" /></span>
                    : '文章',
            });
        }
        if (pages) {
            list.push({
                value: 'pages',
                title: '页面',
                icon: <LayoutTemplate size={13.5} strokeWidth={1.9} aria-hidden="true" />,
            });
        }
        return list;
    }, [store, products, posts, pages, productsAlerts, postsAlerts]);

    const [periodKey, setPeriodKey] = useState('today');

    if (!tabs.length) return null;

    const updatedAt = store?.updatedAt || posts?.updatedAt || pages?.updatedAt || '';

    const renderHeadControls = activeKey => {
        const rightLink = activeKey === 'sales'
            ? (store?.links?.analytics ? { href: store.links.analytics, label: 'WC 报表' } : null)
            : activeKey === 'products'
                ? (products?.links?.all ? { href: products.links.all, label: '全部商品' } : null)
                : activeKey === 'pages'
                    ? (pages?.links?.all ? { href: pages.links.all, label: '全部页面' } : null)
                    : (posts?.links?.all ? { href: posts.links.all, label: '全部文章' } : null);

        return (
            <div className="oyiso-store-card-controls">
                {activeKey === 'sales' && store ? (
                    <SettingsSegmentedControl
                        items={PERIOD_ITEMS}
                        value={periodKey}
                        onValueChange={setPeriodKey}
                        ariaLabel="销售统计周期"
                        size="sm"
                    />
                ) : null}

                {activeKey === 'posts' && postsAlerts > 0 && posts?.links?.comments ? (
                    <a className="oyiso-overview-status-link" href={posts.links.comments}>
                        审核评论 ({postsAlerts})
                        <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                    </a>
                ) : null}

                {onRefresh ? (
                    <SettingsTooltip content="刷新概览数据" side="bottom">
                        <button
                            type="button"
                            className="oyiso-store-refresh"
                            aria-label="刷新概览数据"
                            disabled={refreshing}
                            onClick={onRefresh}
                        >
                            <RefreshCw
                                size={13}
                                strokeWidth={1.9}
                                className={refreshing ? 'oyiso-settings-spinner' : undefined}
                                aria-hidden="true"
                            />
                        </button>
                    </SettingsTooltip>
                ) : null}

                {rightLink ? (
                    <a className="oyiso-overview-status-link" href={rightLink.href}>
                        {rightLink.label}
                        <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                    </a>
                ) : null}
            </div>
        );
    };

    const renderPanelContent = tabValue => {
        if (tabValue === 'sales' && store) {
            return <SalesMetricsPanel store={store} periodKey={periodKey} showCatalog={!products} />;
        }
        if (tabValue === 'products' && products) {
            return <ProductsMetricsPanel products={products} onGo={onGo} />;
        }
        if (tabValue === 'posts' && posts) {
            return <PostsMetricsPanel posts={posts} onGo={onGo} />;
        }
        if (tabValue === 'pages' && pages) {
            return <PagesMetricsPanel pages={pages} onGo={onGo} />;
        }
        return null;
    };

    if (tabs.length === 1) {
        const only = tabs[0];
        const singleTitle = only.value === 'sales'
            ? '商店销售概览'
            : only.value === 'products'
                ? '商品情况'
                : only.value === 'pages'
                    ? '页面情况'
                    : '文章情况';
        return (
            <section className="oyiso-store-card" data-oyiso-store-overview="">
                <div className="oyiso-store-card-head">
                    <div className="oyiso-store-card-title">
                        <span className="oyiso-overview-group-icon" aria-hidden="true">{only.icon}</span>
                        <h2>{singleTitle}</h2>
                        {updatedAt ? (
                            <span className="oyiso-store-updated">
                                {only.value === 'sales' && store?.currency ? `${store.currency} · ` : ''}更新于 {updatedAt}
                            </span>
                        ) : null}
                    </div>
                    {renderHeadControls(only.value)}
                </div>
                {renderPanelContent(only.value)}
            </section>
        );
    }

    return (
        <section className="oyiso-store-card" data-oyiso-store-overview="">
            <SettingsSegmentedTabs
                keyId="oyiso-overview-data"
                tabs={tabs}
                value={tabs[0].value}
                ariaLabel="概览数据分类"
                size="md"
                renderBar={(tabBar, activeIdx) => {
                    const activeKey = tabs[activeIdx]?.value || tabs[0].value;
                    return (
                        <div className="oyiso-store-card-head">
                            <div className="oyiso-store-card-title">
                                {tabBar}
                                {updatedAt ? (
                                    <span className="oyiso-store-updated">
                                        {activeKey === 'sales' && store?.currency ? `${store.currency} · ` : ''}更新于 {updatedAt}
                                    </span>
                                ) : null}
                            </div>
                            {renderHeadControls(activeKey)}
                        </div>
                    );
                }}
                renderPanel={tab => renderPanelContent(tab.value)}
            />
        </section>
    );
}

function OverviewRowStatus({ badge }) {
    if (!badge || !badge.label) return null;
    if (badge.tone === 'warning') {
        return (
            <small className="oyiso-badge" data-tone="warning">
                {badge.label}
            </small>
        );
    }
    return (
        <small className="oyiso-overview-state" data-tone={badge.tone || 'neutral'}>
            {badge.tone === 'success' ? <span className="oyiso-overview-state-dot" aria-hidden="true" /> : null}
            <span>{badge.label}</span>
        </small>
    );
}

export function SettingsOverview({ menu, data, version, backupUrl, select, onOpenWelcome, onRefreshOverview, refreshingOverview }) {
    const visibleGroups = menu.filter(group => group.pages?.length);
    const environmentItems = Array.isArray(data.environment?.items) ? data.environment.items : [];
    const pageIds = new Set(menu.flatMap(group => group.pages.map(page => page.id)));
    const alerts = (data.alerts || []).filter(alert => pageIds.has(alert.page));

    function go(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    function resolveBadge(pageId) {
        const badge = data.badges?.[pageId];
        if (badge && badge.label) return badge;
        const label = data.labels?.[pageId];
        if (!label) return null;
        return { label, tone: label === '已启用' ? 'success' : 'neutral' };
    }

    const hasQuickActions = Boolean(
        onOpenWelcome
        || (data.productUrl && pageIds.has('plugin-extensions/woocommerce-product-table'))
        || backupUrl
        || pageIds.has('oyiso-update')
        || pageIds.has('rest-api')
    );

    const quickActions = hasQuickActions ? (
        <div className="oyiso-overview-actions-list">
            {onOpenWelcome ? (
                <button className="oyiso-overview-action" type="button" onClick={onOpenWelcome}>
                    <Compass size={13} strokeWidth={1.8} aria-hidden="true" />
                    快速引导
                </button>
            ) : null}
            {data.productUrl && pageIds.has('plugin-extensions/woocommerce-product-table') ? (
                <a className="oyiso-overview-action" href={data.productUrl} target="_blank" rel="noopener noreferrer">
                    <ArrowUpRight size={13} strokeWidth={1.8} aria-hidden="true" />
                    商品信息表
                </a>
            ) : null}
            {backupUrl ? (
                <a className="oyiso-overview-action" href={backupUrl}>
                    <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                    备份配置
                </a>
            ) : null}
            {pageIds.has('oyiso-update') ? (
                <a className="oyiso-overview-action" href="#tab=oyiso-update" onClick={event => go(event, 'oyiso-update')}>
                    <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                    检查更新
                </a>
            ) : null}
            {pageIds.has('rest-api') ? (
                <button
                    className="oyiso-overview-action oyiso-overview-action-primary"
                    type="button"
                    onClick={() => document.dispatchEvent(new Event('oyiso-rest-api-copy'))}
                >
                    <Sparkles size={13} strokeWidth={1.8} aria-hidden="true" />
                    复制 API 给 AI
                </button>
            ) : null}
        </div>
    ) : null;

    return (
        <div className="oyiso-settings-overview">
            {alerts.length > 1 ? (
                <>
                    <Collapsible.Root defaultOpen={false} className="oyiso-overview-status" data-attention="true">
                        <Collapsible.Trigger className="oyiso-overview-status-trigger">
                            <span className="oyiso-overview-status-text">
                                <span className="oyiso-overview-status-icon" aria-hidden="true">
                                    <AlertTriangle size={14} strokeWidth={2} />
                                </span>
                                <span>有 {alerts.length} 项提醒待处理</span>
                            </span>
                            <span className="oyiso-overview-status-toggle">
                                <span className="oyiso-dependent-disclosure-label" aria-hidden="true">
                                    <span className="oyiso-dependent-disclosure-text is-closed">展开</span>
                                    <span className="oyiso-dependent-disclosure-text is-open">收起</span>
                                </span>
                                <ChevronDown size={14} strokeWidth={2} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                            </span>
                        </Collapsible.Trigger>
                        <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                            <div className="oyiso-settings-collapsible-clip">
                                <div className="oyiso-overview-status-list">
                                    {alerts.map(({ page, message }) => (
                                        <div key={message} className="oyiso-overview-status-item">
                                            <span className="oyiso-overview-status-item-text">
                                                <span className="oyiso-overview-status-dot" aria-hidden="true" />
                                                <span>{message}</span>
                                            </span>
                                            <a className="oyiso-overview-status-link" href={'#tab=' + page} onClick={event => go(event, page)}>
                                                处理
                                                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                                            </a>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </Collapsible.Panel>
                    </Collapsible.Root>
                    {quickActions ? <div className="oyiso-overview-actions">{quickActions}</div> : null}
                </>
            ) : alerts.length === 1 ? (
                <>
                    <div className="oyiso-overview-status" data-attention="true">
                        <div className="oyiso-overview-status-row">
                            <span className="oyiso-overview-status-text">
                                <span className="oyiso-overview-status-icon" aria-hidden="true">
                                    <AlertTriangle size={14} strokeWidth={2} />
                                </span>
                                <span>{alerts[0].message}</span>
                            </span>
                            <a className="oyiso-overview-status-link" href={'#tab=' + alerts[0].page} onClick={event => go(event, alerts[0].page)}>
                                处理
                                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                            </a>
                        </div>
                    </div>
                    {quickActions ? <div className="oyiso-overview-actions">{quickActions}</div> : null}
                </>
            ) : (
                <div className="oyiso-overview-status oyiso-overview-topbar">
                    <div className="oyiso-overview-status-row">
                        <span className="oyiso-overview-status-text">
                            <span className="oyiso-overview-status-icon" aria-hidden="true">
                                <CheckCircle2 size={14} strokeWidth={2} />
                            </span>
                            <span>运行正常</span>
                            {version ? <span className="oyiso-overview-version-tag">v{version}</span> : null}
                        </span>
                        {quickActions}
                    </div>
                </div>
            )}

            {data.store || data.products || data.posts || data.pages ? (
                <SiteDataCard
                    store={data.store}
                    products={data.products}
                    posts={data.posts}
                    pages={data.pages}
                    refreshing={Boolean(refreshingOverview)}
                    onRefresh={onRefreshOverview}
                    onGo={go}
                />
            ) : null}

            <div className="oyiso-overview-grid">
                {visibleGroups.map(group => {
                    const Icon = categoryIcons[group.id];
                    return (
                        <section key={group.id} className="oyiso-overview-group" data-overview-group={group.id}>
                            <div className="oyiso-overview-group-head">
                                {Icon ? (
                                    <span className="oyiso-overview-group-icon" aria-hidden="true">
                                        <Icon size={14} strokeWidth={1.85} />
                                    </span>
                                ) : null}
                                <h2>{group.title}</h2>
                            </div>
                            <ul>
                                {group.pages.map(page => {
                                    const badge = resolveBadge(page.id);
                                    return (
                                        <li key={page.id}>
                                            <a href={'#tab=' + page.id} onClick={event => go(event, page.id)}>
                                                <span className="oyiso-overview-row-label">{page.title}</span>
                                                <span className="oyiso-overview-row-meta">
                                                    <OverviewRowStatus badge={badge} />
                                                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-overview-row-arrow" aria-hidden="true" />
                                                </span>
                                            </a>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    );
                })}

                {environmentItems.length ? (
                    <section className="oyiso-overview-group" data-overview-group="environment">
                        <div className="oyiso-overview-group-head">
                            <span className="oyiso-overview-group-icon" aria-hidden="true">
                                <Server size={14} strokeWidth={1.85} />
                            </span>
                            <h2>运行环境</h2>
                        </div>
                        <ul>
                            {environmentItems.map(item => {
                                const status = { label: item.value, tone: item.tone || 'neutral' };
                                return (
                                    <li key={item.id || item.label}>
                                        {item.url ? (
                                            <a href={item.url}>
                                                <span className="oyiso-overview-row-label">{item.label}</span>
                                                <span className="oyiso-overview-row-meta">
                                                    <OverviewRowStatus badge={status} />
                                                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-overview-row-arrow" aria-hidden="true" />
                                                </span>
                                            </a>
                                        ) : (
                                            <div className="oyiso-overview-row-static">
                                                <span className="oyiso-overview-row-label">{item.label}</span>
                                                <span className="oyiso-overview-row-meta">
                                                    <OverviewRowStatus badge={status} />
                                                </span>
                                            </div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ) : null}
            </div>
        </div>
    );
}
