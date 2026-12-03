(function ($) {
    'use strict';

    if (typeof window.oyisoVIConfig === 'undefined') {
        return;
    }

    var config = window.oyisoVIConfig;
    var enableInline = !!config.enable_inline;
    var enableBulkActions = !!config.enable_sku_batch;
    var STOCK_LABELS = { instock: '有货', outofstock: '无货', onbackorder: '预售' };
    var STOCK_CLASSES = { instock: 'oyiso-vi-green', outofstock: 'oyiso-vi-red', onbackorder: 'oyiso-vi-orange' };

    // 全表共享的媒体库 frame：只创建一次，列表只加载一次。
    // 点击不同变体封面时，仅切换当前目标，frame 复用，不再重新加载媒体库。
    var sharedMediaFrame = null;
    var mediaTarget = null;
    var thumbPreviewTimer = null;
    var $thumbPreview = null;
    var galleryQuickSaveCleanup = null;
    var galleryStateKey = 'oyisoViSavedGalleryIds';

    function galleryState(value) {
        return String(value || '').split(',').filter(Boolean).map(Number).join(',');
    }

    function rememberNativeGalleries($root, saved) {
        $root.find('.woocommerce_variation').each(function () {
            var $row = $(this);
            var $input = $row.find('.wc-variation-gallery-image-ids');
            if (!$input.length) return;
            if ($input.data(galleryStateKey) === undefined || (saved && !$row.hasClass('variation-needs-update'))) {
                $input.data(galleryStateKey, galleryState($input.val()));
            }
        });
    }

    function removeThumbPreview() {
        clearTimeout(thumbPreviewTimer);
        thumbPreviewTimer = null;
        if ($thumbPreview) { $thumbPreview.remove(); $thumbPreview = null; }
    }

    function getSharedMediaFrame() {
        if (sharedMediaFrame) {
            return sharedMediaFrame;
        }

        sharedMediaFrame = wp.media({
            title: '选择变体封面',
            button: { text: '使用此图片' },
            library: { type: 'image' },
            multiple: false
        });

        sharedMediaFrame.on('select', function () {
            if (!mediaTarget) {
                return;
            }

            var t = mediaTarget;
            var selected = sharedMediaFrame.state().get('selection').first();
            if (!selected) return;
            var attachment = selected.toJSON();
            var thumbSize = (attachment.sizes && attachment.sizes.thumbnail)
                ? attachment.sizes.thumbnail.url
                : attachment.url;

            t.$img.attr('src', thumbSize);
            t.$thumb.addClass('oyiso-vi-thumb-has-image').removeAttr('title');
            t.$thumb.data('image-id', attachment.id);
            t.$panel.find('.upload_image_id')[0] && (t.$panel.find('.upload_image_id')[0].value = attachment.id);
            var $uploadBtn = t.$panel.find('.upload_image_button');
            $uploadBtn.addClass('remove').attr('data-tip', '移除图片');
            $uploadBtn.find('img').attr('src', thumbSize);
            syncNativeCover(t.$panel, attachment.id, thumbSize);
            saveVariation(t.$variation, 'image_id', attachment.id, t.$thumb);
        });

        // 打开时用当前目标图片预选中，右侧详情面板直接显示当前图片信息
        sharedMediaFrame.on('open', function () {
            if (!mediaTarget) {
                return;
            }

            var selection = sharedMediaFrame.state().get('selection');
            var currentId = parseInt(mediaTarget.$panel.find('.upload_image_id').val(), 10);

            selection.reset();

            if (currentId > 0 && wp.media.attachment) {
                var current = wp.media.attachment(currentId);
                current.fetch();
                selection.add(current);
            }
        });

        return sharedMediaFrame;
    }

    // The empty native gallery has no single-image replace control yet.
    // Add the selected cover in place, then let WC render its hero controls.
    function syncNativeCover($panel, imageId, thumbnailUrl) {
        var $gallery = $panel.find('.wc-variation-gallery-field');
        var $input = $gallery.find('.wc-variation-gallery-image-ids');
        if (!$input.length) return;

        var labels = window.wcVariationGalleryL10n || {};
        var $list = $gallery.find('.wc-variation-gallery-field__thumbs');
        $list.find('.wc-variation-gallery-thumb').first().remove();
        $list.find('.wc-variation-gallery-thumb').filter(function () {
            return Number($(this).attr('data-attachment_id')) === Number(imageId);
        }).remove();
        var $button = $('<button type="button" class="wc-variation-gallery-thumb__button"></button>')
            .attr('aria-label', (labels.thumbLabel || 'Show gallery image %d').replace('%d', imageId))
            .append($('<img>').attr({ src: thumbnailUrl, alt: '' }));
        var $remove = $('<button type="button" class="wc-variation-gallery-thumb__remove"></button>')
            .attr('aria-label', labels.removeLabel || 'Remove image')
            .append('<span class="dashicons dashicons-no-alt" aria-hidden="true"></span>');
        $('<li class="wc-variation-gallery-thumb"></li>').attr('data-attachment_id', imageId)
            .append($button, $remove).prependTo($list);

        var ids = $list.find('.wc-variation-gallery-thumb').map(function () {
            return Number($(this).attr('data-attachment_id'));
        }).get();
        $gallery.removeClass('is-empty');
        $gallery.find('.wc-variation-gallery-field__count').text(
            (labels[ids.length === 1 ? 'countSingular' : 'countPlural'] || '%d').replace('%d', ids.length)
        );
        $gallery.find('.wc-variation-gallery-field__hint').prop('hidden', false);
        if ($.fn.sortable && $list.data('wc-variation-gallery-sortable')) $list.sortable('refresh');
        $button.trigger('click');
        $input.val(ids.join(',')).trigger('change');
    }

    // Newer WC galleries own both the primary image and the ordered image list.
    // Reuse their controls so the save payload and gallery preview stay in sync.
    function editNativeGallery($variation, clearImage) {
        var $gallery = $variation.find('.wc-variation-gallery-field');
        var $input = $gallery.find('.wc-variation-gallery-image-ids');
        if (!$input.length) return false;

        if (galleryQuickSaveCleanup) galleryQuickSaveCleanup();
        var $first = $gallery.find('.wc-variation-gallery-thumb').first();
        if (!clearImage && !$first.length) return false;
        if (!clearImage && $first.length) {
            $first.find('.wc-variation-gallery-thumb__button').trigger('click');
        }
        var $trigger = clearImage
            ? $first.find('.wc-variation-gallery-thumb__remove')
            : $gallery.find('.wc-variation-gallery-replace').first();
        if (!$trigger.length) return true;

        var finished = false;
        var modalObserver = null;
        function cleanup() {
            finished = true;
            $input.off('change.oyisoViQuickImage', onChange);
            if (modalObserver) modalObserver.disconnect();
            if (galleryQuickSaveCleanup === cleanup) galleryQuickSaveCleanup = null;
        }
        function onChange() {
            var imageId = parseInt(($input.val() || '').split(',')[0], 10) || '';
            cleanup();
            saveVariation($variation, 'image_id', imageId, $variation.find('.oyiso-vi-thumb'));
        }
        galleryQuickSaveCleanup = cleanup;
        $input.on('change.oyisoViQuickImage', onChange);
        $trigger.trigger('click');

        if (!finished) {
            // Cancelling a media dialog must not autosave a later normal gallery edit.
            modalObserver = new MutationObserver(function () {
                if (!$('.media-modal:visible').length) cleanup();
            });
            modalObserver.observe(document.body, { attributes: true, childList: true, subtree: true });
            if (!$('.media-modal:visible').length) cleanup();
        }
        return true;
    }

    // Only show the variation's own cover; WC's gallery may display a parent image.
    // Updating this preview must not write the saved image field or fire change.
    function syncGalleryThumb($variation) {
        var $input = $variation.find('.upload_image_id');
        if (!$input.length) return;
        var imageId = parseInt($input.val(), 10) || '';
        var $image = $variation.find('.wc-variation-gallery-thumb').filter(function () {
            return Number($(this).attr('data-attachment_id')) === imageId;
        }).find('img').first();
        var src = imageId
            ? ($image.attr('src') || $variation.find('.upload_image_button img').attr('src'))
            : config.placeholder_img_src;
        var $thumb = $variation.find('.oyiso-vi-thumb');
        $thumb.toggleClass('oyiso-vi-thumb-has-image', !!imageId).data('image-id', imageId);
        $thumb.find('img').attr('src', src || config.placeholder_img_src || '');
    }

    function bindGallerySync($variation) {
        $variation.on('change.oyisoViGallerySync', '.wc-variation-gallery-image-ids, .upload_image_id', function () {
            removeThumbPreview();
            syncGalleryThumb($variation);
        });
        syncGalleryThumb($variation);
    }

    function initVariation($variation) {
        if ($variation.find('.oyiso-vi-inline').length) {
            syncGalleryThumb($variation);
            return;
        }

        var $h3 = $variation.children('h3');
        var $panel = $variation.find('.woocommerce_variable_attributes');
        var variationId = $variation.find('.variable_post_id').val() || '';

        // 读隐藏字段
        var regularPrice = $panel.find('input[name^="variable_regular_price"]').val() || '';
        var salePrice = $panel.find('input[name^="variable_sale_price"]').val() || '';
        var stockStatus = $panel.find('select[name^="variable_stock_status"]').val() || 'instock';
        var enabled = $panel.find('input[name^="variable_enabled"]').is(':checked');
        var sku = $panel.find('input[name^="variable_sku"]').val() || '';
        var thumbUrl = $panel.find('img').first().attr('src') || '';
        var hasImage = parseInt($panel.find('.upload_image_id').val(), 10) > 0;

        // 构建内联 HTML
        var html = '<span class="oyiso-vi-inline" data-variation="' + variationId + '">' +
            '<span class="oyiso-vi-thumb' + (hasImage ? ' oyiso-vi-thumb-has-image' : '') + '"><img src="' + escAttr(thumbUrl) + '" width="26" height="26" title="点击更换封面"><span class="oyiso-vi-thumb-x" title="点击清除封面">×</span></span>' +
            '<span class="oyiso-vi-price-wrap"><input type="text" class="oyiso-vi-price" data-field="regular_price" value="' + escAttr(regularPrice) + '" placeholder="常规价"></span>' +
            '<span class="oyiso-vi-price-wrap"><input type="text" class="oyiso-vi-price" data-field="sale_price" value="' + escAttr(salePrice) + '" placeholder="销售价"' + (!regularPrice ? ' disabled' : '') + '></span>' +
            buildStockBtn(stockStatus) +
            buildEnabledBtn(enabled) +
            buildSkuStatus(sku) +
            '</span>';

        $h3.append(html);

        // 绑定事件
        bindInlineEvents($variation);
        bindGallerySync($variation);
    }

    function buildStockBtn(status) {
        var label = STOCK_LABELS[status] || status;
        var cls = STOCK_CLASSES[status] || '';
        return '<button type="button" class="oyiso-vi-btn oyiso-vi-stock-btn ' + cls + '" data-field="stock_status" data-status="' + status + '">' + label + '</button>';
    }

    function buildSkuStatus(sku) {
        if (sku) {
            return '<span class="oyiso-vi-sku-status oyiso-vi-sku-status-set" data-sku="' + escAttr(sku) + '" title="点击生成 SKU">SKU</span>';
        }
        return '<span class="oyiso-vi-sku-status oyiso-vi-sku-status-empty" data-sku="" title="点击生成 SKU">SKU</span>';
    }

    function buildEnabledBtn(enabled) {
        var label = enabled ? '启用' : '禁用';
        var cls = enabled ? 'oyiso-vi-green' : 'oyiso-vi-gray';
        return '<button type="button" class="oyiso-vi-btn oyiso-vi-enabled-btn ' + cls + '" data-field="enabled" data-status="' + (enabled ? '1' : '0') + '">' + label + '</button>';
    }

    function escAttr(str) {
        return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function isValidPriceValue(value) {
        var val = (value || '').trim();
        var decimalSep = config.wc_decimal_sep || '.';
        if (!val) return true;

        var parts = val.split(decimalSep);
        if (parts.length > 2 || !parts[0] || !/^\d+$/.test(parts[0])) {
            return false;
        }

        if (parts.length === 2 && (!parts[1] || !/^\d+$/.test(parts[1]))) {
            return false;
        }

        return true;
    }

    function parsePriceValue(value) {
        var decimalSep = config.wc_decimal_sep || '.';
        var val = (value || '').trim();
        if (!isValidPriceValue(val)) {
            return NaN;
        }

        return parseFloat(decimalSep === '.' ? val : val.split(decimalSep).join('.'));
    }

    function validatePriceFormat($input) {
        var val = $input.val();
        var decimalSep = config.wc_decimal_sep || '.';

        $input.removeClass('oyiso-vi-price-error');
        $('.oyiso-vi-price-error-tip').remove();

        if (!val || !val.trim()) return;

        var errorMsg = '';

        if (!isValidPriceValue(val)) {
            errorMsg = '请输入正确的价格格式（仅数字和' + decimalSep + '）';
        }

        if (errorMsg) {
            $input.addClass('oyiso-vi-price-error');
            if ($input.is(':focus')) {
                var $tip = $('<span class="oyiso-vi-price-error-tip">' + errorMsg + '</span>');
                $tip.appendTo('body');
                var rect = $input[0].getBoundingClientRect();
                $tip.css({ left: (rect.left + window.scrollX + rect.width / 2) + 'px', top: (rect.bottom + window.scrollY + 6) + 'px', transform: 'translateX(-50%)' });
            }
        }
    }

    function validatePriceCompare($variation) {
        var $reg = $variation.find('.oyiso-vi-price[data-field="regular_price"]');
        var $sale = $variation.find('.oyiso-vi-price[data-field="sale_price"]');
        var rv = $reg.val();
        var sv = $sale.val();

        $sale.removeClass('oyiso-vi-price-compare-error');

        if (rv && sv) {
            var regNum = parsePriceValue(rv);
            var saleNum = parsePriceValue(sv);
            if (!isNaN(regNum) && !isNaN(saleNum) && saleNum >= regNum) {
                $sale.addClass('oyiso-vi-price-compare-error');
                if (!$sale.hasClass('oyiso-vi-price-error') && ($reg.is(':focus') || $sale.is(':focus'))) {
                    $('.oyiso-vi-price-error-tip').remove();
                    var $tip = $('<span class="oyiso-vi-price-error-tip">销售价必须小于常规价</span>');
                    $tip.appendTo('body');
                    var $focused = $reg.is(':focus') ? $reg : $sale;
                    var rect = $focused[0].getBoundingClientRect();
                    $tip.css({ left: (rect.left + window.scrollX + rect.width / 2) + 'px', top: (rect.bottom + window.scrollY + 6) + 'px', transform: 'translateX(-50%)' });
                }
            }
        }
    }

    function bindInlineEvents($variation) {
        // 阻止内联区域点击冒泡到 h3
        $variation.find('.oyiso-vi-inline').on('click', function (e) {
            e.stopPropagation();
        });

        // 快速价格由即时保存管理，避免 WC 在失焦时再次标记为未保存。
        $variation.find('.oyiso-vi-inline').on('input change', '.oyiso-vi-price', function (e) {
            e.stopPropagation();
        });

        var $panel = $variation.find('.woocommerce_variable_attributes');

        // 价格输入：实时同步到隐藏字段，输入时防抖保存
        $variation.find('.oyiso-vi-price').on('input', function () {
            var $in = $(this);
            validatePriceFormat($in);
            validatePriceCompare($variation);
            var field = $in.data('field');
            var $hidden = $panel.find(field === 'regular_price' ? 'input[name^="variable_regular_price"]' : 'input[name^="variable_sale_price"]');
            $hidden[0] && ($hidden[0].dataset.inlineValue = $in.val());

            // 价格错误时拦截 AJAX 保存
            if ($variation.find('.oyiso-vi-price-error, .oyiso-vi-price-compare-error').length > 0) {
                var vid = $variation.find('.variable_post_id').val();
                if (vid) {
                    clearTimeout(saveTimers[vid + '_' + field]);
                    delete saveTimers[vid + '_' + field];
                }
                return;
            }

            // 常规价为空时禁用销售价
            saveVariation($variation, field, $in.val(), $in);

            if (field === 'regular_price') {
                var $sale = $variation.find('.oyiso-vi-price[data-field="sale_price"]');
                if (!$in.val().trim()) {
                    $sale.val('').prop('disabled', true);
                    saveVariation($variation, 'sale_price', '', $sale);
                } else {
                    $sale.prop('disabled', false);
                }
            }
        });

        // 价格输入：聚焦时重新验证显示 tooltip，失焦时隐藏
        $variation.find('.oyiso-vi-price').on('focus', function () {
            validatePriceFormat($(this));
            validatePriceCompare($variation);
        });

        $variation.find('.oyiso-vi-price').on('blur', function () {
            var $input = $(this);
            $('.oyiso-vi-price-error-tip').remove();

            if ($variation.find('.oyiso-vi-price-error, .oyiso-vi-price-compare-error').length > 0) {
                var vid = $variation.find('.variable_post_id').val();
                var fld = $input.data('field');
                if (vid && fld) {
                    clearTimeout(saveTimers[vid + '_' + fld]);
                    delete saveTimers[vid + '_' + fld];
                }
                return;
            }

            // Only clear the blur marker if this exact variation state was saved.
            var variationId = $variation.find('.variable_post_id').val();
            var field = $input.data('field');
            var value = $input.val();
            if (!variationId || !field) return;

            var key = variationId + '_' + field;
            if (lastSavedValues[key] === value) {
                if (savedVariationStates[variationId] === variationState($variation)) {
                    $variation.removeClass('variation-needs-update');
                }
                refreshVariationSaveButtons();
                return;
            }
            saveVariation($variation, field, value, $input);
        });

        // 封面点击：打开全表共享的媒体库 frame（只切换当前目标，不重新加载）
        $variation.find('.oyiso-vi-thumb').on('click', function (e) {
            e.stopPropagation();
            removeThumbPreview();
            var $thumb = $(this);

            if (editNativeGallery($variation, false)) return;

            mediaTarget = {
                $variation: $variation,
                $panel: $panel,
                $thumb: $thumb,
                $img: $thumb.find('img')
            };

            getSharedMediaFrame().open();
        });

        // 点击红叉：清除封面
        $variation.find('.oyiso-vi-thumb-x').on('click', function (e) {
            e.stopPropagation();
            removeThumbPreview();
            if (editNativeGallery($variation, true)) return;
            var $thumb = $(this).closest('.oyiso-vi-thumb');
            var $img = $thumb.find('img');
            var $uploadId = $panel.find('.upload_image_id');
            var placehold = config.placeholder_img_src || '';

            $img.attr('src', placehold);
            $thumb.removeClass('oyiso-vi-thumb-has-image');
            $thumb.data('image-id', '');
            $uploadId.val('');
            var $uploadBtn = $panel.find('.upload_image_button');
            $uploadBtn.removeClass('remove');
            $uploadBtn.find('img').attr('src', placehold);
            saveVariation($variation, 'image_id', '', $thumb);
        });

        // 库存状态：点击循环 + AJAX 保存（保存成功后再更新外观）
        $variation.find('.oyiso-vi-stock-btn').on('click', function () {
            var $btn = $(this);
            if ($btn.hasClass('oyiso-vi-saving')) return;
            var current = $btn.data('status');
            var next = current === 'instock' ? 'outofstock'
                : current === 'outofstock' ? 'onbackorder'
                : 'instock';

            // 立即转圈锁定，保存成功后再切换按钮状态
            $btn.addClass('oyiso-vi-saving');
            saveVariation($variation, 'stock_status', next, $btn, function () {
                if ($panel.find('select[name^="variable_stock_status"]').val() !== next) return;
                $btn.data('status', next);
                $btn.text(STOCK_LABELS[next] || next);
                $btn.removeClass('oyiso-vi-green oyiso-vi-red oyiso-vi-orange').addClass(STOCK_CLASSES[next] || '');
            });
        });

        // 启用状态：点击切换 + AJAX 保存（保存成功后再更新外观）
        $variation.find('.oyiso-vi-enabled-btn').on('click', function () {
            var $btn = $(this);
            if ($btn.hasClass('oyiso-vi-saving')) return;
            var currentEnabled = $btn.data('status') == 1;
            var nextEnabled = !currentEnabled;

            // 立即转圈锁定，保存成功后再切换按钮状态
            $btn.addClass('oyiso-vi-saving');
            saveVariation($variation, 'enabled', nextEnabled ? '1' : '0', $btn, function () {
                if ($panel.find('input[name^="variable_enabled"]').prop('checked') !== nextEnabled) return;
                $btn.data('status', nextEnabled ? '1' : '0');
                $btn.text(nextEnabled ? '启用' : '禁用');
                $btn.removeClass('oyiso-vi-green oyiso-vi-gray').addClass(nextEnabled ? 'oyiso-vi-green' : 'oyiso-vi-gray');
            });
        });

        // 点击 SKU 徽章：仅为当前变体生成（直接绑定，避免被 .oyiso-vi-inline 的 stopPropagation 截断）
        $variation.find('.oyiso-vi-sku-status').on('click', function (e) {
            e.stopPropagation();
            if (!$skuModal.length) return;

            var $el = $(this);
            var $tip = $el.data('tip');
            if ($tip) { $tip.remove(); $el.data('tip', null); }

            var variationId = $el.closest('.oyiso-vi-inline').data('variation') || 0;
            if (!variationId) return;

            var hasSku = !!$el.data('sku');

            showSkuModal(
                '生成变体 SKU（#' + variationId + '）',
                '确认为当前变体生成 SKU？已有 SKU 将被覆盖。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。',
                'all',
                variationId,
                getVariationAttrValues($variation)
            );

            // 已有 SKU 才显示删除按钮
            $skuModal.find('.oyiso-vi-sku-modal-delete').toggle(hasSku);
        });

        // 初始化 lastSavedValues，防止首次失焦重复保存
        var vid = $variation.find('.variable_post_id').val();
        if (vid) {
            $variation.find('.oyiso-vi-price').each(function () {
                lastSavedValues[vid + '_' + jQuery(this).data('field')] = jQuery(this).val();
            });
        }
        bindPanelSync($variation);
    }

    // 展开面板编辑 → 同步回内联
    function bindPanelSync($variation) {
        var $panel = $variation.find('.woocommerce_variable_attributes');

        $panel.find('input[name^="variable_regular_price"]').on('change input', function () {
            $variation.find('.oyiso-vi-price[data-field="regular_price"]').val($(this).val());
            delete this.dataset.inlineValue;
        });
        $panel.find('input[name^="variable_sale_price"]').on('change input', function () {
            $variation.find('.oyiso-vi-price[data-field="sale_price"]').val($(this).val());
            delete this.dataset.inlineValue;
        });
        $panel.find('select[name^="variable_stock_status"]').on('change', function () {
            var val = $(this).val();
            var $btn = $variation.find('.oyiso-vi-stock-btn');
            $btn.data('status', val).text(STOCK_LABELS[val] || val);
            $btn.removeClass('oyiso-vi-green oyiso-vi-red oyiso-vi-orange').addClass(STOCK_CLASSES[val] || '');
        });
        $panel.find('input[name^="variable_enabled"]').on('change', function () {
            var checked = $(this).is(':checked');
            var $btn = $variation.find('.oyiso-vi-enabled-btn');
            $btn.data('status', checked ? '1' : '0');
            $btn.text(checked ? '启用' : '禁用');
            $btn.removeClass('oyiso-vi-green oyiso-vi-gray').addClass(checked ? 'oyiso-vi-green' : 'oyiso-vi-gray');
        });
    }

    var saveTimers = {};
    var lastSavedValues = {};
    var saveQueues = {};
    var savedVariationStates = {};

    function variationState($variation) {
        return JSON.stringify($variation.find(':input').add($('.variations-defaults select[name]')).map(function () {
            return [this.name || '', $(this).val(), !!this.checked, this.dataset.inlineValue || ''];
        }).get());
    }

    function refreshVariationSaveButtons() {
        var busy = Object.keys(saveTimers).length > 0 || Object.keys(saveQueues).length > 0;
        var dirty = $('#variable_product_options .variation-needs-update').length > 0;
        $('button.cancel-variation-changes, button.save-variation-changes').prop('disabled', busy || !dirty);
    }

    // Whole-variation payloads must finish in order, even when different fields change.
    function enqueueVariationSave(variationId, save) {
        var queue = saveQueues[variationId] || (saveQueues[variationId] = []);
        function runNext() {
            queue[0](function () {
                queue.shift();
                if (queue.length) {
                    runNext();
                } else {
                    delete saveQueues[variationId];
                }
                refreshVariationSaveButtons();
            });
        }
        queue.push(save);
        if (queue.length === 1) runNext();
    }

    function prepareNativeVariationValue($variation, field, value) {
        var $panel = $variation.find('.woocommerce_variable_attributes');
        var $native = $();
        var isCheckbox = false;

        switch (field) {
            case 'regular_price':
                $native = $panel.find('input[name^="variable_regular_price"]');
                break;
            case 'sale_price':
                $native = $panel.find('input[name^="variable_sale_price"]');
                break;
            case 'stock_status':
                $native = $panel.find('select[name^="variable_stock_status"]');
                break;
            case 'enabled':
                $native = $panel.find('input[name^="variable_enabled"]');
                isCheckbox = true;
                break;
            case 'image_id':
                $native = $panel.find('.upload_image_id');
                break;
        }

        if (!$native.length) {
            return { commit: $.noop, rollback: $.noop };
        }

        var previous = isCheckbox ? $native.prop('checked') : $native.val();
        if (isCheckbox) {
            $native.prop('checked', value === '1');
        } else {
            $native.val(value);
        }

        return {
            commit: function () {
                if ((field === 'regular_price' || field === 'sale_price') && $native.attr('data-inline-value') === value) {
                    $native.removeAttr('data-inline-value');
                }
            },
            rollback: function () {
                if ((isCheckbox ? $native.prop('checked') : $native.val()) !== (isCheckbox ? value === '1' : value)) return;
                if (isCheckbox) {
                    $native.prop('checked', previous);
                } else {
                    $native.val(previous);
                }
            }
        };
    }

    function getProductId() {
        return parseInt(config.product_id, 10) || parseInt($('#post_ID').val(), 10) || 0;
    }

    function canUseOfficialVariationSave() {
        return !!(
            getProductId() &&
            config.variation_save_action &&
            config.variation_save_nonce
        );
    }

    function buildOfficialVariationSaveData($variation, field) {
        var data = $variation.find(':input[name]').serializeArray();
        var $gallery = $variation.find('.wc-variation-gallery-image-ids');
        var imageId = parseInt($variation.find('.upload_image_id').val(), 10) || 0;
        if (field !== 'image_id' && !imageId && parseInt($gallery.val(), 10) > 0) {
            // Posting WC's inherited display image would turn it into an owned cover.
            var galleryName = $gallery.attr('name');
            data = data.filter(function (item) { return item.name !== galleryName; });
        }
        data = data.concat($('.variations-defaults select[name]').serializeArray());
        data.push(
            { name: 'action', value: config.variation_save_action },
            { name: 'security', value: config.variation_save_nonce },
            { name: 'product_id', value: getProductId() },
            { name: 'product-type', value: $('#product-type').val() || 'variable' }
        );
        return data;
    }

    function officialVariationSaveFailed(response) {
        if (typeof response !== 'string') {
            return false;
        }

        var output = $.trim(response);
        return output === '-1' || /class=(['"])[^'"]*\berror\b[^'"]*\1/i.test(output);
    }

    function saveVariation($variation, field, value, $el, onSuccess) {
        var variationId = $variation.find('.variable_post_id').val();
        if (!variationId) {
            return;
        }

        var key = variationId + '_' + field;
        lastSavedValues[key] = value;
        var nativeValue = prepareNativeVariationValue($variation, field, value);
        $variation.addClass('variation-needs-update');
        clearTimeout(saveTimers[key]);
        saveTimers[key] = setTimeout(function () {
            delete saveTimers[key];
            enqueueVariationSave(variationId, function (done) {
                if ($el) { $el.addClass('oyiso-vi-saving'); }
                var useOfficialSave = canUseOfficialVariationSave();
                var saved = false;
                var submittedState = variationState($variation);
                var savedState = null;
                var saveData = useOfficialSave ? buildOfficialVariationSaveData($variation, field) : {
                    action: config.action,
                    nonce: config.nonce,
                    variation_id: variationId,
                    field: field,
                    value: value
                };
                var $gallery = $variation.find('.wc-variation-gallery-image-ids');
                var submittedGallery = useOfficialSave ? saveData.filter(function (item) {
                    return item.name === $gallery.attr('name');
                })[0] : null;
                $.ajax({
                    url: config.ajaxurl,
                    type: 'POST',
                    dataType: useOfficialSave ? 'html' : 'json',
                    data: saveData,
                    success: function (resp) {
                        var success = useOfficialSave
                            ? !officialVariationSaveFailed(resp)
                            : !!(resp && resp.success);

                        if (!success) {
                            if (!useOfficialSave) nativeValue.rollback();
                            return;
                        }

                        saved = true;
                        var unchanged = submittedState === variationState($variation);
                        nativeValue.commit();
                        if (submittedGallery) $gallery.data(galleryStateKey, galleryState(submittedGallery.value));
                        if (onSuccess) {
                            onSuccess(resp);
                        }
                        if (useOfficialSave) {
                            $('#woocommerce-product-data').trigger('woocommerce_variations_saved');
                            if (unchanged) savedState = variationState($variation);
                        }
                    },
                    error: function () {
                        if (!useOfficialSave) nativeValue.rollback();
                    },
                    complete: function () {
                        if ($el) { $el.removeClass('oyiso-vi-saving'); }
                        if (!saved) {
                            if (lastSavedValues[key] === value) delete lastSavedValues[key];
                            $variation.addClass('variation-needs-update');
                            done();
                            return;
                        }

                        if (useOfficialSave && savedState !== null && savedState === variationState($variation)) {
                            savedVariationStates[variationId] = savedState;
                            $variation.removeClass('variation-needs-update');
                        }
                        done();
                    }
                });
            });
        }, field === 'stock_status' || field === 'enabled' || field === 'image_id' ? 0 : 500);
        refreshVariationSaveButtons();
    }

    // 初始化所有已有变体
    function initAll() {
        rememberNativeGalleries($('#variable_product_options'));
        if (!enableInline) return;
        $('#variable_product_options .woocommerce_variation').each(function () {
            initVariation($(this));
        });
    }

    // MutationObserver 捕获动态添加的变体
    var observerTimer = null;
    var observer = new MutationObserver(function () {
        rememberNativeGalleries($('#variable_product_options'));
        clearTimeout(observerTimer);
        observerTimer = setTimeout(initAll, 100);
    });

    // 初始化和观察
    $(function () {
        if (enableInline || enableBulkActions) {
            initAll();

            var $container = $('#variable_product_options');
            if ($container.length) {
                observer.observe($container[0], { childList: true, subtree: true });
            }
            $('#woocommerce-product-data').on('woocommerce_variations_loaded', initAll);
            $('#woocommerce-product-data').on('woocommerce_variations_saved', function () {
                rememberNativeGalleries($container, true);
            });
            $container.on('woocommerce_variations_added', initAll);
        }
        if (enableInline) {
            $(document.body).on('change input', '#variable_product_options .woocommerce_variation :input, .variations-defaults select', refreshVariationSaveButtons);
        }
    });

    // 提交表单前把内联值写入隐藏字段
    if (enableInline) {
        $(document).on('submit', '#post', function () {
            $('[data-inline-value]').each(function () {
                this.value = this.dataset.inlineValue;
            });
        });
    }


                // 自定义确认弹窗
    var $skuModal = $('#oyiso-vi-sku-modal');
    var $skuModalTitle = $('#oyiso-vi-sku-modal-title');
    var $skuModalMsg = $('#oyiso-vi-sku-modal-message');
    var skuRequestRunning = false;
    var skuPreviewAttrs = [];
    var skuPreviewRows = [];
    var skuPreviewLoaded = false;
    var skuPreviewMessage = '';
    var skuPreviewTimer = null;
    var skuPreviewRequest = null;

    function getVariationAttrValues($variation) {
        var attrValues = [];

        $variation.find('select[name^="attribute_"]').each(function () {
            var value = $(this).val();
            var label = $(this).find('option:selected').text() || value;
            if (value) attrValues.push(decodeHtmlEntities(label));
        });

        return attrValues;
    }

    function decodeHtmlEntities(value) {
        var textarea = document.createElement('textarea');
        textarea.innerHTML = (value || '').toString();
        return textarea.value;
    }

    // 近似后端 sanitize_title：小写、空格/下划线/特殊字符转连字符（保留中文）
    function slugifyAttr(v) {
        return decodeHtmlEntities(v).toLowerCase()
            .replace(/[\s_]+/g, '-')
            .replace(/[^a-z0-9一-鿿-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function abbreviateSkuAttr(value) {
        var groups = [];
        var parts = decodeHtmlEntities(value).split(/[&+\/|,，、;；]+/);

        $.each(parts, function(_, part) {
            var initials = [];
            var words = part.split(/[^A-Za-z0-9\u4e00-\u9fff]+/);

            $.each(words, function(__, word) {
                var chars = Array.from(word || '');
                if (chars.length) {
                    var initial = slugifyAttr(chars[0]);
                    if (initial) initials.push(initial);
                }
            });

            var group = initials.join('');
            if (group) groups.push(group);
        });

        return groups.join('-');
    }

    function buildSkuFromAttrs(attrs) {
        var prefix = ($('#oyiso-vi-sku-prefix').val() || '').trim();
        var parentSku = ($('#_sku').val() || '').trim();
        var base = prefix || parentSku;
        var useAbbr = $('#oyiso-vi-sku-use-abbr').is(':checked');
        var attrParts = $.map(attrs || [], function(value) {
            return useAbbr ? abbreviateSkuAttr(value) : slugifyAttr(value);
        });
        var attrPart = $.grep(attrParts, function(value) { return !!value; }).join('-');
        var sku;
        if (base) { sku = attrPart ? base + '-' + attrPart : base; }
        else { sku = attrPart; }

        return sku.replace(/^[-\s]+|[-\s]+$/g, '').toUpperCase();
    }

    // 实时计算预览 SKU：base(前缀，留空用父SKU) + 属性值，大写
    function renderSkuPreview() {
        var sku = buildSkuFromAttrs(skuPreviewAttrs);

        var $val = $('.oyiso-vi-sku-preview-value');
        if (sku) {
            $val.text(sku).removeClass('oyiso-vi-sku-preview-empty');
        } else {
            $val.text('（缺少属性值，无法生成）').addClass('oyiso-vi-sku-preview-empty');
        }
    }

    function setSkuPreviewLoading() {
        $('.oyiso-vi-sku-preview').show();
        $('.oyiso-vi-sku-preview-value')
            .text('正在生成预览...')
            .addClass('oyiso-vi-sku-preview-empty');
    }

    function renderSkuPreviewList(results, message) {
        var $val = $('.oyiso-vi-sku-preview-value');
        $val.empty().removeClass('oyiso-vi-sku-preview-empty');

        if (!results || !results.length) {
            $val.text(message || '没有可处理的变体').addClass('oyiso-vi-sku-preview-empty');
            return;
        }

        $.each(results, function(_, item) {
            var sku = item.attrs && item.attrs.length ? buildSkuFromAttrs(item.attrs) : (item.sku || '');
            $('<span class="oyiso-vi-sku-preview-row"></span>')
                .append($('<span class="oyiso-vi-sku-preview-id"></span>').text('#' + item.variation_id))
                .append($('<span class="oyiso-vi-sku-preview-sku"></span>').text(sku))
                .appendTo($val);
        });
    }

    function requestSkuPreview() {
        var mode = $skuModal.data('mode');
        var variationId = $skuModal.data('variation') || 0;

        if (!mode || mode === 'clear' || variationId) {
            return;
        }

        clearTimeout(skuPreviewTimer);
        skuPreviewTimer = setTimeout(function() {
            var prefix = $('#oyiso-vi-sku-prefix').val().trim();
            var useAbbr = $('#oyiso-vi-sku-use-abbr').is(':checked') ? '1' : '';

            if (skuPreviewRequest && skuPreviewRequest.readyState !== 4) {
                skuPreviewRequest.abort();
            }

            setSkuPreviewLoading();
            skuPreviewRequest = $.ajax({
                url: config.ajaxurl,
                type: 'POST',
                data: {
                    action: config.generate_sku_action,
                    nonce: config.nonce,
                    product_id: getProductId(),
                    mode: mode,
                    prefix: prefix,
                    use_abbr: useAbbr,
                    preview: '1'
                },
                success: function(resp) {
                    if (resp && resp.success) {
                        skuPreviewRows = resp.data.results || [];
                        skuPreviewLoaded = true;
                        skuPreviewMessage = resp.data.message || '';
                        renderSkuPreviewList(skuPreviewRows, skuPreviewMessage);
                    } else {
                        skuPreviewRows = [];
                        skuPreviewLoaded = false;
                        skuPreviewMessage = '';
                        renderSkuPreviewList([], resp && resp.data ? resp.data.message : '预览生成失败');
                    }
                },
                error: function(xhr, status) {
                    if (status !== 'abort') {
                        renderSkuPreviewList([], '预览生成失败');
                    }
                }
            });
        }, 200);
    }

    function updateSkuPreview() {
        if ($skuModal.data('previewRemote')) {
            if (skuPreviewLoaded) {
                renderSkuPreviewList(skuPreviewRows, skuPreviewMessage);
            } else {
                requestSkuPreview();
            }
            return;
        }

        renderSkuPreview();
    }

    function showSkuModal(title, msg, mode, variationId, attrValues) {
        resetSkuModal();
        $skuModalTitle.text(title);
        $skuModalMsg.text(msg);
        $skuModal.data('mode', mode);
        $skuModal.data('variation', variationId || 0);
        $skuModal.toggleClass('is-batch', !variationId);
        $skuModal.data('previewRemote', false);

        var clearing = mode === 'clear' || mode === 'clear_covers';
        // SKU 生成选项仅用于生成操作。
        if (clearing) {
            $('.oyiso-vi-sku-prefix-field').hide();
            $('.oyiso-vi-sku-abbr-field').hide();
        } else {
            $('.oyiso-vi-sku-prefix-field').show().find('input').val('');
            $('.oyiso-vi-sku-abbr-field').show().find('input').prop('checked', false);
        }

        // 生成预览：单个变体本地实时算；批量操作走后端，返回全部目标变体。
        if (!clearing && $.isArray(attrValues) && attrValues.length) {
            skuPreviewAttrs = attrValues;
            $('.oyiso-vi-sku-preview').show();
            renderSkuPreview();
        } else if (!clearing) {
            skuPreviewAttrs = [];
            $skuModal.data('previewRemote', true);
            setSkuPreviewLoading();
            requestSkuPreview();
        } else {
            skuPreviewAttrs = [];
            skuPreviewRows = [];
            skuPreviewLoaded = false;
            skuPreviewMessage = '';
            $('.oyiso-vi-sku-preview').hide();
        }

        $skuModal.css('display', 'flex');
        $skuModal[0].offsetHeight;
        $skuModal.addClass('is-open');
    }

    function closeSkuModal() {
        if (skuRequestRunning) {
            return;
        }
        $skuModal.removeClass('is-open');
        setTimeout(function() { $skuModal.css('display', 'none'); }, 200);
        $('select.variation_actions, #field_to_edit').val($('select.variation_actions option:first').val());
    }

    function resetSkuModal() {
        skuRequestRunning = false;
        $skuModal.removeClass('is-loading is-result is-error');
        $skuModal.find('.oyiso-vi-sku-modal-spinner').removeClass('is-active');
        $skuModal.find('.oyiso-vi-sku-modal-close').prop('disabled', false);
        $skuModal.find('.oyiso-vi-sku-modal-footer button').prop('disabled', false);
        $skuModal.find('.oyiso-vi-sku-modal-cancel').text('取消').show();
        $skuModal.find('.oyiso-vi-sku-modal-do').text('确认').show();
        $skuModal.find('.oyiso-vi-sku-modal-delete').hide();
        $skuModal.find('.oyiso-vi-sku-confirm').removeClass('is-open').css('display', 'none');
        $('.oyiso-vi-sku-abbr-field, .oyiso-vi-sku-preview').hide();
        $('#oyiso-vi-sku-prefix, #oyiso-vi-sku-use-abbr').prop('disabled', false);
        $skuModal.removeData('previewRemote');
        skuPreviewRows = [];
        skuPreviewLoaded = false;
        skuPreviewMessage = '';
        clearTimeout(skuPreviewTimer);
        if (skuPreviewRequest && skuPreviewRequest.readyState !== 4) {
            skuPreviewRequest.abort();
        }
    }

    function lockVariationEditor() {
        if (document.activeElement) {
            document.activeElement.blur();
        }

        $('#variable_product_options')
            .find('input, select, textarea, button')
            .each(function() {
                var $el = $(this);
                if (!$el.prop('disabled')) {
                    $el.attr('data-oyiso-sku-locked', '1').prop('disabled', true);
                }
            });
    }

    function unlockVariationEditor() {
        $('#variable_product_options')
            .find('[data-oyiso-sku-locked]')
            .prop('disabled', false)
            .removeData('oyisoSkuLocked')
            .removeAttr('data-oyiso-sku-locked');
    }

    function setSkuModalLoading() {
        skuRequestRunning = true;
        lockVariationEditor();
        $skuModal.addClass('is-loading').removeClass('is-result is-error');
        $skuModal.find('.oyiso-vi-sku-modal-spinner').addClass('is-active');
        $skuModal.find('.oyiso-vi-sku-modal-close, .oyiso-vi-sku-modal-cancel').prop('disabled', true);
        $skuModal.find('.oyiso-vi-sku-modal-do').prop('disabled', true).text('处理中...');
        $('#oyiso-vi-sku-prefix, #oyiso-vi-sku-use-abbr').prop('disabled', true);
    }

    function setSkuModalResult(success, message, title) {
        skuRequestRunning = false;
        unlockVariationEditor();
        $skuModal.removeClass('is-loading').addClass('is-result').toggleClass('is-error', !success);
        $skuModal.find('.oyiso-vi-sku-modal-spinner').removeClass('is-active');
        $skuModal.find('.oyiso-vi-sku-modal-close').prop('disabled', false);
        $skuModal.find('.oyiso-vi-sku-modal-cancel').prop('disabled', false).text('关闭').show();
        $skuModal.find('.oyiso-vi-sku-modal-do').hide();
        $skuModal.find('.oyiso-vi-sku-modal-delete').hide();
        $('.oyiso-vi-sku-prefix-field, .oyiso-vi-sku-abbr-field, .oyiso-vi-sku-preview').hide();
        $('#oyiso-vi-sku-prefix, #oyiso-vi-sku-use-abbr').prop('disabled', false);
        $skuModalTitle.text(title || (success ? 'SKU 操作完成' : 'SKU 操作失败'));
        $skuModalMsg.text(message);
    }

    function coverVariationRow(id) {
        return $('#variable_product_options .woocommerce_variation').filter(function() {
            return Number($(this).find('.variable_post_id').val()) === Number(id);
        });
    }

    function pendingCoverChange(row) {
        var $variation = coverVariationRow(row.variation_id);
        if (!$variation.length) return false;
        if (Number($variation.find('.upload_image_id').val() || 0) !== row.image_id) return true;
        var $gallery = $variation.find('.wc-variation-gallery-image-ids');
        var saved = $gallery.data(galleryStateKey);
        return $gallery.length && galleryState($gallery.val()) !== (saved === undefined ? row.gallery_ids.join(',') : saved);
    }

    function syncClearedCover(result) {
        var $row = coverVariationRow(result.variation_id);
        if (!$row.length) return;
        var dirty = $row.hasClass('variation-needs-update');
        var $gallery = $row.find('.wc-variation-gallery-field');
        var $rendered = $('<div>').append($.parseHTML(result.gallery_html || '', document, false)).find('.wc-variation-gallery-field').first();
        if ($gallery.length && $rendered.length) {
            $gallery.find('.wc-variation-gallery-field__hero').empty().append($rendered.find('.wc-variation-gallery-field__hero').contents()).attr('data-active-index', '0');
            var $thumbs = $gallery.find('.wc-variation-gallery-field__thumbs');
            $thumbs.empty().append($rendered.find('.wc-variation-gallery-field__thumbs').children());
            if ($.fn.sortable && $thumbs.data('ui-sortable')) $thumbs.sortable('refresh');
            $gallery.toggleClass('is-empty', $rendered.hasClass('is-empty'));
            $gallery.find('.wc-variation-gallery-field__count').text($rendered.find('.wc-variation-gallery-field__count').text());
            $gallery.find('.wc-variation-gallery-field__hint').prop('hidden', $rendered.find('.wc-variation-gallery-field__hint').prop('hidden'));
        }
        $gallery.find('.wc-variation-gallery-image-ids').val((result.gallery_ids || []).join(','));
        $gallery.find('.wc-variation-gallery-image-ids').data(galleryStateKey, galleryState((result.gallery_ids || []).join(',')));
        $row.find('.upload_image_id').val('0');
        $row.find('.upload_image_button').removeClass('remove').find('img').attr('src', config.placeholder_img_src);
        syncGalleryThumb($row);
        delete lastSavedValues[result.variation_id + '_image_id'];
        if (!dirty) savedVariationStates[result.variation_id] = variationState($row);
    }

    async function requestCoverClear(data) {
        var response = await $.ajax({
            url: config.ajaxurl,
            type: 'POST',
            dataType: 'json',
            data: $.extend({action: config.clear_covers_action, nonce: config.nonce, product_id: getProductId()}, data)
        });
        if (!response || !response.success) {
            throw new Error(response && response.data ? response.data.message : '清除失败，请重试。');
        }
        return response.data;
    }

    async function submitCoverClear() {
        if (skuRequestRunning) return;
        setSkuModalLoading();
        var cleared = 0;
        var failed = 0;
        var skipped = 0;
        var pending = 0;
        var processed = 0;
        var selections = [];
        var requestError = '';
        try {
            if (Object.keys(saveTimers).length || Object.keys(saveQueues).length) {
                throw new Error('请等待当前快速编辑保存完成，再重试。');
            }
            var preview = await requestCoverClear({preview: '1'});
            preview.rows.forEach(function(row) {
                if (pendingCoverChange(row)) pending++;
                else if (!row.image_id) skipped++;
                else selections.push({variation_id: row.variation_id, expected_image_id: row.image_id});
            });
            for (var start = 0; start < selections.length; start += 20) {
                $skuModalMsg.text('正在清除封面：' + processed + ' / ' + selections.length);
                var response = await requestCoverClear({selections: JSON.stringify(selections.slice(start, start + 20))});
                response.results.forEach(function(result) {
                    if (result.success) {
                        cleared++;
                        syncClearedCover(result);
                    } else failed++;
                    processed++;
                });
            }
        } catch (error) {
            requestError = (error.responseJSON && error.responseJSON.data && error.responseJSON.data.message) || error.message || '网络错误，请重试。';
        }
        var remaining = failed + selections.length - processed;
        var message = '已清除 ' + cleared + ' 个变体封面';
        if (skipped) message += '，' + skipped + ' 个未设置封面';
        if (pending) message += '，' + pending + ' 个有未保存的图片修改，已跳过';
        if (remaining) message += '，' + remaining + ' 个未清除';
        if (requestError) message += '。' + requestError;
        var success = !requestError && !remaining && !pending;
        setSkuModalResult(success, message, success ? '封面清除完成' : '封面清除未全部完成');
        refreshVariationSaveButtons();
    }

    if ((enableInline || enableBulkActions) && $skuModal.length) {
        $skuModal.on('click', '.oyiso-vi-sku-modal-close, .oyiso-vi-sku-modal-cancel', closeSkuModal);
        $skuModal.on('click', function(e) {
            if (e.target === this) closeSkuModal();
        });

        // 前缀/缩写选项实时刷新预览（纯前端，无需防抖）
        $skuModal.on('input change', '#oyiso-vi-sku-prefix, #oyiso-vi-sku-use-abbr', updateSkuPreview);

        // 删除 SKU：打开叠加确认层（不替换主弹窗，取消后主弹窗仍在）
        $skuModal.on('click', '.oyiso-vi-sku-modal-delete', function() {
            var vid = $skuModal.data('variation') || 0;
            if (!vid) return;
            $skuModal.find('.oyiso-vi-sku-confirm-box h2').text('删除变体 SKU（#' + vid + '）');
            // 禁用底层按钮，避免透过半透明层误触
            $skuModal.find('.oyiso-vi-sku-modal-footer button').prop('disabled', true);
            $skuModal.find('.oyiso-vi-sku-confirm').css('display', 'flex');
            $skuModal.find('.oyiso-vi-sku-confirm')[0].offsetHeight;
            $skuModal.find('.oyiso-vi-sku-confirm').addClass('is-open');
        });

        // 叠加层取消：仅关闭叠加层
        $skuModal.on('click', '.oyiso-vi-sku-confirm-cancel', function() {
            var $c = $skuModal.find('.oyiso-vi-sku-confirm');
            $c.removeClass('is-open');
            setTimeout(function() { $c.css('display', 'none'); }, 150);
            $skuModal.find('.oyiso-vi-sku-modal-footer button').prop('disabled', false);
        });

        // 叠加层确认删除：执行 clear
        $skuModal.on('click', '.oyiso-vi-sku-confirm-ok', function() {
            $skuModal.find('.oyiso-vi-sku-confirm').removeClass('is-open').css('display', 'none');
            submitSkuOp('clear');
        });

        $skuModal.on('click', '.oyiso-vi-sku-modal-do', function() {
            var m = $skuModal.data('mode');
            if (!m) return;
            if (m === 'clear_covers') submitCoverClear();
            else submitSkuOp(m);
        });

        function submitSkuOp(m) {
            var prefix = $('#oyiso-vi-sku-prefix').val().trim();
            var useAbbr = $('#oyiso-vi-sku-use-abbr').is(':checked') ? '1' : '';
            var variationId = $skuModal.data('variation') || 0;
            setSkuModalLoading();

            $.ajax({
                url: config.ajaxurl,
                type: 'POST',
                data: {
                    action: config.generate_sku_action,
                    nonce: config.nonce,
                    product_id: getProductId(),
                    mode: m,
                    prefix: prefix,
                    use_abbr: useAbbr,
                    variation_id: variationId,
                },
                success: function(resp) {
                    if (resp.success) {
                        // 更新内联 SKU 显示
                        if (resp.data.results) {
                            $.each(resp.data.results, function(i, item) {
                                var $inline = $('.oyiso-vi-inline[data-variation="' + item.variation_id + '"]');
                                var $s = $inline.find('.oyiso-vi-sku-status');
                                if ($s.length) {
                                    $s.text('SKU')
                                        .attr('data-sku', item.sku || '')
                                        .data('sku', item.sku || '')
                                        .show()
                                        .toggleClass('oyiso-vi-sku-status-set', !!item.sku)
                                        .toggleClass('oyiso-vi-sku-status-empty', !item.sku);
                                }
                            });
                        }
                        try { var pg = parseInt($('.variations-pagenav .page-selector').val()) || 1; $('.variations-pagenav .page-selector').val(pg).trigger('change'); } catch(e) {}
                        setSkuModalResult(true, resp.data.message || '操作完成', variationId ? (m === 'clear' ? '删除完成' : '生成完成') : null);
                    } else {
                        setSkuModalResult(false, resp.data.message || '未知错误', variationId ? (m === 'clear' ? '删除失败' : '生成失败') : null);
                    }
                },
                error: function() {
                    setSkuModalResult(false, '网络错误');
                },
                complete: function() {
                    $('select.variation_actions, #field_to_edit').val($('select.variation_actions option:first').val());
                }
            });
        }

        // 多功能批量操作（capture phase 拦截 WC 之前）。
        var oyisoBulkBox = enableBulkActions ? document.querySelector('#variable_product_options') : null;
        if (oyisoBulkBox) {
            oyisoBulkBox.addEventListener('change', function(e) {
                var target = e.target;
                if (!target || !target.matches('#field_to_edit, select.variation_actions')) return;
                var action = target.value;
                if (action !== 'oyiso_regenerate_sku' && action !== 'oyiso_generate_missing_sku' && action !== 'oyiso_clear_sku' && action !== 'oyiso_clear_variation_covers') return;

                e.stopPropagation();

                var mode = action === 'oyiso_clear_variation_covers' ? 'clear_covers'
                    : (action === 'oyiso_clear_sku' ? 'clear' : (action === 'oyiso_regenerate_sku' ? 'all' : 'missing'));
                var titles = {
                    clear: '清除全部SKU',
                    all: '生成全部SKU',
                    missing: '补全缺失SKU',
                    clear_covers: '清除全部变体封面'
                };
                var messages = {
                    clear: '确认清除全部变体 SKU？此操作不可撤销。',
                    all: '确认重新生成全部变体 SKU？已有 SKU 将被覆盖。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。',
                    missing: '确认补全缺失的变体 SKU？已有 SKU 的变体会跳过。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。',
                    clear_covers: '确认清除当前产品全部变体的独立封面？清除后立即保存。'
                };

                showSkuModal('确认操作 - ' + titles[mode], messages[mode], mode);
            }, true); // capture phase
        }

    }



    // SKU 浮层提示
    if (enableInline) {
        $(document).on('mouseenter', '.oyiso-vi-sku-status-set', function() {
            var $el = $(this);
            var sku = $el.data('sku');
            if (!sku) return;

            var $tip = $('<span class="oyiso-vi-sku-tip"></span>').text(sku).appendTo('body');
            var rect = $el[0].getBoundingClientRect();
            $tip.css({
                left: (rect.left + rect.width / 2 + window.scrollX) + 'px',
                top: (rect.top + window.scrollY - $tip.outerHeight() - 6) + 'px',
                transform: 'translateX(-50%)'
            });
            $el.data('tip', $tip);
        }).on('mouseleave', '.oyiso-vi-sku-status-set', function() {
            var $tip = $(this).data('tip');
            if ($tip) { $tip.remove(); $(this).data('tip', null); }
        });
    }

    // 封面大图预览：hover 延迟后弹出
    if (enableInline) {
        // 缩略图 url（xxx-150x150.jpg）推导原图地址
        function fullImageUrl(src) {
            if (!src) return src;
            return src.replace(/-\d+x\d+(\.[a-z0-9]+)(\?.*)?$/i, '$1$2');
        }

        // 从 url 取文件名
        function fileNameFromUrl(src) {
            if (!src) return '';
            var path = src.split('?')[0].split('#')[0];
            var name = path.substring(path.lastIndexOf('/') + 1);
            try { name = decodeURIComponent(name); } catch (e) {}
            return name;
        }

        function positionThumbPreview($thumb) {
            if (!$thumbPreview) return;
            var rect = $thumb[0].getBoundingClientRect();
            var pw = $thumbPreview.outerWidth();
            var ph = $thumbPreview.outerHeight();
            var gap = 10;

            // 水平居中对齐缩略图中心，并夹在视口内
            var centerX = rect.left + rect.width / 2;
            var left = centerX - pw / 2;
            var minLeft = 4;
            var maxLeft = window.innerWidth - pw - 4;
            if (left < minLeft) left = minLeft;
            if (left > maxLeft) left = maxLeft;

            // 默认放上方，上方放不下则翻到下方
            var placeBelow = false;
            var top = rect.top - gap - ph;
            if (top < 4) {
                top = rect.bottom + gap;
                placeBelow = true;
            }
            $thumbPreview.toggleClass('is-below', placeBelow);

            // 尖角对准缩略图中心（相对浮层左边的偏移，夹在两端避免溢出圆角）
            var arrowLeft = centerX - left;
            arrowLeft = Math.max(12, Math.min(pw - 12, arrowLeft));
            $thumbPreview[0].style.setProperty('--arrow-left', arrowLeft + 'px');

            $thumbPreview.css({ left: (left + window.scrollX) + 'px', top: (top + window.scrollY) + 'px' });
        }

        $(document).on('mouseenter', '.oyiso-vi-thumb-has-image', function () {
            var $thumb = $(this);
            var thumbSrc = $thumb.find('img').attr('src');
            if (!thumbSrc) return;
            var fullSrc = fullImageUrl(thumbSrc);
            var fileName = fileNameFromUrl(fullSrc);

            clearTimeout(thumbPreviewTimer);
            thumbPreviewTimer = setTimeout(function () {
                removeThumbPreview();
                $thumbPreview = $('<div class="oyiso-vi-thumb-preview"><div class="oyiso-vi-thumb-preview-loading"></div></div>').appendTo('body');
                positionThumbPreview($thumb);
                $thumbPreview[0].offsetHeight; // 触发淡入
                $thumbPreview.addClass('is-visible');

                var img = new Image();
                img.onload = function () {
                    if (!$thumbPreview) return;
                    $thumbPreview.empty().append(img);
                    if (fileName) {
                        $('<div class="oyiso-vi-thumb-preview-name"></div>').text(fileName).appendTo($thumbPreview);
                    }
                    positionThumbPreview($thumb);
                };
                img.onerror = function () {
                    if (!$thumbPreview) return;
                    img.onerror = null;
                    img.src = thumbSrc; // 原图取不到则回退缩略图
                };
                img.src = fullSrc;
            }, 500);
        }).on('mouseleave', '.oyiso-vi-thumb-has-image', removeThumbPreview);

        // 点击缩略图（打开媒体库 / 清除）时立即收起预览
        $(document).on('click', '.oyiso-vi-thumb', removeThumbPreview);
    }

})(jQuery);
