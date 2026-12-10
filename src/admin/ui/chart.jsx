import { createContext, useContext, useId, useMemo } from '@wordpress/element';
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
    initialWidth = 480,
    style,
    children,
    ...props
}) {
    const uniqueId = useId();
    const chartId = `chart-${(id || uniqueId).replace(/:/g, '')}`;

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
                data-chart={chartId}
                className={className ? `oyiso-chart ${className}` : 'oyiso-chart'}
                style={mergedStyle}
                {...props}
            >
                <ResponsiveContainer
                    width="100%"
                    height={height}
                    minWidth={0}
                    initialDimension={{ width: initialWidth, height }}
                >
                    {children}
                </ResponsiveContainer>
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
