(function () {
    'use strict';

    if (window.oyisoContentViewMetricsSparklineStarted) {
        return;
    }
    window.oyisoContentViewMetricsSparklineStarted = true;

    var POINT_SELECTOR = '.oyiso-view-tooltip-point[data-date]';
    var tipHideTimer = null;
    var tipTouchTimer = null;
    var tipActivePoint = null;
    var activeChart = null;
    var lastPointerType = 'mouse';

    function closestPoint(target) {
        if (!target || target.nodeType !== 1 || !target.closest) {
            return null;
        }
        return target.closest(POINT_SELECTOR);
    }

    function isTouchInteraction() {
        return lastPointerType === 'touch'
            || (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
    }

    function getTooltipEl() {
        var el = document.getElementById('oyiso-view-tooltip');
        if (!el) {
            el = document.createElement('div');
            el.id = 'oyiso-view-tooltip';
            el.className = 'oyiso-view-tooltip-floating';
            el.setAttribute('role', 'tooltip');
            el.setAttribute('aria-hidden', 'true');
            document.body.appendChild(el);
        }
        return el;
    }

    function getTooltipSizer() {
        var sizer = document.getElementById('oyiso-view-tooltip-sizer');
        if (!sizer) {
            sizer = document.createElement('div');
            sizer.id = 'oyiso-view-tooltip-sizer';
            sizer.className = 'oyiso-view-tooltip-sizer';
            sizer.setAttribute('aria-hidden', 'true');
            document.body.appendChild(sizer);
        }
        return sizer;
    }

    function fillTooltipContent(container, date, count, isEmpty) {
        container.textContent = '';

        var dot = document.createElement('span');
        dot.className = isEmpty ? 'oyiso-view-tooltip__dot is-empty' : 'oyiso-view-tooltip__dot';
        dot.setAttribute('aria-hidden', 'true');

        var dateSpan = document.createElement('span');
        dateSpan.className = 'oyiso-view-tooltip__date';
        dateSpan.textContent = date;

        var valueStrong = document.createElement('strong');
        valueStrong.className = 'oyiso-view-tooltip__value';
        valueStrong.textContent = count;

        container.appendChild(dot);
        container.appendChild(dateSpan);
        container.appendChild(valueStrong);
    }

    function measureTooltipSize(date, count, isEmpty, tip) {
        var sizer = getTooltipSizer();
        fillTooltipContent(sizer, date, count, isEmpty);
        var sRect = sizer.getBoundingClientRect();
        var w = Math.ceil(sRect.width || sizer.offsetWidth || 0);
        var h = Math.ceil(sRect.height || sizer.offsetHeight || 0);
        if (w > 0) {
            w += 1;
        } else {
            var tRect = tip.getBoundingClientRect();
            w = Math.ceil(tRect.width || tip.offsetWidth || 0);
            h = Math.ceil(tRect.height || tip.offsetHeight || 0);
        }
        return { width: w, height: h };
    }

    function getAdminBarOffset() {
        var bar = document.getElementById('wpadminbar');
        if (!bar) {
            return 0;
        }
        var style = window.getComputedStyle ? window.getComputedStyle(bar) : null;
        if (style && style.position !== 'fixed') {
            return 0;
        }
        var rect = bar.getBoundingClientRect();
        return rect.bottom > 0 && rect.top <= 1 ? Math.ceil(rect.bottom) : 0;
    }

    function getViewportSize() {
        var docEl = document.documentElement;
        var width = (docEl && docEl.clientWidth > 0) ? docEl.clientWidth : (window.innerWidth || 0);
        var height = (docEl && docEl.clientHeight > 0) ? docEl.clientHeight : (window.innerHeight || 0);
        return { width: width, height: height };
    }

    function getHorizontalBounds(point, viewportWidth, tipWidth) {
        var viewportPad = 12;
        var viewMin = viewportPad;
        var viewMax = Math.max(viewportPad, viewportWidth - viewportPad);
        var minX = viewMin;
        var maxX = viewMax;
        var container = point && point.closest ? point.closest('table.wp-list-table, table') : null;
        if (container) {
            var containerRect = container.getBoundingClientRect();
            if (containerRect.width > 0) {
                var style = window.getComputedStyle ? window.getComputedStyle(container) : null;
                var borderLeft = style ? (parseFloat(style.borderLeftWidth) || 0) : 0;
                var borderRight = style ? (parseFloat(style.borderRightWidth) || 0) : 0;
                var tablePad = 2;
                var tableMin = containerRect.left + borderLeft + tablePad;
                var tableMax = containerRect.right - borderRight - tablePad;
                var clampedMin = Math.max(viewMin, tableMin);
                var clampedMax = Math.min(viewMax, tableMax);
                if (clampedMax - clampedMin >= tipWidth) {
                    minX = clampedMin;
                    maxX = clampedMax;
                }
            }
        }
        return { minX: minX, maxX: maxX };
    }

    function computeTooltipPosition(point, size) {
        var rect = point.getBoundingClientRect();
        var chart = point.closest('.oyiso-view-chart');
        var chartRect = chart ? chart.getBoundingClientRect() : rect;
        var tipWidth = size.width;
        var tipHeight = size.height;
        var pad = 12;
        var viewport = getViewportSize();
        var topMin = pad + getAdminBarOffset();
        var bounds = getHorizontalBounds(point, viewport.width, tipWidth);
        var minLeft = Math.ceil(bounds.minX);
        var maxLeft = Math.max(minLeft, Math.floor(bounds.maxX - tipWidth));
        var left = rect.left + (rect.width / 2) - (tipWidth / 2);
        left = Math.max(minLeft, Math.min(maxLeft, Math.round(left)));
        var top = chartRect.top - tipHeight - 7;
        if (top < topMin) {
            top = chartRect.bottom + 7;
            if (viewport.height > 0 && top + tipHeight > viewport.height - pad) {
                top = Math.max(topMin, viewport.height - tipHeight - pad);
            }
        }
        return { x: left, y: Math.round(top) };
    }

    function createTooltipInner(date, count, isEmpty, widthPx, entering) {
        var node = document.createElement('span');
        node.className = entering ? 'oyiso-view-tooltip__inner is-entering' : 'oyiso-view-tooltip__inner';
        if (widthPx > 0) {
            node.style.width = widthPx + 'px';
        }
        fillTooltipContent(node, date, count, isEmpty);
        return node;
    }

    function clearChartIndicator(chart) {
        if (!chart) {
            return;
        }
        chart.classList.remove('is-active', 'is-instant');
    }

    function updateChartIndicator(point) {
        var chart = point.closest('.oyiso-view-chart');
        if (!chart) {
            return;
        }
        if (activeChart && activeChart !== chart) {
            clearChartIndicator(activeChart);
        }
        var wasActive = chart.classList.contains('is-active');
        var x = point.getAttribute('data-x') || '0';
        var y = point.getAttribute('data-y') || '50';

        if (!wasActive) {
            chart.classList.add('is-instant');
            chart.style.setProperty('--oyiso-cursor-x', x + '%');
            chart.style.setProperty('--oyiso-cursor-y', y + '%');
            void chart.offsetWidth;
            chart.classList.remove('is-instant');
            chart.classList.add('is-active');
        } else {
            chart.style.setProperty('--oyiso-cursor-x', x + '%');
            chart.style.setProperty('--oyiso-cursor-y', y + '%');
        }
        activeChart = chart;
    }

    function showTooltip(point, autoHideMs) {
        var date = point && point.getAttribute('data-date');
        var count = point && point.getAttribute('data-count');
        if (!date || count === null || count === undefined) {
            return;
        }

        window.clearTimeout(tipHideTimer);
        tipHideTimer = null;
        window.clearTimeout(tipTouchTimer);
        tipTouchTimer = null;

        updateChartIndicator(point);

        var metrics = point.closest('.oyiso-view-metrics');
        var isEmpty = !!(metrics && metrics.classList.contains('is-empty'));
        var tip = getTooltipEl();
        var wasVisible = tip.classList.contains('is-visible');
        var key = date + '|' + count + '|' + (isEmpty ? '1' : '0');
        var changed = (tip.dataset.oyisoTipKey || '') !== key;
        tipActivePoint = point;
        tip.dataset.oyisoTipKey = key;

        var size = measureTooltipSize(date, count, isEmpty, tip);
        var pos = computeTooltipPosition(point, size);

        if (!wasVisible) {
            tip.classList.add('is-instant');
            tip.textContent = '';
            tip.appendChild(createTooltipInner(date, count, isEmpty, size.width, false));
            if (size.width > 0) tip.style.width = size.width + 'px';
            if (size.height > 0) tip.style.height = size.height + 'px';
            tip.style.setProperty('--oyiso-tip-x', pos.x + 'px');
            tip.style.setProperty('--oyiso-tip-y', pos.y + 'px');
            void tip.offsetWidth;
            tip.classList.remove('is-instant');
            tip.classList.add('is-visible');
        } else {
            if (changed) {
                tip.querySelectorAll('.oyiso-view-tooltip__inner.is-leaving').forEach(function (el) {
                    el.remove();
                });
                Array.from(tip.querySelectorAll('.oyiso-view-tooltip__inner')).forEach(function (el) {
                    el.classList.remove('is-entering');
                    el.classList.add('is-leaving');
                    window.setTimeout(function () {
                        if (el.parentNode) {
                            el.remove();
                        }
                    }, 150);
                });

                var incoming = createTooltipInner(date, count, isEmpty, size.width, true);
                tip.appendChild(incoming);
                void incoming.offsetWidth;
                window.requestAnimationFrame(function () {
                    incoming.classList.remove('is-entering');
                });
            }

            if (size.width > 0) tip.style.width = size.width + 'px';
            if (size.height > 0) tip.style.height = size.height + 'px';
            tip.style.setProperty('--oyiso-tip-x', pos.x + 'px');
            tip.style.setProperty('--oyiso-tip-y', pos.y + 'px');
        }

        tip.setAttribute('aria-hidden', 'false');

        if (autoHideMs > 0) {
            tipTouchTimer = window.setTimeout(function () {
                tipTouchTimer = null;
                hideTooltip(true);
            }, autoHideMs);
        }
    }

    function hideTooltip(immediate) {
        window.clearTimeout(tipHideTimer);
        tipHideTimer = null;
        window.clearTimeout(tipTouchTimer);
        tipTouchTimer = null;
        tipActivePoint = null;

        var tip = document.getElementById('oyiso-view-tooltip');

        if (immediate) {
            clearChartIndicator(activeChart);
            activeChart = null;
            if (tip) {
                tip.classList.remove('is-visible');
                tip.setAttribute('aria-hidden', 'true');
            }
            return;
        }

        tipHideTimer = window.setTimeout(function () {
            tipHideTimer = null;
            if (!tipActivePoint) {
                clearChartIndicator(activeChart);
                activeChart = null;
                if (tip) {
                    tip.classList.remove('is-visible');
                    tip.setAttribute('aria-hidden', 'true');
                }
            }
        }, 90);
    }

    document.addEventListener('pointerdown', function (e) {
        lastPointerType = e.pointerType || 'mouse';
        var point = closestPoint(e.target);
        if (point && e.pointerType === 'touch') {
            showTooltip(point, 1800);
        } else if (!point) {
            hideTooltip(true);
        }
    }, true);

    document.addEventListener('pointerover', function (e) {
        if (e.pointerType === 'touch') {
            return;
        }
        lastPointerType = e.pointerType || 'mouse';
        var point = closestPoint(e.target);
        if (point) {
            showTooltip(point, 0);
        }
    });

    document.addEventListener('pointerout', function (e) {
        if (e.pointerType === 'touch') {
            return;
        }
        var point = closestPoint(e.target);
        if (!point) {
            return;
        }
        var nextPoint = closestPoint(e.relatedTarget);
        if (nextPoint) {
            return;
        }
        hideTooltip(false);
    });

    document.addEventListener('focusin', function (e) {
        if (isTouchInteraction()) {
            return;
        }
        var point = closestPoint(e.target);
        if (!point) {
            return;
        }
        if (document.activeElement === point) {
            try {
                if (point.matches && !point.matches(':focus-visible') && lastPointerType === 'mouse') {
                    return;
                }
            } catch (err) {
                // Ignore unsupported :focus-visible
            }
        }
        showTooltip(point, 0);
    });

    document.addEventListener('focusout', function (e) {
        if (isTouchInteraction()) {
            return;
        }
        if (tipActivePoint && tipActivePoint.matches && tipActivePoint.matches(':hover')) {
            return;
        }
        if (closestPoint(e.target)) {
            hideTooltip(true);
        }
    });

    window.addEventListener('scroll', function () {
        hideTooltip(true);
    }, true);
})();
