(function ($) {
    'use strict';

    $(document).on('input change', '[data-oyiso-color-picker]', function () {
        var targetId = $(this).attr('data-oyiso-color-picker');
        if (!targetId) return;
        $('#' + targetId).val($(this).val());
    });

    $(document).on('input change', '#oyiso_swatch_color, #oyiso_swatch_color_secondary', function () {
        var val = String($(this).val() || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
            $('[data-oyiso-color-picker="' + this.id + '"]').val(val);
        }
    });

    $(document).on('click', '[data-oyiso-swatch-upload]', function (e) {
        e.preventDefault();
        var $wrap = $(this).closest('.oyiso-swatch-image-field');
        var frame = wp.media({
            title: '选择属性色块图片',
            button: { text: '使用此图片' },
            multiple: false,
            library: { type: 'image' }
        });

        frame.on('select', function () {
            var attachment = frame.state().get('selection').first().toJSON();
            if (!attachment || !attachment.id) return;
            var url = (attachment.sizes && attachment.sizes.thumbnail && attachment.sizes.thumbnail.url) || attachment.url;
            $wrap.find('input[name="oyiso_swatch_image"]').val(attachment.id);
            var $img = $('<img>', { src: String(url || ''), alt: '' }).css({
                width: '100%',
                height: '100%',
                objectFit: 'cover'
            });
            $wrap.find('[data-oyiso-swatch-preview]').empty().append($img);
            $wrap.find('[data-oyiso-swatch-remove]').show();
        });

        frame.open();
    });

    $(document).on('click', '[data-oyiso-swatch-remove]', function (e) {
        e.preventDefault();
        var $wrap = $(this).closest('.oyiso-swatch-image-field');
        $wrap.find('input[name="oyiso_swatch_image"]').val('');
        $wrap.find('[data-oyiso-swatch-preview]').empty();
        $(this).hide();
    });

    // Reset custom swatch fields after WordPress AJAX-creates a new attribute term on edit-tags.php
    $(document).ajaxSuccess(function (_event, xhr, settings) {
        if (!settings || typeof settings.data !== 'string') return;
        if (settings.data.indexOf('action=add-tag') === -1) return;
        if (xhr && typeof xhr.responseText === 'string' && xhr.responseText.indexOf('<wp_error') !== -1) return;

        var $form = $('#addtag');
        if (!$form.length) return;
        $form.find('input[name="oyiso_swatch_image"]').val('');
        $form.find('[data-oyiso-swatch-preview]').empty();
        $form.find('[data-oyiso-swatch-remove]').hide();
        $form.find('#oyiso_swatch_color, #oyiso_swatch_color_secondary').val('');
        $form.find('[data-oyiso-color-picker="oyiso_swatch_color"]').val('#111827');
        $form.find('[data-oyiso-color-picker="oyiso_swatch_color_secondary"]').val('#e5e7eb');
    });
})(jQuery);
