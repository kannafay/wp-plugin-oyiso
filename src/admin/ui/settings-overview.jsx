import { useCallback, useId, useMemo, useRef, useState } from '@wordpress/element';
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
import { OverlayScrollBox } from './scrollbar';
import { categoryIcons } from './settings-navigation';

const SALES_RANGE_ORDER = ['today', 'days7', 'days30', 'weeks12', 'months12', 'yearly', 'all'];

const LEGACY_PERIOD_ORDER = ['today', 'days7', 'days30', 'month'];

const CHART_RANGE_META = {
    today: {
        label: '今日',
        revenueTitle: '今日分时销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '今日分时各产品销量',
        emptyRange: '今日',
        bucketTotalLabel: '该时段合计',
        emptyBucketLabel: '该时段无商品成交',
        emptyFocusedSuffix: '该时段无成交',
        minTickGap: 20,
        maxBarSize: 18,
    },
    days7: {
        label: '7天',
        revenueTitle: '每日销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '每日各产品销量',
        emptyRange: '近 7 天',
        bucketTotalLabel: '当日合计',
        emptyBucketLabel: '当日无商品成交',
        emptyFocusedSuffix: '当日无成交',
        minTickGap: 12,
        maxBarSize: 34,
    },
    days30: {
        label: '30天',
        revenueTitle: '每日销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '每日各产品销量',
        emptyRange: '近 30 天',
        bucketTotalLabel: '当日合计',
        emptyBucketLabel: '当日无商品成交',
        emptyFocusedSuffix: '当日无成交',
        minTickGap: 28,
        maxBarSize: 18,
    },
    month: {
        label: '本月',
        revenueTitle: '本月销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '本月各产品销量',
        emptyRange: '本月',
        bucketTotalLabel: '当日合计',
        emptyBucketLabel: '当日无商品成交',
        emptyFocusedSuffix: '当日无成交',
        minTickGap: 20,
        maxBarSize: 22,
    },
    weeks12: {
        label: '按周',
        revenueTitle: '每周销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '每周各产品销量',
        emptyRange: '近 12 周',
        bucketTotalLabel: '当周合计',
        emptyBucketLabel: '当周无商品成交',
        emptyFocusedSuffix: '当周无成交',
        minTickGap: 18,
        maxBarSize: 28,
    },
    months12: {
        label: '按月',
        revenueTitle: '每月销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '每月各产品销量',
        emptyRange: '近 12 个月',
        bucketTotalLabel: '当月合计',
        emptyBucketLabel: '当月无商品成交',
        emptyFocusedSuffix: '当月无成交',
        minTickGap: 14,
        maxBarSize: 28,
    },
    yearly: {
        label: '按年',
        revenueTitle: '每年销售额',
        rankingTitle: '产品销量排名',
        productsTitle: '每年各产品销量',
        emptyRange: '历年',
        bucketTotalLabel: '当年合计',
        emptyBucketLabel: '当年无商品成交',
        emptyFocusedSuffix: '当年无成交',
        minTickGap: 8,
        maxBarSize: 44,
    },
    all: {
        label: '总计',
        revenueTitle: '累计销售额',
        rankingTitle: '产品总销量排名',
        productsTitle: '各产品累计销量',
        emptyRange: '全部历史',
        bucketTotalLabel: '累计合计',
        emptyBucketLabel: '暂无累计成交',
        emptyFocusedSuffix: '暂无累计成交',
        minTickGap: 18,
        maxBarSize: 26,
    },
};

const VIEWS_RANGE_ORDER = ['days7', 'days30', 'weeks12', 'months12', 'all'];

const VIEWS_RANGE_META = {
    days7: {
        label: '7天',
        trendTitle: '每日浏览量',
        emptyRange: '近 7 天',
        minTickGap: 12,
    },
    days30: {
        label: '30天',
        trendTitle: '每日浏览量',
        emptyRange: '近 30 天',
        minTickGap: 26,
    },
    weeks12: {
        label: '按周',
        trendTitle: '每周浏览量',
        emptyRange: '近 12 周',
        minTickGap: 18,
    },
    months12: {
        label: '按月',
        trendTitle: '每月浏览量',
        emptyRange: '近 12 个月',
        minTickGap: 14,
    },
    all: {
        label: '总计',
        trendTitle: '累计浏览量',
        emptyRange: '全部历史',
        minTickGap: 14,
    },
};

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

const CUMULATIVE_REVENUE_CHART_CONFIG = {
    revenue: {
        label: '累计销售额',
        color: 'var(--oyiso-chart-1, #3858e9)',
    },
};

const VIEWS_CHART_CONFIG = {
    views: {
        label: '浏览量',
        color: 'var(--oyiso-chart-1, #3858e9)',
    },
};

