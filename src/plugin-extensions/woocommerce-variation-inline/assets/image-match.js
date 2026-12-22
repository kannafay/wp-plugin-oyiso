(function ($) {
    'use strict';

    const config = window.oyisoVariationImageMatch;
    if (!config) return;

    $(function () {
        const galleryStateKey = 'oyisoViSavedGalleryIds';

        function galleryState(value) {
            return String(value || '').split(',').filter(Boolean).map(Number).join(',');
        }

        function rememberNativeGalleries(saved) {
            $('#variable_product_options .woocommerce_variation').each(function () {
                const $row = $(this);
                const $input = $row.find('.wc-variation-gallery-image-ids');
                if (!$input.length) return;
                if ($input.data(galleryStateKey) === undefined || (saved === true && !$row.hasClass('variation-needs-update'))) {
                    $input.data(galleryStateKey, galleryState($input.val()));
                }
            });
        }

        function mountButton() {
            if (config.hideStandaloneButton) {
                $('#variable_product_options .oyiso-vim-launch').remove();
                return;
            }
            const $anchor = $('#variable_product_options .toolbar-top .add_variation_manually');
            if ($anchor.length && !$('#variable_product_options .oyiso-vim-launch').length) {
                $('<button type="button" class="button oyiso-vim-launch">匹配变体封面</button>').insertAfter($anchor);
            }
        }

        function getGalleryIds() {
            return [...new Set($('#product_images_container .product_images > li.image').map(function () {
                if ($(this).hasClass('video') || $(this).attr('data-media_type') === 'video') return null;
                return Number($(this).attr('data-attachment_id')) || null;
            }).get())];
        }

        function variationRow(id) {
            return $('#variable_product_options .woocommerce_variation').filter(function () {
                return Number($(this).find('.variable_post_id').val()) === Number(id);
            });
        }

        function isNativeCoverChanged(row) {
            const $variation = variationRow(row.id);
            if (!$variation.length) return false;
            if (Number($variation.find('.upload_image_id').val() || 0) !== row.current_image_id) return true;
            const $gallery = $variation.find('.wc-variation-gallery-image-ids');
            if ($gallery.length) {
                const saved = $gallery.data(galleryStateKey);
                return galleryState($gallery.val()) !== (saved === undefined ? row.current_gallery_ids.join(',') : saved);
            }
            return false;
        }

        // Patch the existing gallery field in place so WC's delegated controls,
        // sortable list and Oyiso's image listeners remain attached.
        function syncCover(result) {
            const $row = variationRow(result.variation_id);
            if (!$row.length) return;
            const $gallery = $row.find('.wc-variation-gallery-field');
            const $input = $gallery.find('.wc-variation-gallery-image-ids');
            const $rendered = $('<div>').append($.parseHTML(result.gallery_html || '', document, false)).find('.wc-variation-gallery-field').first();
            if ($gallery.length && $rendered.length) {
                $gallery.find('.wc-variation-gallery-field__hero').empty().append($rendered.find('.wc-variation-gallery-field__hero').contents()).attr('data-active-index', '0');
                const $thumbs = $gallery.find('.wc-variation-gallery-field__thumbs');
                $thumbs.empty().append($rendered.find('.wc-variation-gallery-field__thumbs').children());
                if ($.fn.sortable && $thumbs.data('ui-sortable')) $thumbs.sortable('refresh');
                $gallery.removeClass('is-empty');
                $gallery.find('.wc-variation-gallery-field__count').text($rendered.find('.wc-variation-gallery-field__count').text());
                $gallery.find('.wc-variation-gallery-field__hint').prop('hidden', false);
                $input.val($rendered.find('.wc-variation-gallery-image-ids').val());
            } else if ($input.length) {
                const previous = String($input.val() || '').split(',').filter(Boolean).map(Number);
                const ownedCover = Number($row.find('.upload_image_id').val() || 0);
                const extras = previous[0] === ownedCover ? previous.slice(1) : previous;
                const ids = [...new Set(Array.isArray(result.gallery_ids) ? result.gallery_ids : [result.image_id, ...extras])];
                $input.val(ids.join(','));

                const labels = window.wcVariationGalleryL10n || {};
                const $thumbs = $gallery.find('.wc-variation-gallery-field__thumbs');
                const $previousThumbs = $thumbs.children('.wc-variation-gallery-thumb').detach();
                ids.forEach(function (id) {
                    let $thumb = $previousThumbs.filter(function () { return Number($(this).attr('data-attachment_id')) === id; }).first();
                    if (!$thumb.length) {
                        const $button = $('<button type="button" class="wc-variation-gallery-thumb__button">')
                            .attr('aria-label', (labels.thumbLabel || 'Show gallery image %d').replace('%d', id));
                        if (id === result.image_id && result.url) $('<img>').attr({ src: result.url, alt: '' }).appendTo($button);
                        else $('<span class="dashicons dashicons-format-image" aria-hidden="true">').appendTo($button);
                        const $remove = $('<button type="button" class="wc-variation-gallery-thumb__remove">')
                            .attr('aria-label', labels.removeLabel || 'Remove image')
                            .append('<span class="dashicons dashicons-no-alt" aria-hidden="true"></span>');
                        $thumb = $('<li class="wc-variation-gallery-thumb">').attr('data-attachment_id', id).append($button, $remove);
                    }
                    $thumb.appendTo($thumbs);
                });
                $gallery.toggleClass('is-empty', !ids.length);
                $gallery.find('.wc-variation-gallery-field__hint').prop('hidden', !ids.length);
                $gallery.find('.wc-variation-gallery-field__count').text(
                    (labels[ids.length === 1 ? 'countSingular' : 'countPlural'] || '%d').replace('%d', ids.length)
                );
                if ($.fn.sortable && $thumbs.data('ui-sortable')) $thumbs.sortable('refresh');
                $thumbs.find('.wc-variation-gallery-thumb__button').first().trigger('click');
            }
            $row.find('.upload_image_id').val(result.image_id);
            $row.find('.upload_image_button').addClass('remove').find('img').attr('src', result.url);
            $row.find('.oyiso-vi-thumb').addClass('oyiso-vi-thumb-has-image').data('image-id', result.image_id).find('img').attr('src', result.url);
            if ($input.length) $input.data(galleryStateKey, galleryState($input.val()));
        }

        function lockEditor(locked) {
            if (locked) {
                $('#variable_product_options :input:not(:disabled)').attr('data-oyiso-vim-locked', '1').prop('disabled', true);
            } else {
                $('#variable_product_options [data-oyiso-vim-locked]').prop('disabled', false).removeAttr('data-oyiso-vim-locked');
            }
        }

        const bridge = {
            getProductId: function () {
                return Number($('#post_ID').val() || 0);
            },
            getGalleryIds: getGalleryIds,
            isNativeCoverChanged: isNativeCoverChanged,
            hasActiveInlineEdit: function () {
                return $('#variable_product_options .oyiso-vi-saving, #variable_product_options [data-inline-value]').length > 0;
            },
            syncCover: syncCover,
            lockEditor: lockEditor,
        };

        function openImageMatchModal(options) {
            if (!window.oyisoWcModals || typeof window.oyisoWcModals.openImageMatch !== 'function') {
                return false;
            }
            const variationIds = Array.isArray(options && options.variationIds)
                ? options.variationIds.map(Number).filter(function (id) { return id > 0; })
                : [];
            window.oyisoWcModals.openImageMatch({
                config: config,
                bridge: bridge,
                variationIds: variationIds.length ? variationIds : null,
            });
            return true;
        }

        window.oyisoOpenVariationImageMatch = openImageMatchModal;

        $(document).on('click', '.oyiso-vim-launch', function () {
            openImageMatchModal();
        });

        mountButton();
        rememberNativeGalleries();
        $('#woocommerce-product-data').on('woocommerce_variations_loaded', rememberNativeGalleries);
        $('#woocommerce-product-data').on('woocommerce_variations_saved', function () { rememberNativeGalleries(true); });
        $('#variable_product_options').on('woocommerce_variations_added', rememberNativeGalleries);

        const container = document.getElementById('variable_product_options');
        if (container) {
            new MutationObserver(function () {
                mountButton();
                rememberNativeGalleries();
            }).observe(container, { childList: true, subtree: true });
        }
    });
})(jQuery);
