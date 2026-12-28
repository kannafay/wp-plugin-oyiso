<?php

defined('ABSPATH') || exit;

if (!function_exists('oyiso_summarize_tg_test_results')) {
    /**
     * @param array<int, array<string, mixed>> $results
     * @return array{status:string,message:string,total_count:int,success_count:int,failure_count:int,results:array<int, array<string, mixed>>}
     */
    function oyiso_summarize_tg_test_results(array $results): array {
        $totalCount = count($results);
        $successCount = count(array_filter($results, static function (array $item): bool {
            return !empty($item['success']);
        }));
        $failureCount = $totalCount - $successCount;

        if ($totalCount === 1) {
            $first = $results[0] ?? [];
            if ($successCount === 1) {
                $status = 'success';
                $message = '测试消息已发送。';
            } else {
                $status = 'failed';
                $detail = is_scalar($first['message'] ?? null) ? trim((string) $first['message']) : '';
                $message = $detail !== '' ? '发送失败：' . $detail : '测试消息发送失败。';
            }
        } elseif ($totalCount > 0 && $successCount === $totalCount) {
            $status = 'success';
            $message = sprintf('测试成功：%1$d/%2$d 个接收者发送成功', $successCount, $totalCount);
        } elseif ($successCount > 0) {
            $status = 'partial';
            $message = sprintf(
                '测试部分成功：%1$d/%2$d 个接收者发送成功，%3$d 个失败',
                $successCount,
                $totalCount,
                $failureCount
            );
        } else {
            $status = 'failed';
            $message = sprintf('测试失败：0/%d 个接收者发送成功', $totalCount);
        }

        return [
            'status' => $status,
            'message' => $message,
            'total_count' => $totalCount,
            'success_count' => $successCount,
            'failure_count' => $failureCount,
            'results' => $results,
        ];
    }
}

if (!function_exists('oyiso_get_order_shipped_status_options')) {
    /** @return array<string, string> */
    function oyiso_get_order_shipped_status_options(): array
    {
        if (!function_exists('wc_get_order_statuses')) {
            return ['completed' => 'completed'];
        }
        $exclude = ['pending', 'processing', 'cancelled', 'refunded', 'failed', 'checkout-draft'];
        $statuses = [];
        foreach (wc_get_order_statuses() as $key => $label) {
            $slug = str_replace('wc-', '', (string) $key);
            if (!in_array($slug, $exclude, true)) {
                $statuses[$slug] = $slug;
            }
        }
        return $statuses !== [] ? $statuses : ['completed' => 'completed'];
    }
}

/**
 * 多渠道事件通知配置字段（企业微信 / Telegram）
 *
 * @return list<array<string, mixed>>
 */
