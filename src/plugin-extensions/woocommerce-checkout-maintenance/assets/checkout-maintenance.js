(function () {
    'use strict';

    const config = window.oyisoCheckoutMaintenance;
    if (!config) return;

    const dialog = document.getElementById('oyiso-checkout-maintenance-dialog');
    if (!dialog) return;

    const contentEl = dialog.querySelector('.oyiso-checkout-maintenance-dialog__content');
    const title = dialog.querySelector('.oyiso-checkout-maintenance-dialog__title');
    const message = dialog.querySelector('.oyiso-checkout-maintenance-dialog__message');
    const button = dialog.querySelector('.oyiso-checkout-maintenance-dialog__button');
    const cancelButton = dialog.querySelector('.oyiso-checkout-maintenance-dialog__cancel');
    const templates = Array.isArray(config.templates) ? config.templates : ['default'];
    let previousFocus = null;
    let pendingConfirm = null;
    let confirmedOnce = false;
    let confirmResetTimer = null;
    let skipRestoreFocus = false;
    let backdropPointerDown = false;

    function normalizeColor(value) {
        if (typeof value !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value.trim())) return config.defaults.accent;
        const hex = value.trim().toLowerCase();
        return hex.length === 4 ? '#' + hex.slice(1).split('').map(function (digit) { return digit + digit; }).join('') : hex;
    }

    function colorLuminance(hex) {
        const channels = hex.slice(1).match(/../g).map(function (channel) {
            const value = parseInt(channel, 16) / 255;
            return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
        });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    }

    function contrastingText(hex) {
        const luminance = colorLuminance(hex);
        return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
    }

    function applyColor(value) {
        const accent = normalizeColor(value);
        const lum = colorLuminance(accent);
        const hover = lum < 0.04
            ? '#' + accent.slice(1).match(/../g).map(function (channel) {
                return Math.min(255, parseInt(channel, 16) + 22).toString(16).padStart(2, '0');
            }).join('')
            : '#' + accent.slice(1).match(/../g).map(function (channel) {
                return Math.round(parseInt(channel, 16) * 0.9).toString(16).padStart(2, '0');
            }).join('');
        const darkAccent = lum < 0.06 ? '#f4f4f5' : accent;
        const darkHover = lum < 0.06 ? '#ffffff' : hover;
        dialog.style.setProperty('--oyiso-maintenance-accent', accent);
        dialog.style.setProperty('--oyiso-maintenance-on-accent', contrastingText(accent));
        dialog.style.setProperty('--oyiso-maintenance-accent-hover', hover);
        dialog.style.setProperty('--oyiso-maintenance-on-accent-hover', contrastingText(hover));
        dialog.style.setProperty('--oyiso-maintenance-dark-accent', darkAccent);
        dialog.style.setProperty('--oyiso-maintenance-on-dark-accent', contrastingText(darkAccent));
        dialog.style.setProperty('--oyiso-maintenance-dark-accent-hover', darkHover);
        dialog.style.setProperty('--oyiso-maintenance-on-dark-accent-hover', contrastingText(darkHover));
    }

    function openDialog(settings, focusOrigin, onConfirm) {
        const content = Object.assign({}, config.settings, settings);
        // Legacy/plain error payloads must not reuse HTML from the page's older settings.
        if (settings && Object.prototype.hasOwnProperty.call(settings, 'message') && !Object.prototype.hasOwnProperty.call(settings, 'messageHtml')) delete content.messageHtml;
        if (settings && Object.prototype.hasOwnProperty.call(settings, 'confirm_message') && !Object.prototype.hasOwnProperty.call(settings, 'confirmMessageHtml')) delete content.confirmMessageHtml;

        const isConfirm = content.mode === 'confirm';
        dialog.dataset.mode = isConfirm ? 'confirm' : 'block';
        pendingConfirm = typeof onConfirm === 'function' ? onConfirm : null;

        if (isConfirm) {
            title.textContent = content.confirm_title || config.defaults.confirm_title || 'Confirm your order';
            if (typeof content.confirmMessageHtml === 'string' && content.confirmMessageHtml.trim()) {
                message.innerHTML = content.confirmMessageHtml;
                message.dataset.format = 'html';
            } else {
                message.textContent = content.confirm_message || config.defaults.confirm_message || '';
                message.dataset.format = 'text';
            }
            button.textContent = content.confirm_button || config.defaults.confirm_button || 'Confirm order';
            if (cancelButton) {
                cancelButton.textContent = content.confirm_cancel_button || config.defaults.confirm_cancel_button || 'Cancel';
                cancelButton.hidden = false;
            }
        } else {
            title.textContent = content.title || config.defaults.title;
            if (typeof content.messageHtml === 'string' && content.messageHtml.trim()) {
                // Only PHP-prepared payloads reach here, including unsaved administrator previews.
                message.innerHTML = content.messageHtml;
                message.dataset.format = 'html';
            } else {
                message.textContent = content.message || config.defaults.message;
                message.dataset.format = 'text';
            }
            button.textContent = content.button || config.defaults.button;
            if (cancelButton) {
                cancelButton.hidden = true;
            }
        }

        let resolvedTemplate = content.template;
        let resolvedTheme = content.theme === 'dark' ? 'dark' : 'light';
        if (resolvedTemplate === 'dark' && !templates.includes('dark')) {
            resolvedTemplate = 'default';
            if (!content.theme) resolvedTheme = 'dark';
        }
        dialog.dataset.template = templates.includes(resolvedTemplate) ? resolvedTemplate : 'default';
        dialog.dataset.theme = resolvedTheme;
        applyColor(content.accent);
        if (contentEl) contentEl.scrollTop = 0;
        if (dialog.open || dialog.hasAttribute('open')) return;

        previousFocus = focusOrigin || document.activeElement;
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else {
            dialog.setAttribute('open', '');
            dialog.setAttribute('aria-modal', 'true');
        }
        document.documentElement.classList.add('oyiso-checkout-maintenance-open');
        const initialFocus = (isConfirm && cancelButton && !cancelButton.hidden) ? cancelButton : button;
        if (initialFocus && typeof initialFocus.focus === 'function') initialFocus.focus({ preventScroll: true });
    }

    function finishClose() {
        document.documentElement.classList.remove('oyiso-checkout-maintenance-open');
        dialog.removeAttribute('aria-modal');
        const restore = !skipRestoreFocus;
        skipRestoreFocus = false;
        pendingConfirm = null;
        if (restore && previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
        previousFocus = null;
    }

    function closeDialog() {
        if (typeof dialog.close === 'function') dialog.close();
        else {
            dialog.removeAttribute('open');
            finishClose();
        }
    }

    function isOutsideDialogBounds(event) {
        const bounds = dialog.getBoundingClientRect();
        return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom;
    }

    dialog.addEventListener('close', finishClose);
    dialog.addEventListener('pointerdown', function (event) {
        backdropPointerDown = event.target === dialog && isOutsideDialogBounds(event);
    });
    dialog.addEventListener('click', function (event) {
        const wasBackdropDown = backdropPointerDown;
        backdropPointerDown = false;
        if (event.target.closest('[data-oyiso-maintenance-confirm]') && pendingConfirm) {
            const action = pendingConfirm;
            pendingConfirm = null;
            skipRestoreFocus = true;
            closeDialog();
            action();
            return;
        }
        if (event.target.closest('[data-oyiso-maintenance-close]')) closeDialog();
        else if (event.target === dialog && wasBackdropDown && isOutsideDialogBounds(event)) {
            closeDialog();
        }
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && typeof dialog.close !== 'function' && (dialog.open || dialog.hasAttribute('open'))) {
            closeDialog();
        }
    });

    function showClassicNotice() {
        const notice = document.querySelector('[data-oyiso-checkout-maintenance]');
        if (!notice) return;
        try {
            openDialog(Object.assign({ mode: 'block' }, JSON.parse(notice.getAttribute('data-oyiso-checkout-maintenance'))));
        } catch (error) {
            // Keep WooCommerce's normal text notice when another extension changes its markup.
        }
    }

    if (window.jQuery) window.jQuery(document.body).on('checkout_error.oyisoCheckoutMaintenance', showClassicNotice);
    showClassicNotice();

    function showStoreApiError(error) {
        if (error && error.code === 'oyiso_checkout_maintenance') {
            const settings = error.data && error.data.oyiso_checkout_maintenance;
            openDialog(settings ? Object.assign({ mode: 'block' }, settings) : { mode: 'block', message: error.message });
        }
    }

    function showStoreApiResponse(response) {
        showStoreApiError(response);
        if (response && Array.isArray(response.responses)) {
            response.responses.forEach(function (item) { showStoreApiError(item.body); });
        }
    }

    async function observeStoreApiResponse(response, options) {
        try {
            if (response && typeof response.clone === 'function') {
                // Blocks requests a raw Response to read nonce headers. Read a clone without consuming its body.
                if (!response.ok || /\/batch(?:[/?&]|$)|%2Fbatch(?:%2F|%3F|&|$)/i.test(options.path || options.url || '')) showStoreApiResponse(await response.clone().json());
            } else showStoreApiResponse(response);
        } catch (error) { /* A preview/DOM failure must never replace WooCommerce's original response. */ }
    }

    if (window.wp && window.wp.apiFetch && typeof window.wp.apiFetch.use === 'function') {
        window.wp.apiFetch.use(function (options, next) {
            // Observe the server response; WooCommerce still submits and handles its own checkout errors.
            return next(options).then(async function (response) {
                await observeStoreApiResponse(response, options);
                return response;
            }).catch(async function (error) {
                await observeStoreApiResponse(error, options);
                throw error;
            });
        });
    }

    function isConfirmModeActive() {
        return config.enabled === true && config.settings && config.settings.mode === 'confirm';
    }

    let statusRequest = null;
    function checkMaintenanceStatus() {
        if (statusRequest || !config.statusUrl || typeof window.fetch !== 'function') return;
        // A click can fail client-side required-field validation before checkout reaches PHP.
        // Ask PHP for the current state as well, without cancelling or replaying the submission.
        statusRequest = window.fetch(config.statusUrl, { credentials: 'same-origin', cache: 'no-store' })
            .then(function (response) { return response.ok ? response.json() : null; })
            .then(function (status) {
                if (!status) return;
                if (typeof status.enabled === 'boolean') config.enabled = status.enabled;
                if (status.settings) config.settings = status.settings;
                if (status.enabled === true && (!status.settings || status.settings.mode !== 'confirm')) {
                    openDialog(Object.assign({ mode: 'block' }, status.settings));
                }
            })
            .catch(function () { /* Normal checkout and the server submission guard still apply. */ })
            .finally(function () { statusRequest = null; });
    }

    function interceptConfirmSubmit(event, focusOrigin, replay) {
        if (!isConfirmModeActive()) return false;
        // Keep confirmedOnce true across the synchronous click -> submit replay pair on <button type="submit">.
        if (confirmedOnce) return false;
        event.preventDefault();
        event.stopImmediatePropagation();
        openDialog(Object.assign({}, config.settings, { mode: 'confirm' }), focusOrigin, function () {
            confirmedOnce = true;
            window.clearTimeout(confirmResetTimer);
            try {
                replay();
            } finally {
                confirmResetTimer = window.setTimeout(function () { confirmedOnce = false; }, 0);
            }
        });
        return true;
    }

    function findCheckoutSubmitButton(form) {
        if (!form || typeof form.querySelector !== 'function') return null;
        return form.querySelector('#place_order, .wc-block-components-checkout-place-order-button');
    }

    document.addEventListener('submit', function (event) {
        if (!event.target || !event.target.matches('form.checkout, form.wc-block-checkout__form')) return;
        if (isConfirmModeActive()) {
            const form = event.target;
            const focusTarget = findCheckoutSubmitButton(form) || document.activeElement;
            interceptConfirmSubmit(event, focusTarget, function () {
                const orderBtn = findCheckoutSubmitButton(form);
                if (orderBtn && orderBtn.isConnected && !orderBtn.disabled && orderBtn.getAttribute('aria-disabled') !== 'true') {
                    orderBtn.click();
                } else if (typeof form.requestSubmit === 'function') {
                    form.requestSubmit();
                } else {
                    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                }
            });
            return;
        }
        checkMaintenanceStatus();
    }, true);

    function readSettings() {
        const settings = {};
        ['mode', 'template', 'theme', 'accent', 'title', 'message', 'button', 'confirm_title', 'confirm_message', 'confirm_button', 'confirm_cancel_button'].forEach(function (field) {
            const input = document.querySelector('[name="' + config.settingsRoot + '[' + field + ']"]');
            const editor = (field === 'message' || field === 'confirm_message') && input && window.tinymce && window.tinymce.get(input.id);
            const value = editor && !editor.isHidden() ? editor.getContent() : input && input.value;
            settings[field] = value && value.trim() || config.defaults[field] || (field === 'theme' ? 'light' : (field === 'mode' ? 'block' : ''));
        });
        return settings;
    }

    async function previewDialog(trigger) {
        if (trigger.disabled || !config.previewUrl) return;
        const error = document.querySelector('[data-oyiso-maintenance-preview-error]');
        if (error) error.hidden = true;
        trigger.disabled = true;
        trigger.setAttribute('aria-busy', 'true');
        try {
            const response = await window.fetch(config.previewUrl, {
                method: 'POST', credentials: 'same-origin', cache: 'no-store',
                headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': config.nonce },
                body: JSON.stringify(readSettings()),
            });
            if (!response.ok) throw new Error('Preview unavailable');
            openDialog(await response.json(), trigger);
        } catch (failure) {
            if (error) error.hidden = false;
        } finally {
            trigger.disabled = false;
            trigger.removeAttribute('aria-busy');
        }
    }

    const accentInput = document.querySelector('[data-oyiso-maintenance-accent]');
    const accentHex = document.querySelector('[data-oyiso-maintenance-accent-hex]');
    if (accentInput && accentHex) {
        function syncAccent(value, notify) {
            const color = normalizeColor(value);
            accentInput.value = color;
            accentHex.value = color;
            document.querySelectorAll('[data-oyiso-maintenance-color]').forEach(function (preset) {
                preset.setAttribute('aria-pressed', String(preset.dataset.oyisoMaintenanceColor === color));
            });
            if (notify) accentInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncAccent(accentInput.value, false);
        accentInput.addEventListener('input', function () { syncAccent(accentInput.value, false); });
        accentHex.addEventListener('input', function () {
            if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(accentHex.value.trim())) {
                // Keep partially typed short colors intact until the field loses focus.
                const color = normalizeColor(accentHex.value);
                accentInput.value = color;
                accentInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
        accentHex.addEventListener('change', function () { syncAccent(accentHex.value, true); });
        document.addEventListener('click', function (event) {
            const preset = event.target.closest('[data-oyiso-maintenance-color]');
            if (preset) syncAccent(preset.dataset.oyisoMaintenanceColor, true);
        });
    }

    document.addEventListener('click', function (event) {
        const orderButton = event.target && event.target.closest('form.checkout #place_order, .wc-block-components-checkout-place-order-button');
        if (orderButton) {
            if (isConfirmModeActive()) {
                if (orderButton.disabled || orderButton.getAttribute('aria-disabled') === 'true') return;
                interceptConfirmSubmit(event, orderButton, function () {
                    const liveBtn = orderButton.isConnected
                        ? orderButton
                        : document.querySelector('form.checkout #place_order, .wc-block-components-checkout-place-order-button');
                    if (liveBtn && !liveBtn.disabled && liveBtn.getAttribute('aria-disabled') !== 'true') {
                        liveBtn.click();
                    }
                });
                return;
            }
            checkMaintenanceStatus();
        }
        const preview = event.target && event.target.closest('[data-oyiso-checkout-maintenance-preview]');
        if (preview) previewDialog(preview);
    }, true);
}());
