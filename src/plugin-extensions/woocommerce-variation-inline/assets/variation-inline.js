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
    // 点击不同变体封面或批量设封面时复用，不再重新加载媒体库。
    var sharedMediaFrame = null;
    var mediaTarget = null;
    var batchMediaTargets = null;
    var thumbPreviewTimer = null;
    var $thumbPreview = null;
    var galleryQuickSaveCleanup = null;
    var galleryStateKey = 'oyisoViSavedGalleryIds';
    var selectedVariationIds = new Set();
    var lastCheckedVariationId = '';
    var bulkBusy = false;
    var activePopover = null;

    var ICON_CHECK = '<svg class="oyiso-vi-check-icon" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 6.3 4.8 8.9 9.8 3.3"/></svg>';
    var ICON_MINUS = '<svg class="oyiso-vi-minus-icon" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h7"/></svg>';
    var ICON_CHEVRON = '<svg class="oyiso-vi-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    var ICON_GRIP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/></svg>';
    var ICON_TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>';
    var ICON_SEARCH = '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
    var ICON_OPTION_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    var ICON_CLOSE_SM = '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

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

    function applyCoverToTarget($variation, attachment, thumbSize, onComplete) {
        var $panel = $variation.find('.woocommerce_variable_attributes');
        var $thumb = $variation.find('.oyiso-vi-thumb');
        var $img = $thumb.find('img');

        $img.attr('src', thumbSize);
        $thumb.addClass('oyiso-vi-thumb-has-image').removeAttr('title');
        $thumb.data('image-id', attachment.id);
        $panel.find('.upload_image_id')[0] && ($panel.find('.upload_image_id')[0].value = attachment.id);
        var $uploadBtn = $panel.find('.upload_image_button');
        $uploadBtn.addClass('remove').attr('data-tip', '移除图片');
        $uploadBtn.find('img').attr('src', thumbSize);
        syncNativeCover($panel, attachment.id, thumbSize);
        saveVariation($variation, 'image_id', attachment.id, $thumb, null, true, onComplete);
    }

    function clearCoverOnVariation($variation, onComplete) {
        var $panel = $variation.find('.woocommerce_variable_attributes');
        var $thumb = $variation.find('.oyiso-vi-thumb');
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
        saveVariation($variation, 'image_id', '', $thumb, null, true, onComplete);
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
            var selected = sharedMediaFrame.state().get('selection').first();
            if (!selected) return;
            var attachment = selected.toJSON();
            var thumbSize = (attachment.sizes && attachment.sizes.thumbnail)
                ? attachment.sizes.thumbnail.url
                : attachment.url;

            if (Array.isArray(batchMediaTargets) && batchMediaTargets.length) {
                var targets = batchMediaTargets.slice();
                batchMediaTargets = null;
                runBulkWork(targets, function ($row, done) {
                    applyCoverToTarget($row, attachment, thumbSize, done);
                });
                return;
            }

            if (!mediaTarget) {
                return;
            }

            var t = mediaTarget;
            applyCoverToTarget(t.$variation, attachment, thumbSize);
        });

        sharedMediaFrame.on('close', function () {
            batchMediaTargets = null;
        });

        // 打开时用当前目标图片预选中，右侧详情面板直接显示当前图片信息
        sharedMediaFrame.on('open', function () {
            var selection = sharedMediaFrame.state().get('selection');
            selection.reset();

            if (Array.isArray(batchMediaTargets) && batchMediaTargets.length) {
                return;
            }
            if (!mediaTarget) {
                return;
            }

            var currentId = parseInt(mediaTarget.$panel.find('.upload_image_id').val(), 10);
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

    /* ======================================================================
       Shared Portaled Floating Popover (Attribute Selects & Bulk Menus)
       ====================================================================== */

    function closePopoverMenu(restoreFocus) {
        if (!activePopover) return;
        var current = activePopover;
        activePopover = null;
        if (current.$trigger && current.$trigger.length) {
            current.$trigger.attr('aria-expanded', 'false');
            if (restoreFocus && current.$trigger[0]) {
                current.$trigger[0].focus();
            }
        }
        if (current.$el) {
            current.$el.remove();
        }
        $(document).off('.oyisoViPopover');
        window.removeEventListener('scroll', current.onWindowScroll, true);
        window.removeEventListener('resize', current.onWindowResize);
    }

    function openPopoverMenu(opts) {
        var $trigger = opts.$trigger;
        if (!$trigger || !$trigger.length || $trigger.prop('disabled')) return;

        if (activePopover && activePopover.$trigger[0] === $trigger[0]) {
            closePopoverMenu(false);
            return;
        }
        closePopoverMenu(false);
        removeThumbPreview();
        removeSkuTips();

        var items = Array.isArray(opts.items) ? opts.items : [];
        var selectedValue = opts.value !== undefined ? String(opts.value) : null;
        var searchable = opts.searchable !== undefined ? !!opts.searchable : items.length > 8;
        var query = '';
        var highlighted = -1;

        var $pop = $('<div class="oyiso-vi-popover" role="listbox"></div>');
        var $searchInput = null;
        if (searchable) {
            var $searchBox = $('<div class="oyiso-vi-popover-search">' + ICON_SEARCH + '</div>');
            $searchInput = $('<input type="text" class="oyiso-vi-popover-search-input" autocomplete="off" />')
                .attr('placeholder', opts.searchPlaceholder || '搜索选项…')
                .attr('aria-label', opts.searchPlaceholder || '搜索选项');
            $searchBox.append($searchInput);
            $pop.append($searchBox);
        }
        var $list = $('<div class="oyiso-vi-popover-list"></div>').appendTo($pop);
        $list.on('mouseleave', function () {
            highlighted = -1;
            $list.children('.oyiso-vi-popover-option').removeClass('is-highlighted');
        });

        function getFiltered() {
            var term = String(query || '').trim().toLowerCase();
            if (!term) return items;
            return items.filter(function (item) {
                return String(item.label || '').toLowerCase().indexOf(term) !== -1
                    || String(item.value || '').toLowerCase().indexOf(term) !== -1;
            });
        }

        function choose(item) {
            closePopoverMenu(true);
            if (typeof opts.onSelect === 'function') {
                opts.onSelect(item);
            }
        }

        function renderOptions() {
            var filtered = getFiltered();
            $list.empty();
            if (!filtered.length) {
                $('<div class="oyiso-vi-popover-empty"></div>').text('没有匹配项').appendTo($list);
                return;
            }
            if (highlighted >= filtered.length) {
                highlighted = filtered.length ? filtered.length - 1 : -1;
            }
            filtered.forEach(function (item, idx) {
                var isSelected = selectedValue !== null && String(item.value) === selectedValue;
                var $btn = $('<button type="button" class="oyiso-vi-popover-option" role="option"></button>')
                    .attr('aria-selected', isSelected ? 'true' : 'false')
                    .toggleClass('is-selected', isSelected)
                    .toggleClass('is-highlighted', idx === highlighted)
                    .toggleClass('is-danger', !!item.danger);
                var $main = $('<span class="oyiso-vi-popover-option-main"></span>');
                if (item.dotColor) {
                    $('<span class="oyiso-vi-dot" aria-hidden="true"></span>').css('background', item.dotColor).appendTo($main);
                }
                $('<span class="oyiso-vi-popover-option-label"></span>').text(item.label).attr('title', item.label).appendTo($main);
                $btn.append($main);
                if (isSelected) {
                    $('<span class="oyiso-vi-popover-check">' + ICON_OPTION_CHECK + '</span>').appendTo($btn);
                }
                $btn.on('mouseenter', function () {
                    highlighted = idx;
                    $list.children('.oyiso-vi-popover-option').removeClass('is-highlighted');
                    $btn.addClass('is-highlighted');
                });
                $btn.on('click', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    choose(item);
                });
                $list.append($btn);
            });
        }

        renderOptions();

        $pop.appendTo('body');
        $trigger.attr('aria-expanded', 'true');

        var rect = $trigger[0].getBoundingClientRect();
        var minWidth = Math.max(opts.minWidth || 156, Math.round(rect.width));
        $pop.css('min-width', Math.min(minWidth, 300) + 'px');

        var popWidth = $pop.outerWidth() || minWidth;
        var popHeight = $pop.outerHeight() || 180;
        var vw = window.innerWidth || 1024;
        var vh = window.innerHeight || 768;
        var left = opts.align === 'end' ? (rect.right - popWidth) : rect.left;
        left = Math.max(10, Math.min(vw - popWidth - 10, left));

        var spaceBelow = vh - rect.bottom - 10;
        var placeAbove = spaceBelow < Math.min(popHeight, 220) && rect.top > spaceBelow;
        var top = placeAbove ? Math.max(10, rect.top - popHeight - 5) : (rect.bottom + 5);
        $pop.toggleClass('is-above', placeAbove).css({ left: left + 'px', top: top + 'px' });
        $pop[0].offsetHeight;
        $pop.addClass('is-open');

        if ($searchInput) {
            $searchInput.on('input', function () {
                query = $(this).val();
                highlighted = String(query || '').trim() ? 0 : -1;
                renderOptions();
            });
            setTimeout(function () {
                if (activePopover && activePopover.$el === $pop) {
                    $searchInput[0].focus();
                }
            }, 0);
        }

        function scrollHighlightedIntoView() {
            var el = $list.children('.oyiso-vi-popover-option').get(highlighted);
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ block: 'nearest' });
            }
        }

        $(document).on('keydown.oyisoViPopover', function (e) {
            if (!activePopover || activePopover.$el !== $pop) return;
            var filtered = getFiltered();
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if ($searchInput && query) {
                    query = '';
                    $searchInput.val('');
                    highlighted = -1;
                    renderOptions();
                    return;
                }
                closePopoverMenu(true);
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!filtered.length) return;
                highlighted = highlighted < 0 ? 0 : (highlighted + 1) % filtered.length;
                renderOptions();
                scrollHighlightedIntoView();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (!filtered.length) return;
                highlighted = highlighted <= 0 ? filtered.length - 1 : highlighted - 1;
                renderOptions();
                scrollHighlightedIntoView();
            } else if (e.key === 'Enter') {
                if (highlighted >= 0 && filtered[highlighted]) {
                    e.preventDefault();
                    choose(filtered[highlighted]);
                }
            }
        });

        $(document).on('mousedown.oyisoViPopover', function (e) {
            if (!activePopover || activePopover.$el !== $pop) return;
            if ($(e.target).closest($pop).length || $(e.target).closest($trigger).length) return;
            closePopoverMenu(false);
        });

        var onWindowScroll = function (e) {
            if (e && e.target && ($pop[0] === e.target || $pop[0].contains(e.target))) return;
            closePopoverMenu(false);
        };
        var onWindowResize = function () { closePopoverMenu(false); };
        window.addEventListener('scroll', onWindowScroll, true);
        window.addEventListener('resize', onWindowResize);

        activePopover = {
            $trigger: $trigger,
            $el: $pop,
            onWindowScroll: onWindowScroll,
            onWindowResize: onWindowResize,
        };
    }

    function enhanceAttributeSelects($variation) {
        var $h3 = $variation.children('h3');
        $h3.children('select[name^="attribute_"]').each(function () {
            var $select = $(this);
            if ($select.data('oyisoViSelectEnhanced')) return;
            $select.data('oyisoViSelectEnhanced', true).addClass('oyiso-vi-native-select').attr('tabindex', '-1').attr('aria-hidden', 'true');

            var $wrap = $('<span class="oyiso-vi-attr-select"></span>');
            var $trigger = $('<button type="button" class="oyiso-vi-select-trigger" aria-haspopup="listbox" aria-expanded="false">' +
                '<span class="oyiso-vi-select-label"></span>' +
                '<span class="oyiso-vi-select-chevron">' + ICON_CHEVRON + '</span>' +
                '</button>');
            $wrap.append($trigger);
            $select.after($wrap);

            $wrap.on('click', function (e) {
                e.stopPropagation();
            });

            function syncLabel() {
                var val = String($select.val() || '');
                var $opt = $select.find('option:selected');
                var label = $opt.length ? $opt.text().trim() : '';
                $trigger.find('.oyiso-vi-select-label').text(label).attr('title', label);
                $trigger.toggleClass('is-any', val === '');
                $trigger.prop('disabled', $select.prop('disabled'));
            }

            syncLabel();
            $select.on('change.oyisoViSelect', syncLabel);

            $trigger.on('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                var opts = [];
                $select.find('option').each(function () {
                    opts.push({
                        value: String($(this).val() || ''),
                        label: $(this).text().trim(),
                    });
                });
                openPopoverMenu({
                    $trigger: $trigger,
                    items: opts,
                    value: String($select.val() || ''),
                    searchPlaceholder: '搜索属性值…',
                    onSelect: function (item) {
                        if (String($select.val() || '') !== String(item.value)) {
                            $select.val(item.value).trigger('change');
                            syncLabel();
                        }
                    },
                });
            });
        });
    }

    function enhanceRowChrome($variation) {
        var $h3 = $variation.children('h3');
        $variation.addClass('oyiso-vi-enhanced');

        // 1. Multi-select row checkbox
        if (!$h3.children('.oyiso-vi-row-check').length) {
            var variationId = String($variation.find('.variable_post_id').val() || '');
            var $checkWrap = $('<span class="oyiso-vi-row-check"></span>');
            var $checkBtn = $('<button type="button" role="checkbox" aria-checked="false" class="oyiso-vi-checkbox oyiso-vi-row-checkbox">' + ICON_CHECK + '</button>')
                .attr('aria-label', variationId ? ('选择变体 #' + variationId) : '选择变体')
                .attr('data-variation-id', variationId);
            $checkWrap.append($checkBtn);
            $h3.prepend($checkWrap);

            $checkWrap.on('mousedown', function (e) {
                if (e.shiftKey) e.preventDefault();
            });
            $checkWrap.on('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (bulkBusy || $checkBtn.prop('disabled')) return;
                var vid = String($variation.find('.variable_post_id').val() || '');
                if (!vid) return;
                toggleRowSelection(vid, e.shiftKey);
            });
        }

        // 2. Attribute dropdowns -> custom Oyiso dropdown
        enhanceAttributeSelects($variation);

        // 3. Sort grip handle (drag via WC sortable, click opens Oyiso order popover)
        var $sort = $h3.children('.sort');
        if ($sort.length && !$sort.data('oyisoViIcon')) {
            $sort.data('oyisoViIcon', true)
                .attr('role', 'button')
                .attr('tabindex', '0')
                .attr('aria-label', '拖动排序或点击设置序号')
                .html(ICON_GRIP);
            $sort.on('mousedown', function (e) {
                $sort.data('oyisoDragOrigin', { x: e.clientX || 0, y: e.clientY || 0 });
            });
            $sort.on('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    openSortOrderPopover($sort, $variation);
                }
            });
        }

        // 4. Edit expand/collapse button with rotating chevron
        var $edit = $h3.children('a.edit_variation.edit');
        if ($edit.length && !$edit.find('.oyiso-vi-edit-chevron').length) {
            $edit.append('<span class="oyiso-vi-edit-chevron">' + ICON_CHEVRON + '</span>');
        }

        // 5. Remove icon button (preserve native WC class, rel, href & accessible label)
        var $remove = $h3.children('a.remove_variation.delete');
        if ($remove.length && !$remove.data('oyisoViIcon')) {
            var labelText = $.trim($remove.text()) || '移除';
            $remove.data('oyisoViIcon', true)
                .attr('aria-label', labelText)
                .attr('title', labelText)
                .html(ICON_TRASH);
        }
    }

    function openSortOrderPopover($sort, $variation) {
        if (!$sort || !$sort.length || bulkBusy) return;
        if (activePopover && activePopover.$trigger[0] === $sort[0]) {
            closePopoverMenu(false);
            return;
        }
        closePopoverMenu(false);
        removeThumbPreview();
        removeSkuTips();

        var $menuOrder = $variation.find('.variation_menu_order');
        var variationId = getRowId($variation);
        var currentVal = String($menuOrder.val() || '0');

        var $pop = $('<div class="oyiso-vi-popover oyiso-vi-order-popover" role="dialog" aria-label="设置排序序号"></div>');
        var $row = $('<div class="oyiso-vi-order-row"></div>').appendTo($pop);
        var $input = $('<input type="number" class="oyiso-vi-order-input" min="0" step="1" placeholder="排序号" aria-label="排序序号" />')
            .val(currentVal)
            .appendTo($row);
        var $apply = $('<button type="button" class="oyiso-vi-bulk-btn is-primary oyiso-vi-order-apply">确定</button>').appendTo($row);

        function applyOrder() {
            var raw = String($input.val() || '').trim();
            if (raw === '' || isNaN(parseInt(raw, 10))) {
                $input.trigger('focus');
                return;
            }
            var nextOrder = Math.max(0, parseInt(raw, 10));
            closePopoverMenu(true);
            $menuOrder.val(nextOrder).trigger('change');
            $variation.find('input[name="new_variation_menu_order_id"], input[name="new_variation_menu_order_value"]').remove();
            $variation.append(
                '<input type="hidden" name="new_variation_menu_order_id" value="' + encodeURIComponent(variationId) + '" />' +
                '<input type="hidden" name="new_variation_menu_order_value" value="' + encodeURIComponent(nextOrder) + '" />'
            );
            $variation.addClass('variation-needs-update');
            if (window.wc_meta_boxes_product_variations_ajax && typeof window.wc_meta_boxes_product_variations_ajax.save_variations === 'function') {
                window.wc_meta_boxes_product_variations_ajax.save_variations();
            } else {
                refreshVariationSaveButtons();
            }
        }

        $apply.on('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            applyOrder();
        });
        $input.on('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                applyOrder();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closePopoverMenu(true);
            }
        });

        $pop.appendTo('body');
        $sort.attr('aria-expanded', 'true');

        var rect = $sort[0].getBoundingClientRect();
        var popWidth = $pop.outerWidth() || 164;
        var popHeight = $pop.outerHeight() || 46;
        var vw = window.innerWidth || 1024;
        var vh = window.innerHeight || 768;
        var left = Math.max(10, Math.min(vw - popWidth - 10, rect.right - popWidth));
        var spaceBelow = vh - rect.bottom - 10;
        var placeAbove = spaceBelow < popHeight + 12 && rect.top > spaceBelow;
        var top = placeAbove ? Math.max(10, rect.top - popHeight - 5) : (rect.bottom + 5);
        $pop.toggleClass('is-above', placeAbove).css({ left: left + 'px', top: top + 'px' });
        $pop[0].offsetHeight;
        $pop.addClass('is-open');

        setTimeout(function () {
            if (activePopover && activePopover.$el === $pop) {
                $input[0].focus();
                if (typeof $input[0].select === 'function') $input[0].select();
            }
        }, 0);

        $(document).on('mousedown.oyisoViPopover', function (e) {
            if (!activePopover || activePopover.$el !== $pop) return;
            if ($(e.target).closest($pop).length || $(e.target).closest($sort).length) return;
            closePopoverMenu(false);
        });
        var onWindowScroll = function (e) {
            if (e && e.target && ($pop[0] === e.target || $pop[0].contains(e.target))) return;
            closePopoverMenu(false);
        };
        var onWindowResize = function () { closePopoverMenu(false); };
        window.addEventListener('scroll', onWindowScroll, true);
        window.addEventListener('resize', onWindowResize);

        activePopover = {
            $trigger: $sort,
            $el: $pop,
            onWindowScroll: onWindowScroll,
            onWindowResize: onWindowResize,
        };
    }

    function initVariation($variation) {
        enhanceRowChrome($variation);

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
                '<button type="button" class="oyiso-vi-thumb-x" aria-label="清除变体封面" title="清除封面">' + ICON_CLOSE_SM + '</button>' +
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
            clearCoverOnVariation($variation);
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

    function saveVariation($variation, field, value, $el, onSuccess, immediate, onComplete) {
        var variationId = $variation.find('.variable_post_id').val();
        if (!variationId) {
            if (typeof onComplete === 'function') onComplete(false);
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
                            if (typeof onComplete === 'function') onComplete(false);
                            return;
                        }

                        if (useOfficialSave && savedState !== null && savedState === variationState($variation)) {
                            savedVariationStates[variationId] = savedState;
                            $variation.removeClass('variation-needs-update');
                        }
                        done();
                        if (typeof onComplete === 'function') onComplete(true);
                    }
                });
            });
        }, delay);
        refreshVariationSaveButtons();
    }

    /* ======================================================================
       Multi-Select State & Contextual Bulk Action Toolbar
       ====================================================================== */

    function getAllVariationRows() {
        return $('#variable_product_options .woocommerce_variation');
    }

    function getRowId($row) {
        return String($row.find('.variable_post_id').val() || '');
    }

    function getSelectedRows() {
        return getAllVariationRows().filter(function () {
            return selectedVariationIds.has(getRowId($(this)));
        });
    }

    function toggleRowSelection(variationId, shiftKey) {
        var $rows = getAllVariationRows();
        var ids = $rows.map(function () { return getRowId($(this)); }).get().filter(Boolean);
        var nextChecked = !selectedVariationIds.has(variationId);

        if (shiftKey && lastCheckedVariationId && ids.indexOf(lastCheckedVariationId) !== -1 && ids.indexOf(variationId) !== -1) {
            var a = ids.indexOf(lastCheckedVariationId);
            var b = ids.indexOf(variationId);
            var start = Math.min(a, b);
            var end = Math.max(a, b);
            for (var i = start; i <= end; i++) {
                if (nextChecked) selectedVariationIds.add(ids[i]);
                else selectedVariationIds.delete(ids[i]);
            }
        } else {
            if (nextChecked) selectedVariationIds.add(variationId);
            else selectedVariationIds.delete(variationId);
        }

        lastCheckedVariationId = variationId;
        syncSelectionUI();
    }

    function syncSelectionUI() {
        var $rows = getAllVariationRows();
        var presentIds = new Set();
        $rows.each(function () {
            var id = getRowId($(this));
            if (id) presentIds.add(id);
        });
        selectedVariationIds.forEach(function (id) {
            if (!presentIds.has(id)) selectedVariationIds.delete(id);
        });

        var total = presentIds.size;
        var selected = selectedVariationIds.size;

        $rows.each(function () {
            var $row = $(this);
            var id = getRowId($row);
            var checked = id && selectedVariationIds.has(id);
            $row.toggleClass('is-vi-selected', !!checked);
            $row.find('> h3 .oyiso-vi-row-checkbox').attr('aria-checked', checked ? 'true' : 'false');
        });

        var $bar = $('#variable_product_options .oyiso-vi-bulk-bar');
        if (!$bar.length) return;
        $bar.prop('hidden', total === 0);
        if (!total) return;

        var masterState = selected === 0 ? 'false' : (selected === total ? 'true' : 'mixed');
        $bar.toggleClass('is-active', enableInline && selected > 0);
        $bar.find('.oyiso-vi-bulk-left').prop('hidden', !enableInline);
        $bar.find('.oyiso-vi-bulk-title').prop('hidden', enableInline);
        $bar.find('.oyiso-vi-select-all').attr('aria-checked', masterState);
        $bar.find('.oyiso-vi-bulk-count').text(selected > 0 ? ('已选 ' + selected + ' / ' + total + ' 项') : ('全选 (' + total + ')'));
        $bar.find('.oyiso-vi-bulk-clear').prop('hidden', !enableInline || selected === 0);
        $bar.find('.oyiso-vi-bulk-global').prop('hidden', !enableBulkActions || (enableInline && selected > 0) || bulkBusy);
        $bar.find('.oyiso-vi-bulk-actions').prop('hidden', !enableInline || selected === 0 || bulkBusy);
        $bar.find('.oyiso-vi-bulk-sku-selected').prop('hidden', !enableBulkActions);
    }

    function setBulkBusy(busy, label) {
        bulkBusy = !!busy;
        var $bar = $('#variable_product_options .oyiso-vi-bulk-bar');
        if (!$bar.length) return;
        $bar.toggleClass('is-busy', bulkBusy);
        var $status = $bar.find('.oyiso-vi-bulk-status');
        $status.prop('hidden', !bulkBusy);
        if (busy) {
            $status.find('.oyiso-vi-bulk-status-text').text(label || '正在处理…');
        }
        syncSelectionUI();
    }

    function runBulkWork($rowsOrList, worker) {
        var rows = Array.isArray($rowsOrList) ? $rowsOrList : $rowsOrList.toArray().map(function (el) { return $(el); });
        if (!rows.length || bulkBusy) return;
        var total = rows.length;
        var completed = 0;
        setBulkBusy(true, '正在处理 0 / ' + total + '…');

        rows.forEach(function ($row) {
            worker($row, function () {
                completed += 1;
                if (completed >= total) {
                    setBulkBusy(false);
                } else {
                    $('#variable_product_options .oyiso-vi-bulk-status-text').text('正在处理 ' + completed + ' / ' + total + '…');
                }
            });
        });
    }

    function applyBulkPrice($bar) {
        var $rows = getSelectedRows();
        if (!$rows.length || bulkBusy) return;

        var $regInput = $bar.find('.oyiso-vi-bulk-price[data-bulk-price="regular_price"]');
        var $saleInput = $bar.find('.oyiso-vi-bulk-price[data-bulk-price="sale_price"]');
        var regVal = String($regInput.val() || '').trim();
        var saleVal = String($saleInput.val() || '').trim();
        $regInput.removeClass('is-error');
        $saleInput.removeClass('is-error');
        removeInlineTips();

        if (!regVal && !saleVal) {
            showFloatingTip($regInput, '请输入常规价或销售价', 'oyiso-vi-price-error-tip', false, 2200);
            $regInput.trigger('focus');
            return;
        }
        if (regVal && !isValidPriceValue(regVal)) {
            $regInput.addClass('is-error');
            showFloatingTip($regInput, '常规价格式不正确', 'oyiso-vi-price-error-tip', false, 2600);
            return;
        }
        if (saleVal && !isValidPriceValue(saleVal)) {
            $saleInput.addClass('is-error');
            showFloatingTip($saleInput, '销售价格式不正确', 'oyiso-vi-price-error-tip', false, 2600);
            return;
        }
        if (regVal && saleVal && parsePriceValue(saleVal) >= parsePriceValue(regVal)) {
            $saleInput.addClass('is-error');
            showFloatingTip($saleInput, '销售价必须小于常规价', 'oyiso-vi-price-error-tip', false, 2600);
            return;
        }

        var tasks = [];
        $rows.each(function () {
            var $row = $(this);
            var $inlineReg = $row.find('.oyiso-vi-price[data-field="regular_price"]');
            var $inlineSale = $row.find('.oyiso-vi-price[data-field="sale_price"]');
            var effectiveReg = regVal || String($inlineReg.val() || '').trim();

            if (regVal) {
                tasks.push({ $row: $row, field: 'regular_price', value: regVal, $el: $inlineReg });
            }
            if (saleVal && effectiveReg && parsePriceValue(saleVal) < parsePriceValue(effectiveReg)) {
                tasks.push({ $row: $row, field: 'sale_price', value: saleVal, $el: $inlineSale });
            }
        });

        if (!tasks.length) {
            showFloatingTip($saleInput, '所选变体缺少有效常规价或常规价不高于销售价', 'oyiso-vi-price-error-tip', false, 2800);
            return;
        }

        $regInput.val('');
        $saleInput.val('');
        runBulkWork(tasks, function (task, done) {
            task.$el.val(task.value);
            if (task.field === 'regular_price') {
                task.$row.find('.oyiso-vi-price[data-field="sale_price"]').prop('disabled', false);
            }
            saveVariation(task.$row, task.field, task.value, task.$el, null, true, done);
        });
    }

    function applyBulkStock(nextStatus) {
        var $rows = getSelectedRows();
        if (!$rows.length || bulkBusy) return;
        runBulkWork($rows, function ($row, done) {
            var $btn = $row.find('.oyiso-vi-stock-btn');
            saveVariation($row, 'stock_status', nextStatus, $btn, function () {
                $btn.data('status', nextStatus).attr('data-status', nextStatus);
                $btn.find('.oyiso-vi-btn-text').text(STOCK_LABELS[nextStatus] || nextStatus);
                $btn.removeClass('oyiso-vi-green oyiso-vi-red oyiso-vi-orange').addClass(STOCK_CLASSES[nextStatus] || '');
            }, true, done);
        });
    }

    function applyBulkEnabled(nextEnabled) {
        var $rows = getSelectedRows();
        if (!$rows.length || bulkBusy) return;
        var flag = nextEnabled ? '1' : '0';
        runBulkWork($rows, function ($row, done) {
            var $btn = $row.find('.oyiso-vi-enabled-btn');
            saveVariation($row, 'enabled', flag, $btn, function () {
                $btn.data('status', flag).attr('data-status', flag);
                $btn.find('.oyiso-vi-btn-text').text(nextEnabled ? '启用' : '禁用');
                $btn.removeClass('oyiso-vi-green oyiso-vi-gray').addClass(nextEnabled ? 'oyiso-vi-green' : 'oyiso-vi-gray');
            }, true, done);
        });
    }

    function deleteVariationsByIds(ids, $rows, $errorAnchor) {
        if (!ids.length || bulkBusy) return;
        var wcVars = window.woocommerce_admin_meta_boxes_variations || {};
        var nonce = wcVars.delete_variations_nonce || '';
        var ajaxUrl = wcVars.ajax_url || config.ajaxurl;
        if (!nonce || !ajaxUrl) {
            showFloatingTip($errorAnchor || $('#variable_product_options .oyiso-vi-bulk-delete'), '当前环境不支持删除变体', 'oyiso-vi-price-error-tip', false, 2600);
            return;
        }

        var title = ids.length === 1 ? ('删除变体 #' + ids[0]) : ('删除 ' + ids.length + ' 个变体');
        var desc = ids.length === 1
            ? ('确定永久删除变体 #' + ids[0] + ' 吗？此操作不可撤销。')
            : ('确定永久删除已选的 ' + ids.length + ' 个变体吗？此操作不可撤销。');
        var confirmPromise = (window.oyisoWcModals && typeof window.oyisoWcModals.confirm === 'function')
            ? window.oyisoWcModals.confirm({ title: title, description: desc, confirmLabel: '确定删除', danger: true })
            : Promise.resolve(window.confirm(desc));

        confirmPromise.then(function (accepted) {
            if (!accepted) return;

            setBulkBusy(true, ids.length === 1 ? ('正在删除 #' + ids[0] + '…') : ('正在删除 ' + ids.length + ' 个变体…'));
            $.ajax({
                url: ajaxUrl,
                type: 'POST',
                data: {
                    action: 'woocommerce_remove_variations',
                    variation_ids: ids,
                    security: nonce,
                },
                success: function () {
                    ids.forEach(function (id) { selectedVariationIds.delete(String(id)); });
                    $rows.remove();
                    var $wrapper = $('#variable_product_options .woocommerce_variations');
                    var prevTotal = parseInt($wrapper.attr('data-total'), 10);
                    if (!isNaN(prevTotal)) {
                        var nextTotal = Math.max(0, prevTotal - ids.length);
                        $wrapper.attr('data-total', nextTotal);
                        $('#variable_product_options .displaying-num').each(function () {
                            var text = $(this).text();
                            $(this).text(text.replace(/\d+/, String(nextTotal)));
                        });
                    }
                    $('#woocommerce-product-data').trigger('woocommerce_variations_removed');
                    var $pageSelector = $('#variable_product_options .variations-pagenav .page-selector');
                    if ($pageSelector.length && window.wc_meta_boxes_product_variations_pagenav && typeof window.wc_meta_boxes_product_variations_pagenav.go_to_page === 'function') {
                        var currentPage = parseInt($wrapper.attr('data-page'), 10) || 1;
                        var perPage = parseInt(wcVars.variations_per_page, 10) || 15;
                        var nextTotal = parseInt($wrapper.attr('data-total'), 10) || 0;
                        var totalPages = Math.max(1, Math.ceil(nextTotal / perPage));
                        window.wc_meta_boxes_product_variations_pagenav.go_to_page(Math.min(currentPage, totalPages), -1);
                    }
                },
                error: function () {
                    showFloatingTip($errorAnchor || $('#variable_product_options .oyiso-vi-bulk-delete'), '删除失败，请重试', 'oyiso-vi-price-error-tip', false, 3000);
                },
                complete: function () {
                    setBulkBusy(false);
                },
            });
        });
    }

    function applyBulkDelete() {
        var $rows = getSelectedRows();
        if (!$rows.length || bulkBusy) return;
        var ids = $rows.map(function () { return parseInt(getRowId($(this)), 10); }).get().filter(function (id) { return id > 0; });
        if (!ids.length) return;
        deleteVariationsByIds(ids, $rows, $('#variable_product_options .oyiso-vi-bulk-delete'));
    }

    function mountBulkBar() {
        var $container = $('#variable_product_options');
        var $anchor = $container.find('.woocommerce_variations').first();
        if (!$anchor.length) {
            $anchor = $container.find('.woocommerce_variation').first();
        }
        if (!$anchor.length) return;

        var $existing = $container.find('.oyiso-vi-bulk-bar').first();
        if (!$existing.length) {
            var $bar = $(
                '<div class="oyiso-vi-bulk-bar" hidden>' +
                    '<div class="oyiso-vi-bulk-left">' +
                        '<label class="oyiso-vi-bulk-label">' +
                            '<button type="button" role="checkbox" aria-checked="false" class="oyiso-vi-checkbox oyiso-vi-select-all" aria-label="全选当前页变体">' + ICON_CHECK + ICON_MINUS + '</button>' +
                            '<span class="oyiso-vi-bulk-count">全选</span>' +
                        '</label>' +
                        '<button type="button" class="oyiso-vi-bulk-clear" hidden>取消</button>' +
                    '</div>' +
                    '<span class="oyiso-vi-bulk-title" hidden>批量工具</span>' +
                    '<div class="oyiso-vi-bulk-status" hidden><span class="oyiso-vi-bulk-spinner" aria-hidden="true"></span><span class="oyiso-vi-bulk-status-text">正在处理…</span></div>' +
                    '<div class="oyiso-vi-bulk-global" hidden>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-sku-global" aria-haspopup="listbox" aria-expanded="false"><span>SKU</span>' + ICON_CHEVRON + '</button>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-cover-global" aria-haspopup="listbox" aria-expanded="false"><span>封面</span>' + ICON_CHEVRON + '</button>' +
                    '</div>' +
                    '<div class="oyiso-vi-bulk-actions" hidden>' +
                        '<span class="oyiso-vi-bulk-group">' +
                            '<input type="text" inputmode="decimal" class="oyiso-vi-bulk-price" data-bulk-price="regular_price" placeholder="常规价" aria-label="批量设置常规价">' +
                            '<input type="text" inputmode="decimal" class="oyiso-vi-bulk-price" data-bulk-price="sale_price" placeholder="销售价" aria-label="批量设置销售价">' +
                            '<button type="button" class="oyiso-vi-bulk-btn is-primary oyiso-vi-bulk-apply-price">设价</button>' +
                        '</span>' +
                        '<span class="oyiso-vi-bulk-sep" aria-hidden="true"></span>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-stock" aria-haspopup="listbox" aria-expanded="false"><span>库存</span>' + ICON_CHEVRON + '</button>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-enabled" aria-haspopup="listbox" aria-expanded="false"><span>状态</span>' + ICON_CHEVRON + '</button>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-sku-selected" aria-haspopup="listbox" aria-expanded="false"><span>SKU</span>' + ICON_CHEVRON + '</button>' +
                        '<button type="button" class="oyiso-vi-bulk-btn oyiso-vi-bulk-cover" aria-haspopup="listbox" aria-expanded="false"><span>封面</span>' + ICON_CHEVRON + '</button>' +
                        '<button type="button" class="oyiso-vi-bulk-btn is-danger oyiso-vi-bulk-delete">' + ICON_TRASH + '<span>删除</span></button>' +
                    '</div>' +
                '</div>'
            );
            $anchor.before($bar);

            $bar.find('.oyiso-vi-select-all').on('click', function (e) {
                e.preventDefault();
                if (bulkBusy) return;
                var $rows = getAllVariationRows();
                var allIds = $rows.map(function () { return getRowId($(this)); }).get().filter(Boolean);
                var allChecked = allIds.length > 0 && allIds.every(function (id) { return selectedVariationIds.has(id); });
                if (allChecked) {
                    selectedVariationIds.clear();
                } else {
                    allIds.forEach(function (id) { selectedVariationIds.add(id); });
                }
                syncSelectionUI();
            });

            $bar.find('.oyiso-vi-bulk-clear').on('click', function () {
                if (bulkBusy) return;
                selectedVariationIds.clear();
                lastCheckedVariationId = '';
                syncSelectionUI();
            });

            $bar.find('.oyiso-vi-bulk-apply-price').on('click', function () {
                applyBulkPrice($bar);
            });

            $bar.find('.oyiso-vi-bulk-price').on('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    applyBulkPrice($bar);
                }
            }).on('input', function () {
                $(this).removeClass('is-error');
            });

            $bar.find('.oyiso-vi-bulk-stock').on('click', function (e) {
                e.stopPropagation();
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    minWidth: 132,
                    items: [
                        { value: 'instock', label: '设为有货', dotColor: '#10b981' },
                        { value: 'outofstock', label: '设为无货', dotColor: '#f43f5e' },
                        { value: 'onbackorder', label: '设为预售', dotColor: '#f59e0b' },
                    ],
                    onSelect: function (item) { applyBulkStock(item.value); },
                });
            });

            $bar.find('.oyiso-vi-bulk-enabled').on('click', function (e) {
                e.stopPropagation();
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    minWidth: 132,
                    items: [
                        { value: '1', label: '批量启用', dotColor: '#10b981' },
                        { value: '0', label: '批量禁用', dotColor: '#76829a' },
                    ],
                    onSelect: function (item) { applyBulkEnabled(item.value === '1'); },
                });
            });

            $bar.find('.oyiso-vi-bulk-sku-global').on('click', function (e) {
                e.stopPropagation();
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    align: 'end',
                    minWidth: 152,
                    items: [
                        { value: 'all', label: '生成全部 SKU' },
                        { value: 'missing', label: '补全缺失 SKU' },
                        { value: 'clear', label: '清除全部 SKU', danger: true },
                    ],
                    onSelect: function (item) {
                        openBulkSkuAction(item.value, []);
                    },
                });
            });

            $bar.find('.oyiso-vi-bulk-cover-global').on('click', function (e) {
                e.stopPropagation();
                var coverItems = [];
                if (typeof window.oyisoOpenVariationImageMatch === 'function') {
                    coverItems.push({ value: 'match', label: '匹配变体封面' });
                }
                coverItems.push({ value: 'clear_covers', label: '清除全部封面', danger: true });
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    align: 'end',
                    minWidth: 152,
                    items: coverItems,
                    onSelect: function (item) {
                        if (item.value === 'match') {
                            if (typeof window.oyisoOpenVariationImageMatch === 'function') {
                                window.oyisoOpenVariationImageMatch();
                            }
                        } else if (item.value === 'clear_covers') {
                            openBulkSkuAction('clear_covers', []);
                        }
                    },
                });
            });

            $bar.find('.oyiso-vi-bulk-sku-selected').on('click', function (e) {
                e.stopPropagation();
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    align: 'end',
                    minWidth: 152,
                    items: [
                        { value: 'all', label: '生成所选 SKU' },
                        { value: 'missing', label: '补全所选 SKU' },
                        { value: 'clear', label: '清除所选 SKU', danger: true },
                    ],
                    onSelect: function (item) {
                        var $rows = getSelectedRows();
                        var ids = $rows.map(function () { return parseInt(getRowId($(this)), 10); }).get().filter(function (id) { return id > 0; });
                        if (!ids.length) return;
                        openBulkSkuAction(item.value, ids);
                    },
                });
            });

            $bar.find('.oyiso-vi-bulk-cover').on('click', function (e) {
                e.stopPropagation();
                openPopoverMenu({
                    $trigger: $(this),
                    searchable: false,
                    minWidth: 148,
                    items: [
                        { value: 'set', label: '批量设置封面' },
                        { value: 'clear', label: '批量清除封面', danger: true },
                    ],
                    onSelect: function (item) {
                        var $rows = getSelectedRows();
                        if (!$rows.length) return;
                        if (item.value === 'set') {
                            var selectedIds = $rows.map(function () { return parseInt(getRowId($(this)), 10); }).get().filter(function (id) { return id > 0; });
                            if (typeof window.oyisoOpenVariationImageMatch === 'function' && window.oyisoOpenVariationImageMatch({ variationIds: selectedIds })) {
                                return;
                            }
                            if (!window.wp || !window.wp.media) return;
                            batchMediaTargets = $rows.toArray().map(function (el) { return $(el); });
                            mediaTarget = null;
                            getSharedMediaFrame().open();
                        } else if (item.value === 'clear') {
                            runBulkWork($rows, function ($row, done) {
                                clearCoverOnVariation($row, done);
                            });
                        }
                    },
                });
            });

            $bar.find('.oyiso-vi-bulk-delete').on('click', function () {
                applyBulkDelete();
            });
        }

        syncSelectionUI();
    }

    // 初始化所有已有变体
    function initAll() {
        rememberNativeGalleries($('#variable_product_options'));
        if (enableInline) {
            $('#variable_product_options .woocommerce_variation').each(function () {
                initVariation($(this));
            });
        }
        if (enableInline || enableBulkActions) {
            mountBulkBar();
        }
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

                if (enableInline) {
                    // Capture-phase UX hooks: unified AlertDialog remove, popover sort order, Expand/Close chevron sync
                    $container[0].addEventListener('click', function (e) {
                        var target = e.target;
                        if (!target || typeof target.closest !== 'function') return;

                        var expandBtn = target.closest('.expand_all');
                        if (expandBtn) {
                            $container.find('.woocommerce_variation.oyiso-vi-enhanced').removeClass('closed').addClass('open');
                            return;
                        }
                        var closeBtn = target.closest('.close_all');
                        if (closeBtn) {
                            $container.find('.woocommerce_variation.oyiso-vi-enhanced').removeClass('open').addClass('closed');
                            return;
                        }

                        var sortEl = target.closest('.woocommerce_variation.oyiso-vi-enhanced > h3 > .sort');
                        if (sortEl) {
                            var $sort = $(sortEl);
                            var origin = $sort.data('oyisoDragOrigin');
                            $sort.removeData('oyisoDragOrigin');
                            var moved = origin && (Math.abs((e.clientX || 0) - origin.x) > 5 || Math.abs((e.clientY || 0) - origin.y) > 5);
                            e.preventDefault();
                            e.stopPropagation();
                            if (!moved) {
                                openSortOrderPopover($sort, $sort.closest('.woocommerce_variation'));
                            }
                            return;
                        }

                        var removeEl = target.closest('.woocommerce_variation.oyiso-vi-enhanced > h3 > a.remove_variation.delete');
                        if (removeEl) {
                            var wcVars = window.woocommerce_admin_meta_boxes_variations || {};
                            var hasUnifiedConfirm = window.oyisoWcModals && typeof window.oyisoWcModals.confirm === 'function';
                            var $remove = $(removeEl);
                            var $row = $remove.closest('.woocommerce_variation');
                            var vid = parseInt($remove.attr('rel') || getRowId($row), 10) || 0;
                            if (hasUnifiedConfirm && vid > 0 && wcVars.delete_variations_nonce) {
                                e.preventDefault();
                                e.stopPropagation();
                                deleteVariationsByIds([vid], $row, $remove);
                            }
                        }
                    }, true);
                }
            }
            $('#woocommerce-product-data').on('woocommerce_variations_loaded', initAll);
            $('#woocommerce-product-data').on('woocommerce_variations_removed', syncSelectionUI);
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
                var $row = coverVariationRow(item.variation_id);
                if ($row.length) {
                    $row.find('input[name^="variable_sku"]').val(item.sku || '');
                }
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
            variationIds: Array.isArray(options.variationIds) ? options.variationIds : [],
            hasSku: !!options.hasSku,
            attrValues: options.attrValues || [],
            config: config,
            bridge: skuModalBridge,
        });
    }

    function openBulkSkuAction(mode, variationIds) {
        var ids = Array.isArray(variationIds) ? variationIds.filter(function (id) { return Number(id) > 0; }) : [];
        var scoped = ids.length > 0;
        var title = '';
        var message = '';

        if (mode === 'clear_covers') {
            title = '清除全部变体封面';
            message = '确认清除当前产品全部变体的独立封面？清除后立即保存。';
        } else if (mode === 'clear') {
            title = scoped ? ('清除所选 SKU (' + ids.length + ')') : '清除全部 SKU';
            message = scoped
                ? ('确认清除已选 ' + ids.length + ' 个变体的 SKU？此操作不可撤销。')
                : '确认清除全部变体 SKU？此操作不可撤销。';
        } else if (mode === 'all') {
            title = scoped ? ('生成所选 SKU (' + ids.length + ')') : '生成全部 SKU';
            message = scoped
                ? ('确认为已选 ' + ids.length + ' 个变体重新生成 SKU？已有 SKU 将被覆盖。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。')
                : '确认重新生成全部变体 SKU？已有 SKU 将被覆盖。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。';
        } else {
            title = scoped ? ('补全所选 SKU (' + ids.length + ')') : '补全缺失 SKU';
            message = scoped
                ? ('确认为已选 ' + ids.length + ' 个变体补全缺失 SKU？已有 SKU 的变体会跳过。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。')
                : '确认补全缺失的变体 SKU？已有 SKU 的变体会跳过。\n规则：SKU = 前缀 + 属性值，可选择按单词首字母缩写。';
        }

        openSkuModal({
            title: title,
            message: message,
            mode: mode,
            variationId: 0,
            variationIds: ids,
            hasSku: false,
            attrValues: [],
        });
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
