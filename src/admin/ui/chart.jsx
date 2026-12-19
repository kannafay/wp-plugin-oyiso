import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { ResponsiveContainer, Tooltip } from 'recharts';

const ChartContext = createContext(null);

export function useChart() {
    const context = useContext(ChartContext);
    if (!context) {
        throw new Error('useChart must be used within a <ChartContainer />');
    }
    return context;
}

export function ChartContainer({
    id,
    config = {},
    className = '',
    height = 224,
    style,
    children,
    ...props
}) {
    const uniqueId = useId();
    const chartId = `chart-${(id || uniqueId).replace(/:/g, '')}`;
    const hostRef = useRef(null);
    const [measuredWidth, setMeasuredWidth] = useState(0);
    const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');
    const [pageVisible, setPageVisible] = useState(
        () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
    );
    const [revealed, setRevealed] = useState(false);

    useLayoutEffect(() => {
        const node = hostRef.current;
        if (!node) return undefined;

        const measure = () => {
            // Keep the last positive width while hidden (e.g. switching sidebar pages or tabs)
            // so Recharts never unmounts the SVG or replays its intro draw animation.
            const next = Math.round(node.clientWidth || 0);
            if (next > 0) {
                setMeasuredWidth(prev => (prev === next ? prev : next));
            }
        };

        measure();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (inView || typeof IntersectionObserver === 'undefined') return undefined;
        const node = hostRef.current;
        if (!node) return undefined;
        const observer = new IntersectionObserver(
            entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    setInView(true);
                    observer.disconnect();
                }
            },
            { threshold: 0.05 }
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [inView]);

    useEffect(() => {
        if (pageVisible || typeof document === 'undefined') return undefined;
        const onVisibility = () => {
            if (document.visibilityState !== 'hidden') {
                setPageVisible(true);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, [pageVisible]);

    // Wait two painted frames once width > 0, in viewport, and tab is visible so the first draw
    // animation always plays after the page is actually painted on screen - never while still hidden.
    useEffect(() => {
        if (revealed || measuredWidth <= 0 || !inView || !pageVisible) return undefined;
        if (typeof requestAnimationFrame !== 'function') {
            setRevealed(true);
            return undefined;
        }
        let raf1 = 0;
        let raf2 = 0;
        raf1 = requestAnimationFrame(() => {
            raf1 = 0;
            raf2 = requestAnimationFrame(() => {
                raf2 = 0;
                setRevealed(true);
            });
        });
        return () => {
            if (raf1) cancelAnimationFrame(raf1);
            if (raf2) cancelAnimationFrame(raf2);
        };
    }, [revealed, measuredWidth, inView, pageVisible]);

    const cssVars = useMemo(() => {
        const vars = {};
        for (const [key, item] of Object.entries(config || {})) {
            if (item && typeof item.color === 'string' && item.color) {
                vars[`--color-${key}`] = item.color;
            }
        }
        return vars;
    }, [config]);

    const mergedStyle = useMemo(
        () => ({ ...cssVars, '--oyiso-chart-height': `${height}px`, ...style }),
        [cssVars, height, style]
    );

    return (
        <ChartContext.Provider value={{ config }}>
            <div
                ref={hostRef}
                data-chart={chartId}
                data-chart-revealed={revealed ? 'true' : 'false'}
                className={className ? `oyiso-chart ${className}` : 'oyiso-chart'}
                style={mergedStyle}
                {...props}
            >
                {revealed && measuredWidth > 0 ? (
                    <ResponsiveContainer width={measuredWidth} height={height}>
                        {children}
                    </ResponsiveContainer>
                ) : null}
            </div>
        </ChartContext.Provider>
    );
}

export const ChartTooltip = Tooltip;

export function ChartTooltipContent({
    active,
    payload,
    label,
    className = '',
    indicator = 'dot',
    hideLabel = false,
    hideIndicator = false,
    labelFormatter,
    valueFormatter,
    extraLines,
}) {
    const { config } = useChart();

    if (!active || !Array.isArray(payload) || !payload.length) {
        return null;
    }

    const headerLabel = hideLabel
        ? null
        : (typeof labelFormatter === 'function' ? labelFormatter(label, payload) : label);

    const extras = typeof extraLines === 'function'
        ? extraLines(payload[0]?.payload, payload)
        : Array.isArray(extraLines)
            ? extraLines
            : [];

    return (
        <div className={className ? `oyiso-chart-tooltip ${className}` : 'oyiso-chart-tooltip'}>
            {headerLabel ? <div className="oyiso-chart-tooltip-label">{headerLabel}</div> : null}
            <div className="oyiso-chart-tooltip-list">
                {payload.map((item, idx) => {
                    const key = String(item.dataKey || item.name || idx);
                    const cfg = config?.[key] || {};
                    const itemLabel = cfg.label || item.name || key;
                    const color = item.color || item.fill || cfg.color || 'var(--oyiso-color-primary, #3858e9)';
                    const formatted = typeof valueFormatter === 'function'
                        ? valueFormatter(item.value, key, item)
                        : (typeof item.value === 'number' ? item.value.toLocaleString() : String(item.value ?? ''));

                    return (
                        <div key={`${key}-${idx}`} className="oyiso-chart-tooltip-row">
                            <span className="oyiso-chart-tooltip-name">
                                {!hideIndicator ? (
                                    <span
                                        className="oyiso-chart-tooltip-indicator"
                                        data-indicator={indicator}
                                        style={{ '--indicator-color': color }}
                                        aria-hidden="true"
                                    />
                                ) : null}
                                <span>{itemLabel}</span>
                            </span>
                            <span className="oyiso-chart-tooltip-value">{formatted}</span>
                        </div>
                    );
                })}
                {extras.map((line, idx) => (
                    <div key={`extra-${idx}`} className="oyiso-chart-tooltip-row oyiso-chart-tooltip-row--extra">
                        <span className="oyiso-chart-tooltip-name">{line.label}</span>
                        <span className="oyiso-chart-tooltip-value">{line.value}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}
