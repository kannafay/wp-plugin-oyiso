(function () {
    if (window.oyisoCouponTabsBooted) {
        return;
    }
    window.oyisoCouponTabsBooted = true;

    var couponTabsI18n = window.oyisoCouponTabsI18n || {};

    function activateTab(root, key) {
        root.querySelectorAll('[data-coupon-tab]').forEach(function (tab) {
            var isActive = tab.getAttribute('data-coupon-tab') === key;
            tab.classList.toggle('is-active', isActive);
            tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        root.querySelectorAll('[data-coupon-panel]').forEach(function (panel) {
            var isActive = panel.getAttribute('data-coupon-panel') === key;
            panel.classList.toggle('is-active', isActive);
            panel.hidden = !isActive;
        });

        updateSegmentedSlider(root);
    }

    document.addEventListener('click', function (event) {
        var tab = event.target.closest('[data-coupon-tab]');

        if (tab) {
            var root = tab.closest('[data-oyiso-coupons]');

            if (!root) {
                return;
            }

            activateTab(root, tab.getAttribute('data-coupon-tab'));
            updateDescriptionToggles(root);
            return;
        }

        var descriptionToggle = event.target.closest('[data-coupon-description-toggle]');

        if (descriptionToggle) {
            toggleDescription(descriptionToggle);
            return;
        }

        var scopeButton = event.target.closest('[data-coupon-scope]');

        if (scopeButton && scopeButton.closest('[data-oyiso-coupons], [data-oyiso-coupon-lottery], .oyiso-coupon-lottery__modal')) {
            openScopeDialog(scopeButton);
            return;
        }

        var copyButton = event.target.closest('[data-coupon-copy]');

        if (copyButton) {
            copyCouponCode(copyButton);
            return;
        }

        if (event.target.closest('[data-coupon-scope-close]')) {
            closeScopeDialog(event.target.closest('[data-oyiso-scope-dialog]'));
        }
    });

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            document.querySelectorAll('[data-oyiso-scope-dialog]').forEach(closeScopeDialog);
            return;
        }

        if (event.key === 'Tab') {
            var openDialog = document.querySelector('[data-oyiso-scope-dialog]:not([hidden]):not(.is-closing)');
            if (openDialog) {
                var panel = openDialog.querySelector('.oyiso-scope-dialog__panel') || openDialog;
                var focusables = Array.from(panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
                    .filter(function (el) { return !el.hidden && el.offsetParent !== null; });
                if (focusables.length) {
                    var first = focusables[0];
                    var last = focusables[focusables.length - 1];
                    if (event.shiftKey) {
                        if (document.activeElement === first || !panel.contains(document.activeElement)) {
                            event.preventDefault();
                            last.focus({ preventScroll: true });
                        }
                    } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
                        event.preventDefault();
                        first.focus({ preventScroll: true });
                    }
                }
                return;
            }
        }

        var tab = event.target && event.target.closest ? event.target.closest('[data-coupon-tab]') : null;
        if (!tab) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
        var root = tab.closest('[data-oyiso-coupons]');
        if (!root) return;
        var tabs = Array.from(root.querySelectorAll('[data-coupon-tab]'));
        var idx = tabs.indexOf(tab);
        if (idx === -1 || tabs.length < 2) return;
        event.preventDefault();
        var nextIdx = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (idx + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        var nextTab = tabs[nextIdx];
        activateTab(root, nextTab.getAttribute('data-coupon-tab'));
        updateDescriptionToggles(root);
        nextTab.focus();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            normalizeTabLabels(document);
            markElementorContainers(document);
            scheduleSegmentedSliders(document);
            observeSegmentedSliderChanges();
            updateDescriptionToggles(document);
        });
    } else {
        normalizeTabLabels(document);
        markElementorContainers(document);
        scheduleSegmentedSliders(document);
        observeSegmentedSliderChanges();
        updateDescriptionToggles(document);
    }

    window.addEventListener('resize', debounce(function () {
        scheduleSegmentedSliders(document);
        updateDescriptionToggles(document);
    }, 160));

    window.addEventListener('load', function () {
        scheduleSegmentedSliders(document);
    });

    function registerElementorCouponsHook() {
        if (window.oyisoCouponsElementorHooked || !window.elementorFrontend || !window.elementorFrontend.hooks) {
            return;
        }
        window.oyisoCouponsElementorHooked = true;
        window.elementorFrontend.hooks.addAction('frontend/element_ready/oyiso_coupons.default', function ($scope) {
            var scope = $scope && $scope[0] ? $scope[0] : $scope;

            if (!scope) {
                return;
            }

            normalizeTabLabels(scope);
            markElementorContainers(scope);
            scheduleSegmentedSliders(scope);
            observeSegmentedSliderChanges(scope);
            updateDescriptionToggles(scope);
        });
    }

    registerElementorCouponsHook();
    if (window.jQuery) {
        window.jQuery(window).on('elementor/frontend/init', registerElementorCouponsHook);
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
        document.fonts.ready.then(function () {
            scheduleSegmentedSliders(document);
        });
    }

    function normalizeTabLabels(root) {
        root.querySelectorAll('[data-coupon-tab]').forEach(function (tab) {
            var existingLabel = tab.querySelector('.oyiso-coupons__tab-label');
            var count = tab.querySelector('.oyiso-coupons__tab-count');

            if (existingLabel || !count) {
                return;
            }

            var labelText = '';

            Array.from(tab.childNodes).forEach(function (node) {
                if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
                    labelText += node.textContent.trim();
                }
            });

            if (!labelText) {
                return;
            }

            Array.from(tab.childNodes).forEach(function (node) {
                if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
                    tab.removeChild(node);
                }
            });

            var label = document.createElement('span');
            label.className = 'oyiso-coupons__tab-label';
            label.textContent = labelText;
            tab.insertBefore(label, count);
        });
    }

    function updateDescriptionToggles(root) {
        root.querySelectorAll('[data-coupon-description]').forEach(updateDescriptionToggle);
    }

    function updateSegmentedSliders(root) {
        root.querySelectorAll('[data-oyiso-coupons]').forEach(updateSegmentedSlider);
    }

    function scheduleSegmentedSliders(root) {
        window.requestAnimationFrame(function () {
            updateSegmentedSliders(root);
        });

        window.setTimeout(function () {
            updateSegmentedSliders(root);
        }, 80);

        window.setTimeout(function () {
            updateSegmentedSliders(root);
        }, 240);
    }

    function observeSegmentedSliderChanges(scope) {
        var container = scope || document;
        var tabBars = container.querySelectorAll ? container.querySelectorAll('.oyiso-coupons__tabs') : [];
        if (!tabBars.length) {
            return;
        }

        if (window.ResizeObserver) {
            if (!window.oyisoCouponsSliderResizeObserver) {
                var scheduleResize = debounce(function () {
                    updateSegmentedSliders(document);
                }, 40);
                window.oyisoCouponsSliderResizeObserver = new ResizeObserver(function () {
                    scheduleResize();
                });
            }
            tabBars.forEach(function (bar) {
                if (bar.dataset.oyisoResizeObserved === '1') return;
                bar.dataset.oyisoResizeObserved = '1';
                window.oyisoCouponsSliderResizeObserver.observe(bar);
            });
        }
    }

    function setSliderProperty(slider, name, value) {
        if (slider.style.getPropertyValue(name) !== value) {
            slider.style.setProperty(name, value);
        }
    }

    function updateSegmentedSlider(root) {
        var tabs = root.querySelector('.oyiso-coupons__tabs');
        var slider = tabs ? tabs.querySelector('[data-coupon-tabs-slider]') : null;
        var activeTab = tabs ? tabs.querySelector('[data-coupon-tab].is-active') : null;

        if (!tabs || !slider || !activeTab) {
            return;
        }

        var widget = root.closest('.elementor-widget-oyiso_coupons');

        if (!widget || !widget.classList.contains('oyiso-coupons-tabs-style-segmented')) {
            setSliderProperty(slider, '--oyiso-tabs-slider-opacity', '0');
            slider.classList.remove('is-ready');
            return;
        }

        window.requestAnimationFrame(function () {
            var isReady = slider.classList.contains('is-ready');
            var tabsRect = tabs.getBoundingClientRect();
            var tabRect = activeTab.getBoundingClientRect();
            var x = tabRect.left - tabsRect.left + tabs.scrollLeft;
            var y = tabRect.top - tabsRect.top + tabs.scrollTop;

            setSliderProperty(slider, '--oyiso-tabs-slider-x', x + 'px');
            setSliderProperty(slider, '--oyiso-tabs-slider-y', y + 'px');
            setSliderProperty(slider, '--oyiso-tabs-slider-width', tabRect.width + 'px');
            setSliderProperty(slider, '--oyiso-tabs-slider-height', tabRect.height + 'px');
            setSliderProperty(slider, '--oyiso-tabs-slider-opacity', '1');

            if (!isReady) {
                window.requestAnimationFrame(function () {
                    slider.classList.add('is-ready');
                });
            }
        });
    }

    function markElementorContainers(root) {
        root.querySelectorAll('[data-oyiso-coupons]').forEach(function (coupons) {
            var inner = coupons.closest('.e-con-inner');

            if (inner) {
                inner.classList.add('oyiso-coupons-elementor-inner');
            }
        });
    }

    function updateDescriptionToggle(description) {
        var text = description.querySelector('.oyiso-coupon-card__text');
        var viewport = description.querySelector('[data-coupon-description-viewport]');
        var button = description.querySelector('[data-coupon-description-toggle]');

        if (!text || !viewport || !button || !isVisible(text)) {
            return;
        }

        var wasExpanded = description.classList.contains('is-expanded');
        var collapsedHeight = getCollapsedDescriptionHeight(text);
        var expandedHeight = text.scrollHeight;

        description.classList.remove('is-expanded');
        button.hidden = true;
        viewport.style.maxHeight = collapsedHeight + 'px';

        var hasOverflow = expandedHeight > collapsedHeight + 1;

        description.classList.toggle('has-overflow', hasOverflow);
        button.hidden = !hasOverflow;

        if (hasOverflow && wasExpanded) {
            description.classList.add('is-expanded');
            viewport.style.maxHeight = expandedHeight + 'px';
            button.setAttribute('aria-expanded', 'true');
            button.textContent = button.getAttribute('data-collapse-text') || getI18nString('collapse');
            return;
        }

        button.setAttribute('aria-expanded', 'false');
        button.textContent = button.getAttribute('data-expand-text') || getI18nString('expand');
    }

    function toggleDescription(button) {
        var description = button.closest('[data-coupon-description]');

        if (!description) {
            return;
        }

        var text = description.querySelector('.oyiso-coupon-card__text');
        var viewport = description.querySelector('[data-coupon-description-viewport]');
        var collapsedHeight = text ? getCollapsedDescriptionHeight(text) : 0;
        var isExpanded = !description.classList.contains('is-expanded');

        if (viewport && text) {
            viewport.style.maxHeight = (isExpanded ? text.scrollHeight : collapsedHeight) + 'px';
        }

        description.classList.toggle('is-expanded', isExpanded);
        button.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        button.textContent = isExpanded
            ? button.getAttribute('data-collapse-text') || getI18nString('collapse')
            : button.getAttribute('data-expand-text') || getI18nString('expand');
    }

    function getCollapsedDescriptionHeight(text) {
        var lineHeight = parseFloat(window.getComputedStyle(text).lineHeight);

        if (!lineHeight || isNaN(lineHeight)) {
            lineHeight = 22.4;
        }

        return lineHeight * 2;
    }

    function isVisible(element) {
        return !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
    }

    function debounce(callback, delay) {
        var timer = null;

        return function () {
            var args = arguments;

            window.clearTimeout(timer);
            timer = window.setTimeout(function () {
                callback.apply(null, args);
            }, delay);
        };
    }

    function getI18nString(key, fallback) {
        var value = couponTabsI18n[key];

        return typeof value === 'string' && value !== '' ? value : (fallback || '');
    }

    function formatI18nString(template, replacements) {
        return template.replace(/%(\d+\$)?s/g, function (match, indexToken) {
            var index = indexToken ? parseInt(indexToken, 10) - 1 : 0;

            return Object.prototype.hasOwnProperty.call(replacements, index) ? replacements[index] : match;
        });
    }

    function resolveScopeOriginRoot(button) {
        var direct = button.closest('[data-oyiso-coupons], [data-oyiso-coupon-lottery]');
        if (direct) return direct;
        var modal = button.closest('.oyiso-coupon-lottery__modal');
        if (modal && modal.dataset && modal.dataset.lotteryOwnerId) {
            var owner = document.querySelector('[data-oyiso-coupon-lottery][data-lottery-widget-id="' + modal.dataset.lotteryOwnerId + '"]');
            if (owner) return owner;
        }
        return modal || null;
    }

    function openScopeDialog(button) {
        var dialog = getScopeDialog();
        var title = dialog.querySelector('[data-coupon-scope-title]');
        var content = dialog.querySelector('[data-coupon-scope-content]');
        var code = button.getAttribute('data-coupon-code') || '';
        var customTitle = button.getAttribute('data-coupon-scope-title') || '';
        var root = resolveScopeOriginRoot(button);
        var card = button.closest('.oyiso-coupon-card');
        var explicitScopeColor = button.getAttribute('data-coupon-scope-color') || '';
        var accentColor = root ? window.getComputedStyle(root).getPropertyValue('--oyiso-coupon-accent').trim() : '';
        var lotteryAccentColor = root ? window.getComputedStyle(root).getPropertyValue('--oyiso-lottery-accent').trim() : '';
        var groupColor = explicitScopeColor || (card ? window.getComputedStyle(card).getPropertyValue('--oyiso-group-color').trim() : '');

        window.clearTimeout(dialog._oyisoCloseTimer);
        dialog._oyisoCloseTimer = null;
        dialog._oyisoOpener = button;
        syncScopeDialogTheme(dialog, root);
        title.textContent = customTitle || getI18nString('scopeTitle');
        content.innerHTML = buildScopeDialogContent(code, button.getAttribute('data-coupon-scope') || '');
        content.scrollTop = 0;
        dialog.style.setProperty('--oyiso-coupon-accent', accentColor || lotteryAccentColor || '#e5702a');
        dialog.style.setProperty('--oyiso-scope-group-color', groupColor || accentColor || lotteryAccentColor || '#e5702a');
        dialog.classList.remove('is-closing');
        dialog.hidden = false;
        document.body.classList.add('oyiso-scope-dialog-open');
        var closeBtn = dialog.querySelector('button[data-coupon-scope-close]') || dialog.querySelector('[data-coupon-scope-close]');
        if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus({ preventScroll: true });
    }

    function closeScopeDialog(dialog) {
        if (!dialog) {
            return;
        }

        if (dialog.hidden || dialog.classList.contains('is-closing')) {
            return;
        }

        dialog.classList.add('is-closing');
        document.body.classList.remove('oyiso-scope-dialog-open');
        var opener = dialog._oyisoOpener;
        dialog._oyisoOpener = null;

        window.clearTimeout(dialog._oyisoCloseTimer);
        dialog._oyisoCloseTimer = window.setTimeout(function () {
            dialog._oyisoCloseTimer = null;
            dialog.hidden = true;
            dialog.classList.remove('is-closing');
            if (opener && opener.isConnected && typeof opener.focus === 'function') {
                opener.focus({ preventScroll: true });
            }
        }, 180);
    }

    function getScopeDialog() {
        var dialog = document.querySelector('[data-oyiso-scope-dialog]');

        if (dialog) {
            return dialog;
        }

        dialog = document.createElement('div');
        dialog.className = 'oyiso-scope-dialog';
        dialog.setAttribute('data-oyiso-scope-dialog', '');
        dialog.hidden = true;
        dialog.innerHTML = [
            '<div class="oyiso-scope-dialog__backdrop" data-coupon-scope-close></div>',
            '<div class="oyiso-scope-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="oyiso-scope-dialog-title">',
            '<div class="oyiso-scope-dialog__header">',
            '<h3 id="oyiso-scope-dialog-title" class="oyiso-scope-dialog__title" data-coupon-scope-title></h3>',
            '<button class="oyiso-scope-dialog__close" type="button" data-coupon-scope-close aria-label="' + escapeHtmlAttribute(getI18nString('closeLabel')) + '"></button>',
            '</div>',
            '<div class="oyiso-scope-dialog__content" data-coupon-scope-content></div>',
            '</div>'
        ].join('');
        document.body.appendChild(dialog);

        return dialog;
    }

    function syncScopeDialogTheme(dialog, root) {
        var themeClasses = ['oyiso-coupons-theme-light', 'oyiso-coupons-theme-dark'];
        var themeClass = getClosestWidgetThemeClass(root);

        themeClasses.forEach(function (className) {
            dialog.classList.remove(className);
        });

        if (themeClass) {
            dialog.classList.add(themeClass);
        }
    }

    function getClosestWidgetThemeClass(root) {
        var node = root;

        while (node && node !== document.body) {
            if (node.classList) {
                if (node.classList.contains('oyiso-coupons-theme-dark')) {
                    return 'oyiso-coupons-theme-dark';
                }

                if (node.classList.contains('oyiso-coupons-theme-light')) {
                    return 'oyiso-coupons-theme-light';
                }
            }

            node = node.parentElement;
        }

        return '';
    }

    function buildScopeDialogContent(code, scopeHtml) {
        var parts = [];

        if (code) {
            parts.push([
                '<section class="oyiso-scope-dialog__summary">',
                '<div class="oyiso-scope-dialog__summary-label">',
                escapeHtml(getI18nString('couponCodeLabel')),
                '</div>',
                '<div class="oyiso-scope-dialog__summary-code">',
                escapeHtml(code),
                '</div>',
                '</section>'
            ].join(''));
        }

        if (scopeHtml) {
            parts.push(scopeHtml);
        }

        return parts.join('');
    }

    function copyCouponCode(button) {
        var code = button.getAttribute('data-coupon-copy') || '';

        if (!code) {
            return;
        }

        if (!button.dataset.oyisoOriginalLabel) {
            button.dataset.oyisoOriginalLabel = button.textContent || '';
        }

        copyText(code).then(function () {
            window.clearTimeout(button._oyisoCopyTimer);
            button.textContent = button.getAttribute('data-copied-text') || getI18nString('copied');
            button.classList.add('is-copied');

            button._oyisoCopyTimer = window.setTimeout(function () {
                button.textContent = button.dataset.oyisoOriginalLabel;
                button.classList.remove('is-copied');
            }, 1400);
        }).catch(function () {});
    }

    function copyTextFallback(text) {
        return new Promise(function (resolve, reject) {
            var textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.top = '0';
            textarea.style.left = '-9999px';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            var copied = false;
            try {
                copied = Boolean(document.execCommand('copy'));
            } catch (err) {
                copied = false;
            }
            document.body.removeChild(textarea);
            if (copied) resolve();
            else reject(new Error('copy_failed'));
        });
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
            return navigator.clipboard.writeText(text).catch(function () {
                return copyTextFallback(text);
            });
        }

        return copyTextFallback(text);
    }

    function escapeHtmlAttribute(value) {
        return String(value).replace(/[&<>"']/g, function (char) {
            return {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#039;'
            }[char];
        });
    }

    function escapeHtml(value) {
        return escapeHtmlAttribute(value);
    }
})();
