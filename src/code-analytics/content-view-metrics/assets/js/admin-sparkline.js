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

    var CLEAR_TRIGGER_SELECTOR = '[data-oyiso-clear-views-post]';
    var clearPending = null;
    var clearBusy = false;

    function getClearConfig() {
        var cfg = window.oyisoContentViewMetricsClear;
        if (!cfg || !cfg.ajaxUrl || !cfg.action || !cfg.nonce) {
            return null;
        }
        return cfg;
    }

    function setClearDialogBusy(dialog, busy) {
        clearBusy = !!busy;
        var confirmBtn = dialog.querySelector('[data-oyiso-clear-confirm]');
        var cancelBtn = dialog.querySelector('[data-oyiso-clear-cancel]');
        var closeBtn = dialog.querySelector('[data-oyiso-clear-close]');
        if (confirmBtn) {
            confirmBtn.disabled = clearBusy;
            confirmBtn.textContent = clearBusy ? '清除中…' : '确认清除';
        }
        if (cancelBtn) {
            cancelBtn.disabled = clearBusy;
        }
        if (closeBtn) {
            closeBtn.disabled = clearBusy;
        }
    }

    function setClearDialogError(dialog, message) {
        var errorEl = dialog.querySelector('[data-oyiso-clear-error]');
        if (!errorEl) {
            return;
        }
        if (message) {
            errorEl.textContent = message;
            errorEl.hidden = false;
        } else {
            errorEl.textContent = '';
            errorEl.hidden = true;
        }
    }

    function closeClearDialog(dialog) {
        if (!dialog || clearBusy) {
            return;
        }
        clearPending = null;
        if (window.oyisoModalMotion && typeof window.oyisoModalMotion.hide === 'function') {
            window.oyisoModalMotion.hide(dialog);
        } else if (typeof dialog.close === 'function') {
            dialog.close();
        } else {
            dialog.removeAttribute('open');
        }
    }

    function replaceMetricsAfterClear(postId, html) {
        if (typeof html === 'string' && html.trim() !== '') {
            var current = document.querySelector('[data-oyiso-view-metrics][data-post-id="' + postId + '"]');
            if (current) {
                var holder = document.createElement('div');
                holder.innerHTML = html;
                var nextEl = holder.firstElementChild;
                if (nextEl) {
                    nextEl.classList.add('is-updated');
                    if (typeof current.replaceWith === 'function') {
                        current.replaceWith(nextEl);
                    } else if (current.parentNode) {
                        current.parentNode.replaceChild(nextEl, current);
                    }
                    window.setTimeout(function () {
                        nextEl.classList.remove('is-updated');
                    }, 900);
                }
            }
        }

        document.querySelectorAll('.oyiso-view-clear-link[data-oyiso-clear-views-post="' + postId + '"]').forEach(function (link) {
            var wrapper = link.closest('.oyiso_clear_views') || link.parentElement;
            var actions = wrapper ? wrapper.closest('.row-actions') : null;
            if (wrapper && wrapper.parentNode) {
                wrapper.parentNode.removeChild(wrapper);
            }
            if (actions) {
                var spans = Array.from(actions.children).filter(function (child) {
                    return child.tagName === 'SPAN';
                });
                var lastSpan = spans.length ? spans[spans.length - 1] : null;
                if (lastSpan && lastSpan.lastChild && lastSpan.lastChild.nodeType === 3) {
                    lastSpan.lastChild.textContent = lastSpan.lastChild.textContent.replace(/\s*\|\s*$/, '');
                }
            }
        });
    }

    function submitSingleClear(dialog) {
        if (clearBusy || !clearPending) {
            return;
        }
        var cfg = getClearConfig();
        if (!cfg) {
            return;
        }
        var postId = clearPending.postId;
        setClearDialogError(dialog, '');
        setClearDialogBusy(dialog, true);

        var body = new URLSearchParams();
        body.set('action', cfg.action);
        body.set('nonce', cfg.nonce);
        body.set('post_id', postId);

        fetch(cfg.ajaxUrl, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            body: body
        }).then(function (response) {
            return response.json().catch(function () {
                return null;
            }).then(function (json) {
                return { ok: response.ok, json: json };
            });
        }).then(function (result) {
            if (result.ok && result.json && result.json.success === true) {
                var data = result.json.data || {};
                replaceMetricsAfterClear(postId, data.html);
                setClearDialogBusy(dialog, false);
                closeClearDialog(dialog);
                return;
            }
            var msg = (result.json && result.json.data && result.json.data.message)
                ? String(result.json.data.message)
                : '清除浏览量失败，请稍后重试。';
            setClearDialogBusy(dialog, false);
            setClearDialogError(dialog, msg);
        }).catch(function () {
            setClearDialogBusy(dialog, false);
            setClearDialogError(dialog, '网络异常，清除浏览量失败，请稍后重试。');
        });
    }

    function getClearDialog() {
        var dialog = document.getElementById('oyiso-view-clear-dialog');
        if (dialog) {
            return dialog;
        }

        dialog = document.createElement('dialog');
        dialog.id = 'oyiso-view-clear-dialog';
        dialog.className = 'oyiso-confirm-dialog';
        dialog.setAttribute('aria-labelledby', 'oyiso-view-clear-dialog-title');
        dialog.setAttribute('aria-describedby', 'oyiso-view-clear-dialog-desc');

        var heading = document.createElement('div');
        heading.className = 'oyiso-confirm-dialog__heading';

        var title = document.createElement('h2');
        title.id = 'oyiso-view-clear-dialog-title';
        title.textContent = '清除浏览量';

        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'oyiso-confirm-dialog__close';
        closeBtn.setAttribute('data-oyiso-clear-close', '');
        closeBtn.setAttribute('aria-label', '关闭');
        closeBtn.textContent = '×';

        heading.appendChild(title);
        heading.appendChild(closeBtn);

        var body = document.createElement('div');
        body.className = 'oyiso-confirm-dialog__body';

        var desc = document.createElement('p');
        desc.id = 'oyiso-view-clear-dialog-desc';
        desc.setAttribute('data-oyiso-clear-description', '');

        var errorEl = document.createElement('p');
        errorEl.className = 'oyiso-confirm-dialog__error';
        errorEl.setAttribute('data-oyiso-clear-error', '');
        errorEl.setAttribute('role', 'alert');
        errorEl.hidden = true;

        body.appendChild(desc);
        body.appendChild(errorEl);

        var footer = document.createElement('div');
        footer.className = 'oyiso-confirm-dialog__footer';

        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'button';
        cancelBtn.setAttribute('data-oyiso-clear-cancel', '');
        cancelBtn.textContent = '取消';

        var confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'button oyiso-button-danger';
        confirmBtn.setAttribute('data-oyiso-clear-confirm', '');
        confirmBtn.textContent = '确认清除';

        footer.appendChild(cancelBtn);
        footer.appendChild(confirmBtn);

        dialog.appendChild(heading);
        dialog.appendChild(body);
        dialog.appendChild(footer);
        document.body.appendChild(dialog);

        closeBtn.addEventListener('click', function () {
            closeClearDialog(dialog);
        });
        cancelBtn.addEventListener('click', function () {
            closeClearDialog(dialog);
        });
        confirmBtn.addEventListener('click', function () {
            submitSingleClear(dialog);
        });
        dialog.addEventListener('cancel', function (e) {
            e.preventDefault();
            if (!clearBusy) {
                closeClearDialog(dialog);
            }
        });
        dialog.addEventListener('click', function (e) {
            if (e.target === dialog && !clearBusy) {
                closeClearDialog(dialog);
            }
        });

        return dialog;
    }

    function openClearDialog(postId, postTitle) {
        var dialog = getClearDialog();
        clearPending = { postId: postId, postTitle: postTitle };
        setClearDialogBusy(dialog, false);
        setClearDialogError(dialog, '');

        var desc = dialog.querySelector('[data-oyiso-clear-description]');
        if (desc) {
            desc.textContent = postTitle
                ? '确定清除「' + postTitle + '」的浏览量与趋势数据吗？清除后不可恢复。'
                : '确定清除该条记录的浏览量与趋势数据吗？清除后不可恢复。';
        }

        if (window.oyisoModalMotion && typeof window.oyisoModalMotion.show === 'function') {
            window.oyisoModalMotion.show(dialog);
        } else if (typeof dialog.showModal === 'function') {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else {
            dialog.setAttribute('open', '');
        }
    }

    document.addEventListener('click', function (e) {
        var target = e.target;
        var trigger = target && target.nodeType === 1 && target.closest
            ? target.closest(CLEAR_TRIGGER_SELECTOR)
            : null;
        if (!trigger) {
            return;
        }
        var postId = String(trigger.getAttribute('data-oyiso-clear-views-post') || '');
        if (!/^\d+$/.test(postId) || !getClearConfig()) {
            return;
        }
        e.preventDefault();
        hideTooltip(true);
        openClearDialog(postId, String(trigger.getAttribute('data-oyiso-clear-views-title') || '').trim());
    });
})();
