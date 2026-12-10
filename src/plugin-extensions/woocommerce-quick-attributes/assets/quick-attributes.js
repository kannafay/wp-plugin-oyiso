(function ($) {
    'use strict';

    if (typeof window.oyisoQAConfig === 'undefined') {
        return;
    }

    var config = window.oyisoQAConfig;

    function applyTerms(taxonomy, terms) {
        var $select = $('.attribute_values[data-taxonomy="' + taxonomy + '"]');
        if (!$select.length) {
            throw new Error('Attribute selector is unavailable');
        }
        var selected = $select.val() || [];
        if (!Array.isArray(selected)) {
            selected = [String(selected)];
        }
        $.each(terms, function (_, term) {
            var id = String(term.id);
            if ($select.find('option[value="' + id + '"]').length === 0) {
                $('<option>').val(id).text(term.name).prop('selected', true).appendTo($select);
            }
            if ($.inArray(id, selected) === -1) {
                selected.push(id);
            }
        });
        $select.val(selected).trigger('change');
    }

    $(document).on('click', '.oyiso-qa-btn', function () {
        if (!window.oyisoWcModals || typeof window.oyisoWcModals.openQuickAttributes !== 'function') {
            return;
        }
        var $btn = $(this);
        var taxonomy = String($btn.data('taxonomy') || '');
        if (!taxonomy) {
            return;
        }
        window.oyisoWcModals.openQuickAttributes({
            taxonomy: taxonomy,
            label: String($btn.data('label') || taxonomy),
            idx: $btn.data('idx'),
            config: config,
            applyTerms: applyTerms,
        });
    });

})(jQuery);
