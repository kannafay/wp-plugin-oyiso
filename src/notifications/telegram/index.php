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

        if ($totalCount > 0 && $successCount === $totalCount) {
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

/**
 * Telegram Bot 订单通知配置字段
 *
 * @return list<array<string, mixed>>
 */
function oyiso_telegram_notify_get_fields(): array
{
    return [
        [
            'id' => 'woo_notify',
            'type' => 'switcher',
            'title' => '启用 Telegram 通知',
            'label' => '开启后可通过 Telegram Bot 推送订单与购物车事件通知。',
            'default' => false,
        ],
        [
            'type' => 'fieldset',
            'title' => 'Telegram 通知配置',
            'dependency' => ['woo_notify', '==', true],
            'fields' => [
                [
                    'id'         => 'bot_token',
                    'type'       => 'text',
                    'title'      => '机器人 Token',
                    'class'      => 'oyiso-secret-field',
                    'attributes' => [
                        'type'         => 'password',
                        'autocomplete' => 'new-password',
                        'spellcheck'   => 'false',
                    ],
                    'desc'       => '填写从 BotFather 获取的 Telegram 机器人 Token <a href="https://core.telegram.org/bots#6-botfather" target="_blank">点击获取</a>',
                ],
                [
                    'id' => 'tg_chatids',
                    'type' => 'textarea',
                    'title' => '接收者 Chat ID',
                    'desc' => '填写接收者 Chat ID，一行一个 <a href="https://telegram.me/chatIDrobot" target="_blank">点击获取</a>',
                ],
                [
                    'type' => 'widget',
                    'widget' => 'telegram-test',
                    'title' => '测试通知',
                    'desc' => '保存当前 Token 和 Chat ID 后，可发送一条测试消息验证连通性。',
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
                                    'label' => '开启后可在有新订单时通过 Telegram Bot 发送通知',
                                    'default' => true,
                                ],
                                [
                                    'id' => 'woo_order_shipped',
                                    'type' => 'switcher',
                                    'title' => '发货通知',
                                    'label' => '开启后可通过 Telegram Bot 发送发货通知',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_order_shipped_channel',
                                    'type' => 'radio',
                                    'title' => '触发方式',
                                    'options' => [
                                        'status' => [
                                            'label' => '官方（状态变更）',
                                            'desc' => '订单状态变为指定状态时触发，仅一次',
                                        ],
                                        'ast' => [
                                            'label' => 'AST（物流追踪）',
                                            'desc' => '每次添加追踪号时触发，支持多次发货',
                                        ],
                                    ],
                                    'desc' => (!class_exists('AST_Pro_Actions') && !function_exists('wc_advanced_shipment_tracking') ? '<span style="color:#d63638;font-weight:bold;">⚠ 未检测到 AST 插件，选择 AST 方式发货通知将不会生效</span>' : ''),
                                    'default' => 'status',
                                    'dependency' => ['woo_order_shipped', '==', true],
                                ],
                                [
                                    'id' => 'woo_order_shipped_status',
                                    'type' => 'select',
                                    'title' => '发货状态',
                                    'multiple' => true,
                                    'chosen' => true,
                                    'desc' => '选择触发发货通知的订单状态，可多选（如发货、部分发货等）',
                                    'options' => function_exists('wc_get_order_statuses') ? (function () {
                                        $exclude = ['pending', 'processing', 'cancelled', 'refunded', 'failed', 'checkout-draft'];
                                        $statuses = [];
                                        foreach (wc_get_order_statuses() as $key => $label) {
                                            $slug = str_replace('wc-', '', $key);
                                            if (!in_array($slug, $exclude, true)) {
                                                $statuses[$slug] = $slug;
                                            }
                                        }
                                        return $statuses;
                                    })() : ['completed' => 'completed'],
                                    'default' => ['completed'],
                                    'dependency' => [['woo_order_shipped', '==', true], ['woo_order_shipped_channel', '==', 'status']],
                                ],
                                [
                                    'id' => 'woo_order_status_change',
                                    'type' => 'switcher',
                                    'title' => '订单状态变更通知',
                                    'label' => '开启后可在订单状态变更时通过 Telegram Bot 发送通知',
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
                                    'label' => '开启后可在有用户将商品加入购物车时通过 Telegram Bot 发送通知',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_remove_from_cart',
                                    'type' => 'switcher',
                                    'title' => '移出购物车通知',
                                    'label' => '开启后可在有用户将商品从购物车移出时通过 Telegram Bot 发送通知',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_cart_quantity_increase',
                                    'type' => 'switcher',
                                    'title' => '购物车加量通知',
                                    'label' => '开启后可在用户增加购物车商品数量时通过 Telegram Bot 发送通知',
                                    'default' => false,
                                ],
                                [
                                    'id' => 'woo_cart_quantity_decrease',
                                    'type' => 'switcher',
                                    'title' => '购物车减量通知',
                                    'label' => '开启后可在用户减少购物车商品数量时通过 Telegram Bot 发送通知',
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
    $token   = trim((string) ($options['bot_token'] ?? ''));
    $chatIds = OyisoTGBot::parseChatIds((string) ($options['tg_chatids'] ?? ''));

    if ($token === '') {
        wp_send_json_error([
            'message' => '请先填写并保存机器人Token',
        ], 400);
    }

    if (empty($chatIds)) {
        wp_send_json_error([
            'message' => '请先填写并保存至少一个Chat ID',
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

// 仅在 WooCommerce 激活时加载通知模块（兼容插件加载顺序）
if (class_exists('WooCommerce')) {
    require_once __DIR__ . '/tg-woo-notify.php';
} else {
    add_action('plugins_loaded', function () {
        if (class_exists('WooCommerce')) {
            require_once __DIR__ . '/tg-woo-notify.php';
        }
    }, 20);
}
