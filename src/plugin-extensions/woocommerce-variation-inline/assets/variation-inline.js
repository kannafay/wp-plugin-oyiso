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

    function removeInlineTips() {
        $('.oyiso-vi-price-error-tip').remove();
    }

    function removeSkuTips() {
        $('.oyiso-vi-sku-tip').remove();
    }

    function showFloatingTip($anchor, text, className, placeAbove, autoDismissMs) {
        if (!$anchor || !$anchor.length || !text) return null;
        var $tip = $('<span></span>').addClass(className).text(text).appendTo('body');
        var rect = $anchor[0].getBoundingClientRect();
        var vw = window.innerWidth || 1024;
        var tipWidth = $tip.outerWidth() || 120;
        var half = tipWidth / 2;
        var centerX = Math.max(12 + half, Math.min(vw - 12 - half, rect.left + rect.width / 2));
        var top = placeAbove ? (rect.top - 7) : (rect.bottom + 7);
        $tip.css({
            left: centerX + 'px',
            top: top + 'px',
        });
        if (autoDismissMs > 0) {
            setTimeout(function () { $tip.remove(); }, autoDismissMs);
        }
        return $tip;
    }

    function flashSaved($el) {
        if (!$el || !$el.length) return;
        var prevTimer = $el.data('oyisoSavedTimer');
        if (prevTimer) clearTimeout(prevTimer);
        $el.removeClass('oyiso-vi-save-error').addClass('oyiso-vi-saved');
        var timer = setTimeout(function () {
            $el.removeClass('oyiso-vi-saved').removeData('oyisoSavedTimer');
        }, 1100);
        $el.data('oyisoSavedTimer', timer);
    }

    function markSaveError($el) {
        if (!$el || !$el.length) return;
        $el.removeClass('oyiso-vi-saved').addClass('oyiso-vi-save-error');
        removeInlineTips();
        showFloatingTip($el, '保存失败，请重试', 'oyiso-vi-price-error-tip', false, 3000);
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
            '<span class="oyiso-vi-thumb' + (hasImage ? ' oyiso-vi-thumb-has-image' : '') + '">' +
                '<button type="button" class="oyiso-vi-thumb-btn" aria-label="更换变体封面" title="点击更换封面"><img src="' + escAttr(thumbUrl) + '" alt=""></button>' +
                '<button type="button" class="oyiso-vi-thumb-x" aria-label="清除变体封面" title="点击清除封面">×</button>' +
            '</span>' +
            '<span class="oyiso-vi-price-wrap"><input type="text" inputmode="decimal" class="oyiso-vi-price" data-field="regular_price" aria-label="常规价" value="' + escAttr(regularPrice) + '" placeholder="常规价"></span>' +
            '<span class="oyiso-vi-price-wrap"><input type="text" inputmode="decimal" class="oyiso-vi-price" data-field="sale_price" aria-label="销售价" value="' + escAttr(salePrice) + '" placeholder="销售价"' + (!regularPrice ? ' disabled' : '') + '></span>' +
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
        return '<button type="button" class="oyiso-vi-btn oyiso-vi-stock-btn ' + cls + '" data-field="stock_status" data-status="' + status + '">' +
            '<span class="oyiso-vi-dot" aria-hidden="true"></span>' +
            '<span class="oyiso-vi-btn-text">' + escAttr(label) + '</span>' +
            '</button>';
    }

    function buildSkuStatus(sku) {
        var cls = sku ? 'oyiso-vi-sku-status-set' : 'oyiso-vi-sku-status-empty';
        return '<button type="button" class="oyiso-vi-sku-status ' + cls + '" data-sku="' + escAttr(sku || '') + '" aria-label="管理变体 SKU">' +
            '<span class="oyiso-vi-dot" aria-hidden="true"></span>' +
            '<span class="oyiso-vi-sku-text">SKU</span>' +
            '</button>';
    }

    function buildEnabledBtn(enabled) {
        var label = enabled ? '启用' : '禁用';
        var cls = enabled ? 'oyiso-vi-green' : 'oyiso-vi-gray';
        return '<button type="button" class="oyiso-vi-btn oyiso-vi-enabled-btn ' + cls + '" data-field="enabled" data-status="' + (enabled ? '1' : '0') + '">' +
            '<span class="oyiso-vi-dot" aria-hidden="true"></span>' +
            '<span class="oyiso-vi-btn-text">' + label + '</span>' +
            '</button>';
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

        $input.removeClass('oyiso-vi-price-error oyiso-vi-save-error');
        removeInlineTips();

        if (!val || !val.trim()) return;

        var errorMsg = '';

        if (!isValidPriceValue(val)) {
            errorMsg = '请输入正确的价格格式（仅数字和' + decimalSep + '）';
        }

        if (errorMsg) {
            $input.addClass('oyiso-vi-price-error');
            if ($input.is(':focus')) {
                showFloatingTip($input, errorMsg, 'oyiso-vi-price-error-tip', false, 0);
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
                    removeInlineTips();
                    var $focused = $reg.is(':focus') ? $reg : $sale;
                    showFloatingTip($focused, '销售价必须小于常规价', 'oyiso-vi-price-error-tip', false, 0);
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

        // 价格输入：Enter 阻止提交整页并立即保存且跳至下一行（Shift+Enter 跳上一行），Esc 失焦
        $variation.find('.oyiso-vi-price').on('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                $(this).trigger('blur');
                return;
            }
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.stopPropagation();

            var $input = $(this);
            var field = $input.data('field');
            var variationId = $variation.find('.variable_post_id').val();
            validatePriceFormat($input);
            validatePriceCompare($variation);
            if ($variation.find('.oyiso-vi-price-error, .oyiso-vi-price-compare-error').length > 0) {
                return;
            }

            if (variationId && field) {
                var key = variationId + '_' + field;
                if (saveTimers[key] || lastSavedValues[key] !== $input.val()) {
                    saveVariation($variation, field, $input.val(), $input, null, true);
                }
            }

            var $all = $('#variable_product_options .oyiso-vi-price[data-field="' + field + '"]:enabled');
            var idx = $all.index($input);
            if (idx >= 0) {
                var targetIdx = e.shiftKey ? idx - 1 : idx + 1;
                if (targetIdx >= 0 && targetIdx < $all.length) {
                    var nextEl = $all.get(targetIdx);
                    nextEl.focus();
                    if (typeof nextEl.select === 'function') nextEl.select();
                    return;
                }
            }
            $input.trigger('blur');
        });

        // 价格输入：聚焦时重新验证显示 tooltip，失焦时隐藏
        $variation.find('.oyiso-vi-price').on('focus', function () {
            validatePriceFormat($(this));
            validatePriceCompare($variation);
        });

        $variation.find('.oyiso-vi-price').on('blur', function () {
            var $input = $(this);
            removeInlineTips();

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
            if (lastSavedValues[key] === value && !saveTimers[key]) {
                if (savedVariationStates[variationId] === variationState($variation)) {
                    $variation.removeClass('variation-needs-update');
                }
                refreshVariationSaveButtons();
                return;
            }
            saveVariation($variation, field, value, $input, null, true);
        });

        // 封面点击：打开全表共享的媒体库 frame（只切换当前目标，不重新加载）
        $variation.find('.oyiso-vi-thumb-btn').on('click', function (e) {
            e.stopPropagation();
            removeThumbPreview();
            var $thumb = $(this).closest('.oyiso-vi-thumb');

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
            $btn.removeClass('oyiso-vi-save-error');
            var current = $btn.data('status');
            var next = current === 'instock' ? 'outofstock'
                : current === 'outofstock' ? 'onbackorder'
                : 'instock';

            // 立即转圈锁定，保存成功后再切换按钮状态
            $btn.addClass('oyiso-vi-saving');
            saveVariation($variation, 'stock_status', next, $btn, function () {
                if ($panel.find('select[name^="variable_stock_status"]').val() !== next) return;
                $btn.data('status', next).attr('data-status', next);
                $btn.find('.oyiso-vi-btn-text').text(STOCK_LABELS[next] || next);
                $btn.removeClass('oyiso-vi-green oyiso-vi-red oyiso-vi-orange').addClass(STOCK_CLASSES[next] || '');
            });
        });

        // 启用状态：点击切换 + AJAX 保存（保存成功后再更新外观）
        $variation.find('.oyiso-vi-enabled-btn').on('click', function () {
            var $btn = $(this);
            if ($btn.hasClass('oyiso-vi-saving')) return;
            $btn.removeClass('oyiso-vi-save-error');
            var currentEnabled = $btn.data('status') == 1;
            var nextEnabled = !currentEnabled;

            // 立即转圈锁定，保存成功后再切换按钮状态
            $btn.addClass('oyiso-vi-saving');
            saveVariation($variation, 'enabled', nextEnabled ? '1' : '0', $btn, function () {
                if ($panel.find('input[name^="variable_enabled"]').prop('checked') !== nextEnabled) return;
                $btn.data('status', nextEnabled ? '1' : '0').attr('data-status', nextEnabled ? '1' : '0');
                $btn.find('.oyiso-vi-btn-text').text(nextEnabled ? '启用' : '禁用');
                $btn.removeClass('oyiso-vi-green oyiso-vi-gray').addClass(nextEnabled ? 'oyiso-vi-green' : 'oyiso-vi-gray');
            });
        });

        // 点击 SKU 徽章：仅为当前变体生成（直接绑定，避免被 .oyiso-vi-inline 的 stopPropagation 截断）
        $variation.find('.oyiso-vi-sku-status').on('click', function (e) {
            e.stopPropagation();

            var $el = $(this);
            removeSkuTips();
            $el.data('tip', null);

            var variationId = $el.closest('.oyiso-vi-inline').data('variation') || 0;
            if (!variationId) return;

            var hasSku = !!$el.data('sku');

            openSkuModal({
                title: '生成变体 SKU（#' + variationId + '）',
                message: '确认为当前变体生成 SKU？已有 SKU 将被覆盖。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。',
                mode: 'all',
                variationId: variationId,
                hasSku: hasSku,
                attrValues: getVariationAttrValues($variation),
            });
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
            var val = $(this).val();
            $variation.find('.oyiso-vi-price[data-field="regular_price"]').val(val);
            $variation.find('.oyiso-vi-price[data-field="sale_price"]').prop('disabled', !String(val || '').trim());
            delete this.dataset.inlineValue;
        });
        $panel.find('input[name^="variable_sale_price"]').on('change input', function () {
            $variation.find('.oyiso-vi-price[data-field="sale_price"]').val($(this).val());
            delete this.dataset.inlineValue;
        });
        $panel.find('select[name^="variable_stock_status"]').on('change', function () {
            var val = $(this).val();
            var $btn = $variation.find('.oyiso-vi-stock-btn');
            $btn.data('status', val).attr('data-status', val);
            $btn.find('.oyiso-vi-btn-text').text(STOCK_LABELS[val] || val);
            $btn.removeClass('oyiso-vi-green oyiso-vi-red oyiso-vi-orange').addClass(STOCK_CLASSES[val] || '');
        });
        $panel.find('input[name^="variable_enabled"]').on('change', function () {
            var checked = $(this).is(':checked');
            var $btn = $variation.find('.oyiso-vi-enabled-btn');
            $btn.data('status', checked ? '1' : '0').attr('data-status', checked ? '1' : '0');
            $btn.find('.oyiso-vi-btn-text').text(checked ? '启用' : '禁用');
            $btn.removeClass('oyiso-vi-green oyiso-vi-gray').addClass(checked ? 'oyiso-vi-green' : 'oyiso-vi-gray');
        });
        $panel.find('input[name^="variable_sku"]').on('change input', function () {
            var sku = String($(this).val() || '').trim();
            var $skuBtn = $variation.find('.oyiso-vi-sku-status');
            if (!$skuBtn.length) return;
            $skuBtn.attr('data-sku', sku).data('sku', sku)
                .toggleClass('oyiso-vi-sku-status-set', !!sku)
                .toggleClass('oyiso-vi-sku-status-empty', !sku);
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

    function saveVariation($variation, field, value, $el, onSuccess, immediate) {
        var variationId = $variation.find('.variable_post_id').val();
        if (!variationId) {
            return;
        }

        var key = variationId + '_' + field;
        lastSavedValues[key] = value;
        var nativeValue = prepareNativeVariationValue($variation, field, value);
        $variation.addClass('variation-needs-update');
        clearTimeout(saveTimers[key]);
        var delay = immediate || field === 'stock_status' || field === 'enabled' || field === 'image_id' ? 0 : 500;
        saveTimers[key] = setTimeout(function () {
            delete saveTimers[key];
            enqueueVariationSave(variationId, function (done) {
                if ($el) { $el.removeClass('oyiso-vi-save-error oyiso-vi-saved').addClass('oyiso-vi-saving'); }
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
                        if ($el && (field === 'regular_price' || field === 'sale_price' || field === 'image_id')) {
                            flashSaved($el);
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
                            markSaveError($el);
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
        }, delay);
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


    // SKU / 清除封面确认弹窗桥接（React + Base UI）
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

    function lockVariationEditor() {
        if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }

        $('#variable_product_options')
            .find('input, select, textarea, button')
            .each(function () {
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

    function resetBulkDropdown() {
        $('select.variation_actions, #field_to_edit').val($('select.variation_actions option:first').val());
    }

    function coverVariationRow(id) {
        return $('#variable_product_options .woocommerce_variation').filter(function () {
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

    function applySkuResults(results) {
        if (Array.isArray(results)) {
            $.each(results, function (_, item) {
                var $inline = $('.oyiso-vi-inline[data-variation="' + item.variation_id + '"]');
                var $s = $inline.find('.oyiso-vi-sku-status');
                if ($s.length) {
                    $s.find('.oyiso-vi-sku-text').text('SKU');
                    $s.attr('data-sku', item.sku || '')
                        .data('sku', item.sku || '')
                        .show()
                        .toggleClass('oyiso-vi-sku-status-set', !!item.sku)
                        .toggleClass('oyiso-vi-sku-status-empty', !item.sku);
                }
            });
        }
        try {
            var pg = parseInt($('.variations-pagenav .page-selector').val(), 10) || 1;
            $('.variations-pagenav .page-selector').val(pg).trigger('change');
        } catch (e) {}
    }

    var skuModalBridge = {
        getProductId: getProductId,
        getParentSku: function () {
            return ($('#_sku').val() || '').trim();
        },
        lockEditor: lockVariationEditor,
        unlockEditor: unlockVariationEditor,
        resetBulkDropdown: resetBulkDropdown,
        onSkuResults: applySkuResults,
        hasPendingInlineSaves: function () {
            return Object.keys(saveTimers).length > 0 || Object.keys(saveQueues).length > 0;
        },
        isPendingCoverChange: pendingCoverChange,
        syncClearedCover: syncClearedCover,
        refreshVariationSaveButtons: refreshVariationSaveButtons,
    };

    function openSkuModal(options) {
        if (!window.oyisoWcModals || typeof window.oyisoWcModals.openSkuConfirm !== 'function') {
            return;
        }
        window.oyisoWcModals.openSkuConfirm({
            title: options.title,
            message: options.message,
            mode: options.mode,
            variationId: options.variationId || 0,
            hasSku: !!options.hasSku,
            attrValues: options.attrValues || [],
            config: config,
            bridge: skuModalBridge,
        });
    }

    if (enableBulkActions) {
        // 多功能批量操作（capture phase 拦截 WC 之前）。
        var oyisoBulkBox = document.querySelector('#variable_product_options');
        if (oyisoBulkBox) {
            oyisoBulkBox.addEventListener('change', function (e) {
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

                openSkuModal({
                    title: '确认操作 - ' + titles[mode],
                    message: messages[mode],
                    mode: mode,
                    variationId: 0,
                    hasSku: false,
                    attrValues: [],
                });
            }, true); // capture phase
        }
    }



    // SKU 浮层提示（支持悬停与键盘聚焦）
    if (enableInline) {
        $(document).on('mouseenter focus', '.oyiso-vi-sku-status', function () {
            var $el = $(this);
            removeSkuTips();
            var sku = String($el.data('sku') || '').trim();
            var label = sku || '点击生成 SKU';
            var $tip = showFloatingTip($el, label, 'oyiso-vi-sku-tip', true, 0);
            $el.data('tip', $tip);
        }).on('mouseleave blur', '.oyiso-vi-sku-status', function () {
            removeSkuTips();
            $(this).data('tip', null);
        });
    }

    // 封面大图预览：hover 延迟后弹出（同步 10px 圆角三边等宽卡片，滚动时自动收起）
    if (enableInline) {
        function fullImageUrl(src) {
            if (!src) return src;
            return src.replace(/-\d+x\d+(\.[a-z0-9]+)(\?.*)?$/i, '$1$2');
        }

        function fileNameFromUrl(src) {
            if (!src) return '';
            var path = src.split('?')[0].split('#')[0];
            var name = path.substring(path.lastIndexOf('/') + 1);
            try { name = decodeURIComponent(name); } catch (e) {}
            return name;
        }

        function positionThumbPreview($thumb) {
            if (!$thumbPreview || !$thumb || !$thumb.length) return;
            var rect = $thumb[0].getBoundingClientRect();
            var cardWidth = 212;
            var cardHeight = $thumbPreview.outerHeight() || 248;
            var gap = 8;
            var vw = window.innerWidth || 1024;
            var left = Math.max(12, Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2));
            var placeBelow = rect.top < cardHeight + 16;
            var top = placeBelow ? (rect.bottom + gap) : (rect.top - gap);

            $thumbPreview.toggleClass('is-below', placeBelow);
            $thumbPreview.css({ left: left + 'px', top: top + 'px' });
        }

        function dismissOverlaysOnScroll() {
            if ($thumbPreview) removeThumbPreview();
            removeSkuTips();
            removeInlineTips();
        }
        window.addEventListener('scroll', dismissOverlaysOnScroll, true);
        window.addEventListener('wheel', dismissOverlaysOnScroll, { passive: true });

        $(document).on('mouseenter', '.oyiso-vi-thumb-has-image', function () {
            if (window.matchMedia && !window.matchMedia('(pointer: fine)').matches) return;
            var $thumb = $(this);
            var thumbSrc = $thumb.find('img').attr('src');
            if (!thumbSrc) return;
            var fullSrc = fullImageUrl(thumbSrc);
            var fileName = fileNameFromUrl(fullSrc);

            clearTimeout(thumbPreviewTimer);
            thumbPreviewTimer = setTimeout(function () {
                removeThumbPreview();
                var $frame = $('<div class="oyiso-vi-thumb-preview-frame"><span class="oyiso-vi-thumb-preview-loading" aria-hidden="true"></span></div>');
                $thumbPreview = $('<div class="oyiso-vi-thumb-preview" aria-hidden="true"></div>').append($frame);
                if (fileName) {
                    $('<div class="oyiso-vi-thumb-preview-name"></div>').text(fileName).appendTo($thumbPreview);
                }
                $thumbPreview.appendTo('body');
                positionThumbPreview($thumb);
                $thumbPreview[0].offsetHeight;
                $thumbPreview.addClass('is-visible');

                var previewNode = $thumbPreview;
                var img = new Image();
                img.onload = function () {
                    if ($thumbPreview !== previewNode) return;
                    $frame.empty().append(img);
                    positionThumbPreview($thumb);
                };
                img.onerror = function () {
                    if ($thumbPreview !== previewNode) return;
                    img.onerror = null;
                    img.src = thumbSrc;
                };
                img.src = fullSrc;
            }, 220);
        }).on('mouseleave', '.oyiso-vi-thumb-has-image', removeThumbPreview);

        // 点击缩略图（打开媒体库 / 清除）时立即收起预览
        $(document).on('click', '.oyiso-vi-thumb, .oyiso-vi-thumb-btn, .oyiso-vi-thumb-x', removeThumbPreview);
    }

})(jQuery);