function oyiso_telegram_notify_get_fields(): array
{
    return [
        [
            'id' => 'woo_notify',
            'type' => 'switcher',
            'title' => '事件通知',
            'label' => '通过已启用渠道推送订单与购物车事件通知。',
            'default' => false,
        ],
        [
            'type' => 'fieldset',
            'title' => '事件通知配置',
            'dependency' => ['woo_notify', '==', true],
            'fields' => [
                [
                    'id'          => 'woo_notify_selected_channels',
                    'type'        => 'widget',
                    'widget'      => 'notify-channel-picker',
                    'title'       => '推送渠道',
                    'default'     => 'oyiso_get_event_selected_channels_default',
                    'sanitize'    => 'oyiso_sanitize_selected_notify_channel_ids',
                    'widget_data' => 'oyiso_get_notify_channel_picker_widget_data',
                ],
                [
                    'id' => 'woo_notify_options',
                    'type' => 'tabbed',
                    'title' => '通知事件',
                    'tabs' => [
                        [
                            'title' => '订单',
                            'icon' => 'fa fa-bell',
                            'fields' => [
                                [
                                    'id' => 'woo_new_order',
                                    'type' => 'switcher',
                                    'title' => '新订单通知',
                                    'label' => '新订单生成时推送订单摘要至已启用渠道。',
                                    'default' => true,
                                ],
                                [
                                    'id' => 'woo_order_shipped',
                                    'type' => 'switcher',
                                    'title' => '发货通知',
                                    'label' => '订单触发发货事件时推送物流信息至已启用渠道。',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_order_shipped_channel',
                                    'type' => 'tabbed',
                                    'title' => '触发方式',
                                    'default' => 'status',
                                    'dependency' => ['woo_order_shipped', '==', true],
                                    'tabs' => [
                                        [
                                            'value' => 'status',
                                            'title' => '官方（状态变更）',
                                            'desc' => '订单状态变为指定状态时触发，仅一次。',
                                            'fields' => [
                                                [
                                                    'id' => 'woo_order_shipped_status',
                                                    'type' => 'select',
                                                    'title' => '发货状态',
                                                    'multiple' => true,
                                                    'refreshable' => true,
                                                    'chosen' => true,
                                                    'desc' => '选择触发发货通知的订单状态，支持多选（如已完成、部分发货等）。',
                                                    'options' => 'oyiso_get_order_shipped_status_options',
                                                    'default' => ['completed'],
                                                ],
                                            ],
                                        ],
                                        [
                                            'value' => 'ast',
                                            'title' => 'AST（物流追踪）',
                                            'desc' => '每次添加追踪号时触发，支持多次发货。' . (
                                                !class_exists('AST_Pro_Actions') && !function_exists('wc_advanced_shipment_tracking')
                                                    ? '<br><span style="color:#d63638;font-weight:600;">⚠ 未检测到 AST 插件，选择此方式发货通知将不会生效。</span>'
                                                    : ''
                                            ),
                                            'fields' => [],
                                        ],
                                    ],
                                ],
                                [
                                    'id' => 'woo_order_status_change',
                                    'type' => 'switcher',
                                    'title' => '订单状态变更通知',
                                    'label' => '订单状态流转时实时推送变更通知。',
                                    'default' => false,
                                ],
                            ],
                        ],
                        [
                            'title' => '购物车',
                            'icon' => 'fa fa-shopping-cart',
                            'fields' => [
                                [
                                    'id' => 'woo_add_to_cart',
                                    'type' => 'switcher',
                                    'title' => '加入购物车通知',
                                    'label' => '访客将商品加入购物车时推送通知。',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_remove_from_cart',
                                    'type' => 'switcher',
                                    'title' => '移出购物车通知',
                                    'label' => '访客将商品移出购物车时推送通知。',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_cart_quantity_increase',
                                    'type' => 'switcher',
                                    'title' => '购物车加量通知',
                                    'label' => '访客调增购物车商品数量时推送通知。',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_cart_quantity_decrease',
                                    'type' => 'switcher',
                                    'title' => '购物车减量通知',
                                    'label' => '访客调减购物车商品数量时推送通知。',
                                    'default' => false,
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ],
    ];
}

add_action('admin_enqueue_scripts', function ($hook) {
    if (!oyiso_is_settings_page_hook($hook)) {
        return;
    }

    wp_localize_script('oyiso-settings', 'oyisoTgTest', [
        'ajaxUrl' => admin_url('admin-ajax.php'),
        'nonce'   => wp_create_nonce('oyiso_tg_test_message'),
        'labels'  => [
            'sending' => '发送中…',
            'success' => '测试消息已发送',
            'error'   => '发送失败',
            'unsaved' => '当前 Token 或 Chat ID 尚未保存，请先保存设置后再测试。',
            'recipientSuccess' => '发送成功',
        ],
    ]);
}, 25);

add_action('wp_ajax_oyiso_tg_test_message', function () {
    check_ajax_referer('oyiso_tg_test_message', 'nonce');

    if (!current_user_can('manage_options')) {
        wp_send_json_error([
            'message' => '无权限执行该操作',
        ], 403);
    }

    require_once __DIR__ . '/tg-bot-class.php';

    $options = get_option('oyiso', []);
    $options = is_array($options) ? $options : [];

    $rawToken = $_POST['token'] ?? '';
    $token = is_string($rawToken) ? trim(wp_unslash($rawToken)) : '';
    if (class_exists('Oyiso_Secrets') && Oyiso_Secrets::isClearSentinel($token)) {
        wp_send_json_error([
            'message' => '请先填写 Bot Token。',
        ], 400);
    }
    $secretRef = isset($_POST['secret_ref']) && is_string($_POST['secret_ref']) ? trim(wp_unslash($_POST['secret_ref'])) : '';

    if ($token === '' && $secretRef !== '' && class_exists('Oyiso_Secrets')) {
        foreach (['oyiso_notify_channels', 'woo_notify_channels'] as $parentKey) {
            $resolved = Oyiso_Secrets::resolveGroupSecretRef(
                $options,
                $parentKey,
                'telegram_channels',
                'bot_token',
                $secretRef
            );
            if ($resolved !== '') {
                $token = $resolved;
                break;
            }
        }
    }

    if ($token === '') {
        $token = function_exists('oyiso_get_default_event_telegram_bot_token')
            ? oyiso_get_default_event_telegram_bot_token($options)
            : trim((string) ($options['bot_token'] ?? ''));
    }

    if (array_key_exists('chat_id', $_POST)) {
        $rawChatIds = is_string($_POST['chat_id']) ? wp_unslash($_POST['chat_id']) : '';
    } elseif (array_key_exists('chat_ids', $_POST)) {
        $rawChatIds = is_string($_POST['chat_ids']) ? wp_unslash($_POST['chat_ids']) : '';
    } else {
        $savedChannels = function_exists('oyiso_get_enabled_event_telegram_channels')
            ? oyiso_get_enabled_event_telegram_channels($options)
            : [];
        $rawChatIds = !empty($savedChannels[0]['chat_ids'])
            ? implode("\n", $savedChannels[0]['chat_ids'])
            : (string) ($options['tg_chatids'] ?? '');
    }
    $chatIds = OyisoTGBot::parseChatIds($rawChatIds);

    if ($token === '') {
        wp_send_json_error([
            'message' => '请先填写 Bot Token。',
        ], 400);
    }

    if (empty($chatIds)) {
        wp_send_json_error([
            'message' => '请先填写 Chat ID。',
        ], 400);
    }

    try {
        $bot = new OyisoTGBot($token, $chatIds);
    } catch (Throwable $e) {
        wp_send_json_error([
            'message' => $e->getMessage(),
        ], 400);
    }

    $siteName = htmlspecialchars((string) get_bloginfo('name'), ENT_QUOTES, 'UTF-8');
    $siteUrl = htmlspecialchars((string) get_bloginfo('url'), ENT_QUOTES, 'UTF-8');
    $blogId = function_exists('get_current_blog_id') ? (int) get_current_blog_id() : 0;
    $siteType = is_multisite() ? '多站点网络' : '独立站点';
    $message = sprintf(
        "<b>Telegram 测试消息</b>\n<b>站点：</b>%s\n<b>地址：</b>%s\n<b>类型：</b>%s\n<b>ID：</b>%d\n<b>时间：</b>%s",
        $siteName,
        $siteUrl,
        $siteType,
        $blogId,
        current_time('Y-m-d H:i:s')
    );

    $result = $bot->sendMessageNow($message);
    wp_send_json_success(oyiso_summarize_tg_test_results($result['results']));
});

// 在 plugins_loaded（pluggable.php 与 WooCommerce 均就绪后）以最新解密配置加载事件通知钩子
$oyisoLoadEventNotify = static function (): void {
    if (!class_exists('WooCommerce')) {
        return;
    }
    $options = get_option('oyiso', []);
    if (!is_array($options)) {
        $options = [];
    }
    require_once __DIR__ . '/tg-woo-notify.php';
};

if (did_action('plugins_loaded') > 0 && class_exists('WooCommerce')) {
    $oyisoLoadEventNotify();
} else {
    add_action('plugins_loaded', $oyisoLoadEventNotify, 20);
}
