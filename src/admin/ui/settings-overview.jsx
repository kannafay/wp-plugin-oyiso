import { useEffect, useId, useMemo, useState } from '@wordpress/element';
import { Collapsible } from '@base-ui/react/collapsible';
import { Menu } from '@base-ui/react/menu';
import {
    Area,
    AreaChart,
    Bar,
    BarChart,
    CartesianGrid,
    LabelList,
    XAxis,
    YAxis,
} from 'recharts';
import {
    AlertTriangle,
    ArrowUpRight,
    Check,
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
import { ChartContainer, ChartTooltip, ChartTooltipContent } from './chart';
import { SettingsSegmentedControl, SettingsSegmentedTabs, SettingsTooltip } from './form-controls';
import { categoryIcons } from './settings-navigation';

const PERIOD_ITEMS = [
    { key: 'today', value: 'today', label: '今日' },
    { key: 'days7', value: 'days7', label: '近 7 天' },
    { key: 'month', value: 'month', label: '本月' },
];

const CHART_RANGE_ITEMS = [
    { key: 'days7', value: 'days7', label: '近 7 天' },
    { key: 'days30', value: 'days30', label: '近 30 天' },
];

const AUTO_REFRESH_OPTIONS = [
    { value: 5, label: '每 5 秒', shortLabel: '5s' },
    { value: 10, label: '每 10 秒', shortLabel: '10s' },
    { value: 30, label: '每 30 秒', shortLabel: '30s' },
    { value: 60, label: '每 1 分钟', shortLabel: '1m' },
    { value: 0, label: '关闭自动刷新', shortLabel: '关闭' },
];

const REVENUE_CHART_CONFIG = {
    revenue: {
        label: '销售额',
        color: 'var(--oyiso-chart-1, #3858e9)',
    },
};

const RANKING_CHART_CONFIG = {
    qty: {
        label: '销售数量',
        color: 'var(--oyiso-chart-2, #4f6ef7)',
    },
};

const DAILY_PRODUCT_COLORS = [
    'var(--oyiso-chart-1, #3858e9)',
    'var(--oyiso-chart-3, #0ea5e9)',
    'var(--oyiso-chart-4, #10b981)',
    'var(--oyiso-chart-5, #f59e0b)',
    'var(--oyiso-chart-6, #8b5cf6)',
    'var(--oyiso-chart-7, #ec4899)',
];
const OTHER_PRODUCT_COLOR = '#94a3b8';

function formatCompactMoney(value, symbol = '', position = 'left') {
    const num = Number(value) || 0;
    const abs = Math.abs(num);
    let text;
    if (abs >= 1000000) text = `${(num / 1000000).toFixed(abs >= 10000000 ? 0 : 1).replace(/\.0$/, '')}M`;
    else if (abs >= 1000) text = `${(num / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, '')}k`;
    else text = Number.isInteger(num) ? String(num) : num.toFixed(0);
    if (!symbol) return text;
    if (position === 'right') return `${text}${symbol}`;
    if (position === 'right_space') return `${text} ${symbol}`;
    if (position === 'left_space') return `${symbol} ${text}`;
    return `${symbol}${text}`;
}

function truncateLabel(text, max = 14) {
    const str = String(text || '').trim();
    if (!str) return '—';
    const chars = Array.from(str);
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : str;
}

function DailyProductsTooltip({ active, payload, colorMap, focusedKey, focusedSeries }) {
    if (!active || !Array.isArray(payload) || !payload.length) {
        return null;
    }
    const day = payload[0]?.payload;
    if (!day) return null;

    const allItems = Array.isArray(day.items) ? day.items : [];
    let visibleItems = allItems;
    if (focusedKey) {
        visibleItems = allItems.filter(item => item.key === focusedKey);
    }

    const shown = visibleItems.slice(0, 10);
    const hidden = visibleItems.slice(10);
    const hiddenQty = hidden.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const focusedTotal = focusedKey
        ? (Number(day[focusedKey]) || visibleItems.reduce((sum, item) => sum + (Number(item.qty) || 0), 0))
        : (Number(day.totalQty) || 0);

    return (
        <div className="oyiso-chart-tooltip">
            <div className="oyiso-chart-tooltip-label">{day.date || day.label}</div>
            <div className="oyiso-chart-tooltip-list">
                {shown.length ? (
                    <>
                        {shown.map((item, idx) => (
                            <div key={`${item.key}-${item.productId || idx}`} className="oyiso-chart-tooltip-row">
                                <span className="oyiso-chart-tooltip-name">
                                    <span
                                        className="oyiso-chart-tooltip-indicator"
                                        data-indicator="dot"
                                        style={{ '--indicator-color': colorMap[item.key] || OTHER_PRODUCT_COLOR }}
                                        aria-hidden="true"
                                    />
                                    <span className="oyiso-chart-tooltip-item-label">{item.name}</span>
                                </span>
                                <span className="oyiso-chart-tooltip-value">{item.qty} 件</span>
                            </div>
                        ))}
                        {hidden.length ? (
                            <div className="oyiso-chart-tooltip-row">
                                <span className="oyiso-chart-tooltip-name">其他 {hidden.length} 款</span>
                                <span className="oyiso-chart-tooltip-value">{hiddenQty} 件</span>
                            </div>
                        ) : null}
                        <div className="oyiso-chart-tooltip-row oyiso-chart-tooltip-row--extra">
                            <span className="oyiso-chart-tooltip-name">
                                {focusedSeries ? focusedSeries.name : '当日合计'}
                            </span>
                            <span className="oyiso-chart-tooltip-value">{focusedTotal} 件</span>
                        </div>
                    </>
                ) : (
                    <div className="oyiso-chart-tooltip-row">
                        <span className="oyiso-chart-tooltip-name">
                            {focusedSeries ? `${focusedSeries.name} 当日无成交` : '当日无商品成交'}
                        </span>
                        <span className="oyiso-chart-tooltip-value">0 件</span>
                    </div>
                )}
            </div>
        </div>
    );
}

function SalesChartsPanel({ store }) {
    const [chartRange, setChartRange] = useState('days7');
    const [focusedProductKey, setFocusedProductKey] = useState(null);
    const rawGradientId = useId();
    const gradientId = `oyiso-sales-fill-${rawGradientId.replace(/:/g, '')}`;

    const reducedMotion = typeof window !== 'undefined'
        && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const [animateCharts, setAnimateCharts] = useState(!reducedMotion);

    // Only animate the initial page-load draw; never replay intro sweep on menu switches or auto-refresh polls.
    useEffect(() => {
        if (!animateCharts) return undefined;
        const timer = window.setTimeout(() => setAnimateCharts(false), 650);
        return () => window.clearTimeout(timer);
    }, [animateCharts]);

    const daily30 = useMemo(
        () => (Array.isArray(store.daily30) && store.daily30.length
            ? store.daily30
            : (Array.isArray(store.daily7) ? store.daily7 : [])),
        [store.daily30, store.daily7]
    );
    const daily7 = useMemo(
        () => (Array.isArray(store.daily7) && store.daily7.length
            ? store.daily7
            : daily30.slice(-7)),
        [store.daily7, daily30]
    );

    const activeDaily = chartRange === 'days30' ? daily30 : daily7;
    const maxRevenue = useMemo(
        () => activeDaily.reduce((max, item) => Math.max(max, Number(item.revenue) || 0), 0),
        [activeDaily]
    );
    const windowSummary = useMemo(() => {
        let rev = 0;
        let orders = 0;
        for (const item of activeDaily) {
            rev += Number(item.revenue) || 0;
            orders += Number(item.orders) || 0;
        }
        return { revenue: rev, orders };
    }, [activeDaily]);

    const rawProducts = chartRange === 'days30'
        ? (Array.isArray(store.topProducts?.days30) ? store.topProducts.days30 : [])
        : (Array.isArray(store.topProducts?.days7) ? store.topProducts.days7 : []);

    const rankingData = useMemo(
        () => rawProducts.map(item => ({
            ...item,
            qty: Number(item.qty) || 0,
            shortName: truncateLabel(item.name, 14),
        })),
        [rawProducts]
    );

    const totalQty = chartRange === 'days30'
        ? (Number(store.topProducts?.totalQty30) || rankingData.reduce((sum, item) => sum + item.qty, 0))
        : (Number(store.topProducts?.totalQty7) || rankingData.reduce((sum, item) => sum + item.qty, 0));

    const activeDailyProducts = chartRange === 'days30'
        ? store.dailyProducts?.days30
        : store.dailyProducts?.days7;

    const productSeries = useMemo(
        () => (Array.isArray(activeDailyProducts?.series) ? activeDailyProducts.series : []),
        [activeDailyProducts]
    );

    const dailyProductDays = useMemo(() => {
        if (Array.isArray(activeDailyProducts?.days) && activeDailyProducts.days.length) {
            return activeDailyProducts.days;
        }
        return activeDaily.map(day => ({
            date: day.date,
            label: day.label,
            totalQty: 0,
            items: [],
        }));
    }, [activeDailyProducts, activeDaily]);

    const { dailyProductsConfig, dailyProductColorMap } = useMemo(() => {
        const cfg = {};
        const colors = {};
        productSeries.forEach((item, idx) => {
            const color = item.key === 'other'
                ? OTHER_PRODUCT_COLOR
                : DAILY_PRODUCT_COLORS[idx % DAILY_PRODUCT_COLORS.length];
            cfg[item.key] = { label: item.name, color };
            colors[item.key] = color;
        });
        return { dailyProductsConfig: cfg, dailyProductColorMap: colors };
    }, [productSeries]);

    const activeFocusedKey = productSeries.some(item => item.key === focusedProductKey) ? focusedProductKey : null;
    const focusedSeries = activeFocusedKey
        ? productSeries.find(item => item.key === activeFocusedKey) || null
        : null;
    const visibleSeries = activeFocusedKey
        ? productSeries.filter(item => item.key === activeFocusedKey)
        : productSeries;
    const maxDailyProductQty = useMemo(() => {
        return dailyProductDays.reduce((max, day) => {
            const val = activeFocusedKey ? (Number(day[activeFocusedKey]) || 0) : (Number(day.totalQty) || 0);
            return Math.max(max, val);
        }, 0);
    }, [dailyProductDays, activeFocusedKey]);

    if (!daily30.length && !rankingData.length && !store.topProducts) {
        return null;
    }

    const symbol = store.currencySymbol || '';
    const position = store.currencyPosition || 'left';
    const rangeSpan = activeDaily.length >= 2
        ? `${activeDaily[0].label} – ${activeDaily[activeDaily.length - 1].label}`
        : '';
    const rangeLabel = chartRange === 'days30' ? '近 30 天' : '近 7 天';

    const formatWindowTotal = () => {
        if (chartRange === 'days7' && store.periods?.days7?.revenueFormatted) {
            return store.periods.days7.revenueFormatted;
        }
        const rounded = windowSummary.revenue.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
        if (!symbol) return rounded;
        if (position === 'right') return `${rounded}${symbol}`;
        if (position === 'right_space') return `${rounded} ${symbol}`;
        if (position === 'left_space') return `${symbol} ${rounded}`;
        return `${symbol}${rounded}`;
    };

    const barHeight = 224;
    const barSize = rankingData.length >= 7 ? 16 : 20;

    return (
        <div className="oyiso-sales-charts-wrap" data-oyiso-sales-charts="" data-chart-range={chartRange}>
            <div className="oyiso-sales-charts-toolbar">
                <span className="oyiso-sales-charts-range">{rangeSpan}</span>
                <SettingsSegmentedControl
                    items={CHART_RANGE_ITEMS}
                    value={chartRange}
                    onValueChange={setChartRange}
                    ariaLabel="销售图表时间范围"
                    size="sm"
                />
            </div>

            <div className="oyiso-sales-charts-grid">
                <div className="oyiso-sales-chart-panel" data-sales-chart="revenue">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title">每日销售额</span>
                        <span className="oyiso-sales-chart-summary">
                            {formatWindowTotal()} · {windowSummary.orders} 单
                        </span>
                    </div>
                    <ChartContainer id="sales-revenue" config={REVENUE_CHART_CONFIG} height={224}>
                        <AreaChart data={activeDaily} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                            <defs>
                                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="var(--color-revenue)" stopOpacity={0.32} />
                                    <stop offset="95%" stopColor="var(--color-revenue)" stopOpacity={0.02} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--oyiso-row-border, #eef2f7)" />
                            <XAxis
                                dataKey="label"
                                tickLine={false}
                                axisLine={false}
                                tickMargin={8}
                                minTickGap={chartRange === 'days30' ? 28 : 12}
                            />
                            <YAxis
                                tickLine={false}
                                axisLine={false}
                                tickMargin={6}
                                width={54}
                                domain={maxRevenue > 0 ? [0, 'auto'] : [0, 100]}
                                tickFormatter={value => formatCompactMoney(value, symbol, position)}
                            />
                            <ChartTooltip
                                cursor={{ stroke: 'var(--oyiso-border, #d8e1ee)', strokeWidth: 1, strokeDasharray: '3 3' }}
                                content={
                                    <ChartTooltipContent
                                        indicator="dot"
                                        labelFormatter={(_, payload) => payload?.[0]?.payload?.date || ''}
                                        valueFormatter={(value, _, item) => item?.payload?.revenueFormatted || formatCompactMoney(value, symbol, position)}
                                        extraLines={point => (point ? [{ label: '成交订单', value: `${point.orders ?? 0} 单` }] : [])}
                                    />
                                }
                            />
                            <Area
                                dataKey="revenue"
                                type="monotone"
                                fill={`url(#${gradientId})`}
                                stroke="var(--color-revenue)"
                                strokeWidth={2}
                                activeDot={{ r: 4, strokeWidth: 2, stroke: '#ffffff', fill: 'var(--color-revenue)' }}
                                isAnimationActive={animateCharts}
                                animationDuration={420}
                            />
                        </AreaChart>
                    </ChartContainer>
                </div>

                <div className="oyiso-sales-chart-panel" data-sales-chart="products">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title">产品销量排名</span>
                        <span className="oyiso-sales-chart-summary">
                            {rankingData.length ? `TOP ${rankingData.length} · 共 ${totalQty} 件` : '共 0 件'}
                        </span>
                    </div>
                    {rankingData.length ? (
                        <ChartContainer id="sales-products" config={RANKING_CHART_CONFIG} height={barHeight}>
                            <BarChart
                                data={rankingData}
                                layout="vertical"
                                margin={{ top: 4, right: 44, left: 0, bottom: 4 }}
                            >
                                <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke="var(--oyiso-row-border, #eef2f7)" />
                                <XAxis type="number" hide domain={[0, 'dataMax']} />
                                <YAxis
                                    dataKey="shortName"
                                    type="category"
                                    tickLine={false}
                                    axisLine={false}
                                    width={116}
                                    tickMargin={8}
                                />
                                <ChartTooltip
                                    cursor={{ fill: 'rgba(56, 88, 233, 0.05)', radius: 6 }}
                                    content={
                                        <ChartTooltipContent
                                            indicator="dot"
                                            labelFormatter={(_, payload) => payload?.[0]?.payload?.name || ''}
                                            valueFormatter={value => `${value} 件`}
                                            extraLines={point => (point?.revenueFormatted
                                                ? [{ label: '商品销售额', value: point.revenueFormatted }]
                                                : [])}
                                        />
                                    }
                                />
                                <Bar
                                    dataKey="qty"
                                    fill="var(--color-qty)"
                                    radius={[0, 5, 5, 0]}
                                    barSize={barSize}
                                    isAnimationActive={animateCharts}
                                    animationDuration={420}
                                    className="oyiso-chart-rank-bar"
                                    onClick={entry => {
                                        const url = entry?.url || entry?.payload?.url;
                                        if (url) window.location.href = url;
                                    }}
                                >
                                    <LabelList
                                        dataKey="qty"
                                        position="right"
                                        offset={8}
                                        className="oyiso-chart-bar-label"
                                        formatter={value => `${value} 件`}
                                    />
                                </Bar>
                            </BarChart>
                        </ChartContainer>
                    ) : (
                        <div className="oyiso-sales-chart-empty" data-sales-chart-empty="products">
                            <span>{rangeLabel}暂无商品成交</span>
                        </div>
                    )}
                </div>
            </div>

            <div className="oyiso-sales-chart-panel oyiso-sales-chart-panel--full" data-sales-chart="daily-products">
                <div className="oyiso-sales-chart-head">
                    <span className="oyiso-sales-chart-title">每日各产品销量</span>
                    <span className="oyiso-sales-chart-summary">
                        {focusedSeries
                            ? `${focusedSeries.name} · 共 ${focusedSeries.totalQty} 件`
                            : productSeries.length
                                ? `${productSeries.length} 项分组 · 共 ${totalQty} 件`
                                : '共 0 件'}
                    </span>
                </div>

                {productSeries.length ? (
                    <>
                        <div className="oyiso-chart-legend" role="group" aria-label="按产品筛选每日销量">
                            {activeFocusedKey ? (
                                <button
                                    type="button"
                                    className="oyiso-chart-legend-pill oyiso-chart-legend-pill--all"
                                    onClick={() => setFocusedProductKey(null)}
                                >
                                    全部
                                </button>
                            ) : null}
                            {productSeries.map(seriesItem => {
                                const isFocused = activeFocusedKey === seriesItem.key;
                                const isDimmed = Boolean(activeFocusedKey) && !isFocused;
                                return (
                                    <button
                                        key={seriesItem.key}
                                        type="button"
                                        className="oyiso-chart-legend-pill"
                                        data-product-key={seriesItem.key}
                                        data-active={isFocused ? 'true' : undefined}
                                        data-dimmed={isDimmed ? 'true' : undefined}
                                        aria-pressed={isFocused}
                                        onClick={() => setFocusedProductKey(prev => (prev === seriesItem.key ? null : seriesItem.key))}
                                    >
                                        <span
                                            className="oyiso-chart-legend-dot"
                                            style={{ backgroundColor: dailyProductColorMap[seriesItem.key] || OTHER_PRODUCT_COLOR }}
                                            aria-hidden="true"
                                        />
                                        <span className="oyiso-chart-legend-label">{truncateLabel(seriesItem.name, 16)}</span>
                                        <span className="oyiso-chart-legend-count">{seriesItem.totalQty}</span>
                                    </button>
                                );
                            })}
                        </div>
                        <ChartContainer id="sales-daily-products" config={dailyProductsConfig} height={210}>
                            <BarChart data={dailyProductDays} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--oyiso-row-border, #eef2f7)" />
                                <XAxis
                                    dataKey="label"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                    minTickGap={chartRange === 'days30' ? 28 : 12}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={6}
                                    width={42}
                                    allowDecimals={false}
                                    domain={maxDailyProductQty > 0 ? [0, 'auto'] : [0, 5]}
                                    tickFormatter={value => `${value}`}
                                />
                                <ChartTooltip
                                    cursor={{ fill: 'rgba(56, 88, 233, 0.05)', radius: 4 }}
                                    content={
                                        <DailyProductsTooltip
                                            colorMap={dailyProductColorMap}
                                            focusedKey={activeFocusedKey}
                                            focusedSeries={focusedSeries}
                                        />
                                    }
                                />
                                {visibleSeries.map((seriesItem, idx) => {
                                    const isSingle = visibleSeries.length === 1;
                                    const isTop = idx === visibleSeries.length - 1;
                                    return (
                                        <Bar
                                            key={seriesItem.key}
                                            dataKey={seriesItem.key}
                                            name={seriesItem.name}
                                            stackId="daily-products"
                                            fill={`var(--color-${seriesItem.key})`}
                                            stroke={isSingle ? 'none' : '#ffffff'}
                                            strokeWidth={isSingle ? 0 : 1}
                                            radius={isSingle || isTop ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                                            maxBarSize={chartRange === 'days30' ? 18 : 34}
                                            isAnimationActive={animateCharts}
                                            animationDuration={420}
                                        />
                                    );
                                })}
                            </BarChart>
                        </ChartContainer>
                    </>
                ) : (
                    <div className="oyiso-sales-chart-empty oyiso-sales-chart-empty--compact" data-sales-chart-empty="daily-products">
                        <span>{rangeLabel}暂无每日产品销量数据</span>
                    </div>
                )}
            </div>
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
        <>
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
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">{period.revenueFormatted}</strong>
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
            <SalesChartsPanel store={store} />
        </>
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

function AutoRefreshControl({ value = 5, onChange }) {
    const current = AUTO_REFRESH_OPTIONS.find(opt => opt.value === value) || AUTO_REFRESH_OPTIONS[0];
    const active = current.value > 0;

    return (
        <Menu.Root modal={false}>
            <SettingsTooltip content="自动拉取频率" side="bottom">
                <Menu.Trigger
                    className="oyiso-store-autorefresh"
                    data-active={active ? 'true' : 'false'}
                    data-auto-refresh-trigger=""
                    aria-label="自动刷新频率"
                >
                    <span className="oyiso-store-autorefresh-dot" aria-hidden="true" />
                    <span>{active ? `自动 ${current.shortLabel}` : '自动关闭'}</span>
                    <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
                </Menu.Trigger>
            </SettingsTooltip>
            <Menu.Portal>
                <Menu.Positioner className="oyiso-settings-popup-positioner" align="end" sideOffset={6} collisionPadding={12}>
                    <Menu.Popup className="oyiso-settings-popup oyiso-settings-menu oyiso-store-autorefresh-menu">
                        {AUTO_REFRESH_OPTIONS.map(option => {
                            const selected = option.value === current.value;
                            return (
                                <Menu.Item
                                    key={option.value}
                                    className="oyiso-settings-popup-item oyiso-store-autorefresh-item"
                                    data-auto-refresh-option={String(option.value)}
                                    data-selected={selected ? 'true' : undefined}
                                    onClick={() => onChange(option.value)}
                                >
                                    <span>{option.label}</span>
                                    {selected ? (
                                        <Check size={13} strokeWidth={2.2} className="oyiso-store-autorefresh-check" aria-hidden="true" />
                                    ) : null}
                                </Menu.Item>
                            );
                        })}
                    </Menu.Popup>
                </Menu.Positioner>
            </Menu.Portal>
        </Menu.Root>
    );
}

function SiteDataCard({
    store,
    products,
    posts,
    pages,
    refreshing,
    onRefresh,
    autoRefreshSeconds = 5,
    onAutoRefreshChange,
    onGo,
}) {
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

                {onAutoRefreshChange ? (
                    <AutoRefreshControl value={autoRefreshSeconds} onChange={onAutoRefreshChange} />
                ) : null}

                {onRefresh ? (
                    <SettingsTooltip content="立即刷新概览数据" side="bottom">
                        <button
                            type="button"
                            className="oyiso-store-refresh"
                            aria-label="刷新概览数据"
                            disabled={refreshing}
                            onClick={() => onRefresh()}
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

export function SettingsOverview({
    menu,
    data,
    version,
    backupUrl,
    select,
    onOpenWelcome,
    onRefreshOverview,
    refreshingOverview,
    autoRefreshSeconds = 5,
    onAutoRefreshChange,
}) {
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
                    autoRefreshSeconds={autoRefreshSeconds}
                    onAutoRefreshChange={onAutoRefreshChange}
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