const CUMULATIVE_VIEWS_CHART_CONFIG = {
    views: {
        label: '累计浏览量',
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

function formatCompactCount(value) {
    const num = Math.max(0, Number(value) || 0);
    if (num >= 10000) {
        return `${(num / 10000).toFixed(num >= 100000 ? 1 : 2).replace(/\.?0+$/, '')}万`;
    }
    if (num >= 1000) {
        return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    }
    return String(Math.round(num));
}

function truncateLabel(text, max = 14) {
    const str = String(text || '').trim();
    if (!str) return '-';
    const chars = Array.from(str);
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : str;
}

function getAvailableSalesRangeItems(store) {
    if (!store) return [];
    if (store.analytics && typeof store.analytics === 'object') {
        const keys = SALES_RANGE_ORDER.filter(key => Boolean(store.analytics[key]));
        if (keys.length) {
            return keys.map(key => ({
                key,
                value: key,
                label: CHART_RANGE_META[key]?.label || key,
            }));
        }
    }
    if (store.periods && typeof store.periods === 'object') {
        const keys = LEGACY_PERIOD_ORDER.filter(key => Boolean(store.periods[key]));
        if (keys.length) {
            return keys.map(key => ({
                key,
                value: key,
                label: CHART_RANGE_META[key]?.label || key,
            }));
        }
    }
    return ['days7', 'days30'].map(key => ({
        key,
        value: key,
        label: CHART_RANGE_META[key]?.label || key,
    }));
}

function getDefaultSalesRange(store) {
    if (store?.analytics && typeof store.analytics === 'object') {
        if (store.analytics.days7) return 'days7';
        const first = SALES_RANGE_ORDER.find(key => Boolean(store.analytics[key]));
        if (first) return first;
    }
    if (store?.periods?.today) return 'today';
    if (store?.periods?.days7) return 'days7';
    return 'days7';
}

function getAvailableViewsRangeItems(viewsAnalytics) {
    if (!viewsAnalytics || typeof viewsAnalytics !== 'object') return [];
    const keys = VIEWS_RANGE_ORDER.filter(key => Boolean(viewsAnalytics[key]));
    return keys.map(key => ({
        key,
        value: key,
        label: VIEWS_RANGE_META[key]?.label || key,
    }));
}

function DailyProductsTooltip({ active, payload, colorMap, focusedKey, focusedSeries, rangeMeta, cumulative }) {
    if (!active || !Array.isArray(payload) || !payload.length) {
        return null;
    }
    const bucket = payload[0]?.payload;
    if (!bucket) return null;

    const allItems = Array.isArray(bucket.items) ? bucket.items : [];
    let visibleItems = allItems;
    if (focusedKey) {
        visibleItems = allItems.filter(item => item.key === focusedKey);
    }

    const shown = visibleItems.slice(0, 10);
    const hidden = visibleItems.slice(10);
    const hiddenQty = hidden.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const focusedTotal = focusedKey
        ? (Number(bucket[focusedKey]) || visibleItems.reduce((sum, item) => sum + (Number(item.qty) || 0), 0))
        : (Number(bucket.totalQty) || 0);
    const header = cumulative
        ? `截至 ${bucket.date || bucket.label}`
        : (bucket.date || bucket.label);

    return (
        <div className="oyiso-chart-tooltip">
            <div className="oyiso-chart-tooltip-label">{header}</div>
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
                                {focusedSeries ? focusedSeries.name : (rangeMeta?.bucketTotalLabel || '合计')}
                            </span>
                            <span className="oyiso-chart-tooltip-value">{focusedTotal} 件</span>
                        </div>
                    </>
                ) : (
                    <div className="oyiso-chart-tooltip-row">
                        <span className="oyiso-chart-tooltip-name">
                            {focusedSeries
                                ? `${focusedSeries.name} ${rangeMeta?.emptyFocusedSuffix || '无成交'}`
                                : (rangeMeta?.emptyBucketLabel || '无商品成交')}
                        </span>
                        <span className="oyiso-chart-tooltip-value">0 件</span>
                    </div>
                )}
            </div>
        </div>
    );
}

function buildLegacyRangeView(store, key) {
    const daily30 = Array.isArray(store.daily30) && store.daily30.length
        ? store.daily30
        : (Array.isArray(store.daily7) ? store.daily7 : []);
    const daily7 = Array.isArray(store.daily7) && store.daily7.length
        ? store.daily7
        : daily30.slice(-7);
    const points = key === 'days30' || key === 'month' ? daily30 : daily7;
    const rawTop = key === 'days30' || key === 'month'
        ? (Array.isArray(store.topProducts?.days30) ? store.topProducts.days30 : [])
        : (Array.isArray(store.topProducts?.days7) ? store.topProducts.days7 : []);
    const rawDailyProd = key === 'days30' || key === 'month' ? store.dailyProducts?.days30 : store.dailyProducts?.days7;
    let totalRevenue = 0;
    let totalOrders = 0;
    for (const p of points) {
        totalRevenue += Number(p.revenue) || 0;
        totalOrders += Number(p.orders) || 0;
    }
    const period = store.periods?.[key] || null;
    const totalQty = key === 'days30' || key === 'month'
        ? (Number(store.topProducts?.totalQty30) || rawTop.reduce((sum, item) => sum + (Number(item.qty) || 0), 0))
        : (Number(store.topProducts?.totalQty7) || rawTop.reduce((sum, item) => sum + (Number(item.qty) || 0), 0));
    const rangeSpan = points.length >= 2 ? `${points[0].label} – ${points[points.length - 1].label}` : '';
    return {
        rangeSpan,
        cumulative: false,
        points,
        totalRevenue: period?.revenue ?? totalRevenue,
        totalRevenueFormatted: period?.revenueFormatted || '',
        totalOrders: period?.orders ?? totalOrders,
        aovFormatted: period?.aovFormatted || '-',
        totalQty,
        period,
        topProducts: rawTop,
        productSeries: Array.isArray(rawDailyProd?.series) ? rawDailyProd.series : [],
        productBuckets: Array.isArray(rawDailyProd?.days) && rawDailyProd.days.length
            ? rawDailyProd.days
            : points.map(day => ({ date: day.date, label: day.label, totalQty: 0, items: [] })),
    };
}

function resolveSalesView(store, rangeKey) {
    if (store?.analytics && store.analytics[rangeKey]) {
        return store.analytics[rangeKey];
    }
    return buildLegacyRangeView(store || {}, rangeKey);
}

