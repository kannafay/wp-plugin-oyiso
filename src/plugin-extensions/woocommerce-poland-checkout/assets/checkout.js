(function ($, wp, wc) {
    'use strict';

    var streetKey = 'oyiso-checkout/street';
    var houseKey = 'oyiso-checkout/house-number';
    var cartStore = wc && wc.wcBlocksData && wc.wcBlocksData.cartStore;
    var syncing = false;

    function formatPostcode(value) {
        var compact = value.replace(/\s/g, '');
        return /^\d{5}$/.test(compact) ? compact.slice(0, 2) + '-' + compact.slice(2) : compact;
    }

    function setRequired($field, required) {
        $field.toggleClass('validate-required', required);
        $field.find('input').prop('required', required).attr('aria-required', String(required));
        var $label = $field.children('label');
        $label.find('.required, .optional').remove();
        $label.append(required
            ? ' <abbr class="required" title="wymagane">*</abbr>'
            : ' <span class="optional">(opcjonalnie)</span>');
    }

    function updateClassic() {
        ['billing', 'shipping'].forEach(function (group) {
            var $country = $('#' + group + '_country');
            var $house = $('#' + group + '_oyiso_house_number_field');
            if (!$country.length || !$house.length) return;
            var poland = $country.val() === 'PL';
            $country.closest('.woocommerce-billing-fields__field-wrapper, .woocommerce-shipping-fields__field-wrapper').toggleClass('oyiso-poland-classic', poland);
            var $address = $('#' + group + '_address_1_field');
            var $apartment = $('#' + group + '_address_2_field');
            var $postcode = $('#' + group + '_postcode_field');
            var $city = $('#' + group + '_city_field');
            $house.toggle(poland).find('input').prop('disabled', !poland);
            setRequired($house, poland);
            [$apartment, $postcode, $city].forEach(function ($field) {
                if (!$field.length) return;
                if (!$field.data('oyiso-original-row-class')) {
                    var origRow = ($field.attr('class') || '').match(/\bform-row-(?:first|last|wide)\b/);
                    $field.data('oyiso-original-row-class', origRow ? origRow[0] : 'form-row-wide');
                }
                $field.removeClass('form-row-first form-row-last form-row-wide').addClass(poland
                    ? ($field.is($postcode) ? 'form-row-first' : 'form-row-last')
                    : $field.data('oyiso-original-row-class'));
            });
            var $addressInput = $address.find('input');
            if (!$address.data('oyiso-original-label')) {
                $address.data('oyiso-original-label', $address.children('label').html());
                $address.data('oyiso-original-placeholder', $addressInput.attr('placeholder') || '');
            }
            if (poland) {
                $address.children('label').html('Ulica <abbr class="required" title="wymagane">*</abbr>');
                $addressInput.attr('placeholder', 'np. Marszałkowska');
            } else {
                $address.children('label').html($address.data('oyiso-original-label'));
                $addressInput.attr('placeholder', $address.data('oyiso-original-placeholder') || '');
            }
        });
    }

    function syncBlocks() {
        if (syncing || !cartStore || !wp || !wp.data) return;
        var cart = wp.data.select(cartStore).getCustomerData();
        if (!cart) return;
        syncing = true;
        try {
            ['billing', 'shipping'].forEach(function (group) {
                var address = cart[group + 'Address'];
                if (!address) return;
                var poland = address.country === 'PL' && typeof address[streetKey] === 'string' && typeof address[houseKey] === 'string';
                document.body.classList.toggle('oyiso-poland-' + group, poland);
                if (!poland) return;
                var combined = (address[streetKey].trim() + ' ' + address[houseKey].trim()).trim();
                if (combined !== address.address_1) {
                    var action = group === 'billing' ? 'setBillingAddress' : 'setShippingAddress';
                    wp.data.dispatch(cartStore)[action]({ address_1: combined });
                }
            });
        } finally {
            syncing = false;
        }
        openOptionalAddresses();
    }

    function openOptionalAddresses() {
        ['billing', 'shipping'].forEach(function (group) {
            if (!document.body.classList.contains('oyiso-poland-' + group)) return;
            var toggle = document.querySelector('#' + group + ' .wc-block-components-address-form__address_2-toggle');
            if (toggle) toggle.click();
        });
    }

    $(function () {
        updateClassic();
        $(document.body).on('country_to_state_changed updated_checkout', updateClassic);
        $(document).on('change', '#billing_country, #shipping_country', updateClassic);
        $(document).on('blur', '#billing_postcode, #shipping_postcode', function () {
            var group = this.id.split('_')[0];
            if ($('#' + group + '_country').val() !== 'PL') return;
            var value = formatPostcode(this.value);
            if (value !== this.value) $(this).val(value).trigger('change');
        });
        if (cartStore && wp && wp.data) {
            syncBlocks();
            wp.data.subscribe(syncBlocks, cartStore);
            var checkout = document.querySelector('.wp-block-woocommerce-checkout');
            if (checkout) new MutationObserver(openOptionalAddresses).observe(checkout, { childList: true, subtree: true });
            $(document).on('focusout', '.wc-block-components-address-form input', function () {
                var group = this.closest('.wc-block-components-address-form') && this.closest('.wc-block-components-address-form').id;
                if (group !== 'billing' && group !== 'shipping') return;
                if (this.id !== group + '-postcode') return;
                var address = wp.data.select(cartStore).getCustomerData()[group + 'Address'];
                if (!address || address.country !== 'PL') return;
                var value = formatPostcode(this.value);
                if (value !== this.value) {
                    wp.data.dispatch(cartStore)[group === 'billing' ? 'setBillingAddress' : 'setShippingAddress']({ postcode: value });
                }
            });
        }
    });
})(window.jQuery, window.wp, window.wc);
