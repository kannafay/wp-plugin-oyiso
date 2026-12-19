(function ($, wp, wc) {
    'use strict';

    var cfg = window.oyisoCheckoutForm || {};
    var addressSplit = Boolean(cfg.addressSplit);
    var splitCountries = Array.isArray(cfg.splitCountries)
        ? cfg.splitCountries.map(function (c) { return String(c || '').trim().toUpperCase(); }).filter(Boolean)
        : [];
    var address1Required = cfg.address1Required !== false;
    var streetKey = cfg.streetFieldKey || 'oyiso-checkout/street';
    var houseKey = cfg.houseFieldKey || 'oyiso-checkout/house-number';

    function isSplitCountry(country) {
        if (!addressSplit) return false;
        if (!splitCountries.length) return true;
        var code = String(country || '').trim().toUpperCase();
        return Boolean(code && splitCountries.indexOf(code) !== -1);
    }

    var phoneEnabled = Boolean(cfg.phoneValidation);
    var phoneFormat = cfg.phoneFormat === 'local' ? 'local' : 'international';
    var phoneAutoPlaceholder = Boolean(cfg.phoneAutoPlaceholder);
    var phoneRules = (cfg.phoneRules && typeof cfg.phoneRules === 'object') ? cfg.phoneRules : {};
    var phoneErrorTemplate = typeof cfg.phoneErrorTemplate === 'string' && cfg.phoneErrorTemplate
        ? cfg.phoneErrorTemplate
        : (phoneFormat === 'local'
            ? 'Please enter a valid local phone number, e.g. %s.'
            : 'Please enter a valid phone number with country code, e.g. %s.');
    var defaultPhoneExample = typeof cfg.defaultPhoneExample === 'string' && cfg.defaultPhoneExample
        ? cfg.defaultPhoneExample
        : (phoneFormat === 'local' ? '555 234 5678' : '+1 555 234 5678');

    var postcodeEnabled = Boolean(cfg.postcodeValidation);
    var postcodeAutoPlaceholder = Boolean(cfg.postcodeAutoPlaceholder);
    var postcodeRules = (cfg.postcodeRules && typeof cfg.postcodeRules === 'object') ? cfg.postcodeRules : {};
    var postcodeErrorTemplate = typeof cfg.postcodeErrorTemplate === 'string' && cfg.postcodeErrorTemplate
        ? cfg.postcodeErrorTemplate
        : 'Please enter a valid postcode, e.g. %s.';
    var defaultPostcodeExample = typeof cfg.defaultPostcodeExample === 'string' && cfg.defaultPostcodeExample
        ? cfg.defaultPostcodeExample
        : '10001';

    var cartStore = wc && wc.wcBlocksData && wc.wcBlocksData.cartStore;
    var validationStore = wc && wc.wcBlocksData && wc.wcBlocksData.validationStore;
    var checkoutEvents = wc && wc.blocksCheckoutEvents && wc.blocksCheckoutEvents.checkoutEvents;
    var lastOwnedErrors = {};
    var syncingBlocks = false;

    function getPhoneRule(country) {
        var code = String(country || '').trim().toUpperCase();
        return code && Object.prototype.hasOwnProperty.call(phoneRules, code) ? phoneRules[code] : null;
    }

    function normalizePhoneInternational(value, country) {
        var compact = String(value || '').trim().replace(/[\s().\/-]+/g, '');
        if (!compact) return '';
        if (compact.indexOf('00') === 0) {
            compact = '+' + compact.slice(2);
        }

        var rule = getPhoneRule(country);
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

    function normalizePhone(value, country) {
        var e164 = normalizePhoneInternational(value, country);
        if (!e164 || phoneFormat !== 'local') return e164;

        var rule = getPhoneRule(country);
        if (rule) {
            var prefix = '+' + rule.d;
            if (e164.indexOf(prefix) === 0) {
                var nsn = e164.slice(prefix.length);
                if (/^\d+$/.test(nsn) && nsn.length >= rule.min && nsn.length <= rule.max) {
                    var localTrunk = typeof rule.lt === 'string' ? rule.lt : (rule.t || '');
                    return localTrunk + nsn;
                }
            }
        }
        return e164;
    }

    function isValidPhone(value, country) {
        var normalized = normalizePhone(value, country);
        if (!normalized) return false;
        var rule = getPhoneRule(country);

        if (phoneFormat === 'local') {
            if (rule) {
                var localTrunk = typeof rule.lt === 'string' ? rule.lt : (rule.t || '');
                var nsn = normalized;
                if (localTrunk) {
                    if (normalized.indexOf(localTrunk) !== 0) return false;
                    nsn = normalized.slice(localTrunk.length);
                }
                return /^\d+$/.test(nsn) && nsn.length >= rule.min && nsn.length <= rule.max;
            }
            return /^(?:\+[1-9]\d{6,14}|\d{7,15})$/.test(normalized);
        }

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

    function getPhoneExample(country) {
        var rule = getPhoneRule(country);
        return (rule && rule.ex) ? rule.ex : defaultPhoneExample;
    }

    function getPhoneError(country) {
        return phoneErrorTemplate.replace('%s', getPhoneExample(country));
    }

    function getPostcodeRule(country) {
        var code = String(country || '').trim().toUpperCase();
        return code && Object.prototype.hasOwnProperty.call(postcodeRules, code) ? postcodeRules[code] : null;
    }

    function normalizePostcode(value, country) {
        var trimmed = String(value || '').trim().replace(/\s+/g, ' ');
        if (!trimmed) return '';
        var upper = trimmed.toUpperCase();
        var rule = getPostcodeRule(country);
        if (!rule) return upper;

        var compact = upper.replace(/\s+/g, '');
        switch (rule.f) {
            case 'pl':
                return /^\d{5}$/.test(compact) ? compact.slice(0, 2) + '-' + compact.slice(2) : compact;
            case 'cz': {
                var clean = compact.replace(/^(?:CZ|SK|SE)-?/, '');
                return /^\d{5}$/.test(clean) ? clean.slice(0, 3) + ' ' + clean.slice(3) : clean;
            }
            case 'pt': {
                var ptDigits = compact.replace(/-/g, '');
                return /^\d{7}$/.test(ptDigits) ? ptDigits.slice(0, 4) + '-' + ptDigits.slice(4) : compact;
            }
            case 'nl':
                return /^[1-9]\d{3}[A-Z]{2}$/.test(compact) ? compact.slice(0, 4) + ' ' + compact.slice(4) : upper;
            case 'ie':
                return /^[A-Z0-9]{7}$/.test(compact) ? compact.slice(0, 3) + ' ' + compact.slice(3) : upper;
            case 'ca':
                return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(compact) ? compact.slice(0, 3) + ' ' + compact.slice(3) : upper;
            case 'us':
                return /^\d{9}$/.test(compact) ? compact.slice(0, 5) + '-' + compact.slice(5) : compact;
            case 'jp': {
                var jpDigits = compact.replace(/-/g, '');
                return /^\d{7}$/.test(jpDigits) ? jpDigits.slice(0, 3) + '-' + jpDigits.slice(3) : compact;
            }
            case 'br': {
                var brDigits = compact.replace(/-/g, '');
                return /^\d{8}$/.test(brDigits) ? brDigits.slice(0, 5) + '-' + brDigits.slice(5) : compact;
            }
            case 'gb':
                return /^[A-Z0-9]{5,7}$/.test(compact) ? compact.slice(0, -3) + ' ' + compact.slice(-3) : upper;
            default:
                return compact;
        }
    }

    function isValidPostcode(value, country) {
        var trimmed = String(value || '').trim();
        if (!trimmed || /[^A-Za-z0-9\s-]/.test(trimmed)) return false;
        var normalized = normalizePostcode(trimmed, country);
        var rule = getPostcodeRule(country);
        if (rule) {
            if (rule.p === 'GB') {
                return /^(?:GIR\s?0AA|[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/.test(normalized);
            }
            try {
                return new RegExp(rule.p).test(normalized);
            } catch (e) {
                return true;
            }
        }
        return /^[A-Z0-9][A-Z0-9\s-]{1,10}[A-Z0-9]$/.test(normalized);
    }

    function getPostcodeExample(country) {
        var rule = getPostcodeRule(country);
        return (rule && rule.ex) ? rule.ex : defaultPostcodeExample;
    }

    function getPostcodeError(country) {
        return postcodeErrorTemplate.replace('%s', getPostcodeExample(country));
    }

    function updateClassicPlaceholders() {
        if ((!phoneAutoPlaceholder && !postcodeAutoPlaceholder) || !$) return;
        ['billing', 'shipping'].forEach(function (group) {
            var country = $('#' + group + '_country').val() || '';
            if (phoneAutoPlaceholder) {
                var $phone = $('#' + group + '_phone');
                if ($phone.length) {
                    $phone.attr('placeholder', getPhoneExample(country));
                }
            }
            if (postcodeAutoPlaceholder) {
                var $postcode = $('#' + group + '_postcode');
                if ($postcode.length) {
                    $postcode.attr('placeholder', getPostcodeExample(country));
                }
            }
        });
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

    function updateClassicSplitLayout() {
        if (!addressSplit || !$) return;
        ['billing', 'shipping'].forEach(function (group) {
            var $house = $('#' + group + '_oyiso_house_number_field');
            if (!$house.length) return;
            var country = $('#' + group + '_country').val() || '';
            var active = isSplitCountry(country);
            var $wrapper = $house.closest('.woocommerce-billing-fields__field-wrapper, .woocommerce-shipping-fields__field-wrapper');
            $wrapper.toggleClass('oyiso-cf-split-classic', active);

            var $street = $('#' + group + '_address_1_field');
            if ($street.length) {
                $street
                    .toggleClass('form-row-first', active)
                    .toggleClass('form-row-wide', !active);
            }

            $house
                .toggleClass('oyiso-cf-hidden', !active)
                .toggleClass('form-row-last', active)
                .toggleClass('validate-required', active && address1Required);

            var $houseInput = $('#' + group + '_oyiso_house_number');
            if ($houseInput.length) {
                $houseInput.prop('disabled', !active);
                if (active && address1Required) {
                    $houseInput.attr('aria-required', 'true');
                } else {
                    $houseInput.removeAttr('aria-required');
                }
            }

            if (active && address1Required) {
                var labelEl = $house[0] && $house[0].querySelector('label');
                if (labelEl) {
                    var optionalSpan = labelEl.querySelector('.optional');
                    if (optionalSpan) optionalSpan.remove();
                    if (!labelEl.querySelector('.required')) {
                        labelEl.insertAdjacentHTML('beforeend', '&nbsp;<abbr class="required" title="required">*</abbr>');
                    }
                }
            }
        });
    }

    function syncBlockValidationField(group, field, enabled, isValidFn, errorFn, show, customer, validation, actions, errors) {
        if (!enabled) return;
        var input = document.getElementById(group + '-' + field);
        var address = customer && customer[group + 'Address'];
        var errorId = group + '_' + field;
        var current = validation.getValidationError(errorId);
        var country = address && address.country ? address.country : '';
        var raw = show && input ? input.value : (address && address[field]);
        var trimmed = String(raw || '').trim();

        if (!input || input.disabled || !trimmed || isValidFn(trimmed, country)) {
            if (current && lastOwnedErrors[errorId] && current.message === lastOwnedErrors[errorId]) {
                actions.clearValidationError(errorId);
                delete lastOwnedErrors[errorId];
            }
            return;
        }

        var message = errorFn(country);
        var hidden = show ? false : (!current || current.hidden);
        errors[errorId] = { message: message, hidden: hidden };
        lastOwnedErrors[errorId] = message;
        if (!current || current.message !== message || current.hidden !== hidden) {
            var payload = {};
            payload[errorId] = errors[errorId];
            actions.setValidationErrors(payload);
        }
    }

    function validateBlockFields(show, onlyGroup, onlyField) {
        var errors = {};
        if ((!phoneEnabled && !postcodeEnabled) || !validationStore || !cartStore || !wp || !wp.data) return errors;
        var customer = wp.data.select(cartStore).getCustomerData();
        var validation = wp.data.select(validationStore);
        var actions = wp.data.dispatch(validationStore);

        ['billing', 'shipping'].forEach(function (group) {
            if (onlyGroup && group !== onlyGroup) return;
            if (!onlyField || onlyField === 'phone') {
                syncBlockValidationField(group, 'phone', phoneEnabled, isValidPhone, getPhoneError, show, customer, validation, actions, errors);
            }
            if (!onlyField || onlyField === 'postcode') {
                syncBlockValidationField(group, 'postcode', postcodeEnabled, isValidPostcode, getPostcodeError, show, customer, validation, actions, errors);
            }
        });
        return errors;
    }

    function syncBlocks() {
        if (syncingBlocks || !cartStore || !wp || !wp.data) return;
        var cart = wp.data.select(cartStore).getCustomerData();
        if (!cart) return;

        if (addressSplit) {
            syncingBlocks = true;
            try {
                ['billing', 'shipping'].forEach(function (group) {
                    var address = cart[group + 'Address'];
                    if (!address) return;
                    var hasSplit = isSplitCountry(address.country)
                        && typeof address[streetKey] === 'string'
                        && typeof address[houseKey] === 'string';
                    document.body.classList.toggle('oyiso-cf-split-' + group, hasSplit);
                    if (!hasSplit) return;
                    var combined = (address[streetKey].trim() + ' ' + address[houseKey].trim()).trim();
                    if (combined !== address.address_1) {
                        var action = group === 'billing' ? 'setBillingAddress' : 'setShippingAddress';
                        wp.data.dispatch(cartStore)[action]({ address_1: combined });
                    }
                });
            } finally {
                syncingBlocks = false;
            }
        }

        validateBlockFields(false);
    }

    function boot() {
        applyOrderNoteCopy();
        updateClassicSplitLayout();
        updateClassicPlaceholders();

        var checkoutRoot = document.querySelector('.wp-block-woocommerce-checkout') || document.body;
        if ((cfg.orderNoteLabel || cfg.orderNotePlaceholder) && checkoutRoot && typeof MutationObserver === 'function') {
            new MutationObserver(function () {
                applyOrderNoteCopy();
            }).observe(checkoutRoot, { childList: true, subtree: true });
        }

        if (!$) return;

        if (addressSplit || phoneAutoPlaceholder || postcodeAutoPlaceholder) {
            var syncClassic = function () {
                updateClassicSplitLayout();
                updateClassicPlaceholders();
            };
            $(document.body).on('country_to_state_changed updated_checkout', syncClassic);
            $(document).on('change', '#billing_country, #shipping_country', syncClassic);
        }

        if (phoneEnabled) {
            $(document).on('blur', '#billing_phone, #shipping_phone', function () {
                var group = this.id.split('_')[0];
                var country = $('#' + group + '_country').val() || '';
                var formatted = normalizePhone(this.value, country);
                if (formatted !== this.value) {
                    $(this).val(formatted).trigger('change');
                }
            });
        }

        if (postcodeEnabled) {
            $(document).on('blur', '#billing_postcode, #shipping_postcode', function () {
                var group = this.id.split('_')[0];
                var country = $('#' + group + '_country').val() || '';
                var formatted = normalizePostcode(this.value, country);
                if (formatted !== this.value) {
                    $(this).val(formatted).trigger('change');
                }
            });
        }

        if (cartStore && wp && wp.data && (addressSplit || phoneEnabled || postcodeEnabled)) {
            syncBlocks();
            wp.data.subscribe(syncBlocks, cartStore);

            if (checkoutEvents && (phoneEnabled || postcodeEnabled)) {
                checkoutEvents.onCheckoutValidation(function () {
                    var errors = validateBlockFields(true);
                    if (Object.keys(errors).length) {
                        return { type: 'error', validationErrors: errors };
                    }
                });
            }

            if (phoneEnabled || postcodeEnabled) {
                $(document).on('focusout', '.wc-block-components-address-form input', function () {
                    var formEl = this.closest('.wc-block-components-address-form');
                    var group = formEl && formEl.id;
                    if (group !== 'billing' && group !== 'shipping') return;
                    var field = '';
                    if (phoneEnabled && this.id === group + '-phone') field = 'phone';
                    else if (postcodeEnabled && this.id === group + '-postcode') field = 'postcode';
                    if (!field) return;

                    var customer = wp.data.select(cartStore).getCustomerData();
                    var address = customer && customer[group + 'Address'];
                    var country = address && address.country ? address.country : '';
                    var formatted = field === 'phone'
                        ? normalizePhone(this.value, country)
                        : normalizePostcode(this.value, country);

                    if (formatted !== this.value) {
                        var setter = group === 'billing' ? 'setBillingAddress' : 'setShippingAddress';
                        var patch = {};
                        patch[field] = formatted;
                        wp.data.dispatch(cartStore)[setter](patch);
                    }
                    validateBlockFields(true, group, field);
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
