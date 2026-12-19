(function ($) {
    'use strict';

    if (typeof window.oyisoSplitConfig === 'undefined') {
        return;
    }

    var config = window.oyisoSplitConfig;

    function getSelectedProducts() {
        var checked = [];
        $('tbody#the-list .check-column input[type="checkbox"]:checked').each(function () {
            var id = parseInt($(this).val(), 10);
            if (id > 0) {
                var $row = $(this).closest('tr');
                var name = String($row.find('.row-title').first().text() || '').trim();
                checked.push({ id: id, name: name });
            }
        });
        return checked;
    }

    // 拦截批量操作表单提交，交由统一 React 进度弹窗处理
    $(document).on('click', '#doaction, #doaction2', function (e) {
        var $select = $(this).prev('select');
        if ($select.val() !== config.bulkActionKey) {
            return;
        }

        e.preventDefault();

        if (!window.oyisoWcModals || typeof window.oyisoWcModals.openVariationSplit !== 'function') {
            return;
        }

        var products = getSelectedProducts().reverse();
        var ids = products.map(function (item) { return item.id; });
        window.oyisoWcModals.openVariationSplit({
            productIds: ids,
            products: products,
            config: config,
        });
    });

})(jQuery);
