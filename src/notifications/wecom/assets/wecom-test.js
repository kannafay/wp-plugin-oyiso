(function ($) {
    'use strict';

    $(function () {
        var config = window.oyisoWeComTest || {};
        var webhookWrapperSelector = '[data-setting-group="wecom_webhooks"]';
        var initializedItems = new WeakSet();

        function updateChannelStatus($item) {
            var $input = $item.find('input[name$="[enabled]"]').first();
            var $status = $item.find('[data-oyiso-channel-status]').first();
            if (!$input.length || !$status.length) {
                return;
            }

            var isEnabled = String($input.val()) === '1';
            var statusText = isEnabled ? '已启用' : '未启用';
            var statusClass = isEnabled ? 'is-enabled' : 'is-disabled';
            $status.addClass('oyiso-wecom-channel-status').attr('aria-live', 'polite');

            if (!$status.hasClass(statusClass) || $status.text() !== statusText) {
                $status
                    .removeClass('is-enabled is-disabled')
                    .addClass(statusClass)
                    .text(statusText);
            }
        }

        function updateAllChannelStatuses() {
            $(webhookWrapperSelector)
                .children('.oyiso-setting-group-item')
                .each(function () {
                    initializedItems.add(this);
                    updateChannelStatus($(this));
                });
        }

        function resetTransientTestState($item) {
            $item.find('.oyiso-wecom-test-button')
                .prop('disabled', false)
                .text('发送测试消息');
            $item.find('.oyiso-wecom-test-status')
                .removeClass('is-success is-error')
                .empty();
        }

        function initializeAddedItems(node) {
            var $node = $(node);
            var $items = $node.is('.oyiso-setting-group-item')
                ? $node
                : $node.find('.oyiso-setting-group-item');

            $items.each(function () {
                if (initializedItems.has(this)) {
                    return;
                }

                initializedItems.add(this);
                resetTransientTestState($(this));
                updateChannelStatus($(this));
            });
        }

        function setStatus($status, type, message) {
            $status
                .removeClass('is-success is-error')
                .addClass(type === 'success' ? 'is-success' : 'is-error')
                .text(message || '');
        }

        function responseMessage(response, fallback) {
            return response && response.data && response.data.message
                ? response.data.message
                : fallback;
        }

        updateAllChannelStatuses();

        $(document).on(
            'change',
            webhookWrapperSelector + ' input[name$="[enabled]"]',
            function () {
                updateChannelStatus($(this).closest('.oyiso-setting-group-item'));
            }
        );

        var settingsForm = document.getElementById('oyiso-settings-form');

        if (settingsForm && window.MutationObserver) {
            var observer = new MutationObserver(function (mutations) {
                mutations.forEach(function (mutation) {
                    mutation.addedNodes.forEach(function (node) {
                        if (node.nodeType === 1) {
                            initializeAddedItems(node);
                        }
                    });
                });
            });

            observer.observe(settingsForm, {
                childList: true,
                subtree: true
            });
        }

        $(document).on('click', '.oyiso-wecom-test-button', function () {
            var $button = $(this);
            var $item = $button.closest('.oyiso-setting-group-item');
            var $status = $item.find('.oyiso-wecom-test-status').first();
            var $key = $item.find('input[name$="[wecom_webhook_key]"]').first();
            var key = $.trim($key.val() || '');
            var originalText = $button.text();

            if (!key) {
                setStatus($status, 'error', '请先填写 Webhook Key。');
                return;
            }

            $button.prop('disabled', true).text('发送中…');
            $status.removeClass('is-success is-error').empty();

            $.post(config.ajaxUrl, {
                action: 'oyiso_test_wecom_webhook',
                nonce: config.nonce,
                key: key
            })
                .done(function (response) {
                    if (response && response.success) {
                        setStatus($status, 'success', responseMessage(response, '测试消息已发送。'));
                        return;
                    }

                    setStatus($status, 'error', responseMessage(response, '测试发送失败。'));
                })
                .fail(function (xhr) {
                    setStatus($status, 'error', responseMessage(xhr.responseJSON, '测试发送失败。'));
                })
                .always(function () {
                    $button.prop('disabled', false).text(originalText);
                });
        });
    });
}(jQuery));
