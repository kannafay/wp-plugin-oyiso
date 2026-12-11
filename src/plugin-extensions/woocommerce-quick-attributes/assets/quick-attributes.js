(function ($) {
    'use strict';

    if (typeof window.oyisoQAConfig === 'undefined') {
        return;
    }

    var config = window.oyisoQAConfig;

    function findAttributeSelect(taxonomy) {
        return $('.attribute_values').filter(function () {
            return String($(this).attr('data-taxonomy') || '') === taxonomy;
        }).first();
    }

    function readSelectedIds($select) {
        if (!$select || !$select.length) {
            return [];
        }
        var selected = $select.val() || [];
        if (!Array.isArray(selected)) {
            selected = [String(selected)];
        }
        return $.map(selected, function (id) {
            var normalized = String(id || '').trim();
            return normalized ? normalized : null;
        });
    }

    function applyTerms(taxonomy, terms, options) {
        var $select = findAttributeSelect(taxonomy);
        if (!$select.length) {
            throw new Error('Attribute selector is unavailable');
        }
        var replaceIds = options && Array.isArray(options.replaceIds)
            ? $.map(options.replaceIds, function (id) { return String(id); })
            : null;
        var selected = readSelectedIds($select);
        if (replaceIds) {
            var replaceSet = {};
            $.each(replaceIds, function (_, id) {
                replaceSet[id] = true;
            });
            selected = $.grep(selected, function (id) {
                return !replaceSet[id];
            });
        }
        $.each(terms, function (_, term) {
            var id = String(term.id);
            var hasOption = $select.find('option').filter(function () {
                return String(this.value) === id;
            }).length > 0;
            if (!hasOption) {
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
        var $select = findAttributeSelect(taxonomy);
        window.oyisoWcModals.openQuickAttributes({
            taxonomy: taxonomy,
            label: String($btn.data('label') || taxonomy),
            idx: $btn.data('idx'),
            existingSelectedIds: readSelectedIds($select),
            config: config,
            applyTerms: applyTerms,
        });
    });

})(jQuery);