function SalesChartsPanel({ store, rangeKey }) {
    const [focusedProductKey, setFocusedProductKey] = useState(null);
    const rawGradientId = useId();
    const gradientId = `oyiso-sales-fill-${rawGradientId.replace(/:/g, '')}`;

    const reducedMotion = typeof window !== 'undefined'
        && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const [revenueAnimDone, setRevenueAnimDone] = useState(reducedMotion);
    const [rankAnimDone, setRankAnimDone] = useState(reducedMotion);
    const [productsAnimDone, setProductsAnimDone] = useState(reducedMotion);

    const activeRangeKey = rangeKey || 'days7';
    const rangeMeta = CHART_RANGE_META[activeRangeKey] || CHART_RANGE_META.days7;

    const activeView = useMemo(
        () => resolveSalesView(store, activeRangeKey),
        [store, activeRangeKey]
    );

    const activePoints = useMemo(
        () => (Array.isArray(activeView?.points) ? activeView.points : []),
        [activeView]
    );
    const maxRevenue = useMemo(
        () => activePoints.reduce((max, item) => Math.max(max, Number(item.revenue) || 0), 0),
        [activePoints]
    );

    const rankingData = useMemo(() => {
        const list = Array.isArray(activeView?.topProducts) ? activeView.topProducts : [];
        return list.map(item => ({
            ...item,
            qty: Number(item.qty) || 0,
            shortName: truncateLabel(item.name, 14),
        }));
    }, [activeView]);

    const totalQty = Number(activeView?.totalQty) || rankingData.reduce((sum, item) => sum + item.qty, 0);

    const productSeries = useMemo(
        () => (Array.isArray(activeView?.productSeries) ? activeView.productSeries : []),
        [activeView]
    );

    const productBuckets = useMemo(() => {
        if (Array.isArray(activeView?.productBuckets) && activeView.productBuckets.length) {
            return activeView.productBuckets;
        }
        return activePoints.map(point => ({
            date: point.date,
            label: point.label,
            totalQty: 0,
            items: [],
        }));
    }, [activeView, activePoints]);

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
    const maxBucketProductQty = useMemo(() => {
        return productBuckets.reduce((max, bucket) => {
            const val = activeFocusedKey ? (Number(bucket[activeFocusedKey]) || 0) : (Number(bucket.totalQty) || 0);
            return Math.max(max, val);
        }, 0);
    }, [productBuckets, activeFocusedKey]);

    const hasAnyData = activePoints.length > 0 || rankingData.length > 0 || Boolean(store.topProducts) || Boolean(store.analytics);
    if (!hasAnyData) {
        return null;
    }

    const symbol = store.currencySymbol || '';
    const position = store.currencyPosition || 'left';
    const isCumulative = Boolean(activeView?.cumulative);
    const rangeSpan = activeView?.rangeSpan
        || (activePoints.length >= 2 ? `${activePoints[0].label} – ${activePoints[activePoints.length - 1].label}` : '');
    const totalOrders = Number(activeView?.totalOrders) || 0;
    const revenueChartConfig = isCumulative ? CUMULATIVE_REVENUE_CHART_CONFIG : REVENUE_CHART_CONFIG;

    const formatWindowTotal = () => {
        if (activeView?.totalRevenueFormatted) {
            return activeView.totalRevenueFormatted;
        }
        const totalRev = Number(activeView?.totalRevenue) || 0;
        const rounded = totalRev.toLocaleString(undefined, {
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
        <div className="oyiso-sales-charts-wrap" data-oyiso-sales-charts="" data-chart-range={activeRangeKey}>
            <div className="oyiso-sales-charts-grid">
                <div className="oyiso-sales-chart-panel" data-sales-chart="revenue">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title-group">
                            <span className="oyiso-sales-chart-title">{rangeMeta.revenueTitle}</span>
                            {rangeSpan ? <span className="oyiso-sales-charts-range">{rangeSpan}</span> : null}
                        </span>
                        <span className="oyiso-sales-chart-summary">
                            {formatWindowTotal()} · {totalOrders} 单
                        </span>
                    </div>
                    <ChartContainer id="sales-revenue" config={revenueChartConfig} height={224}>
                        <AreaChart data={activePoints} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                                minTickGap={rangeMeta.minTickGap}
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
                                        labelFormatter={(_, payload) => {
                                            const d = payload?.[0]?.payload?.date || '';
                                            return isCumulative && d ? `截至 ${d}` : d;
                                        }}
                                        valueFormatter={(value, _, item) => item?.payload?.revenueFormatted || formatCompactMoney(value, symbol, position)}
                                        extraLines={point => {
                                            if (!point) return [];
                                            if (isCumulative) {
                                                const lines = [];
                                                if (point.periodRevenueFormatted) {
                                                    lines.push({
                                                        label: '当期新增',
                                                        value: `${point.periodRevenueFormatted}（${point.periodOrders ?? 0} 单）`,
                                                    });
                                                }
                                                lines.push({ label: '累计订单', value: `${point.orders ?? 0} 单` });
                                                return lines;
                                            }
                                            return [{ label: '成交订单', value: `${point.orders ?? 0} 单` }];
                                        }}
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
                                isAnimationActive={!revenueAnimDone}
                                animationBegin={80}
                                animationDuration={680}
                                animationEasing="ease-out"
                                onAnimationEnd={() => setRevenueAnimDone(true)}
                            />
                        </AreaChart>
                    </ChartContainer>
                </div>

                <div className="oyiso-sales-chart-panel" data-sales-chart="products">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title">{rangeMeta.rankingTitle}</span>
                        <span className="oyiso-sales-chart-summary">
                            {rankingData.length ? `TOP ${rankingData.length} · 共 ${totalQty} 件` : '共 0 件'}
                        </span>
                    </div>
                    {rankingData.length ? (
                        <ChartContainer id="sales-products" config={RANKING_CHART_CONFIG} height={barHeight}>
                            <BarChart
                                data={rankingData}
                                layout="vertical"
                                margin={{ top: 4, right: 54, left: 0, bottom: 4 }}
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
                                            extraLines={point => {
                                                if (!point) return [];
                                                const lines = [];
                                                if (typeof point.sharePct === 'number' && point.sharePct > 0) {
                                                    lines.push({ label: '销量占比', value: `${point.sharePct}%` });
                                                }
                                                if (point.revenueFormatted) {
                                                    lines.push({ label: '商品销售额', value: point.revenueFormatted });
                                                }
                                                return lines;
                                            }}
                                        />
                                    }
                                />
                                <Bar
                                    dataKey="qty"
                                    fill="var(--color-qty)"
                                    radius={[0, 5, 5, 0]}
                                    barSize={barSize}
                                    isAnimationActive={!rankAnimDone}
                                    animationBegin={80}
                                    animationDuration={680}
                                    animationEasing="ease-out"
                                    onAnimationEnd={() => setRankAnimDone(true)}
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
                            <span>{rangeMeta.emptyRange}暂无商品成交</span>
                        </div>
                    )}
                </div>
            </div>

            <div className="oyiso-sales-chart-panel oyiso-sales-chart-panel--full" data-sales-chart="daily-products">
                <div className="oyiso-sales-chart-head">
                    <span className="oyiso-sales-chart-title">{rangeMeta.productsTitle}</span>
                    <span className="oyiso-sales-chart-summary">
                        {focusedSeries
                            ? `${focusedSeries.name} · 共 ${focusedSeries.totalQty} 件${focusedSeries.revenueFormatted ? ` · ${focusedSeries.revenueFormatted}` : ''}`
                            : productSeries.length
                                ? `${productSeries.length} 项分组 · 共 ${totalQty} 件`
                                : '共 0 件'}
                    </span>
                </div>

                {productSeries.length ? (
                    <>
                        <div className="oyiso-chart-legend" role="group" aria-label="按产品筛选销量">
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
                            <BarChart data={productBuckets} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--oyiso-row-border, #eef2f7)" />
                                <XAxis
                                    dataKey="label"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                    minTickGap={rangeMeta.minTickGap}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={6}
                                    width={42}
                                    allowDecimals={false}
                                    domain={maxBucketProductQty > 0 ? [0, 'auto'] : [0, 5]}
                                    tickFormatter={value => `${value}`}
                                />
                                <ChartTooltip
                                    cursor={{ fill: 'rgba(56, 88, 233, 0.05)', radius: 4 }}
                                    content={
                                        <DailyProductsTooltip
                                            colorMap={dailyProductColorMap}
                                            focusedKey={activeFocusedKey}
                                            focusedSeries={focusedSeries}
                                            rangeMeta={rangeMeta}
                                            cumulative={isCumulative}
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
                                            maxBarSize={rangeMeta.maxBarSize}
                                            isAnimationActive={!productsAnimDone}
                                            animationBegin={80}
                                            animationDuration={680}
                                            animationEasing="ease-out"
                                            onAnimationEnd={isTop ? () => setProductsAnimDone(true) : undefined}
                                        />
                                    );
                                })}
                            </BarChart>
                        </ChartContainer>
                    </>
                ) : (
                    <div className="oyiso-sales-chart-empty oyiso-sales-chart-empty--compact" data-sales-chart-empty="daily-products">
                        <span>{rangeMeta.emptyRange}暂无产品销量数据</span>
                    </div>
                )}
            </div>
        </div>
    );
}

