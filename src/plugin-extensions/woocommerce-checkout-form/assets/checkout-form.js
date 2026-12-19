(function ($, wp, wc) {
    'use strict';

    var cfg = window.oyisoCheckoutForm || {};
    var phoneEnabled = Boolean(cfg.phoneValidation);
    var phoneRules = (cfg.phoneRules && typeof cfg.phoneRules === 'object') ? cfg.phoneRules : {};
    var errorTemplate = typeof cfg.phoneErrorTemplate === 'string' && cfg.phoneErrorTemplate
        ? cfg.phoneErrorTemplate
        : 'Please enter a valid phone number with country code, e.g. %s.';
    var defaultExample = typeof cfg.defaultPhoneExample === 'string' && cfg.defaultPhoneExample
        ? cfg.defaultPhoneExample
        : '+1 555 234 5678';

    var cartStore = wc && wc.wcBlocksData && wc.wcBlocksData.cartStore;
    var validationStore = wc && wc.wcBlocksData && wc.wcBlocksData.validationStore;
    var checkoutEvents = wc && wc.blocksCheckoutEvents && wc.blocksCheckoutEvents.checkoutEvents;
    var lastOwnedErrors = {};

    function getRule(country) {
        var code = String(country || '').trim().toUpperCase();
        return code && Object.prototype.hasOwnProperty.call(phoneRules, code) ? phoneRules[code] : null;
    }

    function normalizePhone(value, country) {
        var compact = String(value || '').trim().replace(/[\s().\/-]+/g, '');
        if (!compact) return '';
        if (compact.indexOf('00') === 0) {
            compact = '+' + compact.slice(2);
        }

        var rule = getRule(country);
        if (compact.charAt(0) === '+') {
            if (rule && rule.t && compact.indexOf('+' + rule.d) === 0) {
                var rest = compact.slice(1 + rule.d.length);
                if (rest.indexOf(rule.t) === 0) {
                    var strippedPlus = rest.slice(rule.t.length);
                    if (/^\d+$/.test(strippedPlus) && strippedPlus.length >= rule.min && strippedPlus.length <= rule.max) {
                        return '+' + rule.d + strippedPlus;
                    }
                }
            }
            return compact;
        }

        if (!rule || !/^\d+$/.test(compact)) {
            return compact;
        }

        var dial = rule.d;
        var trunk = rule.t || '';
        var min = rule.min;
        var max = rule.max;

        if (compact.indexOf(dial) === 0) {
            var afterDial = compact.slice(dial.length);
            if (trunk && afterDial.indexOf(trunk) === 0) {
                var strippedDial = afterDial.slice(trunk.length);
                if (strippedDial.length >= min && strippedDial.length <= max) {
                    return '+' + dial + strippedDial;
                }
            }
            if (afterDial.length >= min && afterDial.length <= max && (!trunk || afterDial.indexOf(trunk) !== 0)) {
                return '+' + dial + afterDial;
            }
        }

        if (trunk && compact.indexOf(trunk) === 0) {
            var strippedLocal = compact.slice(trunk.length);
            if (strippedLocal.length >= min && strippedLocal.length <= max) {
                return '+' + dial + strippedLocal;
            }
            return compact;
        }

        if (compact.length >= min && compact.length <= max) {
            return '+' + dial + compact;
        }

        return compact;
    }

    function isValidPhone(value, country) {
        var normalized = normalizePhone(value, country);
        if (!normalized) return false;
        var rule = getRule(country);

        if (normalized.charAt(0) === '+') {
            if (!/^\+[1-9]\d{6,14}$/.test(normalized)) {
                return false;
            }
            if (rule && normalized.indexOf('+' + rule.d) === 0) {
                var nsnLen = normalized.length - 1 - rule.d.length;
                return nsnLen >= rule.min && nsnLen <= rule.max;
            }
            return true;
        }

        if (rule) {
            return false;
        }

        return /^\d{7,15}$/.test(normalized);
    }

    function getErrorMessage(country) {
        var rule = getRule(country);
        var example = (rule && rule.ex) ? rule.ex : defaultExample;
        return errorTemplate.replace('%s', example);
    }

    function applyOrderNoteCopy() {
        if (!cfg.orderNoteLabel && !cfg.orderNotePlaceholder) return;
        var block = document.querySelector('.wc-block-checkout__add-note');
        if (!block) return;
        if (cfg.orderNoteLabel) {
            var span = block.querySelector('.wc-block-components-checkbox__label');
            if (span && span.textContent !== cfg.orderNoteLabel) {
                span.textContent = cfg.orderNoteLabel;
            }
        }
        if (cfg.orderNotePlaceholder) {
            var area = block.querySelector('textarea');
            if (area && area.getAttribute('placeholder') !== cfg.orderNotePlaceholder) {
                area.setAttribute('placeholder', cfg.orderNotePlaceholder);
            }
        }
    }

    function validateBlockPhones(show, onlyGroup) {
        var errors = {};
        if (!phoneEnabled || !validationStore || !cartStore || !wp || !wp.data) return errors;
        var customer = wp.data.select(cartStore).getCustomerData();
        var validation = wp.data.select(validationStore);
        var actions = wp.data.dispatch(validationStore);

        ['billing', 'shipping'].forEach(function (group) {
            if (onlyGroup && group !== onlyGroup) return;
            var input = document.getElementById(group + '-phone');
            var address = customer && customer[group + 'Address'];
            var errorId = group + '_phone';
            var current = validation.getValidationError(errorId);
            var country = address && address.country ? address.country : '';
            var raw = show && input ? input.value : (address && address.phone);
            var trimmed = String(raw || '').trim();

            if (!input || input.disabled || !trimmed || isValidPhone(trimmed, country)) {
                if (current && lastOwnedErrors[errorId] && current.message === lastOwnedErrors[errorId]) {
                    actions.clearValidationError(errorId);
                    delete lastOwnedErrors[errorId];
                }
                return;
            }

            var message = getErrorMessage(country);
            var hidden = show ? false : (!current || current.hidden);
            errors[errorId] = { message: message, hidden: hidden };
            lastOwnedErrors[errorId] = message;
            if (!current || current.message !== message || current.hidden !== hidden) {
                var payload = {};
                payload[errorId] = errors[errorId];
                actions.setValidationErrors(payload);
            }
        });
        return errors;
    }

    function boot() {
        applyOrderNoteCopy();

        var checkoutRoot = document.querySelector('.wp-block-woocommerce-checkout') || document.body;
        if ((cfg.orderNoteLabel || cfg.orderNotePlaceholder) && checkoutRoot && typeof MutationObserver === 'function') {
            new MutationObserver(applyOrderNoteCopy).observe(checkoutRoot, { childList: true, subtree: true });
        }

        if (!phoneEnabled) return;

        if ($) {
            $(document).on('blur', '#billing_phone, #shipping_phone', function () {
                var group = this.id.split('_')[0];
                var country = $('#' + group + '_country').val() || '';
                var formatted = normalizePhone(this.value, country);
                if (formatted !== this.value) {
                    $(this).val(formatted).trigger('change');
                }
            });

            if (cartStore && wp && wp.data) {
                validateBlockPhones(false);
                wp.data.subscribe(function () {
                    validateBlockPhones(false);
                }, cartStore);

                if (checkoutEvents) {
                    checkoutEvents.onCheckoutValidation(function () {
                        var errors = validateBlockPhones(true);
                        if (Object.keys(errors).length) {
                            return { type: 'error', validationErrors: errors };
                        }
                    });
                }

                $(document).on('focusout', '.wc-block-components-address-form input', function () {
                    var formEl = this.closest('.wc-block-components-address-form');
                    var group = formEl && formEl.id;
                    if (group !== 'billing' && group !== 'shipping') return;
                    if (this.id !== group + '-phone') return;
                    var customer = wp.data.select(cartStore).getCustomerData();
                    var address = customer && customer[group + 'Address'];
                    var country = address && address.country ? address.country : '';
                    var formatted = normalizePhone(this.value, country);
                    if (formatted !== this.value) {
                        var setter = group === 'billing' ? 'setBillingAddress' : 'setShippingAddress';
                        wp.data.dispatch(cartStore)[setter]({ phone: formatted });
                    }
                    validateBlockPhones(true, group);
                });
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window.jQuery, window.wp, window.wc);
