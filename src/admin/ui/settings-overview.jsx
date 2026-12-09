import { useMemo, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import {
    AlertTriangle,
    ArrowUpRight,
    CheckCircle2,
    ChevronDown,
    Compass,
    Download,
    RefreshCw,
    ShoppingBag,
    Sparkles,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import { SettingsSegmentedControl, SettingsTooltip } from './form-controls';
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

function StoreMetricsCard({ store, refreshing, onRefresh }) {
    const [periodKey, setPeriodKey] = useState('today');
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
        <section className="oyiso-store-card" data-oyiso-store-overview="">
            <div className="oyiso-store-card-head">
                <div className="oyiso-store-card-title">
                    <span className="oyiso-overview-group-icon" aria-hidden="true">
                        <ShoppingBag size={14} strokeWidth={1.9} />
                    </span>
                    <h2>商店销售概览</h2>
                    {store.updatedAt ? (
                        <span className="oyiso-store-updated">
                            {store.currency ? `${store.currency} · ` : ''}更新于 {store.updatedAt}
                        </span>
                    ) : null}
                </div>
                <div className="oyiso-store-card-controls">
                    <SettingsSegmentedControl
                        items={PERIOD_ITEMS}
                        value={periodKey}
                        onValueChange={setPeriodKey}
                        ariaLabel="销售统计周期"
                        size="sm"
                    />
                    {onRefresh ? (
                        <SettingsTooltip content="刷新销售数据" side="bottom">
                            <button
                                type="button"
                                className="oyiso-store-refresh"
                                aria-label="刷新销售数据"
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
                    {links.analytics ? (
                        <a className="oyiso-overview-status-link" href={links.analytics}>
                            WC 报表
                            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                        </a>
                    ) : null}
                </div>
            </div>

            <div className="oyiso-store-metrics">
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
                            <span className="oyiso-badge" data-tone="success">已清零</span>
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
                            <span className="oyiso-badge" data-tone="success">库存正常</span>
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
            </div>
        </section>
    );
}

export function SettingsOverview({ menu, data, version, backupUrl, select, onOpenWelcome, onRefreshOverview, refreshingOverview }) {
    const coreGroups = menu.filter(group => group.id !== 'plugin');
    const pluginGroup = menu.find(group => group.id === 'plugin') || null;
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

    const PluginIcon = pluginGroup ? categoryIcons[pluginGroup.id] : null;

    return (
        <div className="oyiso-settings-overview">
            {alerts.length > 1 ? (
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
            ) : alerts.length === 1 ? (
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
            ) : (
                <div className="oyiso-overview-status">
                    <div className="oyiso-overview-status-row">
                        <span className="oyiso-overview-status-text">
                            <span className="oyiso-overview-status-icon" aria-hidden="true">
                                <CheckCircle2 size={14} strokeWidth={2} />
                            </span>
                            <span>全部模块运行正常</span>
                            {version ? <span className="oyiso-overview-version-tag">v{version}</span> : null}
                        </span>
                        {pageIds.has('oyiso-update') ? (
                            <a className="oyiso-overview-status-link" href="#tab=oyiso-update" onClick={event => go(event, 'oyiso-update')}>
                                更新记录
                                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                            </a>
                        ) : null}
                    </div>
                </div>
            )}

            {hasQuickActions ? (
                <div className="oyiso-overview-actions">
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
                                打开商品信息表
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
                </div>
            ) : null}

            {data.store ? (
                <StoreMetricsCard
                    store={data.store}
                    refreshing={Boolean(refreshingOverview)}
                    onRefresh={onRefreshOverview}
                />
            ) : null}

            <div className="oyiso-overview-grid">
                {coreGroups.map(group => {
                    const Icon = categoryIcons[group.id];
                    return (
                        <section key={group.id} className="oyiso-overview-group">
                            <div className="oyiso-overview-group-head">
                                {Icon ? (
                                    <span className="oyiso-overview-group-icon" aria-hidden="true">
                                        <Icon size={14} strokeWidth={1.9} />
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
                                                    {badge ? (
                                                        <small className="oyiso-badge" data-tone={badge.tone || 'neutral'}>
                                                            {badge.label}
                                                        </small>
                                                    ) : null}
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

                {pluginGroup && pluginGroup.pages?.length ? (
                    <section className="oyiso-overview-group oyiso-overview-group-wide" data-overview-group="plugin">
                        <div className="oyiso-overview-group-head">
                            {PluginIcon ? (
                                <span className="oyiso-overview-group-icon" aria-hidden="true">
                                    <PluginIcon size={14} strokeWidth={1.9} />
                                </span>
                            ) : null}
                            <h2>{pluginGroup.title}</h2>
                        </div>
                        <ul className="oyiso-overview-wide-list">
                            {pluginGroup.pages.map(page => {
                                const badge = resolveBadge(page.id);
                                return (
                                    <li key={page.id}>
                                        <a href={'#tab=' + page.id} onClick={event => go(event, page.id)}>
                                            <span className="oyiso-overview-row-label">{page.title}</span>
                                            <span className="oyiso-overview-row-meta">
                                                {badge ? (
                                                    <small className="oyiso-badge" data-tone={badge.tone || 'neutral'}>
                                                        {badge.label}
                                                    </small>
                                                ) : null}
                                                <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-overview-row-arrow" aria-hidden="true" />
                                            </span>
                                        </a>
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