function ContentViewsAnalyticsPanel({
    postType,
    entityLabel,
    unit,
    viewsEnabled,
    viewsAnalytics,
    rangeKey,
    onLoadMoreRanking,
    onGo,
    onNotify,
}) {
    const rawGradientId = useId();
    const gradientId = `oyiso-views-fill-${postType}-${rawGradientId.replace(/:/g, '')}`;
    const reducedMotion = typeof window !== 'undefined'
        && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const [animDone, setAnimDone] = useState(reducedMotion);
    const [extraByRange, setExtraByRange] = useState({});
    const [loadingRangeKey, setLoadingRangeKey] = useState('');
    const loadingRef = useRef(false);

    const activeRangeKey = viewsAnalytics?.[rangeKey]
        ? rangeKey
        : (VIEWS_RANGE_ORDER.find(key => Boolean(viewsAnalytics?.[key])) || 'days7');
    const activeView = viewsAnalytics?.[activeRangeKey] || null;
    const rangeMeta = VIEWS_RANGE_META[activeRangeKey] || VIEWS_RANGE_META.days7;
    const isCumulative = Boolean(activeView?.cumulative);

    const points = useMemo(
        () => (Array.isArray(activeView?.points) ? activeView.points : []),
        [activeView]
    );
    const maxViews = useMemo(
        () => points.reduce((max, item) => Math.max(max, Number(item.views) || 0), 0),
        [points]
    );

    const cacheKey = `${postType}:${activeRangeKey}`;
    const extraState = extraByRange[cacheKey] || null;

    const mergedRanking = useMemo(() => {
        const base = Array.isArray(activeView?.ranking) ? activeView.ranking : [];
        const extras = Array.isArray(extraState?.items) ? extraState.items : [];
        if (!extras.length) return base;
        const seen = new Set(base.map(item => item.id));
        const combined = [...base];
        for (const item of extras) {
            if (!seen.has(item.id)) {
                seen.add(item.id);
                combined.push({ ...item, rank: combined.length + 1 });
            }
        }
        return combined;
    }, [activeView, extraState]);

    const baseRankingCount = Array.isArray(activeView?.ranking) ? activeView.ranking.length : 0;
    const rankingTotal = Math.max(
        mergedRanking.length,
        Number(extraState?.totalCount ?? activeView?.rankingTotal ?? mergedRanking.length) || 0
    );
    const hasMore = extraState
        ? Boolean(extraState.hasMore) && mergedRanking.length < rankingTotal
        : Boolean(activeView?.hasMore) && mergedRanking.length < rankingTotal;
    const remainingCount = Math.max(0, rankingTotal - mergedRanking.length);
    const topViews = mergedRanking.length ? Math.max(1, Number(mergedRanking[0].views) || 1) : 1;
    const isLoadingMore = loadingRangeKey === cacheKey;

    const handleLoadMore = useCallback(async () => {
        if (!onLoadMoreRanking || loadingRef.current || !hasMore) return;
        loadingRef.current = true;
        setLoadingRangeKey(cacheKey);
        try {
            const page = await onLoadMoreRanking({
                postType,
                range: activeRangeKey,
                offset: mergedRanking.length,
                limit: 10,
            });
            if (page && Array.isArray(page.items)) {
                setExtraByRange(prev => {
                    const existing = Array.isArray(prev[cacheKey]?.items) ? prev[cacheKey].items : [];
                    const seen = new Set(existing.map(item => item.id));
                    const nextItems = [...existing];
                    for (const item of page.items) {
                        if (!seen.has(item.id)) {
                            seen.add(item.id);
                            nextItems.push(item);
                        }
                    }
                    return {
                        ...prev,
                        [cacheKey]: {
                            items: nextItems,
                            totalCount: Number(page.totalCount ?? rankingTotal) || nextItems.length,
                            hasMore: Boolean(page.hasMore),
                        },
                    };
                });
            }
        } catch (error) {
            onNotify?.(error?.message || '加载更多浏览排名失败', 'error');
        } finally {
            loadingRef.current = false;
            setLoadingRangeKey('');
        }
    }, [onLoadMoreRanking, hasMore, cacheKey, postType, activeRangeKey, mergedRanking.length, rankingTotal, onNotify]);

    if (!viewsEnabled) {
        return (
            <div className="oyiso-views-disabled-bar" data-views-disabled={postType}>
                <span>已关闭{entityLabel}浏览量统计</span>
                <a
                    className="oyiso-overview-status-link"
                    href="#tab=code-analytics/content-view-metrics"
                    onClick={onGo ? event => onGo(event, 'code-analytics/content-view-metrics') : undefined}
                >
                    前往开启
                    <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                </a>
            </div>
        );
    }

    if (!activeView) {
        return null;
    }

    const chartConfig = isCumulative ? CUMULATIVE_VIEWS_CHART_CONFIG : VIEWS_CHART_CONFIG;
    const rangeSpan = activeView.rangeSpan
        || (points.length >= 2 ? `${points[0].label} – ${points[points.length - 1].label}` : '');
    const rankingSummary = rankingTotal > mergedRanking.length
        ? `已显示 ${mergedRanking.length} / ${rankingTotal} ${unit}`
        : `共 ${rankingTotal} ${unit}`;

    return (
        <div
            className="oyiso-sales-charts-wrap oyiso-views-charts-wrap"
            data-oyiso-views-analytics={postType}
            data-views-range={activeRangeKey}
        >
            <div className="oyiso-sales-charts-grid">
                <div className="oyiso-sales-chart-panel" data-views-chart="trend">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title-group">
                            <span className="oyiso-sales-chart-title">{rangeMeta.trendTitle}</span>
                            {rangeSpan ? <span className="oyiso-sales-charts-range">{rangeSpan}</span> : null}
                        </span>
                        <span className="oyiso-sales-chart-summary">
                            {activeView.totalViewsFormatted ?? String(activeView.totalViews ?? 0)} 次
                        </span>
                    </div>
                    <ChartContainer id={`${postType}-views-trend`} config={chartConfig} height={232}>
                        <AreaChart data={points} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                            <defs>
                                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="var(--color-views)" stopOpacity={0.34} />
                                    <stop offset="58%" stopColor="var(--color-views)" stopOpacity={0.1} />
                                    <stop offset="100%" stopColor="var(--color-views)" stopOpacity={0.01} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--oyiso-row-border, #eef2f7)" />
                            <XAxis
                                dataKey="label"
                                tickLine={false}
                                axisLine={false}
                                tickMargin={8}
                                minTickGap={rangeMeta.minTickGap}
                            />
                            <YAxis
                                tickLine={false}
                                axisLine={false}
                                tickMargin={6}
                                width={42}
                                allowDecimals={false}
                                domain={maxViews > 0 ? [0, 'auto'] : [0, 10]}
                                tickFormatter={formatCompactCount}
                            />
                            <ChartTooltip
                                cursor={{ stroke: 'rgba(56, 88, 233, 0.35)', strokeWidth: 1, strokeDasharray: '3 3' }}
                                content={
                                    <ChartTooltipContent
                                        indicator="dot"
                                        labelFormatter={(_, payload) => {
                                            const d = payload?.[0]?.payload?.date || '';
                                            return isCumulative && d ? `截至 ${d}` : d;
                                        }}
                                        valueFormatter={(value, _, item) => `${item?.payload?.viewsFormatted || formatCompactCount(value)} 次`}
                                        extraLines={point => {
                                            if (!point || !isCumulative || point.periodViewsFormatted === undefined) return [];
                                            return [{ label: '当月新增', value: `${point.periodViewsFormatted} 次` }];
                                        }}
                                    />
                                }
                            />
                            <Area
                                dataKey="views"
                                type="monotone"
                                fill={`url(#${gradientId})`}
                                stroke="var(--color-views)"
                                strokeWidth={2}
                                activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#ffffff', fill: 'var(--color-views)' }}
                                isAnimationActive={!animDone}
                                animationBegin={80}
                                animationDuration={640}
                                animationEasing="ease-out"
                                onAnimationEnd={() => setAnimDone(true)}
                            />
                        </AreaChart>
                    </ChartContainer>
                </div>

                <div className="oyiso-sales-chart-panel" data-views-chart="ranking">
                    <div className="oyiso-sales-chart-head">
                        <span className="oyiso-sales-chart-title">{entityLabel}浏览量排名</span>
                        <span className="oyiso-sales-chart-summary">{rankingSummary}</span>
                    </div>
                    {mergedRanking.length ? (
                        <OverlayScrollBox
                            className="oyiso-views-ranking-scroll"
                            viewportClassName="oyiso-views-ranking-viewport"
                            contentClassName="oyiso-views-ranking-content"
                            fade
                        >
                            <ol className="oyiso-views-ranking-list" data-views-ranking-list={postType}>
                                {mergedRanking.map((item, idx) => {
                                    const rank = item.rank || idx + 1;
                                    const barPct = Math.max(4, Math.min(100, Math.round(((Number(item.views) || 0) / topViews) * 100)));
                                    return (
                                        <li key={item.id} className="oyiso-views-ranking-row">
                                            <a
                                                className="oyiso-views-ranking-link"
                                                href={item.url || '#'}
                                                data-ranking-id={item.id}
                                            >
                                                <span
                                                    className="oyiso-views-ranking-rank"
                                                    data-top={rank <= 3 ? String(rank) : undefined}
                                                >
                                                    {rank}
                                                </span>
                                                <span className="oyiso-views-ranking-main">
                                                    <span className="oyiso-views-ranking-top">
                                                        <SettingsTooltip content={item.title} side="top">
                                                            <span className="oyiso-views-ranking-title">{item.title}</span>
                                                        </SettingsTooltip>
                                                        <span className="oyiso-views-ranking-val">
                                                            <span>{item.viewsFormatted ?? String(item.views ?? 0)}</span>
                                                            {typeof item.sharePct === 'number' && item.sharePct > 0 ? (
                                                                <small>{item.sharePct}%</small>
                                                            ) : null}
                                                        </span>
                                                    </span>
                                                    <span className="oyiso-views-ranking-bar" aria-hidden="true">
                                                        <span
                                                            className="oyiso-views-ranking-bar-fill"
                                                            style={{ width: `${barPct}%` }}
                                                        />
                                                    </span>
                                                </span>
                                            </a>
                                        </li>
                                    );
                                })}
                            </ol>
                            {hasMore && onLoadMoreRanking ? (
                                <div className="oyiso-views-ranking-footer">
                                    <button
                                        type="button"
                                        className="oyiso-views-ranking-more"
                                        data-views-load-more={postType}
                                        disabled={isLoadingMore}
                                        onClick={handleLoadMore}
                                    >
                                        {isLoadingMore ? (
                                            <>
                                                <RefreshCw size={12} strokeWidth={2} className="oyiso-settings-spinner" aria-hidden="true" />
                                                <span>加载中…</span>
                                            </>
                                        ) : (
                                            <>
                                                <span>加载更多</span>
                                                <small>剩余 {remainingCount} {unit}</small>
                                            </>
                                        )}
                                    </button>
                                </div>
                            ) : mergedRanking.length > baseRankingCount ? (
                                <div className="oyiso-views-ranking-done">
                                    已加载全部 {mergedRanking.length} {unit}
                                </div>
                            ) : null}
                        </OverlayScrollBox>
                    ) : (
                        <div className="oyiso-sales-chart-empty" data-views-chart-empty={postType}>
                            <span>{rangeMeta.emptyRange}暂无浏览记录</span>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function resolveViewsTileState(entity, viewsRange) {
    const viewsEnabled = entity.viewsEnabled !== false;
    const activeView = viewsEnabled && entity.viewsAnalytics ? entity.viewsAnalytics[viewsRange] : null;
    if (!viewsEnabled) {
        return {
            value: entity.viewsTotalFormatted ?? String(entity.viewsTotal ?? 0),
            sub: '未开启统计',
            deltaText: null,
            deltaDirection: 'flat',
        };
    }
    if (!activeView) {
        return {
            value: entity.viewsTotalFormatted ?? String(entity.viewsTotal ?? 0),
            sub: `近 7 天 +${entity.views7dFormatted ?? String(entity.views7d ?? 0)}`,
            deltaText: null,
            deltaDirection: 'flat',
        };
    }
    const deltaText = activeView.deltaPct !== null && activeView.deltaPct !== undefined
        ? `${activeView.deltaPct > 0 ? '+' : ''}${activeView.deltaPct}%`
        : activeView.deltaDirection === 'up'
            ? '新增'
            : null;
    const totalFormatted = entity.viewsTotalFormatted ?? String(entity.viewsTotal ?? 0);
    const sub = viewsRange === 'all'
        ? `近 7 天 +${entity.views7dFormatted ?? String(entity.views7d ?? 0)}`
        : `总累计 ${totalFormatted} 次${activeView.compareLabel ? ` · ${activeView.compareLabel}` : ''}`;
    return {
        value: activeView.totalViewsFormatted ?? String(activeView.totalViews ?? 0),
        sub,
        deltaText,
        deltaDirection: activeView.deltaDirection || 'flat',
    };
}

function SalesMetricsPanel({ store, rangeKey, showCatalog }) {
    const activeView = resolveSalesView(store, rangeKey);
    const period = activeView?.period || store.periods?.[rangeKey] || null;
    const revenueFormatted = activeView?.totalRevenueFormatted || period?.revenueFormatted || '0';
    const orders = Number(activeView?.totalOrders ?? period?.orders ?? 0) || 0;
    const aovFormatted = activeView?.aovFormatted || period?.aovFormatted || '-';
    const deltaPct = period?.deltaPct;
    const deltaDirection = period?.deltaDirection || 'flat';
    const compareLabel = period?.compareLabel || activeView?.rangeSpan || CHART_RANGE_META[rangeKey]?.label || '';

    const queue = store.queue || { processing: 0, onHold: 0, pending: 0, actionable: 0 };
    const catalog = store.catalog || { published: 0, lowStock: 0 };
    const lowStock = Number(catalog.lowStock) || 0;
    const managedStock = catalog.managedStock !== undefined && catalog.managedStock !== null
        ? Number(catalog.managedStock) || 0
        : null;
    const links = store.links || {};

    const deltaText = deltaPct !== null && deltaPct !== undefined
        ? `${deltaPct > 0 ? '+' : ''}${deltaPct}%`
        : deltaDirection === 'up'
            ? '新增'
            : null;

    return (
        <>
            <div className="oyiso-store-metrics" data-columns={showCatalog ? '4' : '3'}>
                <a className="oyiso-store-metric" href={links.revenue || links.orders || '#'} data-metric="revenue">
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">销售额</span>
                        {deltaText ? (
                            <span className="oyiso-store-delta" data-direction={deltaDirection}>
                                {deltaDirection === 'up' ? <TrendingUp size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                {deltaDirection === 'down' ? <TrendingDown size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                <span>{deltaText}</span>
                            </span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">{revenueFormatted}</strong>
                    <span className="oyiso-store-metric-sub">
                        {compareLabel ? `${compareLabel} · ` : ''}含处理中与已完成
                    </span>
                </a>

                <a className="oyiso-store-metric" href={links.ordersReport || links.orders || '#'} data-metric="orders">
                    <div className="oyiso-store-metric-head">
                        <span className="oyiso-store-metric-label">成交订单</span>
                        <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                    </div>
                    <strong className="oyiso-store-metric-value">
                        {orders}
                        <small>单</small>
                    </strong>
                    <span className="oyiso-store-metric-sub">
                        客单价 {aovFormatted}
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
                        href={lowStock > 0 && links.lowStock ? links.lowStock : (links.products || '#')}
                        data-metric="catalog"
                    >
                        <div className="oyiso-store-metric-head">
                            <span className="oyiso-store-metric-label">在售商品</span>
                            {lowStock > 0 ? (
                                <span className="oyiso-badge" data-tone="warning">低库存 {lowStock}</span>
                            ) : (
                                <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                            )}
                        </div>
                        <strong className="oyiso-store-metric-value">
                            {catalog.published}
                            <small>件</small>
                        </strong>
                        <span className="oyiso-store-metric-sub">
                            {lowStock > 0
                                ? `低库存预警 ${lowStock} 件`
                                : managedStock === 0
                                    ? '暂无数量管理商品'
                                    : managedStock !== null
                                        ? `已管理 ${managedStock} 件 · 库存充足`
                                        : '数量管理库存充足'}
                        </span>
                    </a>
                ) : null}
            </div>
            <SalesChartsPanel store={store} rangeKey={rangeKey} />
        </>
    );
}

function ProductsMetricsPanel({ products, viewsRange, onLoadMoreRanking, onGo, onNotify }) {
    const links = products.links || {};
    const lowStock = Number(products.lowStock) || 0;
    const managedStock = products.managedStock !== undefined && products.managedStock !== null
        ? Number(products.managedStock) || 0
        : null;
    const lowThreshold = products.lowThreshold !== undefined && products.lowThreshold !== null
        ? Number(products.lowThreshold)
        : null;
    const lowStockVariations = Number(products.lowStockVariations) || 0;
    const onBackorder = Number(products.onBackorder) || 0;
    const draft = Number(products.draft) || 0;
    const pending = Number(products.pending) || 0;
    const onSale = Number(products.onSale) || 0;
    const recent7d = Number(products.recent7d) || 0;
    const viewsEnabled = products.viewsEnabled !== false;
    const viewsTile = resolveViewsTileState(products, viewsRange);

    const publishedSubParts = [];
    if (draft > 0) publishedSubParts.push(`草稿 ${draft}`);
    if (pending > 0) publishedSubParts.push(`待审 ${pending}`);
    if (onSale > 0 && publishedSubParts.length < 2) publishedSubParts.push(`特价 ${onSale}`);
    if (recent7d > 0 && publishedSubParts.length < 2) publishedSubParts.push(`近 7 天 +${recent7d}`);
    const publishedSub = publishedSubParts.length ? publishedSubParts.join(' · ') : '已上架销售';

    const stockSub = lowStock > 0
        ? `${lowThreshold !== null ? `库存 ≤ ${lowThreshold}` : '数量管理低库存'}${lowStockVariations > 0 ? ` · 含 ${lowStockVariations} 个变体` : ''}`
        : managedStock === 0
            ? '暂无数量管理商品'
            : managedStock !== null
                ? (onBackorder > 0 ? `已管理 ${managedStock} 件 · 预售 ${onBackorder}` : `已管理 ${managedStock} 件 · 库存充足`)
                : (onBackorder > 0 ? `预售 ${onBackorder} 件` : '数量管理库存充足');

    const stockHref = lowStock > 0 && links.lowStock
        ? links.lowStock
        : (links.published || links.all || '#');

    return (
        <div data-oyiso-products-overview="">
            <div className="oyiso-store-metrics" data-columns="3">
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
                        {lowStock > 0 ? (
                            <span className="oyiso-badge" data-tone="warning">低库存 {lowStock}</span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value" data-attention={lowStock > 0 ? 'true' : undefined}>
                        {lowStock}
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
                        {viewsTile.deltaText ? (
                            <span className="oyiso-store-delta" data-direction={viewsTile.deltaDirection}>
                                {viewsTile.deltaDirection === 'up' ? <TrendingUp size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                {viewsTile.deltaDirection === 'down' ? <TrendingDown size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                <span>{viewsTile.deltaText}</span>
                            </span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">
                        {viewsTile.value}
                        <small>次</small>
                    </strong>
                    <span className="oyiso-store-metric-sub">{viewsTile.sub}</span>
                </a>
            </div>
            <ContentViewsAnalyticsPanel
                postType="product"
                entityLabel="商品"
                unit="件"
                viewsEnabled={viewsEnabled}
                viewsAnalytics={products.viewsAnalytics}
                rangeKey={viewsRange}
                onLoadMoreRanking={onLoadMoreRanking}
                onGo={onGo}
                onNotify={onNotify}
            />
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

function PostsMetricsPanel({ posts, viewsRange, onLoadMoreRanking, onGo, onNotify }) {
    const links = posts.links || {};
    const draft = Number(posts.draft) || 0;
    const pending = Number(posts.pending) || 0;
    const scheduled = Number(posts.scheduled) || 0;
    const pendingComments = Number(posts.pendingComments) || 0;
    const viewsEnabled = posts.viewsEnabled !== false;
    const viewsTile = resolveViewsTileState(posts, viewsRange);

    const publishedMeta = [`草稿 ${draft}`];
    if (pending > 0) publishedMeta.push(`待审 ${pending}`);

    return (
        <div data-oyiso-posts-overview="">
            <div className="oyiso-store-metrics" data-columns="3">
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
                        {viewsTile.deltaText ? (
                            <span className="oyiso-store-delta" data-direction={viewsTile.deltaDirection}>
                                {viewsTile.deltaDirection === 'up' ? <TrendingUp size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                {viewsTile.deltaDirection === 'down' ? <TrendingDown size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                <span>{viewsTile.deltaText}</span>
                            </span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">
                        {viewsTile.value}
                        <small>次</small>
                    </strong>
                    <span className="oyiso-store-metric-sub">{viewsTile.sub}</span>
                </a>
            </div>
            <ContentViewsAnalyticsPanel
                postType="post"
                entityLabel="文章"
                unit="篇"
                viewsEnabled={viewsEnabled}
                viewsAnalytics={posts.viewsAnalytics}
                rangeKey={viewsRange}
                onLoadMoreRanking={onLoadMoreRanking}
                onGo={onGo}
                onNotify={onNotify}
            />
        </div>
    );
}

function PagesMetricsPanel({ pages, viewsRange, onLoadMoreRanking, onGo, onNotify }) {
    const links = pages.links || {};
    const draft = Number(pages.draft) || 0;
    const pending = Number(pages.pending) || 0;
    const scheduled = Number(pages.scheduled) || 0;
    const viewsEnabled = pages.viewsEnabled !== false;
    const viewsTile = resolveViewsTileState(pages, viewsRange);

    const draftMeta = [];
    if (scheduled > 0) draftMeta.push(`计划 ${scheduled}`);
    if (pending > 0) draftMeta.push(`待审 ${pending}`);

    return (
        <div data-oyiso-pages-overview="">
            <div className="oyiso-store-metrics" data-columns="3">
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
                        {viewsTile.deltaText ? (
                            <span className="oyiso-store-delta" data-direction={viewsTile.deltaDirection}>
                                {viewsTile.deltaDirection === 'up' ? <TrendingUp size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                {viewsTile.deltaDirection === 'down' ? <TrendingDown size={11} strokeWidth={2.2} aria-hidden="true" /> : null}
                                <span>{viewsTile.deltaText}</span>
                            </span>
                        ) : (
                            <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-store-metric-arrow" aria-hidden="true" />
                        )}
                    </div>
                    <strong className="oyiso-store-metric-value">
                        {viewsTile.value}
                        <small>次</small>
                    </strong>
                    <span className="oyiso-store-metric-sub">{viewsTile.sub}</span>
                </a>
            </div>
            <ContentViewsAnalyticsPanel
                postType="page"
                entityLabel="页面"
                unit="个"
                viewsEnabled={viewsEnabled}
                viewsAnalytics={pages.viewsAnalytics}
                rangeKey={viewsRange}
                onLoadMoreRanking={onLoadMoreRanking}
                onGo={onGo}
                onNotify={onNotify}
            />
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
    onLoadMoreRanking,
    onGo,
    onNotify,
}) {
    const productsAlerts = Number(products?.lowStock) || 0;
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

    const [selectedTab, setSelectedTab] = useState(() => tabs[0]?.value || '');
    const [salesRange, setSalesRange] = useState(() => getDefaultSalesRange(store));
    const [viewsRange, setViewsRange] = useState('days7');

    const salesRangeItems = useMemo(() => getAvailableSalesRangeItems(store), [store]);
    const activeSalesRange = salesRangeItems.some(item => item.value === salesRange)
        ? salesRange
        : (salesRangeItems[0]?.value || 'days7');

    if (!tabs.length) return null;

    const activeTabValue = tabs.some(tab => tab.value === selectedTab) ? selectedTab : tabs[0].value;
    const updatedAt = store?.updatedAt || posts?.updatedAt || pages?.updatedAt || '';

    const renderHeadControls = activeKey => {
        const rightLink = activeKey === 'sales'
            ? (store?.links?.analytics ? { href: store.links.analytics, label: 'WC 报表' } : null)
            : activeKey === 'products'
                ? (products?.links?.all ? { href: products.links.all, label: '全部商品' } : null)
                : activeKey === 'pages'
                    ? (pages?.links?.all ? { href: pages.links.all, label: '全部页面' } : null)
                    : (posts?.links?.all ? { href: posts.links.all, label: '全部文章' } : null);

        const activeContentEntity = activeKey === 'products'
            ? products
            : activeKey === 'pages'
                ? pages
                : activeKey === 'posts'
                    ? posts
                    : null;
        const viewsRangeItems = activeContentEntity && activeContentEntity.viewsEnabled !== false
            ? getAvailableViewsRangeItems(activeContentEntity.viewsAnalytics)
            : [];
        const activeViewsRange = viewsRangeItems.some(item => item.value === viewsRange)
            ? viewsRange
            : (viewsRangeItems[0]?.value || 'days7');

        return (
            <div className="oyiso-store-card-controls">
                {activeKey === 'sales' && store && salesRangeItems.length ? (
                    <SettingsSegmentedControl
                        items={salesRangeItems}
                        value={activeSalesRange}
                        onValueChange={setSalesRange}
                        ariaLabel="销售统计周期"
                        size="sm"
                        className="oyiso-overview-range-control"
                    />
                ) : null}

                {viewsRangeItems.length ? (
                    <SettingsSegmentedControl
                        items={viewsRangeItems}
                        value={activeViewsRange}
                        onValueChange={setViewsRange}
                        ariaLabel="浏览量统计周期"
                        size="sm"
                        className="oyiso-overview-range-control"
                    />
                ) : null}

                <div className="oyiso-store-card-actions">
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
            </div>
        );
    };

    const renderPanelContent = tabValue => {
        if (tabValue === 'sales' && store) {
            return <SalesMetricsPanel store={store} rangeKey={activeSalesRange} showCatalog={!products} />;
        }
        if (tabValue === 'products' && products) {
            return (
                <ProductsMetricsPanel
                    products={products}
                    viewsRange={viewsRange}
                    onLoadMoreRanking={onLoadMoreRanking}
                    onGo={onGo}
                    onNotify={onNotify}
                />
            );
        }
        if (tabValue === 'posts' && posts) {
            return (
                <PostsMetricsPanel
                    posts={posts}
                    viewsRange={viewsRange}
                    onLoadMoreRanking={onLoadMoreRanking}
                    onGo={onGo}
                    onNotify={onNotify}
                />
            );
        }
        if (tabValue === 'pages' && pages) {
            return (
                <PagesMetricsPanel
                    pages={pages}
                    viewsRange={viewsRange}
                    onLoadMoreRanking={onLoadMoreRanking}
                    onGo={onGo}
                    onNotify={onNotify}
                />
            );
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
                activeValue={activeTabValue}
                onValueChange={setSelectedTab}
                ariaLabel="概览数据分类"
                size="md"
                renderBar={(tabBar, activeIdx) => {
                    const activeKey = tabs[activeIdx]?.value || activeTabValue;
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
    onLoadMoreRanking,
    onNotify,
}) {
    const visibleGroups = menu.filter(group => group.pages?.length);
    const environmentItems = Array.isArray(data.environment?.items) ? data.environment.items : [];
    const pageIds = new Set(menu.flatMap(group => group.pages.map(page => page.id)));
    const alerts = (data.alerts || []).filter(alert => pageIds.has(alert.page));
    const wcActive = data.woocommerceActive !== false;
    const effectiveStore = wcActive ? data.store : null;
    const effectiveProducts = wcActive ? data.products : null;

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
                    商品目录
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

            {effectiveStore || effectiveProducts || data.posts || data.pages ? (
                <SiteDataCard
                    store={effectiveStore}
                    products={effectiveProducts}
                    posts={data.posts}
                    pages={data.pages}
                    refreshing={Boolean(refreshingOverview)}
                    onRefresh={onRefreshOverview}
                    autoRefreshSeconds={autoRefreshSeconds}
                    onAutoRefreshChange={onAutoRefreshChange}
                    onLoadMoreRanking={onLoadMoreRanking}
                    onGo={go}
                    onNotify={onNotify}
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
