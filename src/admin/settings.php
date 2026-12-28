<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/settings-fields.php';
require_once dirname(__DIR__) . '/settings-lock.php';

final class Oyiso_Admin_Settings
{
    public const OPTION = 'oyiso';
    public const ONBOARDING_OPTION = 'oyiso_onboarding';
    public const SAVE_ACTION = 'oyiso_save_settings';
    public const REFRESH_OPTIONS_ACTION = 'oyiso_refresh_field_options';
    public const REVEAL_SECRET_ACTION = 'oyiso_reveal_secret';
    private static array $sections = [];
    private const FALLBACK_PRIORITY = 100;
    private const MENU = [
        'shop' => ['店铺管理', [
            'shop/storefront-display' => '前台展示',
            'plugin-extensions/woocommerce-product-table' => '后台工具',
            'shop/checkout-shipping' => '结账与配送',
            'shop/order-notifications' => '消息通知',
        ]],
        'content' => ['内容与扩展', [
            'wp-optimize/gutenberg-editor' => '编辑器与评论',
            'code-analytics/content-view-metrics' => '浏览量统计',
            'content/third-party' => '插件扩展',
        ]],
        'ai-agent' => ['AI 助手', [
            'ai-agent/agent-model' => '模型配置',
            'ai-agent/agent-personalization' => '个性化',
            'ai-agent/agent-tools' => '工具权限',
            'ai-agent/agent-records' => '对话记录',
            'ai-agent/agent-files' => '附件管理',
        ]],
        'site' => ['站点维护', [
            'wp-optimize/security' => '安全防护',
            'wp-optimize/wp-update' => '自动更新控制',
            'wp-optimize/email-control' => '禁用邮件通知',
            'code-analytics/custom-code' => '自定义代码',
        ]],
        'plugin' => ['插件管理', [
            'oyiso-general' => '常规设置',
            'rest-api' => 'REST API',
            'mcp-server' => 'MCP 服务',
            'oyiso-backup' => '备份与恢复',
            'oyiso-update' => '检查更新',
        ]],
    ];

    public static function register(array $section): void
    {
        self::$sections[] = $section;
    }

    /** @return array{array, array} Menu groups and addressable pages. */
    public static function layout(): array
    {
        $sections = self::$sections;
        usort($sections, static fn(array $a, array $b): int => ($a['priority'] ?? self::FALLBACK_PRIORITY) <=> ($b['priority'] ?? self::FALLBACK_PRIORITY));
        $menu = [];
        $pages = [];
        foreach ($sections as $section) {
            if (empty($section['parent'])) {
                $menu[$section['id']] = ['id' => $section['tab_id'] ?? $section['id'], 'title' => $section['title'], 'pages' => []];
            }
        }
        foreach ($sections as $section) {
            $id = $section['id'];
            $parent = $section['parent'] ?? '';
            $slug = $section['tab_id'] ?? ($parent !== '' ? $parent . '/' . $id : $id);
            if (isset($menu[$parent])) {
                $menu[$parent]['pages'][] = ['id' => $slug, 'title' => $section['title']];
            }
            if (isset($section['fields'])) $pages[$slug] = $section;
        }
        $groups = [];
        $assigned = [];
        foreach (self::MENU as $id => [$title, $items]) {
            $links = [];
            foreach ($items as $slug => $label) {
                if (!isset($pages[$slug])) continue;
                $links[] = ['id' => $slug, 'title' => $label, 'editable' => (bool) array_column(self::flattenFields($pages[$slug]['fields']), 'id')];
                $assigned[$slug] = true;
            }
            if ($links) $groups[$id] = ['id' => $id, 'title' => $title, 'pages' => $links];
        }
        foreach ($menu as $group) {
            $id = $group['id'];
            $links = array_values(array_filter($group['pages'], static fn(array $page): bool =>
                isset($pages[$page['id']]) && !isset($assigned[$page['id']])
            ));
            if (!$links && isset($pages[$id]) && !isset($assigned[$id])) {
                $links[] = ['id' => $id, 'title' => $group['title']];
            }
            if (!$links) continue;
            $groups[$id] ??= ['id' => $id, 'title' => $group['title'], 'pages' => []];
            $groups[$id]['pages'] = array_merge($groups[$id]['pages'], $links);
        }
        return [array_values($groups), $pages];
    }

    /** @var array<string, array{managedStock: int, lowStock: int, lowStockVariations: int, lowThreshold: int, onBackorder: int, onSale: int}> */
    private static array $lowStockCache = [];

    private const OVERVIEW_CACHE_PREFIX = 'oyiso_ov_m_';
    private const OVERVIEW_CACHE_TTL = 20;

    public static function flushOverviewCache(): void
    {
        self::$lowStockCache = [];
        global $wpdb;
        if (isset($wpdb) && is_object($wpdb) && !empty($wpdb->options) && method_exists($wpdb, 'query') && method_exists($wpdb, 'prepare')) {
            $likeA = $wpdb->esc_like('_transient_' . self::OVERVIEW_CACHE_PREFIX) . '%';
            $likeB = $wpdb->esc_like('_transient_timeout_' . self::OVERVIEW_CACHE_PREFIX) . '%';
            if (method_exists($wpdb, 'get_col') && function_exists('delete_transient')) {
                $names = $wpdb->get_col($wpdb->prepare(
                    "SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE %s",
                    $likeA
                ));
                if (is_array($names)) {
                    foreach ($names as $optName) {
                        if (is_string($optName) && str_starts_with($optName, '_transient_')) {
                            delete_transient(substr($optName, strlen('_transient_')));
                        }
                    }
                }
            }
            $wpdb->query($wpdb->prepare(
                "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
                $likeA,
                $likeB
            ));
        }
    }

    /** Saved settings summarized for the overview. */
    private static function overview(array $values, bool $forceRefresh = false): array
    {
        $on = static fn(string $id): bool => !empty($values[$id]);
        $badges = [];
        $alerts = [];
        $setBadge = static function (string $page, string $label, string $tone = 'neutral') use (&$badges): void {
            $badges[$page] = ['label' => $label, 'tone' => $tone];
        };

        foreach ([
            'rest-api' => 'oyiso_rest_api_enabled',
            'mcp-server' => 'oyiso_mcp_enabled',
        ] as $page => $field) {
            $enabled = $on($field);
            $setBadge($page, $enabled ? '已启用' : '未启用', $enabled ? 'success' : 'neutral');
        }

        // AI 助手模型配置状态
        $agentEnabled = $on('agent_enabled');
        $providers = class_exists('Oyiso_Agent_Connections')
            ? Oyiso_Agent_Connections::all()
            : get_option('oyiso_agent_connections', []);
        $providerCount = is_array($providers) ? count($providers) : 0;
        if (!$agentEnabled) {
            $setBadge('ai-agent/agent-model', '未启用', 'neutral');
        } elseif ($providerCount > 0) {
            $setBadge('ai-agent/agent-model', '已启用 · ' . $providerCount . ' 模型源', 'success');
        } else {
            $setBadge('ai-agent/agent-model', '待配置模型', 'warning');
        }

        // AI 助手个性化
        $hasPersonalization = trim((string) ($values['agent_language'] ?? '')) !== ''
            || trim((string) ($values['agent_reply_language'] ?? '')) !== ''
            || (trim((string) ($values['agent_reply_detail'] ?? 'standard')) !== '' && ($values['agent_reply_detail'] ?? 'standard') !== 'standard')
            || trim((string) ($values['agent_instructions'] ?? '')) !== '';
        $setBadge('ai-agent/agent-personalization', $hasPersonalization ? '已定制' : '默认', $hasPersonalization ? 'default' : 'neutral');

        // AI 助手工具权限
        $write = $agentEnabled && $on('agent_write_tools');
        $setBadge('ai-agent/agent-tools', $write ? '读写授权' : ($agentEnabled ? '仅查询' : '未启用'), $write ? 'warning' : ($agentEnabled ? 'default' : 'neutral'));

        // AI 助手对话记录与附件统计
        [$recordCount, $fileCount] = self::agentActivityCounts();
        $setBadge('ai-agent/agent-records', $recordCount > 0 ? $recordCount . ' 条对话' : '暂无记录', $recordCount > 0 ? 'default' : 'neutral');
        $setBadge('ai-agent/agent-files', $fileCount > 0 ? $fileCount . ' 个附件' : '暂无附件', $fileCount > 0 ? 'default' : 'neutral');

        // 店铺管理
        $notify_count = (int) $on('woo_notify') + (int) $on('woo_new_order_email_html_archive');
        $setBadge('shop/order-notifications', $notify_count > 0 ? $notify_count . '/2 已启用' : '未启用', $notify_count > 0 ? 'success' : 'neutral');

        $third_party_count = (int) $on('opt-elementor-widgets') + (int) $on('oyiso_seopress_remove_archive_links');
        $setBadge('content/third-party', $third_party_count > 0 ? $third_party_count . '/2 已启用' : '未启用', $third_party_count > 0 ? 'success' : 'neutral');

        $swatchesEnabled = $on('oyiso_wc_variation_swatches_enabled');
        $postCardsEnabled = $on('oyiso_wc_post_product_cards_enabled');
        $complianceEnabled = $on('oyiso_compliance_popup_enabled');
        $storefrontCount = (int) $swatchesEnabled + (int) $postCardsEnabled + (int) $complianceEnabled;
        if ($storefrontCount >= 2) {
            $setBadge('shop/storefront-display', $storefrontCount . '/3 已启用', 'success');
        } elseif ($swatchesEnabled) {
            $swOpts = is_array($values['oyiso_wc_variation_swatches_options'] ?? null) ? $values['oyiso_wc_variation_swatches_options'] : [];
            $cardMode = is_string($swOpts['card_mode'] ?? null) ? $swOpts['card_mode'] : 'hybrid';
            $swLabel = match ($cardMode) {
                'modal' => '仅弹窗',
                'off' => '仅详情页',
                default => '卡片+弹窗',
            };
            $setBadge('shop/storefront-display', $swLabel, 'success');
        } elseif ($postCardsEnabled) {
            $setBadge('shop/storefront-display', '产品卡片', 'success');
        } elseif ($complianceEnabled) {
            $setBadge('shop/storefront-display', '合规弹窗', 'success');
        } else {
            $setBadge('shop/storefront-display', '未启用', 'neutral');
        }

        $quick_ops = (array) ($values['oyiso_wc_variation_quick_ops'] ?? []);
        $variant_count = (int) !empty($quick_ops['oyiso_wc_quick_attributes_enabled'])
            + (int) !empty($quick_ops['oyiso_wc_variation_inline_enabled'])
            + (int) !empty($quick_ops['oyiso_wc_variation_image_match_enabled'])
            + (int) !empty($quick_ops['oyiso_wc_variation_inline_unlimited_pagination']);
        $product_count = $variant_count + (int) $on('oyiso_wc_product_table_enabled') + (int) $on('oyiso_wc_variation_split_enabled');
        $setBadge('plugin-extensions/woocommerce-product-table', $product_count > 0 ? $product_count . '/6 已启用' : '未启用', $product_count > 0 ? 'success' : 'neutral');

        // 编辑器与评论
        $postEditorMode = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('post', $values)
            : ($on('opt-gutenberg-post') ? 'classic' : 'block');
        $pageEditorMode = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('page', $values)
            : ($on('opt-gutenberg-page') ? 'classic' : 'block');
        $oyisoEditor = $postEditorMode === 'oyiso' || $pageEditorMode === 'oyiso';
        $classicEditor = $postEditorMode === 'classic' || $pageEditorMode === 'classic';
        $commentsDisabled = $on('opt-disable-comments');
        if ($oyisoEditor && $commentsDisabled) {
            $setBadge('wp-optimize/gutenberg-editor', '橘子编辑器 · 禁评', 'success');
        } elseif ($oyisoEditor) {
            $setBadge('wp-optimize/gutenberg-editor', '橘子编辑器', 'success');
        } elseif ($classicEditor && $commentsDisabled) {
            $setBadge('wp-optimize/gutenberg-editor', '经典 · 禁评', 'success');
        } elseif ($commentsDisabled) {
            $setBadge('wp-optimize/gutenberg-editor', '已禁评论', 'success');
        } elseif ($classicEditor) {
            $setBadge('wp-optimize/gutenberg-editor', '经典编辑器', 'default');
        } else {
            $setBadge('wp-optimize/gutenberg-editor', '默认', 'neutral');
        }

        $view_options = (array) ($values['oyiso_content_view_metrics_options'] ?? []);
        $views_count = 0;
        foreach (['oyiso_content_view_metrics_post_enabled', 'oyiso_content_view_metrics_product_enabled', 'oyiso_content_view_metrics_page_enabled'] as $key) {
            if (!array_key_exists($key, $view_options) ? true : !empty($view_options[$key])) {
                $views_count++;
            }
        }
        $setBadge('code-analytics/content-view-metrics', $views_count > 0 ? $views_count . '/3 统计' : '已停用', $views_count > 0 ? 'success' : 'neutral');

        $update_blocked = (int) $on('opt-ban-wp-core-auto-update') + (int) $on('opt-ban-wp-plugin-auto-update') + (int) $on('opt-ban-wp-theme-auto-update');
        $setBadge('wp-optimize/wp-update', $update_blocked > 0 ? $update_blocked . '/3 已屏蔽' : '默认更新', $update_blocked > 0 ? 'default' : 'neutral');

        if (class_exists('Oyiso_Email_Control')) {
            $emailCounts = Oyiso_Email_Control::summaryCounts($values);
            $setBadge(
                'wp-optimize/email-control',
                $emailCounts['active'] > 0 ? ($emailCounts['active'] . '/' . $emailCounts['total'] . ' 已禁用') : '未启用',
                $emailCounts['active'] > 0 ? 'success' : 'neutral'
            );
        }

        $security_on = (int) $on('opt-disable-pingback') + (int) $on('opt-disable-xmlrpc') + (int) $on('opt-disable-file-edit') + (int) $on('opt-limit-login') + (int) $on('opt-checkout-input-protection') + (int) $on('opt-registration-captcha');
        $setBadge('wp-optimize/security', $security_on . '/6 已开启', $security_on >= 3 ? 'success' : ($security_on > 0 ? 'warning' : 'neutral'));

        $has_custom_code = trim((string) ($values['oyiso_custom_code_head'] ?? '')) !== ''
            || trim((string) ($values['oyiso_custom_code_footer'] ?? '')) !== '';
        $setBadge('code-analytics/custom-code', $has_custom_code ? '已注入' : '未配置', $has_custom_code ? 'default' : 'neutral');

        $wcActive = self::isWooCommerceActive();
        $maint_alerts = [];
        $checkoutOpts = is_array($values['oyiso_wc_checkout_maintenance_options'] ?? null) ? $values['oyiso_wc_checkout_maintenance_options'] : [];
        $checkoutMode = ($checkoutOpts['mode'] ?? 'block') === 'confirm' ? 'confirm' : 'block';
        $checkoutBlocking = $on('oyiso_wc_checkout_maintenance_enabled') && $checkoutMode === 'block';
        $checkoutConfirm = $on('oyiso_wc_checkout_maintenance_enabled') && $checkoutMode === 'confirm';
        if ($checkoutBlocking) {
            $maint_alerts[] = ['page' => 'shop/checkout-shipping', 'message' => '下单维护已开启'];
        }
        if ($on('oyiso_wc_shipping_maintenance_enabled')) {
            $maint_alerts[] = ['page' => 'shop/checkout-shipping', 'message' => '运输方式维护已开启'];
        }
        if ($wcActive && $maint_alerts !== []) {
            $alerts = array_merge($alerts, $maint_alerts);
        }
        $checkoutFormActive = class_exists('Oyiso_WC_Checkout_Form')
            ? Oyiso_WC_Checkout_Form::hasActiveCustomization($values)
            : $on('oyiso_wc_checkout_form_enabled');
        if ($maint_alerts) {
            $setBadge('shop/checkout-shipping', '维护中', 'warning');
        } elseif ($checkoutConfirm) {
            $setBadge('shop/checkout-shipping', '下单确认', 'default');
        } elseif ($checkoutFormActive) {
            $setBadge('shop/checkout-shipping', '表单定制', 'default');
        } else {
            $setBadge('shop/checkout-shipping', '正常', 'neutral');
        }

        // 插件管理（常规、备份与更新）
        $generalTags = [];
        $hasCustomAdminAccent = class_exists('Oyiso_General_Settings')
            && Oyiso_General_Settings::adminAccentColor($values) !== '';
        if ($hasCustomAdminAccent || ($values['oyiso_storefront_accent_mode'] ?? 'follow_admin') === 'custom') {
            $generalTags[] = '自定义配色';
        }
        if ($on('oyiso_trust_proxy_headers')) {
            $generalTags[] = '反代 IP';
        }
        if ($on('oyiso_debug_logging')) {
            $generalTags[] = '调试';
        }
        if ($on('oyiso_delete_data_on_uninstall')) {
            $generalTags[] = '卸载清理';
        }
        $setBadge(
            'oyiso-general',
            $generalTags !== [] ? implode(' · ', array_slice($generalTags, 0, 2)) : '默认',
            ($on('oyiso_debug_logging') || $on('oyiso_delete_data_on_uninstall'))
                ? 'warning'
                : ($generalTags !== [] ? 'default' : 'neutral')
        );
        $setBadge('oyiso-backup', '导入 / 导出', 'neutral');
        $hasPluginUpdate = false;
        if (class_exists('Oyiso_GitHub_Updater')) {
            $updater = new Oyiso_GitHub_Updater();
            $updatePayload = $updater->getHeaderBadgePayload();
            $hasPluginUpdate = !empty($updatePayload['show']);
        }
        $ver = self::pluginVersion();
        $setBadge('oyiso-update', $hasPluginUpdate ? '发现新版本' : ($ver !== '' ? 'v' . $ver : '已是最新'), $hasPluginUpdate ? 'warning' : 'neutral');

        $labels = array_map(static fn(array $item): string => $item['label'], $badges);
        $product_enabled = $wcActive && $on('oyiso_wc_product_table_enabled') && class_exists(Oyiso_WC_Product_Table::class);
        $product_url = $product_enabled ? esc_url_raw(Oyiso_WC_Product_Table::getRouteUrl()) : '';

        $metricsCacheKey = self::OVERVIEW_CACHE_PREFIX . md5(
            ($wcActive ? '1' : '0')
            . '|' . (function_exists('current_user_can') && current_user_can('manage_woocommerce') ? '1' : '0')
            . '|' . (function_exists('current_user_can') && current_user_can('edit_products') ? '1' : '0')
            . '|' . (function_exists('current_user_can') && current_user_can('edit_posts') ? '1' : '0')
            . '|' . (function_exists('current_user_can') && current_user_can('edit_pages') ? '1' : '0')
            . '|' . (string) wp_json_encode($values['oyiso_content_view_metrics_options'] ?? [])
        );

        $cachedMetrics = (!$forceRefresh && function_exists('get_transient')) ? get_transient($metricsCacheKey) : false;
        if (is_array($cachedMetrics) && array_key_exists('posts', $cachedMetrics) && array_key_exists('pages', $cachedMetrics)) {
            $storeMetrics = $cachedMetrics['store'] ?? null;
            $productMetrics = $cachedMetrics['products'] ?? null;
            $postMetrics = $cachedMetrics['posts'];
            $pageMetrics = $cachedMetrics['pages'];
        } else {
            $storeMetrics = $wcActive ? self::storeMetrics() : null;
            $productMetrics = $wcActive ? self::productMetrics($values) : null;
            $postMetrics = self::contentMetrics($values);
            $pageMetrics = self::pageMetrics($values);
            if (function_exists('set_transient')) {
                set_transient($metricsCacheKey, [
                    'store' => $storeMetrics,
                    'products' => $productMetrics,
                    'posts' => $postMetrics,
                    'pages' => $pageMetrics,
                ], self::OVERVIEW_CACHE_TTL);
            }
        }

        return [
            'woocommerceActive' => $wcActive,
            'labels' => $labels,
            'badges' => $badges,
            'alerts' => $alerts,
            'productUrl' => $product_url,
            'store' => $storeMetrics,
            'products' => $productMetrics,
            'posts' => $postMetrics,
            'pages' => $pageMetrics,
            'environment' => self::environmentMetrics(),
            'adminBar' => [
                'menuVisible' => class_exists('Oyiso_General_Settings')
                    ? Oyiso_General_Settings::showAdminBarMenu($values)
                    : true,
                'productTable' => [
                    'enabled' => $product_enabled,
                    'url' => $product_url,
                ],
                'agentEnabled' => $agentEnabled,
            ],
        ];
    }

    private static function isWooCommerceActive(): bool
    {
        return class_exists('WooCommerce') && function_exists('WC');
    }

    /**
     * Quantity-managed low-stock alert summary (excludes sold-out items and unmanaged products).
     *
     * @return array{managedStock: int, lowStock: int, lowStockVariations: int, lowThreshold: int, onBackorder: int, onSale: int}
     */
    private static function managedLowStockSummary(object $wpdb, int $lowThreshold): array
    {
        $cacheKey = (string) $lowThreshold;
        if (isset(self::$lowStockCache[$cacheKey])) {
            return self::$lowStockCache[$cacheKey];
        }

        $summary = [
            'managedStock' => 0,
            'lowStock' => 0,
            'lowStockVariations' => 0,
            'lowThreshold' => $lowThreshold,
            'onBackorder' => 0,
            'onSale' => 0,
        ];
        if (!method_exists($wpdb, 'get_var') || !method_exists($wpdb, 'get_row') || empty($wpdb->posts) || empty($wpdb->postmeta)) {
            return self::$lowStockCache[$cacheKey] = $summary;
        }
        $lookupTable = $wpdb->prefix . 'wc_product_meta_lookup';
        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $lookupTable)) !== $lookupTable) {
            return self::$lowStockCache[$cacheKey] = $summary;
        }

        // Backorder & onsale summary on published parent products
        $catalogRow = $wpdb->get_row(
            "SELECT
                SUM(CASE WHEN l.stock_status = 'onbackorder' THEN 1 ELSE 0 END) AS backorder_cnt,
                SUM(CASE WHEN l.onsale = 1 THEN 1 ELSE 0 END) AS onsale_cnt
             FROM {$wpdb->posts} p
             INNER JOIN {$lookupTable} l ON l.product_id = p.ID
             WHERE p.post_type = 'product' AND p.post_status = 'publish'",
            ARRAY_A
        );
        if (is_array($catalogRow)) {
            $summary['onBackorder'] = max(0, (int) ($catalogRow['backorder_cnt'] ?? 0));
            $summary['onSale'] = max(0, (int) ($catalogRow['onsale_cnt'] ?? 0));
        }

        // Respect global WooCommerce stock management toggle before counting low-stock alerts
        if (function_exists('get_option') && get_option('woocommerce_manage_stock', 'yes') !== 'yes') {
            return self::$lowStockCache[$cacheKey] = $summary;
        }

        // Quantity-managed stock alerts: _manage_stock = 'yes', positive stock <= per-product or global threshold (never sold-out <= 0)
        $stockRow = $wpdb->get_row($wpdb->prepare(
            "SELECT
                COUNT(DISTINCT CASE
                    WHEN p.post_type = 'product' THEN p.ID
                    ELSE p.post_parent
                END) AS managed_products,
                COUNT(DISTINCT CASE
                    WHEN l.stock_status = 'instock' AND l.stock_quantity IS NOT NULL AND l.stock_quantity > 0
                        AND l.stock_quantity <= COALESCE(NULLIF(CAST(lsa.meta_value AS SIGNED), 0), %d)
                    THEN (CASE WHEN p.post_type = 'product' THEN p.ID ELSE p.post_parent END)
                    ELSE NULL
                END) AS low_products,
                COUNT(DISTINCT CASE
                    WHEN p.post_type = 'product_variation' AND l.stock_status = 'instock' AND l.stock_quantity IS NOT NULL AND l.stock_quantity > 0
                        AND l.stock_quantity <= COALESCE(NULLIF(CAST(lsa.meta_value AS SIGNED), 0), %d)
                    THEN p.ID
                    ELSE NULL
                END) AS low_variations
             FROM {$wpdb->posts} p
             INNER JOIN {$lookupTable} l ON l.product_id = p.ID
             INNER JOIN {$wpdb->postmeta} ms ON ms.post_id = p.ID AND ms.meta_key = '_manage_stock' AND ms.meta_value = 'yes'
             LEFT JOIN {$wpdb->postmeta} lsa ON lsa.post_id = p.ID AND lsa.meta_key = '_low_stock_amount'
             LEFT JOIN {$wpdb->posts} parent_p ON p.post_type = 'product_variation' AND parent_p.ID = p.post_parent
             WHERE (
                 (p.post_type = 'product' AND p.post_status = 'publish')
                 OR (p.post_type = 'product_variation' AND p.post_status = 'publish' AND parent_p.post_type = 'product' AND parent_p.post_status = 'publish')
             )
               AND l.stock_quantity IS NOT NULL",
            $lowThreshold,
            $lowThreshold
        ), ARRAY_A);

        if (is_array($stockRow)) {
            $summary['managedStock'] = max(0, (int) ($stockRow['managed_products'] ?? 0));
            $summary['lowStock'] = max(0, (int) ($stockRow['low_products'] ?? 0));
            $summary['lowStockVariations'] = max(0, (int) ($stockRow['low_variations'] ?? 0));
        }

        return self::$lowStockCache[$cacheKey] = $summary;
    }

    /** @return array{0: int, 1: int} */
    private static function agentActivityCounts(): array
    {
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || !method_exists($wpdb, 'get_var') || !function_exists('get_current_user_id')) {
            return [0, 0];
        }
        $userId = (int) get_current_user_id();
        if ($userId <= 0 || empty($wpdb->posts) || empty($wpdb->postmeta)) {
            return [0, 0];
        }
        $taskType = class_exists('Oyiso_Agent_Store') ? Oyiso_Agent_Store::TYPE : 'oyiso_agent_task';
        $fileType = class_exists('Oyiso_Agent_Attachments') ? Oyiso_Agent_Attachments::TYPE : 'oyiso_agent_file';
        $records = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = %s AND post_status = 'private' AND post_author = %d",
            $taskType,
            $userId
        ));
        $files = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->posts} f INNER JOIN {$wpdb->posts} r ON r.ID = f.post_parent
             WHERE f.post_type = %s AND f.post_status = 'private' AND f.post_author = %d
               AND r.post_type = %s AND r.post_status = 'private' AND r.post_author = %d
               AND NOT EXISTS (SELECT 1 FROM {$wpdb->postmeta} d WHERE d.post_id = f.ID AND d.meta_key = '_oyiso_agent_file_deleted')",
            $fileType,
            $userId,
            $taskType,
            $userId
        ));
        return [max(0, $records), max(0, $files)];
    }

    /** @return array<string, mixed>|null */
    public static function storeMetrics(): ?array
    {
        if (!self::isWooCommerceActive() || !function_exists('current_user_can') || !current_user_can('manage_woocommerce')) {
            return null;
        }
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || !method_exists($wpdb, 'get_row')) {
            return null;
        }

        $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
        $utc = new DateTimeZone('UTC');
        $now = new DateTimeImmutable('now', $tz);
        $todayStart = $now->setTime(0, 0, 0);
        $tomorrowStart = $todayStart->modify('+1 day');
        $yesterdayStart = $todayStart->modify('-1 day');
        $days7Start = $todayStart->modify('-6 days');
        $prevDays7Start = $days7Start->modify('-7 days');
        $days30Start = $todayStart->modify('-29 days');
        $prevDays30Start = $days30Start->modify('-30 days');
        $monthStart = $todayStart->setDate((int) $todayStart->format('Y'), (int) $todayStart->format('m'), 1);
        $prevMonthStart = $monthStart->modify('-1 month');
        $earliest = $prevMonthStart < $prevDays7Start ? $prevMonthStart : $prevDays7Start;
        if ($prevDays30Start < $earliest) {
            $earliest = $prevDays30Start;
        }

        $hpos = class_exists('\Automattic\WooCommerce\Utilities\OrderUtil')
            && \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled();
        $ordersTable = $wpdb->prefix . 'wc_orders';
        if ($hpos) {
            $exists = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $ordersTable));
            if ($exists !== $ordersTable) {
                $hpos = false;
            }
        }

        $fmtDate = static fn(DateTimeImmutable $dt) => $hpos
            ? $dt->setTimezone($utc)->format('Y-m-d H:i:s')
            : $dt->format('Y-m-d H:i:s');

        $t0 = $fmtDate($todayStart);
        $tEnd = $fmtDate($tomorrowStart);
        $y0 = $fmtDate($yesterdayStart);
        $d7 = $fmtDate($days7Start);
        $pd7 = $fmtDate($prevDays7Start);
        $d30 = $fmtDate($days30Start);
        $pd30 = $fmtDate($prevDays30Start);
        $m0 = $fmtDate($monthStart);
        $pm0 = $fmtDate($prevMonthStart);
        $minDate = $fmtDate($earliest);

        // Build 30 daily buckets for charts (7-day view slices the last 7)
        $dayRanges = [];
        $dayCaseSql = [];
        $dayParams = [];
        $dayDateToIdx = [];
        for ($i = 0; $i < 30; $i++) {
            $dayDt = $days30Start->modify('+' . $i . ' days');
            $nextDt = $dayDt->modify('+1 day');
            $dateStr = $dayDt->format('Y-m-d');
            $dayDateToIdx[$dateStr] = $i;
            $dayRanges[] = [
                'date' => $dateStr,
                'label' => $dayDt->format('m/d'),
                'fullLabel' => $dateStr,
                'start' => $fmtDate($dayDt),
                'end' => $fmtDate($nextDt),
            ];
        }

        $dateCol = $hpos ? 'o.date_created_gmt' : 'p.post_date';
        $amountExpr = $hpos ? 'COALESCE(o.total_amount, 0)' : 'COALESCE(CAST(pm.meta_value AS DECIMAL(18,4)), 0)';

        foreach ($dayRanges as $idx => $dr) {
            $dayCaseSql[] = "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS day_{$idx}_rev";
            $dayCaseSql[] = "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS day_{$idx}_cnt";
            $dayParams[] = $dr['start'];
            $dayParams[] = $dr['end'];
            $dayParams[] = $dr['start'];
            $dayParams[] = $dr['end'];
        }

        $selectParts = array_merge([
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS today_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS today_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS yesterday_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS yesterday_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS days7_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS days7_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS prev7_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS prev7_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS days30_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS days30_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS prev30_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS prev30_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS month_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS month_cnt",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS prev_month_rev",
            "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS prev_month_cnt",
        ], $dayCaseSql);

        $baseParams = [
            $t0, $tEnd, $t0, $tEnd,
            $y0, $t0, $y0, $t0,
            $d7, $tEnd, $d7, $tEnd,
            $pd7, $d7, $pd7, $d7,
            $d30, $tEnd, $d30, $tEnd,
            $pd30, $d30, $pd30, $d30,
            $m0, $tEnd, $m0, $tEnd,
            $pm0, $m0, $pm0, $m0,
        ];
        $allParams = array_merge($baseParams, $dayParams, [$minDate]);

        if ($hpos) {
            $sql = 'SELECT ' . implode(', ', $selectParts)
                . " FROM {$ordersTable} o"
                . " WHERE o.type = 'shop_order' AND o.status IN ('wc-processing', 'wc-completed') AND o.date_created_gmt >= %s";
        } else {
            $sql = 'SELECT ' . implode(', ', $selectParts)
                . " FROM {$wpdb->posts} p"
                . " LEFT JOIN {$wpdb->postmeta} pm ON pm.post_id = p.ID AND pm.meta_key = '_order_total'"
                . " WHERE p.post_type = 'shop_order' AND p.post_status IN ('wc-processing', 'wc-completed') AND p.post_date >= %s";
        }

        $row = $wpdb->get_row($wpdb->prepare($sql, $allParams), ARRAY_A);
        $row = is_array($row) ? $row : [];

        // Pending / actionable orders (all time)
        if ($hpos) {
            $statusRows = $wpdb->get_results(
                "SELECT status, COUNT(*) AS cnt FROM {$ordersTable} WHERE type = 'shop_order' AND status IN ('wc-processing', 'wc-on-hold', 'wc-pending') GROUP BY status",
                ARRAY_A
            );
        } else {
            $statusRows = $wpdb->get_results(
                "SELECT post_status AS status, COUNT(*) AS cnt FROM {$wpdb->posts} WHERE post_type = 'shop_order' AND post_status IN ('wc-processing', 'wc-on-hold', 'wc-pending') GROUP BY post_status",
                ARRAY_A
            );
        }
        $statusCounts = ['wc-processing' => 0, 'wc-on-hold' => 0, 'wc-pending' => 0];
        if (is_array($statusRows)) {
            foreach ($statusRows as $sr) {
                $st = (string) ($sr['status'] ?? '');
                if (isset($statusCounts[$st])) {
                    $statusCounts[$st] = (int) ($sr['cnt'] ?? 0);
                }
            }
        }

        // Catalog & quantity-managed stock alerts (excludes sold-out items)
        $publishedProducts = (int) $wpdb->get_var(
            "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status = 'publish'"
        );
        $lowThreshold = max(0, (int) get_option('woocommerce_notify_low_stock_amount', 2));
        $stockSummary = self::managedLowStockSummary($wpdb, $lowThreshold);
        $outOfStock = 0;
        $lowStock = $stockSummary['lowStock'];
        $managedStock = $stockSummary['managedStock'];
        $lowStockVariations = $stockSummary['lowStockVariations'];

        $formatMoney = static function (float $amount): string {
            if (function_exists('wc_price')) {
                $plain = html_entity_decode(wp_strip_all_tags((string) wc_price($amount)), ENT_QUOTES, 'UTF-8');
                return trim((string) preg_replace('/\x{00a0}/u', ' ', $plain));
            }
            return number_format($amount, 2);
        };

        $buildPeriod = static function (float $rev, int $cnt, float $prevRev, int $prevCnt, string $compareLabel) use ($formatMoney): array {
            $aov = $cnt > 0 ? ($rev / $cnt) : 0.0;
            $deltaPct = null;
            $deltaDirection = 'flat';
            if ($prevRev > 0) {
                $deltaPct = round((($rev - $prevRev) / $prevRev) * 100, 1);
                $deltaDirection = $deltaPct > 0 ? 'up' : ($deltaPct < 0 ? 'down' : 'flat');
            } elseif ($rev > 0) {
                $deltaDirection = 'up';
            }
            return [
                'revenue' => round($rev, 2),
                'revenueFormatted' => $formatMoney($rev),
                'orders' => $cnt,
                'aov' => round($aov, 2),
                'aovFormatted' => $cnt > 0 ? $formatMoney($aov) : '-',
                'prevRevenue' => round($prevRev, 2),
                'prevOrders' => $prevCnt,
                'deltaPct' => $deltaPct,
                'deltaDirection' => $deltaDirection,
                'compareLabel' => $compareLabel,
            ];
        };

        $daily30 = [];
        foreach ($dayRanges as $idx => $dr) {
            $dRev = (float) ($row["day_{$idx}_rev"] ?? 0);
            $dCnt = (int) ($row["day_{$idx}_cnt"] ?? 0);
            $daily30[] = [
                'date' => $dr['date'],
                'label' => $dr['label'],
                'revenue' => round($dRev, 2),
                'revenueFormatted' => $formatMoney($dRev),
                'orders' => $dCnt,
            ];
        }
        $daily7 = array_slice($daily30, -7);

        // Weekly (12 Mon-Sun weeks), Monthly (12 months), Yearly, and All-Time analytics
        $tzOffset = $now->getOffset();
        $dow = (int) $todayStart->format('N');
        $thisWeekStart = $todayStart->modify('-' . ($dow - 1) . ' days');
        $weeks12Start = $thisWeekStart->modify('-11 weeks');
        $w12 = $fmtDate($weeks12Start);

        $weekRanges = [];
        $dayToWeekIdx = [];
        for ($w = 0; $w < 12; $w++) {
            $wStart = $weeks12Start->modify('+' . $w . ' weeks');
            $wEndIncl = $wStart->modify('+6 days');
            $wDisplayEnd = $wEndIncl > $todayStart ? $todayStart : $wEndIncl;
            $wNext = $wStart->modify('+7 days');
            if ($wDisplayEnd <= $wStart) {
                $wFullLabel = $wStart->format('Y-m-d');
            } elseif ($wStart->format('Y') !== $wDisplayEnd->format('Y')) {
                $wFullLabel = $wStart->format('Y-m-d') . ' ~ ' . $wDisplayEnd->format('Y-m-d');
            } else {
                $wFullLabel = $wStart->format('Y-m-d') . ' ~ ' . $wDisplayEnd->format('m-d');
            }
            $weekRanges[] = [
                'key' => $wStart->format('Y-m-d'),
                'label' => $wStart->format('m/d'),
                'fullLabel' => $wFullLabel,
                'start' => $fmtDate($wStart),
                'end' => $fmtDate($wNext),
            ];
            for ($d = 0; $d < 7; $d++) {
                $dayToWeekIdx[$wStart->modify('+' . $d . ' days')->format('Y-m-d')] = $w;
            }
        }

        // Weekly order revenue & counts (12 weeks)
        $weekRevByIdx = array_fill(0, 12, 0.0);
        $weekCntByIdx = array_fill(0, 12, 0);
        $weekSelect = [];
        $weekParams = [];
        foreach ($weekRanges as $wIdx => $wr) {
            $weekSelect[] = "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN {$amountExpr} ELSE 0 END) AS w_{$wIdx}_rev";
            $weekSelect[] = "SUM(CASE WHEN {$dateCol} >= %s AND {$dateCol} < %s THEN 1 ELSE 0 END) AS w_{$wIdx}_cnt";
            $weekParams[] = $wr['start'];
            $weekParams[] = $wr['end'];
            $weekParams[] = $wr['start'];
            $weekParams[] = $wr['end'];
        }
        $weekParams[] = $w12;
        $weekParams[] = $tEnd;
        if ($hpos) {
            $weekSql = 'SELECT ' . implode(', ', $weekSelect)
                . " FROM {$ordersTable} o"
                . " WHERE o.type = 'shop_order' AND o.status IN ('wc-processing', 'wc-completed') AND o.date_created_gmt >= %s AND o.date_created_gmt < %s";
        } else {
            $weekSql = 'SELECT ' . implode(', ', $weekSelect)
                . " FROM {$wpdb->posts} p"
                . " LEFT JOIN {$wpdb->postmeta} pm ON pm.post_id = p.ID AND pm.meta_key = '_order_total'"
                . " WHERE p.post_type = 'shop_order' AND p.post_status IN ('wc-processing', 'wc-completed') AND p.post_date >= %s AND p.post_date < %s";
        }
        $weekRow = $wpdb->get_row($wpdb->prepare($weekSql, $weekParams), ARRAY_A);
        if (is_array($weekRow)) {
            for ($wIdx = 0; $wIdx < 12; $wIdx++) {
                $weekRevByIdx[$wIdx] = (float) ($weekRow["w_{$wIdx}_rev"] ?? 0);
                $weekCntByIdx[$wIdx] = (int) ($weekRow["w_{$wIdx}_cnt"] ?? 0);
            }
        }

        // All-time monthly order revenue & counts (feeds months12, yearly, and all-time cumulative)
        $ordersByYm = [];
        if (method_exists($wpdb, 'get_results')) {
            if ($hpos) {
                $ymExpr = 'LEFT(DATE_ADD(o.date_created_gmt, INTERVAL %d SECOND), 7)';
                $monthlyOrdersSql = "SELECT {$ymExpr} AS ym, COUNT(*) AS cnt, SUM({$amountExpr}) AS rev
                     FROM {$ordersTable} o
                     WHERE o.type = 'shop_order' AND o.status IN ('wc-processing', 'wc-completed')
                     GROUP BY ym
                     ORDER BY ym ASC";
                $monthlyOrderRows = $wpdb->get_results($wpdb->prepare($monthlyOrdersSql, $tzOffset), ARRAY_A);
            } else {
                $monthlyOrdersSql = "SELECT LEFT(p.post_date, 7) AS ym, COUNT(*) AS cnt, SUM({$amountExpr}) AS rev
                     FROM {$wpdb->posts} p
                     LEFT JOIN {$wpdb->postmeta} pm ON pm.post_id = p.ID AND pm.meta_key = '_order_total'
                     WHERE p.post_type = 'shop_order' AND p.post_status IN ('wc-processing', 'wc-completed')
                     GROUP BY ym
                     ORDER BY ym ASC";
                $monthlyOrderRows = $wpdb->get_results($monthlyOrdersSql, ARRAY_A);
            }
            if (is_array($monthlyOrderRows)) {
                foreach ($monthlyOrderRows as $mr) {
                    $ym = trim((string) ($mr['ym'] ?? ''));
                    if (preg_match('/^\d{4}-\d{2}$/', $ym)) {
                        $ordersByYm[$ym] = [
                            'rev' => (float) ($mr['rev'] ?? 0),
                            'cnt' => max(0, (int) ($mr['cnt'] ?? 0)),
                        ];
                    }
                }
            }
        }

        // Build 12 monthly buckets
        $months12Start = $monthStart->modify('-11 months');
        $monthRanges = [];
        $ymToMonthIdx = [];
        $monthRevByIdx = array_fill(0, 12, 0.0);
        $monthCntByIdx = array_fill(0, 12, 0);
        for ($m = 0; $m < 12; $m++) {
            $mDt = $months12Start->modify('+' . $m . ' months');
            $ym = $mDt->format('Y-m');
            $ymToMonthIdx[$ym] = $m;
            $label = ($m === 0 || $mDt->format('m') === '01')
                ? $mDt->format('y/m')
                : ($mDt->format('n') . '月');
            $monthRanges[] = [
                'key' => $ym,
                'label' => $label,
                'fullLabel' => $mDt->format('Y年n月'),
            ];
            if (isset($ordersByYm[$ym])) {
                $monthRevByIdx[$m] = $ordersByYm[$ym]['rev'];
                $monthCntByIdx[$m] = $ordersByYm[$ym]['cnt'];
            }
        }

        // Build yearly buckets (at least last 3 years or from earliest order year)
        $currentYear = (int) $now->format('Y');
        $earliestYear = $currentYear - 2;
        $earliestYm = $monthStart->modify('-5 months')->format('Y-m');
        foreach (array_keys($ordersByYm) as $ym) {
            $y = (int) substr($ym, 0, 4);
            if ($y >= 2000 && $y < $earliestYear) {
                $earliestYear = $y;
            }
            if ($ym < $earliestYm) {
                $earliestYm = $ym;
            }
        }

        $yearRanges = [];
        $yearToIdx = [];
        for ($y = $earliestYear; $y <= $currentYear; $y++) {
            $yStr = (string) $y;
            $yearToIdx[$yStr] = count($yearRanges);
            $yearRanges[] = [
                'key' => $yStr,
                'label' => $yStr . '年',
                'fullLabel' => $yStr . ' 年',
            ];
        }
        $yearRevByIdx = array_fill(0, count($yearRanges), 0.0);
        $yearCntByIdx = array_fill(0, count($yearRanges), 0);
        foreach ($ordersByYm as $ym => $vals) {
            $yStr = substr($ym, 0, 4);
            if (isset($yearToIdx[$yStr])) {
                $yIdx = $yearToIdx[$yStr];
                $yearRevByIdx[$yIdx] += $vals['rev'];
                $yearCntByIdx[$yIdx] += $vals['cnt'];
            }
        }

        // Build all-time cumulative buckets (monthly if <= 36 months span, otherwise yearly)
        $currentYm = $monthStart->format('Y-m');
        $allStartDt = DateTimeImmutable::createFromFormat('Y-m-d', $earliestYm . '-01', $tz) ?: $monthStart->modify('-5 months');
        $monthSpan = (($currentYear - (int) $allStartDt->format('Y')) * 12) + ((int) $monthStart->format('m') - (int) $allStartDt->format('m')) + 1;
        $allUseYearly = $monthSpan > 36;
        $allRanges = [];
        $allKeyToIdx = [];
        if ($allUseYearly) {
            $allRanges = $yearRanges;
            $allKeyToIdx = $yearToIdx;
            $allRevByIdx = $yearRevByIdx;
            $allCntByIdx = $yearCntByIdx;
        } else {
            $cursor = $allStartDt;
            while ($cursor->format('Y-m') <= $currentYm) {
                $ym = $cursor->format('Y-m');
                $idx = count($allRanges);
                $allKeyToIdx[$ym] = $idx;
                $label = ($idx === 0 || $cursor->format('m') === '01')
                    ? $cursor->format('y/m')
                    : ($cursor->format('n') . '月');
                $allRanges[] = [
                    'key' => $ym,
                    'label' => $label,
                    'fullLabel' => $cursor->format('Y年n月'),
                ];
                $cursor = $cursor->modify('+1 month');
            }
            $allRevByIdx = array_fill(0, count($allRanges), 0.0);
            $allCntByIdx = array_fill(0, count($allRanges), 0);
            foreach ($ordersByYm as $ym => $vals) {
                if (isset($allKeyToIdx[$ym])) {
                    $allRevByIdx[$allKeyToIdx[$ym]] = $vals['rev'];
                    $allCntByIdx[$allKeyToIdx[$ym]] = $vals['cnt'];
                }
            }
        }

        // Today hourly buckets (00:00 .. 23:00) for unified 'today' range
        $todayDateStr = $todayStart->format('Y-m-d');
        $hourRanges = [];
        $hourRevByIdx = array_fill(0, 24, 0.0);
        $hourCntByIdx = array_fill(0, 24, 0);
        for ($hr = 0; $hr < 24; $hr++) {
            $hh = str_pad((string) $hr, 2, '0', STR_PAD_LEFT);
            $hourRanges[] = [
                'key' => $todayDateStr . ' ' . $hh,
                'date' => $todayDateStr . ' ' . $hh . ':00',
                'label' => $hh . ':00',
                'fullLabel' => $todayDateStr . ' ' . $hh . ':00 – ' . $hh . ':59',
            ];
        }
        if (method_exists($wpdb, 'get_results')) {
            if ($hpos) {
                $hourSql = "SELECT HOUR(DATE_ADD(o.date_created_gmt, INTERVAL %d SECOND)) AS hr,
                        SUM(COALESCE(o.total_amount, 0)) AS rev,
                        COUNT(*) AS cnt
                     FROM {$ordersTable} o
                     WHERE o.type = 'shop_order' AND o.status IN ('wc-processing', 'wc-completed')
                       AND o.date_created_gmt >= %s AND o.date_created_gmt < %s
                     GROUP BY hr";
                $hourRows = $wpdb->get_results($wpdb->prepare($hourSql, $tzOffset, $t0, $tEnd), ARRAY_A);
            } else {
                $hourSql = "SELECT HOUR(p.post_date) AS hr,
                        SUM(COALESCE(CAST(pm.meta_value AS DECIMAL(18,4)), 0)) AS rev,
                        COUNT(*) AS cnt
                     FROM {$wpdb->posts} p
                     LEFT JOIN {$wpdb->postmeta} pm ON pm.post_id = p.ID AND pm.meta_key = '_order_total'
                     WHERE p.post_type = 'shop_order' AND p.post_status IN ('wc-processing', 'wc-completed')
                       AND p.post_date >= %s AND p.post_date < %s
                     GROUP BY hr";
                $hourRows = $wpdb->get_results($wpdb->prepare($hourSql, $t0, $tEnd), ARRAY_A);
            }
            if (is_array($hourRows)) {
                foreach ($hourRows as $hrRow) {
                    $hIdx = (int) ($hrRow['hr'] ?? -1);
                    if ($hIdx >= 0 && $hIdx < 24) {
                        $hourRevByIdx[$hIdx] = (float) ($hrRow['rev'] ?? 0);
                        $hourCntByIdx[$hIdx] = max(0, (int) ($hrRow['cnt'] ?? 0));
                    }
                }
            }
        }

        // Product sales quantities: Query A (last 12 weeks by day -> days7/days30/weeks12) + Query B (all-time by month -> months12/yearly/all) + Query C (today by hour)
        $prodByHourToday = [];
        $prodByDay30 = [];
        $prodByWeek12 = [];
        $prodByMonth12 = [];
        $prodByYear = [];
        $prodByAll = [];

        $normalizeProdRow = static function (array $r): ?array {
            $q = max(0, (int) ($r['qty'] ?? 0));
            if ($q <= 0) {
                return null;
            }
            $rev = max(0.0, (float) ($r['rev'] ?? 0));
            $pid = max(0, (int) ($r['product_id'] ?? 0));
            $rawName = trim((string) ($r['product_name'] ?? ''));
            if ($rawName !== '' && function_exists('wp_strip_all_tags')) {
                $rawName = wp_strip_all_tags($rawName);
            }
            $name = $rawName !== '' ? html_entity_decode($rawName, ENT_QUOTES, 'UTF-8') : '(未知商品)';
            $url = $pid > 0 && function_exists('admin_url') ? admin_url('post.php?post=' . $pid . '&action=edit') : '';
            $key = $pid > 0 ? 'p_' . $pid : 'n_' . substr(md5($name), 0, 8);
            return ['key' => $key, 'productId' => $pid, 'name' => $name, 'qty' => $q, 'revenue' => $rev, 'url' => $url];
        };

        $addProdBucket = static function (array &$map, int $bucketIdx, array $item): void {
            $k = $item['key'];
            if (!isset($map[$bucketIdx][$k])) {
                $map[$bucketIdx][$k] = [
                    'key' => $k,
                    'productId' => $item['productId'],
                    'name' => $item['name'],
                    'qty' => 0,
                    'revenue' => 0.0,
                    'url' => $item['url'],
                ];
            }
            $map[$bucketIdx][$k]['qty'] += $item['qty'];
            $map[$bucketIdx][$k]['revenue'] += $item['revenue'];
        };

        $orderItemsTable = $wpdb->prefix . 'woocommerce_order_items';
        $orderItemMetaTable = $wpdb->prefix . 'woocommerce_order_itemmeta';
        if (
            method_exists($wpdb, 'get_results')
            && $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $orderItemsTable)) === $orderItemsTable
            && $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $orderItemMetaTable)) === $orderItemMetaTable
        ) {
            // Query A: Last 12 weeks by local day (powers days7, days30, weeks12)
            if ($hpos) {
                $dailyProdSql = "SELECT
                        LEFT(DATE_ADD(o.date_created_gmt, INTERVAL %d SECOND), 10) AS day_date,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$ordersTable} o
                        ON o.id = oi.order_id
                       AND o.type = 'shop_order'
                       AND o.status IN ('wc-processing', 'wc-completed')
                       AND o.date_created_gmt >= %s
                       AND o.date_created_gmt < %s
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY day_date, product_id, prod.post_title";
                $dailyProdRows = $wpdb->get_results($wpdb->prepare($dailyProdSql, $tzOffset, $w12, $tEnd), ARRAY_A);
            } else {
                $dailyProdSql = "SELECT
                        LEFT(p.post_date, 10) AS day_date,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$wpdb->posts} p
                        ON p.ID = oi.order_id
                       AND p.post_type = 'shop_order'
                       AND p.post_status IN ('wc-processing', 'wc-completed')
                       AND p.post_date >= %s
                       AND p.post_date < %s
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY day_date, product_id, prod.post_title";
                $dailyProdRows = $wpdb->get_results($wpdb->prepare($dailyProdSql, $w12, $tEnd), ARRAY_A);
            }

            if (is_array($dailyProdRows)) {
                foreach ($dailyProdRows as $r) {
                    $item = $normalizeProdRow($r);
                    if ($item === null) {
                        continue;
                    }
                    $dayStr = trim((string) ($r['day_date'] ?? ''));
                    if (isset($dayDateToIdx[$dayStr])) {
                        $addProdBucket($prodByDay30, $dayDateToIdx[$dayStr], $item);
                    }
                    if (isset($dayToWeekIdx[$dayStr])) {
                        $addProdBucket($prodByWeek12, $dayToWeekIdx[$dayStr], $item);
                    }
                }
            }

            // Query C: Today by local hour (powers unified 'today' range)
            if ($hpos) {
                $todayProdSql = "SELECT
                        HOUR(DATE_ADD(o.date_created_gmt, INTERVAL %d SECOND)) AS hr,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$ordersTable} o
                        ON o.id = oi.order_id
                       AND o.type = 'shop_order'
                       AND o.status IN ('wc-processing', 'wc-completed')
                       AND o.date_created_gmt >= %s
                       AND o.date_created_gmt < %s
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY hr, product_id, prod.post_title";
                $todayProdRows = $wpdb->get_results($wpdb->prepare($todayProdSql, $tzOffset, $t0, $tEnd), ARRAY_A);
            } else {
                $todayProdSql = "SELECT
                        HOUR(p.post_date) AS hr,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$wpdb->posts} p
                        ON p.ID = oi.order_id
                       AND p.post_type = 'shop_order'
                       AND p.post_status IN ('wc-processing', 'wc-completed')
                       AND p.post_date >= %s
                       AND p.post_date < %s
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY hr, product_id, prod.post_title";
                $todayProdRows = $wpdb->get_results($wpdb->prepare($todayProdSql, $t0, $tEnd), ARRAY_A);
            }
            if (is_array($todayProdRows)) {
                foreach ($todayProdRows as $r) {
                    $item = $normalizeProdRow($r);
                    $hIdx = (int) ($r['hr'] ?? -1);
                    if ($item !== null && $hIdx >= 0 && $hIdx < 24) {
                        $addProdBucket($prodByHourToday, $hIdx, $item);
                    }
                }
            }

            // Query B: All-time by local month (powers months12, yearly, all-time)
            if ($hpos) {
                $monthlyProdSql = "SELECT
                        LEFT(DATE_ADD(o.date_created_gmt, INTERVAL %d SECOND), 7) AS ym,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$ordersTable} o
                        ON o.id = oi.order_id
                       AND o.type = 'shop_order'
                       AND o.status IN ('wc-processing', 'wc-completed')
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY ym, product_id, prod.post_title";
                $monthlyProdRows = $wpdb->get_results($wpdb->prepare($monthlyProdSql, $tzOffset), ARRAY_A);
            } else {
                $monthlyProdSql = "SELECT
                        LEFT(p.post_date, 7) AS ym,
                        CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED) AS product_id,
                        COALESCE(NULLIF(prod.post_title, ''), MAX(oi.order_item_name)) AS product_name,
                        SUM(COALESCE(CAST(qty.meta_value AS SIGNED), 0)) AS qty,
                        SUM(COALESCE(CAST(tot.meta_value AS DECIMAL(18,4)), 0)) AS rev
                     FROM {$orderItemsTable} oi
                     INNER JOIN {$wpdb->posts} p
                        ON p.ID = oi.order_id
                       AND p.post_type = 'shop_order'
                       AND p.post_status IN ('wc-processing', 'wc-completed')
                     LEFT JOIN {$orderItemMetaTable} pid ON pid.order_item_id = oi.order_item_id AND pid.meta_key = '_product_id'
                     LEFT JOIN {$orderItemMetaTable} qty ON qty.order_item_id = oi.order_item_id AND qty.meta_key = '_qty'
                     LEFT JOIN {$orderItemMetaTable} tot ON tot.order_item_id = oi.order_item_id AND tot.meta_key = '_line_total'
                     LEFT JOIN {$wpdb->posts} prod ON prod.ID = CAST(COALESCE(pid.meta_value, '0') AS UNSIGNED)
                     WHERE oi.order_item_type = 'line_item'
                     GROUP BY ym, product_id, prod.post_title";
                $monthlyProdRows = $wpdb->get_results($monthlyProdSql, ARRAY_A);
            }

            if (is_array($monthlyProdRows)) {
                foreach ($monthlyProdRows as $r) {
                    $item = $normalizeProdRow($r);
                    if ($item === null) {
                        continue;
                    }
                    $ym = trim((string) ($r['ym'] ?? ''));
                    if (isset($ymToMonthIdx[$ym])) {
                        $addProdBucket($prodByMonth12, $ymToMonthIdx[$ym], $item);
                    }
                    $yStr = substr($ym, 0, 4);
                    if (isset($yearToIdx[$yStr])) {
                        $addProdBucket($prodByYear, $yearToIdx[$yStr], $item);
                    }
                    $allKey = $allUseYearly ? $yStr : $ym;
                    if (isset($allKeyToIdx[$allKey])) {
                        $addProdBucket($prodByAll, $allKeyToIdx[$allKey], $item);
                    }
                }
            }
        }

        $sortRank = static fn(array $a, array $b): int => ($b['qty'] <=> $a['qty']) ?: ($b['revenue'] <=> $a['revenue']);

        $buildAnalyticsView = static function (
            array $buckets,
            array $revByIdx,
            array $cntByIdx,
            array $prodByIdx,
            string $rangeSpan,
            bool $cumulative = false
        ) use ($sortRank, $formatMoney): array {
            $totals = [];
            $totalQty = 0;
            $bucketCount = count($buckets);
            for ($i = 0; $i < $bucketCount; $i++) {
                foreach ($prodByIdx[$i] ?? [] as $k => $item) {
                    $totalQty += $item['qty'];
                    if (!isset($totals[$k])) {
                        $totals[$k] = [
                            'key' => $k,
                            'productId' => $item['productId'],
                            'name' => $item['name'],
                            'qty' => 0,
                            'revenue' => 0.0,
                            'url' => $item['url'],
                        ];
                    }
                    $totals[$k]['qty'] += $item['qty'];
                    $totals[$k]['revenue'] += $item['revenue'];
                }
            }

            $sorted = array_values($totals);
            usort($sorted, $sortRank);

            $topProducts = array_map(static fn(array $item): array => [
                'key' => $item['key'],
                'productId' => $item['productId'],
                'name' => $item['name'],
                'qty' => $item['qty'],
                'sharePct' => $totalQty > 0 ? round(($item['qty'] / $totalQty) * 100, 1) : 0.0,
                'revenue' => round($item['revenue'], 2),
                'revenueFormatted' => $formatMoney($item['revenue']),
                'url' => $item['url'],
            ], array_slice($sorted, 0, 100));

            $points = [];
            $totalRev = 0.0;
            $totalOrders = 0;
            $runningRev = 0.0;
            $runningOrders = 0;

            for ($i = 0; $i < $bucketCount; $i++) {
                $b = $buckets[$i];
                $r = (float) ($revByIdx[$i] ?? 0.0);
                $c = max(0, (int) ($cntByIdx[$i] ?? 0));
                $totalRev += $r;
                $totalOrders += $c;
                $runningRev += $r;
                $runningOrders += $c;

                $pointRev = $cumulative ? $runningRev : $r;
                $pointOrders = $cumulative ? $runningOrders : $c;
                $point = [
                    'key' => $b['key'] ?? ($b['date'] ?? (string) $i),
                    'date' => $b['fullLabel'] ?? ($b['date'] ?? $b['label']),
                    'label' => $b['label'],
                    'revenue' => round($pointRev, 2),
                    'revenueFormatted' => $formatMoney($pointRev),
                    'orders' => $pointOrders,
                ];
                if ($cumulative) {
                    $point['periodRevenue'] = round($r, 2);
                    $point['periodRevenueFormatted'] = $formatMoney($r);
                    $point['periodOrders'] = $c;
                }
                $points[] = $point;
            }

            $aov = $totalOrders > 0 ? ($totalRev / $totalOrders) : 0.0;
            return [
                'rangeSpan' => $rangeSpan,
                'cumulative' => $cumulative,
                'points' => $points,
                'totalRevenue' => round($totalRev, 2),
                'totalRevenueFormatted' => $formatMoney($totalRev),
                'totalOrders' => $totalOrders,
                'aov' => round($aov, 2),
                'aovFormatted' => $totalOrders > 0 ? $formatMoney($aov) : '-',
                'totalQty' => $totalQty,
                'topProducts' => $topProducts,
            ];
        };

        $periodToday = $buildPeriod((float) ($row['today_rev'] ?? 0), (int) ($row['today_cnt'] ?? 0), (float) ($row['yesterday_rev'] ?? 0), (int) ($row['yesterday_cnt'] ?? 0), '较昨日');
        $periodDays7 = $buildPeriod((float) ($row['days7_rev'] ?? 0), (int) ($row['days7_cnt'] ?? 0), (float) ($row['prev7_rev'] ?? 0), (int) ($row['prev7_cnt'] ?? 0), '较前 7 天');
        $periodDays30 = $buildPeriod((float) ($row['days30_rev'] ?? 0), (int) ($row['days30_cnt'] ?? 0), (float) ($row['prev30_rev'] ?? 0), (int) ($row['prev30_cnt'] ?? 0), '较前 30 天');
        $periodMonth = $buildPeriod((float) ($row['month_rev'] ?? 0), (int) ($row['month_cnt'] ?? 0), (float) ($row['prev_month_rev'] ?? 0), (int) ($row['prev_month_cnt'] ?? 0), '较上月');

        $day30RevByIdx = array_map(static fn(array $d): float => (float) $d['revenue'], $daily30);
        $day30CntByIdx = array_map(static fn(array $d): int => (int) $d['orders'], $daily30);
        $day7Ranges = array_slice($dayRanges, -7);
        $day7RevByIdx = array_slice($day30RevByIdx, -7);
        $day7CntByIdx = array_slice($day30CntByIdx, -7);
        $prodByDay7 = [];
        for ($i = 0; $i < 7; $i++) {
            if (isset($prodByDay30[$i + 23])) {
                $prodByDay7[$i] = $prodByDay30[$i + 23];
            }
        }

        $analyticsToday = $buildAnalyticsView(
            $hourRanges,
            $hourRevByIdx,
            $hourCntByIdx,
            $prodByHourToday,
            '今日 · ' . $todayDateStr
        ) + ['period' => $periodToday];
        $analyticsDays7 = $buildAnalyticsView(
            $day7Ranges,
            $day7RevByIdx,
            $day7CntByIdx,
            $prodByDay7,
            $day7Ranges[0]['label'] . ' – ' . $day7Ranges[6]['label']
        ) + ['period' => $periodDays7];
        $analyticsDays30 = $buildAnalyticsView(
            $dayRanges,
            $day30RevByIdx,
            $day30CntByIdx,
            $prodByDay30,
            $dayRanges[0]['label'] . ' – ' . $dayRanges[29]['label']
        ) + ['period' => $periodDays30];
        $weeks12SpanText = $weeks12Start->format('Y') !== $todayStart->format('Y')
            ? ($weeks12Start->format('Y/m/d') . ' – ' . $todayStart->format('Y/m/d'))
            : ($weeks12Start->format('m/d') . ' – ' . $todayStart->format('m/d'));
        $analyticsWeeks12 = $buildAnalyticsView(
            $weekRanges,
            $weekRevByIdx,
            $weekCntByIdx,
            $prodByWeek12,
            '近 12 周 · ' . $weeks12SpanText
        );
        $analyticsMonths12 = $buildAnalyticsView(
            $monthRanges,
            $monthRevByIdx,
            $monthCntByIdx,
            $prodByMonth12,
            '近 12 个月 · ' . $monthRanges[0]['key'] . ' – ' . $monthRanges[11]['key']
        );
        $analyticsYearly = $buildAnalyticsView(
            $yearRanges,
            $yearRevByIdx,
            $yearCntByIdx,
            $prodByYear,
            '历年 · ' . $yearRanges[0]['key'] . ' – ' . $yearRanges[count($yearRanges) - 1]['key']
        );
        $analyticsAll = $buildAnalyticsView(
            $allRanges,
            $allRevByIdx,
            $allCntByIdx,
            $prodByAll,
            '全部历史累计 · ' . $allRanges[0]['key'] . ' 至今',
            true
        );

        $topProducts7 = $analyticsDays7['topProducts'];
        $topProducts30 = $analyticsDays30['topProducts'];
        $totalQty7 = $analyticsDays7['totalQty'];
        $totalQty30 = $analyticsDays30['totalQty'];

        $ordersBase = $hpos
            ? admin_url('admin.php?page=wc-orders')
            : admin_url('edit.php?post_type=shop_order');
        $statusUrl = static fn(string $status): string => $hpos
            ? admin_url('admin.php?page=wc-orders&status=' . rawurlencode($status))
            : admin_url('edit.php?post_status=' . rawurlencode($status) . '&post_type=shop_order');
        $processingUrl = $statusUrl('wc-processing');
        $onHoldUrl = $statusUrl('wc-on-hold');

        if ($statusCounts['wc-processing'] > 0 && $statusCounts['wc-on-hold'] === 0) {
            $queueUrl = $processingUrl;
        } elseif ($statusCounts['wc-on-hold'] > 0 && $statusCounts['wc-processing'] === 0) {
            $queueUrl = $onHoldUrl;
        } elseif ($statusCounts['wc-processing'] === 0 && $statusCounts['wc-on-hold'] === 0 && $statusCounts['wc-pending'] > 0) {
            $queueUrl = $statusUrl('wc-pending');
        } else {
            $queueUrl = $ordersBase;
        }

        $analyticsEnabled = (!class_exists('\Automattic\WooCommerce\Utilities\FeaturesUtil')
            || \Automattic\WooCommerce\Utilities\FeaturesUtil::feature_is_enabled('analytics'))
            && !apply_filters('woocommerce_admin_disabled', false);
        $analyticsUrl = $analyticsEnabled ? admin_url('admin.php?page=wc-admin&path=/analytics/overview') : '';
        $revenueUrl = $analyticsEnabled ? admin_url('admin.php?page=wc-admin&path=/analytics/revenue') : $ordersBase;
        $ordersReportUrl = $analyticsEnabled ? admin_url('admin.php?page=wc-admin&path=/analytics/orders') : $ordersBase;
        $productsPublishedUrl = admin_url('edit.php?post_type=product&post_status=publish');
        $lowStockUrl = ($analyticsEnabled && get_option('woocommerce_manage_stock') === 'yes')
            ? admin_url('admin.php?page=wc-admin&path=/analytics/stock&type=lowstock')
            : $productsPublishedUrl;

        return [
            'currency' => function_exists('get_woocommerce_currency') ? (string) get_woocommerce_currency() : '',
            'currencySymbol' => function_exists('get_woocommerce_currency_symbol')
                ? html_entity_decode((string) get_woocommerce_currency_symbol(), ENT_QUOTES, 'UTF-8')
                : '',
            'currencyPosition' => (string) get_option('woocommerce_currency_pos', 'left'),
            'updatedAt' => $now->format('H:i:s'),
            'periods' => [
                'today' => $periodToday,
                'days7' => $periodDays7,
                'days30' => $periodDays30,
                'month' => $periodMonth,
            ],
            'daily7' => $daily7,
            'daily30' => $daily30,
            'topProducts' => [
                'days7' => $topProducts7,
                'days30' => $topProducts30,
                'totalQty7' => $totalQty7,
                'totalQty30' => $totalQty30,
            ],
            'analytics' => [
                'today' => $analyticsToday,
                'days7' => $analyticsDays7,
                'days30' => $analyticsDays30,
                'weeks12' => $analyticsWeeks12,
                'months12' => $analyticsMonths12,
                'yearly' => $analyticsYearly,
                'all' => $analyticsAll,
            ],
            'queue' => [
                'processing' => $statusCounts['wc-processing'],
                'onHold' => $statusCounts['wc-on-hold'],
                'pending' => $statusCounts['wc-pending'],
                'actionable' => $statusCounts['wc-processing'] + $statusCounts['wc-on-hold'],
            ],
            'catalog' => [
                'published' => $publishedProducts,
                'outOfStock' => $outOfStock,
                'lowStock' => $lowStock,
                'managedStock' => $managedStock,
                'lowStockVariations' => $lowStockVariations,
                'lowThreshold' => $lowThreshold,
            ],
            'links' => [
                'orders' => $ordersBase,
                'ordersReport' => $ordersReportUrl,
                'revenue' => $revenueUrl,
                'processing' => $processingUrl,
                'onHold' => $onHoldUrl,
                'queue' => $queueUrl,
                'analytics' => $analyticsUrl,
                'products' => $productsPublishedUrl,
                'outOfStock' => admin_url('edit.php?post_type=product&stock_status=outofstock'),
                'lowStock' => $lowStockUrl,
            ],
        ];
    }

    private static function formatCompactCount(int $count): string
    {
        if ($count >= 10000) {
            $value = round($count / 10000, $count >= 100000 ? 1 : 2);
            return rtrim(rtrim((string) $value, '0'), '.') . '万';
        }
        return function_exists('number_format_i18n') ? (string) number_format_i18n($count) : number_format($count);
    }

    /** @return list<array{id: int, title: string, total: int, daily: array<string, int>, hourly: array<string, int>, url: string}> */
    private static function loadViewEntries(string $postType): array
    {
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || empty($wpdb->posts) || empty($wpdb->postmeta) || !method_exists($wpdb, 'get_results') || !method_exists($wpdb, 'prepare')) {
            return [];
        }

        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT
                p.ID,
                p.post_title,
                CAST(COALESCE(v.meta_value, l.meta_value, '0') AS UNSIGNED) AS total_views,
                d.meta_value AS daily_views,
                h.meta_value AS hourly_views
             FROM {$wpdb->posts} p
             LEFT JOIN {$wpdb->postmeta} v ON v.post_id = p.ID AND v.meta_key = '_oyiso_view_count'
             LEFT JOIN {$wpdb->postmeta} l ON l.post_id = p.ID AND l.meta_key = '_oyiso_click_count'
             LEFT JOIN {$wpdb->postmeta} d ON d.post_id = p.ID AND d.meta_key = '_oyiso_daily_view_counts'
             LEFT JOIN {$wpdb->postmeta} h ON h.post_id = p.ID AND h.meta_key = '_oyiso_hourly_view_counts'
             WHERE p.post_type = %s AND p.post_status = 'publish'",
            $postType
        ), ARRAY_A);
        if (!is_array($rows) || !$rows) {
            return [];
        }

        $entries = [];
        foreach ($rows as $row) {
            $id = max(0, (int) ($row['ID'] ?? 0));
            if ($id <= 0) {
                continue;
            }
            $rawTitle = trim((string) ($row['post_title'] ?? ''));
            if ($rawTitle !== '') {
                if (function_exists('wp_strip_all_tags')) {
                    $rawTitle = wp_strip_all_tags($rawTitle);
                }
                $title = html_entity_decode($rawTitle, ENT_QUOTES, 'UTF-8');
            } else {
                $title = '(无标题)';
            }

            $daily = [];
            $dailySum = 0;
            $rawDaily = $row['daily_views'] ?? null;
            $decoded = is_string($rawDaily) && function_exists('is_serialized') && is_serialized($rawDaily)
                ? @unserialize($rawDaily, ['allowed_classes' => false])
                : (is_array($rawDaily) ? $rawDaily : null);
            if (is_array($decoded)) {
                foreach ($decoded as $dayKey => $cnt) {
                    if (!is_string($dayKey) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dayKey)) {
                        continue;
                    }
                    $n = max(0, (int) $cnt);
                    if ($n > 0) {
                        $daily[$dayKey] = $n;
                        $dailySum += $n;
                    }
                }
            }

            $hourly = [];
            $rawHourly = $row['hourly_views'] ?? null;
            $decodedHourly = is_string($rawHourly) && function_exists('is_serialized') && is_serialized($rawHourly)
                ? @unserialize($rawHourly, ['allowed_classes' => false])
                : (is_array($rawHourly) ? $rawHourly : null);
            if (is_array($decodedHourly)) {
                foreach ($decodedHourly as $hourKey => $cnt) {
                    if (!is_string($hourKey) || !preg_match('/^\d{4}-\d{2}-\d{2} \d{2}$/', $hourKey)) {
                        continue;
                    }
                    $n = max(0, (int) $cnt);
                    if ($n > 0) {
                        $hourly[$hourKey] = $n;
                    }
                }
            }

            $storedTotal = max(0, (int) ($row['total_views'] ?? 0));
            $total = max($storedTotal, $dailySum);
            $editUrl = function_exists('admin_url') ? admin_url('post.php?post=' . $id . '&action=edit') : '';

            $entries[] = [
                'id' => $id,
                'title' => $title,
                'total' => $total,
                'daily' => $daily,
                'hourly' => $hourly,
                'url' => $editUrl,
            ];
        }

        return $entries;
    }

    /** @return array{range: string, startDay: string, endDay: string, allTime: bool} */
    private static function resolveViewRangeBounds(string $range, DateTimeImmutable $todayStart): array
    {
        $endDay = $todayStart->format('Y-m-d');
        if ($range === 'today') {
            return ['range' => 'today', 'startDay' => $endDay, 'endDay' => $endDay, 'allTime' => false];
        }
        if ($range === 'days30') {
            return ['range' => 'days30', 'startDay' => $todayStart->modify('-29 days')->format('Y-m-d'), 'endDay' => $endDay, 'allTime' => false];
        }
        if ($range === 'weeks12') {
            $dow = (int) $todayStart->format('N');
            $thisMonday = $todayStart->modify('-' . ($dow - 1) . ' days');
            return ['range' => 'weeks12', 'startDay' => $thisMonday->modify('-11 weeks')->format('Y-m-d'), 'endDay' => $endDay, 'allTime' => false];
        }
        if ($range === 'months12') {
            $monthStart = $todayStart->setDate((int) $todayStart->format('Y'), (int) $todayStart->format('m'), 1);
            return ['range' => 'months12', 'startDay' => $monthStart->modify('-11 months')->format('Y-m-d'), 'endDay' => $endDay, 'allTime' => false];
        }
        if ($range === 'all') {
            return ['range' => 'all', 'startDay' => '', 'endDay' => $endDay, 'allTime' => true];
        }
        return ['range' => 'days7', 'startDay' => $todayStart->modify('-6 days')->format('Y-m-d'), 'endDay' => $endDay, 'allTime' => false];
    }

    /** @param list<array{id: int, title: string, total: int, daily: array<string, int>, hourly: array<string, int>, url: string}> $entries
     *  @return array{items: list<array<string, mixed>>, totalViews: int}
     */
    private static function rankViewEntries(array $entries, string $range, DateTimeImmutable $todayStart): array
    {
        $bounds = self::resolveViewRangeBounds($range, $todayStart);
        $todayKey = $todayStart->format('Y-m-d');
        $todayPrefix = $todayKey . ' ';
        $ranked = [];
        $totalViews = 0;

        foreach ($entries as $entry) {
            if ($bounds['allTime']) {
                $views = $entry['total'];
            } elseif ($bounds['range'] === 'today') {
                $hourlyToday = 0;
                foreach ($entry['hourly'] as $hourKey => $cnt) {
                    if (str_starts_with($hourKey, $todayPrefix)) {
                        $hourlyToday += $cnt;
                    }
                }
                $views = max((int) ($entry['daily'][$todayKey] ?? 0), $hourlyToday);
            } else {
                $views = 0;
                foreach ($entry['daily'] as $dayKey => $cnt) {
                    if ($dayKey >= $bounds['startDay'] && $dayKey <= $bounds['endDay']) {
                        $views += $cnt;
                    }
                }
            }
            if ($views <= 0) {
                continue;
            }
            $totalViews += $views;
            $ranked[] = [
                'id' => $entry['id'],
                'title' => $entry['title'],
                'views' => $views,
                'totalViews' => $entry['total'],
                'url' => $entry['url'],
            ];
        }

        usort($ranked, static function (array $a, array $b): int {
            if ($a['views'] !== $b['views']) {
                return $b['views'] <=> $a['views'];
            }
            if ($a['totalViews'] !== $b['totalViews']) {
                return $b['totalViews'] <=> $a['totalViews'];
            }
            return $b['id'] <=> $a['id'];
        });

        return [
            'items' => $ranked,
            'totalViews' => $totalViews,
        ];
    }

    /** @param list<array<string, mixed>> $ranked
     *  @return list<array<string, mixed>>
     */
    private static function formatViewRankingSlice(array $ranked, int $totalViews, int $offset, int $limit): array
    {
        $slice = array_slice($ranked, $offset, $limit);
        $out = [];
        foreach ($slice as $idx => $item) {
            $views = (int) $item['views'];
            $allViews = (int) $item['totalViews'];
            $out[] = [
                'id' => (int) $item['id'],
                'rank' => $offset + $idx + 1,
                'title' => (string) $item['title'],
                'views' => $views,
                'viewsFormatted' => self::formatCompactCount($views),
                'totalViews' => $allViews,
                'totalViewsFormatted' => self::formatCompactCount($allViews),
                'sharePct' => $totalViews > 0 ? round(($views / $totalViews) * 100, 1) : 0.0,
                'url' => (string) $item['url'],
            ];
        }
        return $out;
    }

    /** @return array{total: int, totalFormatted: string, recent7d: int, recent7dFormatted: string, analytics: array<string, mixed>} */
    private static function viewMetricsSummary(string $postType, DateTimeImmutable $todayStart, int $rankingLimit = 8, ?DateTimeImmutable $now = null): array
    {
        $entries = self::loadViewEntries($postType);
        $todayKey = $todayStart->format('Y-m-d');
        $yesterdayKey = $todayStart->modify('-1 day')->format('Y-m-d');
        $todayPrefix = $todayKey . ' ';
        $currentHour = $now ? max(0, min(23, (int) $now->format('G'))) : max(0, min(23, (int) (new DateTimeImmutable('now', $todayStart->getTimezone()))->format('G')));

        $total = 0;
        $dailyTotals = [];
        $hourTotals = array_fill(0, 24, 0);
        $todayViews = 0;
        $earliestYm = '';

        foreach ($entries as $entry) {
            $total += $entry['total'];
            foreach ($entry['daily'] as $dayKey => $cnt) {
                $dailyTotals[$dayKey] = ($dailyTotals[$dayKey] ?? 0) + $cnt;
                $ym = substr($dayKey, 0, 7);
                if ($earliestYm === '' || $ym < $earliestYm) {
                    $earliestYm = $ym;
                }
            }

            $entryHourlyToday = 0;
            foreach ($entry['hourly'] as $hourKey => $cnt) {
                if (!str_starts_with($hourKey, $todayPrefix)) {
                    continue;
                }
                $hr = (int) substr($hourKey, 11, 2);
                if ($hr >= 0 && $hr < 24) {
                    $hourTotals[$hr] += $cnt;
                    $entryHourlyToday += $cnt;
                }
            }
            $entryDailyToday = (int) ($entry['daily'][$todayKey] ?? 0);
            if ($entryDailyToday > $entryHourlyToday) {
                $hourTotals[$currentHour] += ($entryDailyToday - $entryHourlyToday);
            }
            $todayViews += max($entryDailyToday, $entryHourlyToday);
        }

        $yesterdayViews = (int) ($dailyTotals[$yesterdayKey] ?? 0);

        $todayHourPoints = [];
        for ($hr = 0; $hr < 24; $hr++) {
            $hh = str_pad((string) $hr, 2, '0', STR_PAD_LEFT);
            $cnt = $hourTotals[$hr];
            $todayHourPoints[] = [
                'key' => $todayKey . ' ' . $hh,
                'date' => $todayKey . ' ' . $hh . ':00 – ' . $hh . ':59',
                'label' => $hh . ':00',
                'views' => $cnt,
                'viewsFormatted' => self::formatCompactCount($cnt),
            ];
        }

        $calcDelta = static function (int $current, int $previous, string $compareLabel): array {
            $deltaPct = null;
            $deltaDirection = 'flat';
            if ($previous > 0) {
                $deltaPct = round((($current - $previous) / $previous) * 100, 1);
                $deltaDirection = $deltaPct > 0 ? 'up' : ($deltaPct < 0 ? 'down' : 'flat');
            } elseif ($current > 0) {
                $deltaDirection = 'up';
            }
            return [
                'deltaPct' => $deltaPct,
                'deltaDirection' => $deltaDirection,
                'compareLabel' => $compareLabel,
            ];
        };

        // Daily 30 & 7 buckets
        $day30Points = [];
        $recent7d = 0;
        $prev7d = 0;
        $recent30d = 0;
        $prev30d = 0;
        for ($i = 59; $i >= 0; $i--) {
            $dt = $todayStart->modify('-' . $i . ' days');
            $dayKey = $dt->format('Y-m-d');
            $cnt = $dailyTotals[$dayKey] ?? 0;
            if ($i < 7) {
                $recent7d += $cnt;
            } elseif ($i < 14) {
                $prev7d += $cnt;
            }
            if ($i < 30) {
                $recent30d += $cnt;
                $day30Points[] = [
                    'key' => $dayKey,
                    'date' => $dayKey,
                    'label' => $dt->format('m/d'),
                    'views' => $cnt,
                    'viewsFormatted' => self::formatCompactCount($cnt),
                ];
            } else {
                $prev30d += $cnt;
            }
        }
        $day7Points = array_slice($day30Points, -7);

        // Weekly 12 buckets (Monday-aligned, current week clamped to today)
        $dow = (int) $todayStart->format('N');
        $thisMonday = $todayStart->modify('-' . ($dow - 1) . ' days');
        $weeks12Start = $thisMonday->modify('-11 weeks');
        $weekPoints = [];
        $weekTotal = 0;
        for ($w = 11; $w >= 0; $w--) {
            $wStart = $thisMonday->modify('-' . $w . ' weeks');
            $wEnd = $wStart->modify('+6 days');
            $wDisplayEnd = $wEnd > $todayStart ? $todayStart : $wEnd;
            $wViews = 0;
            for ($d = 0; $d < 7; $d++) {
                $dayDt = $wStart->modify('+' . $d . ' days');
                if ($dayDt > $todayStart) {
                    break;
                }
                $dk = $dayDt->format('Y-m-d');
                $wViews += $dailyTotals[$dk] ?? 0;
            }
            $weekTotal += $wViews;
            if ($wDisplayEnd <= $wStart) {
                $wDateText = $wStart->format('Y-m-d');
            } elseif ($wStart->format('Y') !== $wDisplayEnd->format('Y')) {
                $wDateText = $wStart->format('Y-m-d') . ' ~ ' . $wDisplayEnd->format('Y-m-d');
            } else {
                $wDateText = $wStart->format('Y-m-d') . ' ~ ' . $wDisplayEnd->format('m-d');
            }
            $weekPoints[] = [
                'key' => $wStart->format('Y-m-d'),
                'date' => $wDateText,
                'label' => $wStart->format('m/d'),
                'views' => $wViews,
                'viewsFormatted' => self::formatCompactCount($wViews),
            ];
        }

        // Monthly 12 buckets + monthly aggregation map
        $monthTotals = [];
        foreach ($dailyTotals as $dayKey => $cnt) {
            if ($dayKey > $todayKey) {
                continue;
            }
            $ym = substr($dayKey, 0, 7);
            $monthTotals[$ym] = ($monthTotals[$ym] ?? 0) + $cnt;
        }
        $monthStart = $todayStart->setDate((int) $todayStart->format('Y'), (int) $todayStart->format('m'), 1);
        $monthPoints = [];
        $monthTotal = 0;
        for ($m = 11; $m >= 0; $m--) {
            $mDt = $monthStart->modify('-' . $m . ' months');
            $ym = $mDt->format('Y-m');
            $mViews = $monthTotals[$ym] ?? 0;
            $monthTotal += $mViews;
            $mLabel = ($m === 11 || $mDt->format('m') === '01') ? $mDt->format('y/m') : ($mDt->format('n') . '月');
            $monthPoints[] = [
                'key' => $ym,
                'date' => $mDt->format('Y年n月'),
                'label' => $mLabel,
                'views' => $mViews,
                'viewsFormatted' => self::formatCompactCount($mViews),
            ];
        }

        // All-time cumulative curve (monthly from earliest recorded month or last 6 months, up to 12 months)
        $minStart = $monthStart->modify('-5 months');
        $maxBack = $monthStart->modify('-11 months');
        $allStartDt = $minStart;
        if ($earliestYm !== '') {
            $parsedStart = DateTimeImmutable::createFromFormat('Y-m-d', $earliestYm . '-01', $todayStart->getTimezone());
            if ($parsedStart && $parsedStart < $allStartDt) {
                $allStartDt = $parsedStart < $maxBack ? $maxBack : $parsedStart;
            }
        }
        $currentYm = $monthStart->format('Y-m');
        $allBucketDefs = [];
        $allBucketSum = 0;
        $cursor = $allStartDt;
        while ($cursor->format('Y-m') <= $currentYm) {
            $ym = $cursor->format('Y-m');
            $mViews = $monthTotals[$ym] ?? 0;
            $allBucketSum += $mViews;
            $idx = count($allBucketDefs);
            $allBucketDefs[] = [
                'key' => $ym,
                'date' => $cursor->format('Y年n月'),
                'label' => ($idx === 0 || $cursor->format('m') === '01') ? $cursor->format('y/m') : ($cursor->format('n') . '月'),
                'periodViews' => $mViews,
            ];
            $cursor = $cursor->modify('+1 month');
        }
        $allPoints = [];
        $runningAll = max(0, $total - $allBucketSum);
        foreach ($allBucketDefs as $b) {
            $runningAll += $b['periodViews'];
            $allPoints[] = [
                'key' => $b['key'],
                'date' => $b['date'],
                'label' => $b['label'],
                'views' => $runningAll,
                'viewsFormatted' => self::formatCompactCount($runningAll),
                'periodViews' => $b['periodViews'],
                'periodViewsFormatted' => self::formatCompactCount($b['periodViews']),
            ];
        }

        $buildRangeView = static function (
            string $range,
            string $rangeSpan,
            bool $cumulative,
            array $points,
            int $totalViews,
            ?array $delta = null
        ) use ($entries, $todayStart, $rankingLimit): array {
            $rankedData = self::rankViewEntries($entries, $range, $todayStart);
            $rankedItems = $rankedData['items'];
            $rankingTotal = count($rankedItems);
            $initialSlice = self::formatViewRankingSlice($rankedItems, $totalViews, 0, $rankingLimit);
            $view = [
                'rangeSpan' => $rangeSpan,
                'cumulative' => $cumulative,
                'points' => $points,
                'totalViews' => $totalViews,
                'totalViewsFormatted' => self::formatCompactCount($totalViews),
                'activeItems' => $rankingTotal,
                'ranking' => $initialSlice,
                'rankingTotal' => $rankingTotal,
                'nextOffset' => count($initialSlice),
                'hasMore' => count($initialSlice) < $rankingTotal,
            ];
            if ($delta !== null) {
                $view += $delta;
            }
            return $view;
        };

        $analytics = [
            'today' => $buildRangeView(
                'today',
                '今日 · ' . $todayKey,
                false,
                $todayHourPoints,
                $todayViews,
                $calcDelta($todayViews, $yesterdayViews, '较昨日')
            ),
            'days7' => $buildRangeView(
                'days7',
                $day7Points[0]['label'] . ' – ' . $day7Points[count($day7Points) - 1]['label'],
                false,
                $day7Points,
                $recent7d,
                $calcDelta($recent7d, $prev7d, '较前 7 天')
            ),
            'days30' => $buildRangeView(
                'days30',
                $day30Points[0]['label'] . ' – ' . $day30Points[count($day30Points) - 1]['label'],
                false,
                $day30Points,
                $recent30d,
                $calcDelta($recent30d, $prev30d, '较前 30 天')
            ),
            'weeks12' => $buildRangeView(
                'weeks12',
                '近 12 周 · ' . (
                    $weeks12Start->format('Y') !== $todayStart->format('Y')
                        ? ($weeks12Start->format('Y/m/d') . ' – ' . $todayStart->format('Y/m/d'))
                        : ($weeks12Start->format('m/d') . ' – ' . $todayStart->format('m/d'))
                ),
                false,
                $weekPoints,
                $weekTotal
            ),
            'months12' => $buildRangeView(
                'months12',
                '近 12 个月 · ' . $monthPoints[0]['key'] . ' – ' . $monthPoints[count($monthPoints) - 1]['key'],
                false,
                $monthPoints,
                $monthTotal
            ),
            'all' => $buildRangeView(
                'all',
                '全部历史累计 · ' . $allBucketDefs[0]['key'] . ' 至今',
                true,
                $allPoints,
                $total
            ),
        ];

        return [
            'total' => $total,
            'totalFormatted' => self::formatCompactCount($total),
            'recent7d' => $recent7d,
            'recent7dFormatted' => self::formatCompactCount($recent7d),
            'analytics' => $analytics,
        ];
    }

    /** @return array<string, mixed> */
    public static function viewRankingPage(string $postType, string $range, int $offset = 0, int $limit = 10): array
    {
        $allowedTypes = ['product', 'post', 'page'];
        if (!in_array($postType, $allowedTypes, true)) {
            $postType = 'post';
        }
        $allowedRanges = ['today', 'days7', 'days30', 'weeks12', 'months12', 'all'];
        if (!in_array($range, $allowedRanges, true)) {
            $range = 'days7';
        }
        $offset = max(0, $offset);
        $limit = max(1, min(50, $limit));

        $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
        $todayStart = (new DateTimeImmutable('now', $tz))->setTime(0, 0, 0);

        $entries = self::loadViewEntries($postType);
        $rankedData = self::rankViewEntries($entries, $range, $todayStart);
        $rankedItems = $rankedData['items'];
        $totalViews = $rankedData['totalViews'];
        $totalCount = count($rankedItems);
        $items = self::formatViewRankingSlice($rankedItems, $totalViews, $offset, $limit);
        $nextOffset = $offset + count($items);

        return [
            'postType' => $postType,
            'range' => $range,
            'items' => $items,
            'offset' => $offset,
            'limit' => $limit,
            'totalCount' => $totalCount,
            'totalViews' => $totalViews,
            'totalViewsFormatted' => self::formatCompactCount($totalViews),
            'nextOffset' => $nextOffset,
            'hasMore' => $nextOffset < $totalCount,
        ];
    }

    /** @param array<string, mixed> $values
     *  @return array<string, mixed>|null
     */
    public static function productMetrics(array $values = []): ?array
    {
        if (!self::isWooCommerceActive() || !function_exists('current_user_can') || !(current_user_can('manage_woocommerce') || current_user_can('edit_products'))) {
            return null;
        }
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || !method_exists($wpdb, 'get_row') || empty($wpdb->posts)) {
            return null;
        }

        $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
        $now = new DateTimeImmutable('now', $tz);
        $todayStart = $now->setTime(0, 0, 0);
        $days7Start = $todayStart->modify('-6 days')->format('Y-m-d H:i:s');

        $countsRow = $wpdb->get_row($wpdb->prepare(
            "SELECT
                SUM(CASE WHEN post_status = 'publish' THEN 1 ELSE 0 END) AS published_cnt,
                SUM(CASE WHEN post_status = 'draft' THEN 1 ELSE 0 END) AS draft_cnt,
                SUM(CASE WHEN post_status = 'pending' THEN 1 ELSE 0 END) AS pending_cnt,
                SUM(CASE WHEN post_status = 'private' THEN 1 ELSE 0 END) AS private_cnt,
                SUM(CASE WHEN post_status = 'publish' AND post_date >= %s THEN 1 ELSE 0 END) AS recent7_cnt
             FROM {$wpdb->posts}
             WHERE post_type = 'product' AND post_status IN ('publish', 'draft', 'pending', 'private')",
            $days7Start
        ), ARRAY_A);
        $countsRow = is_array($countsRow) ? $countsRow : [];

        $published = max(0, (int) ($countsRow['published_cnt'] ?? 0));
        $draft = max(0, (int) ($countsRow['draft_cnt'] ?? 0));
        $pending = max(0, (int) ($countsRow['pending_cnt'] ?? 0));
        $private = max(0, (int) ($countsRow['private_cnt'] ?? 0));
        $recent7d = max(0, (int) ($countsRow['recent7_cnt'] ?? 0));

        $lowThreshold = max(0, (int) get_option('woocommerce_notify_low_stock_amount', 2));
        $managedStockInfo = self::managedLowStockSummary($wpdb, $lowThreshold);
        $outOfStock = 0;
        $lowStock = $managedStockInfo['lowStock'];
        $managedStock = $managedStockInfo['managedStock'];
        $lowStockVariations = $managedStockInfo['lowStockVariations'];
        $onBackorder = $managedStockInfo['onBackorder'];
        $onSale = $managedStockInfo['onSale'];

        $viewOpts = is_array($values['oyiso_content_view_metrics_options'] ?? null) ? $values['oyiso_content_view_metrics_options'] : [];
        $viewsEnabled = !array_key_exists('oyiso_content_view_metrics_product_enabled', $viewOpts)
            ? true
            : !empty($viewOpts['oyiso_content_view_metrics_product_enabled']);
        $viewsColumn = !empty($viewOpts['oyiso_content_view_metrics_product_show_column']);
        $views = self::viewMetricsSummary('product', $todayStart, 8, $now);

        $analyticsEnabled = (!class_exists('\Automattic\WooCommerce\Utilities\FeaturesUtil')
            || \Automattic\WooCommerce\Utilities\FeaturesUtil::feature_is_enabled('analytics'))
            && !apply_filters('woocommerce_admin_disabled', false);
        $allUrl = admin_url('edit.php?post_type=product');
        $publishedUrl = admin_url('edit.php?post_type=product&post_status=publish');
        $outOfStockUrl = admin_url('edit.php?post_type=product&stock_status=outofstock');
        $lowStockUrl = ($analyticsEnabled && get_option('woocommerce_manage_stock') === 'yes')
            ? admin_url('admin.php?page=wc-admin&path=/analytics/stock&type=lowstock')
            : $publishedUrl;
        $viewsUrl = $viewsColumn
            ? admin_url('edit.php?post_type=product&orderby=oyiso_view_count&order=desc')
            : $publishedUrl;

        return [
            'published' => $published,
            'draft' => $draft,
            'pending' => $pending,
            'private' => $private,
            'recent7d' => $recent7d,
            'outOfStock' => $outOfStock,
            'lowStock' => $lowStock,
            'managedStock' => $managedStock,
            'lowStockVariations' => $lowStockVariations,
            'lowThreshold' => $lowThreshold,
            'onBackorder' => $onBackorder,
            'onSale' => $onSale,
            'stockAlerts' => $lowStock,
            'viewsEnabled' => $viewsEnabled,
            'viewsTotal' => $views['total'],
            'viewsTotalFormatted' => $views['totalFormatted'],
            'views7d' => $views['recent7d'],
            'views7dFormatted' => $views['recent7dFormatted'],
            'viewsAnalytics' => $views['analytics'],
            'links' => [
                'all' => $allUrl,
                'published' => $publishedUrl,
                'outOfStock' => $outOfStockUrl,
                'lowStock' => $lowStockUrl,
                'views' => $viewsUrl,
            ],
        ];
    }

    /** @return array<string, mixed>|null */
    private static function latestEntry(
        object $wpdb,
        string $postType,
        string $status,
        DateTimeImmutable $now,
        DateTimeZone $tz,
        string $orderColumn = 'post_date'
    ): ?array {
        if (!method_exists($wpdb, 'get_row') || !method_exists($wpdb, 'prepare') || empty($wpdb->posts)) {
            return null;
        }
        $column = $orderColumn === 'post_modified' ? 'post_modified' : 'post_date';
        $row = $wpdb->get_row($wpdb->prepare(
            "SELECT ID, post_title, {$column} AS entry_date
             FROM {$wpdb->posts}
             WHERE post_type = %s AND post_status = %s
             ORDER BY {$column} DESC, ID DESC
             LIMIT 1",
            $postType,
            $status
        ), ARRAY_A);
        if (!is_array($row) || empty($row['ID'])) {
            return null;
        }
        $id = (int) $row['ID'];
        $rawTitle = trim((string) ($row['post_title'] ?? ''));
        if ($rawTitle !== '') {
            if (function_exists('wp_strip_all_tags')) {
                $rawTitle = wp_strip_all_tags($rawTitle);
            }
            $title = html_entity_decode($rawTitle, ENT_QUOTES, 'UTF-8');
        } else {
            $title = '(无标题)';
        }
        $dateRaw = trim((string) ($row['entry_date'] ?? ''));
        $dateShort = '';
        $dateFull = '';
        if ($dateRaw !== '' && $dateRaw !== '0000-00-00 00:00:00') {
            try {
                $dt = new DateTimeImmutable($dateRaw, $tz);
                $dateFull = $dt->format('Y-m-d H:i');
                $dateShort = $dt->format('Y') === $now->format('Y')
                    ? $dt->format('m-d H:i')
                    : $dt->format('Y-m-d');
            } catch (Throwable) {
                $dateFull = $dateRaw;
                $dateShort = $dateRaw;
            }
        }
        $editUrl = function_exists('get_edit_post_link') ? (string) get_edit_post_link($id, 'raw') : '';
        if ($editUrl === '' && function_exists('admin_url')) {
            $editUrl = admin_url('post.php?post=' . $id . '&action=edit');
        }
        return [
            'id' => $id,
            'title' => $title,
            'date' => $dateShort,
            'dateFull' => $dateFull,
            'url' => $editUrl,
        ];
    }

    /** @param array<string, mixed> $values
     *  @return array<string, mixed>|null
     */
    public static function contentMetrics(array $values = []): ?array
    {
        if (!function_exists('current_user_can') || !(current_user_can('manage_options') || current_user_can('edit_posts'))) {
            return null;
        }
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || !method_exists($wpdb, 'get_row') || empty($wpdb->posts)) {
            return null;
        }

        $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
        $now = new DateTimeImmutable('now', $tz);
        $todayStart = $now->setTime(0, 0, 0);
        $days7Start = $todayStart->modify('-6 days')->format('Y-m-d H:i:s');
        $days30Start = $todayStart->modify('-29 days')->format('Y-m-d H:i:s');

        $countsRow = $wpdb->get_row($wpdb->prepare(
            "SELECT
                SUM(CASE WHEN post_status = 'publish' THEN 1 ELSE 0 END) AS posts_published,
                SUM(CASE WHEN post_status = 'draft' THEN 1 ELSE 0 END) AS posts_draft,
                SUM(CASE WHEN post_status = 'pending' THEN 1 ELSE 0 END) AS posts_pending,
                SUM(CASE WHEN post_status = 'future' THEN 1 ELSE 0 END) AS posts_scheduled,
                SUM(CASE WHEN post_status = 'publish' AND post_date >= %s THEN 1 ELSE 0 END) AS posts_recent7,
                SUM(CASE WHEN post_status = 'publish' AND post_date >= %s THEN 1 ELSE 0 END) AS posts_recent30
             FROM {$wpdb->posts}
             WHERE post_type = 'post' AND post_status IN ('publish', 'draft', 'pending', 'future')",
            $days7Start,
            $days30Start
        ), ARRAY_A);
        $countsRow = is_array($countsRow) ? $countsRow : [];

        $latestPublished = self::latestEntry($wpdb, 'post', 'publish', $now, $tz, 'post_date');
        $latestScheduled = self::latestEntry($wpdb, 'post', 'future', $now, $tz, 'post_date');

        $commentsDisabled = !empty($values['opt-disable-comments']);
        $pendingComments = 0;
        if (!$commentsDisabled && !empty($wpdb->comments) && method_exists($wpdb, 'get_var')) {
            $pendingComments = max(0, (int) $wpdb->get_var(
                "SELECT COUNT(*) FROM {$wpdb->comments} WHERE comment_approved = '0' AND comment_type IN ('', 'comment')"
            ));
        }

        $viewOpts = is_array($values['oyiso_content_view_metrics_options'] ?? null) ? $values['oyiso_content_view_metrics_options'] : [];
        $viewsEnabled = !array_key_exists('oyiso_content_view_metrics_post_enabled', $viewOpts)
            ? true
            : !empty($viewOpts['oyiso_content_view_metrics_post_enabled']);
        $viewsColumn = !empty($viewOpts['oyiso_content_view_metrics_post_show_column']);
        $views = self::viewMetricsSummary('post', $todayStart, 8, $now);

        $allUrl = admin_url('edit.php');
        $publishedUrl = admin_url('edit.php?post_status=publish');
        $scheduledUrl = admin_url('edit.php?post_status=future');
        $commentsUrl = admin_url('edit-comments.php?comment_status=moderated');
        $viewsUrl = $viewsColumn
            ? admin_url('edit.php?orderby=oyiso_view_count&order=desc')
            : $publishedUrl;

        return [
            'updatedAt' => $now->format('H:i:s'),
            'published' => max(0, (int) ($countsRow['posts_published'] ?? 0)),
            'draft' => max(0, (int) ($countsRow['posts_draft'] ?? 0)),
            'pending' => max(0, (int) ($countsRow['posts_pending'] ?? 0)),
            'scheduled' => max(0, (int) ($countsRow['posts_scheduled'] ?? 0)),
            'recent7d' => max(0, (int) ($countsRow['posts_recent7'] ?? 0)),
            'recent30d' => max(0, (int) ($countsRow['posts_recent30'] ?? 0)),
            'latestPublished' => $latestPublished,
            'latestScheduled' => $latestScheduled,
            'pendingComments' => $pendingComments,
            'commentsDisabled' => $commentsDisabled,
            'viewsEnabled' => $viewsEnabled,
            'viewsTotal' => $views['total'],
            'viewsTotalFormatted' => $views['totalFormatted'],
            'views7d' => $views['recent7d'],
            'views7dFormatted' => $views['recent7dFormatted'],
            'viewsAnalytics' => $views['analytics'],
            'links' => [
                'all' => $allUrl,
                'published' => $publishedUrl,
                'scheduled' => $scheduledUrl,
                'comments' => $commentsUrl,
                'views' => $viewsUrl,
            ],
        ];
    }

    /** @param array<string, mixed> $values
     *  @return array<string, mixed>|null
     */
    public static function pageMetrics(array $values = []): ?array
    {
        if (!function_exists('current_user_can') || !(current_user_can('manage_options') || current_user_can('edit_pages'))) {
            return null;
        }
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb) || !method_exists($wpdb, 'get_row') || empty($wpdb->posts)) {
            return null;
        }

        $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
        $now = new DateTimeImmutable('now', $tz);
        $todayStart = $now->setTime(0, 0, 0);

        $countsRow = $wpdb->get_row(
            "SELECT
                SUM(CASE WHEN post_status = 'publish' THEN 1 ELSE 0 END) AS pages_published,
                SUM(CASE WHEN post_status = 'draft' THEN 1 ELSE 0 END) AS pages_draft,
                SUM(CASE WHEN post_status = 'pending' THEN 1 ELSE 0 END) AS pages_pending,
                SUM(CASE WHEN post_status = 'future' THEN 1 ELSE 0 END) AS pages_scheduled
             FROM {$wpdb->posts}
             WHERE post_type = 'page' AND post_status IN ('publish', 'draft', 'pending', 'future')",
            ARRAY_A
        );
        $countsRow = is_array($countsRow) ? $countsRow : [];

        $latestPublished = self::latestEntry($wpdb, 'page', 'publish', $now, $tz, 'post_date');
        $latestDraft = self::latestEntry($wpdb, 'page', 'draft', $now, $tz, 'post_modified');

        $viewOpts = is_array($values['oyiso_content_view_metrics_options'] ?? null) ? $values['oyiso_content_view_metrics_options'] : [];
        $viewsEnabled = !array_key_exists('oyiso_content_view_metrics_page_enabled', $viewOpts)
            ? true
            : !empty($viewOpts['oyiso_content_view_metrics_page_enabled']);
        $viewsColumn = !empty($viewOpts['oyiso_content_view_metrics_page_show_column']);
        $views = self::viewMetricsSummary('page', $todayStart, 8, $now);

        $allUrl = admin_url('edit.php?post_type=page');
        $publishedUrl = admin_url('edit.php?post_type=page&post_status=publish');
        $draftUrl = admin_url('edit.php?post_type=page&post_status=draft');
        $scheduledUrl = admin_url('edit.php?post_type=page&post_status=future');
        $viewsUrl = $viewsColumn
            ? admin_url('edit.php?post_type=page&orderby=oyiso_view_count&order=desc')
            : $publishedUrl;

        return [
            'updatedAt' => $now->format('H:i:s'),
            'published' => max(0, (int) ($countsRow['pages_published'] ?? 0)),
            'draft' => max(0, (int) ($countsRow['pages_draft'] ?? 0)),
            'pending' => max(0, (int) ($countsRow['pages_pending'] ?? 0)),
            'scheduled' => max(0, (int) ($countsRow['pages_scheduled'] ?? 0)),
            'latestPublished' => $latestPublished,
            'latestDraft' => $latestDraft,
            'viewsEnabled' => $viewsEnabled,
            'viewsTotal' => $views['total'],
            'viewsTotalFormatted' => $views['totalFormatted'],
            'views7d' => $views['recent7d'],
            'views7dFormatted' => $views['recent7dFormatted'],
            'viewsAnalytics' => $views['analytics'],
            'links' => [
                'all' => $allUrl,
                'published' => $publishedUrl,
                'draft' => $draftUrl,
                'scheduled' => $scheduledUrl,
                'views' => $viewsUrl,
            ],
        ];
    }

    /** @return array<string, mixed> */
    public static function environmentMetrics(): array
    {
        global $wp_version;
        $wpVer = function_exists('get_bloginfo') ? (string) get_bloginfo('version') : '';
        if ($wpVer === '' && isset($wp_version) && is_string($wp_version)) {
            $wpVer = $wp_version;
        }

        $wcActive = class_exists('WooCommerce');
        $wcVer = $wcActive && defined('WC_VERSION') ? (string) WC_VERSION : '';

        $phpVer = PHP_VERSION;
        $phpTone = version_compare($phpVer, '8.1', '<') ? 'warning' : 'neutral';

        global $wpdb;
        $dbLabel = '-';
        if (isset($wpdb) && is_object($wpdb)) {
            $dbVer = method_exists($wpdb, 'db_version') ? trim((string) $wpdb->db_version()) : '';
            $dbInfo = method_exists($wpdb, 'db_server_info') ? trim((string) $wpdb->db_server_info()) : '';
            if ($dbInfo === '' && method_exists($wpdb, 'get_var')) {
                $dbInfo = trim((string) $wpdb->get_var('SELECT VERSION()'));
            }
            if ($dbVer === '' && $dbInfo !== '' && preg_match('/\d+(?:\.\d+)+/', $dbInfo, $match)) {
                $dbVer = $match[0];
            }
            if ($dbVer !== '') {
                $engine = stripos($dbInfo, 'mariadb') !== false
                    ? 'MariaDB'
                    : (stripos($dbInfo, 'sqlite') !== false ? 'SQLite' : 'MySQL');
                $dbLabel = $engine . ' ' . $dbVer;
            }
        }

        $themeName = '';
        if (function_exists('wp_get_theme')) {
            $theme = wp_get_theme();
            if (is_object($theme) && method_exists($theme, 'get')) {
                $themeName = trim((string) $theme->get('Name'));
            }
        }

        $siteHealthUrl = function_exists('admin_url') ? admin_url('site-health.php?tab=debug') : '';
        $updatesUrl = function_exists('admin_url') ? admin_url('update-core.php') : '';
        $wcStatusUrl = $wcActive && function_exists('admin_url') ? admin_url('admin.php?page=wc-status') : '';
        $themesUrl = function_exists('admin_url') ? admin_url('themes.php') : '';

        return [
            'items' => [
                [
                    'id' => 'wordpress',
                    'label' => 'WordPress',
                    'value' => $wpVer !== '' ? 'v' . $wpVer : '-',
                    'tone' => 'neutral',
                    'url' => $updatesUrl,
                ],
                [
                    'id' => 'woocommerce',
                    'label' => 'WooCommerce',
                    'value' => $wcActive ? ($wcVer !== '' ? 'v' . $wcVer : '已启用') : '未安装',
                    'tone' => $wcActive ? 'success' : 'neutral',
                    'url' => $wcStatusUrl,
                ],
                [
                    'id' => 'php',
                    'label' => 'PHP',
                    'value' => $phpVer,
                    'tone' => $phpTone,
                    'url' => $siteHealthUrl,
                ],
                [
                    'id' => 'database',
                    'label' => '数据库',
                    'value' => $dbLabel,
                    'tone' => 'neutral',
                    'url' => $siteHealthUrl,
                ],
                [
                    'id' => 'theme',
                    'label' => '当前主题',
                    'value' => $themeName !== '' ? $themeName : '-',
                    'tone' => 'neutral',
                    'url' => $themesUrl,
                ],
            ],
        ];
    }

    private static function flattenFields(array $fields): array
    {
        $flat = [];
        foreach ($fields as $field) {
            if (!is_array($field)) continue;
            $id = (string) ($field['id'] ?? '');
            if ($id === '' && ($field['type'] ?? '') === 'fieldset' && !empty($field['fields']) && is_array($field['fields'])) {
                foreach (self::flattenFields($field['fields']) as $child) {
                    $flat[] = $child;
                }
                continue;
            }
            if ($id === '' && ($field['type'] ?? '') === 'tabbed' && !empty($field['tabs']) && is_array($field['tabs'])) {
                foreach ($field['tabs'] as $tab) {
                    if (!empty($tab['fields']) && is_array($tab['fields'])) {
                        foreach (self::flattenFields($tab['fields']) as $child) {
                            $flat[] = $child;
                        }
                    }
                }
                continue;
            }
            if (Oyiso_Admin_Settings_Fields::isSelectableTabbed($field)) {
                $flat[] = $field;
                foreach ($field['tabs'] as $tab) {
                    if (!empty($tab['fields']) && is_array($tab['fields'])) {
                        foreach (self::flattenFields($tab['fields']) as $child) {
                            $flat[] = $child;
                        }
                    }
                }
                continue;
            }
            $flat[] = $field;
        }
        return $flat;
    }

    private static function fields(): array
    {
        $fields = [];
        foreach (self::$sections as $section) {
            foreach (self::flattenFields($section['fields'] ?? []) as $field) {
                if (!empty($field['id'])) $fields[$field['id']] = $field;
            }
        }
        return $fields;
    }

    private static function defaultValue(array $field): mixed
    {
        if (array_key_exists('default', $field)) {
            return Oyiso_Admin_Settings_Fields::resolveDefault($field['default']);
        }
        $type = $field['type'] ?? '';
        if ($type === 'fieldset' && !empty($field['fields']) && is_array($field['fields'])) {
            $nested = self::defaults($field['fields']);
            return isset($field['sanitize']) && is_callable($field['sanitize']) ? ($field['sanitize'])($nested) : $nested;
        }
        if ($type === 'tabbed' && !empty($field['tabs']) && is_array($field['tabs'])) {
            $nested = [];
            foreach ($field['tabs'] as $tab) {
                $nested = array_replace($nested, self::defaults($tab['fields'] ?? []));
            }
            return isset($field['sanitize']) && is_callable($field['sanitize']) ? ($field['sanitize'])($nested) : $nested;
        }
        if ($type === 'checkbox' || ($type === 'select' && !empty($field['multiple']))) {
            return [];
        }
        return '';
    }

    private static function defaults(array $fields): array
    {
        $defaults = [];
        foreach (self::flattenFields($fields) as $field) {
            if (!empty($field['id'])) $defaults[$field['id']] = self::defaultValue($field);
        }
        if (class_exists('Oyiso_Email_Control')) {
            $defaults = Oyiso_Email_Control::stripNativeKeys($defaults);
        }
        return $defaults;
    }

    private static function sanitizeFieldValue(array $field, mixed $raw): mixed
    {
        if (!is_scalar($raw) && !is_array($raw)) $raw = '';
        if (isset($field['sanitize']) && is_callable($field['sanitize'])) {
            return ($field['sanitize'])($raw);
        }
        if (($field['sanitize'] ?? true) === false) {
            return $raw;
        }
        $type = $field['type'] ?? '';
        if ($type === 'checkbox' || ($type === 'select' && !empty($field['multiple']))) {
            if (!is_array($raw)) return [];
            return array_values(array_filter(wp_kses_post_deep($raw), static fn($item): bool => $item !== ''));
        }
        if ($type === 'group' && !is_array($raw)) {
            return [];
        }
        if ($type === 'fieldset' && is_array($raw) && !empty($field['fields']) && is_array($field['fields'])) {
            $sanitized = wp_kses_post_deep($raw);
            foreach (self::flattenFields($field['fields']) as $child) {
                $childId = $child['id'] ?? '';
                if ($childId !== '' && array_key_exists($childId, $raw)) {
                    $sanitized[$childId] = self::sanitizeFieldValue($child, $raw[$childId]);
                }
            }
            return $sanitized;
        }
        if ($type === 'tabbed' && is_array($raw) && !empty($field['tabs']) && is_array($field['tabs']) && !Oyiso_Admin_Settings_Fields::isSelectableTabbed($field)) {
            $sanitized = wp_kses_post_deep($raw);
            foreach ($field['tabs'] as $tab) {
                foreach (self::flattenFields($tab['fields'] ?? []) as $child) {
                    $childId = $child['id'] ?? '';
                    if ($childId !== '' && array_key_exists($childId, $raw)) {
                        $sanitized[$childId] = self::sanitizeFieldValue($child, $raw[$childId]);
                    }
                }
            }
            return $sanitized;
        }
        return is_array($raw) ? wp_kses_post_deep($raw) : wp_kses_post((string) $raw);
    }

    public static function options(): array
    {
        $saved = get_option(self::OPTION, []);
        return is_array($saved) ? $saved : [];
    }

    public static function initialize(): void
    {
        if (oyiso_can_access_settings_page() && get_option(self::OPTION, false) === false) {
            add_option(self::OPTION, self::defaults(self::fields()));
            if (get_option(self::ONBOARDING_OPTION, false) === false) {
                add_option(self::ONBOARDING_OPTION, [
                    'completed' => false,
                    'fresh' => true,
                    'version' => self::pluginVersion(),
                ], '', false);
            }
        }
    }

    public static function onActivate(): void
    {
        if (get_option(self::OPTION, false) === false && get_option(self::ONBOARDING_OPTION, false) === false) {
            add_option(self::ONBOARDING_OPTION, [
                'completed' => false,
                'fresh' => true,
                'version' => self::pluginVersion(),
            ], '', false);
        }
    }

    private static function pluginVersion(): string
    {
        static $version = null;
        if ($version !== null) {
            return $version;
        }
        $file = dirname(__DIR__, 2) . '/oyiso.php';
        $data = function_exists('get_file_data') && is_readable($file)
            ? get_file_data($file, ['version' => 'Version'])
            : [];
        $version = is_string($data['version'] ?? null) ? $data['version'] : '';
        return $version;
    }

    private static function isTruthyFlag(mixed $value): bool
    {
        if (is_bool($value)) return $value;
        if (is_int($value) || is_float($value)) return $value !== 0 && $value !== 0.0;
        if (is_string($value)) {
            $normalized = strtolower(trim($value));
            return $normalized !== '' && !in_array($normalized, ['0', 'false', 'off', 'no'], true);
        }
        return !empty($value);
    }

    private static function fieldDiffersFromDefault(array $field, mixed $saved, mixed $default): bool
    {
        $type = $field['type'] ?? '';
        if ($type === 'switcher') {
            return self::isTruthyFlag($saved) !== self::isTruthyFlag($default);
        }
        if ($type === 'fieldset' && !empty($field['fields']) && is_array($field['fields'])) {
            $savedMap = is_array($saved) ? $saved : [];
            $defaultMap = is_array($default) ? $default : self::defaults($field['fields']);
            foreach (self::flattenFields($field['fields']) as $child) {
                $childId = (string) ($child['id'] ?? '');
                if ($childId === '' || !array_key_exists($childId, $savedMap)) continue;
                if (self::fieldDiffersFromDefault($child, $savedMap[$childId], $defaultMap[$childId] ?? self::defaultValue($child))) {
                    return true;
                }
            }
            return false;
        }
        if ($type === 'tabbed' && !empty($field['tabs']) && is_array($field['tabs']) && !Oyiso_Admin_Settings_Fields::isSelectableTabbed($field)) {
            $savedMap = is_array($saved) ? $saved : [];
            $defaultMap = is_array($default) ? $default : self::defaultValue($field);
            foreach ($field['tabs'] as $tab) {
                foreach (self::flattenFields($tab['fields'] ?? []) as $child) {
                    $childId = (string) ($child['id'] ?? '');
                    if ($childId === '' || !array_key_exists($childId, $savedMap)) continue;
                    if (self::fieldDiffersFromDefault($child, $savedMap[$childId], $defaultMap[$childId] ?? self::defaultValue($child))) {
                        return true;
                    }
                }
            }
            return false;
        }
        if (is_array($saved) || is_array($default)) {
            return (is_array($saved) ? $saved : []) !== (is_array($default) ? $default : []);
        }
        return (string) ($saved ?? '') !== (string) ($default ?? '');
    }

    private static function hasConfiguredOptions(array $values): bool
    {
        $providers = class_exists('Oyiso_Agent_Connections')
            ? Oyiso_Agent_Connections::all()
            : get_option('oyiso_agent_connections', []);
        if (is_array($providers) && $providers !== []) {
            return true;
        }
        foreach (self::fields() as $id => $field) {
            if (!array_key_exists($id, $values)) continue;
            if (self::fieldDiffersFromDefault($field, $values[$id], self::defaultValue($field))) {
                return true;
            }
        }
        // Recognize legacy 1.x option keys so upgraded sites echo existing config in 2.x onboarding.
        foreach (['opt-gutenberg-post', 'opt-gutenberg-page', 'oyiso_wc_poland_checkout_enabled', 'oyiso_content_view_metrics_show_column'] as $legacyFlag) {
            if (array_key_exists($legacyFlag, $values) && self::isTruthyFlag($values[$legacyFlag])) {
                return true;
            }
        }
        if (
            array_key_exists('oyiso_content_view_metrics_enabled', $values)
            && !self::isTruthyFlag($values['oyiso_content_view_metrics_enabled'])
        ) {
            return true;
        }
        foreach (['bot_token', 'tg_chatids', 'oyiso_wc_product_table_slug'] as $legacyText) {
            if (is_scalar($values[$legacyText] ?? null) && trim((string) $values[$legacyText]) !== '') {
                return true;
            }
        }
        if (
            is_array($values['oyiso_wc_checkout_form_options'] ?? null)
            && self::isTruthyFlag($values['oyiso_wc_checkout_form_options']['oyiso_wc_poland_checkout_enabled'] ?? false)
        ) {
            return true;
        }
        return false;
    }

    public static function onboardingState(array $values): array
    {
        $stored = get_option(self::ONBOARDING_OPTION, false);
        $completed = is_array($stored) && !empty($stored['completed']);
        $hasExistingConfig = get_option(self::OPTION, false) !== false && self::hasConfiguredOptions($values);

        $quickOps = isset($values['oyiso_wc_variation_quick_ops']) && is_array($values['oyiso_wc_variation_quick_ops'])
            ? $values['oyiso_wc_variation_quick_ops']
            : [];
        $viewOpts = isset($values['oyiso_content_view_metrics_options']) && is_array($values['oyiso_content_view_metrics_options'])
            ? $values['oyiso_content_view_metrics_options']
            : [];
        $legacyViewShowCol = array_key_exists('oyiso_content_view_metrics_show_column', $values)
            && self::isTruthyFlag($values['oyiso_content_view_metrics_show_column']);
        $providers = class_exists('Oyiso_Agent_Connections')
            ? Oyiso_Agent_Connections::all()
            : get_option('oyiso_agent_connections', []);

        $postEditorMode = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('post', $values)
            : (self::isTruthyFlag($values['opt-gutenberg-post'] ?? false) ? 'classic' : 'block');
        $pageEditorMode = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('page', $values)
            : (self::isTruthyFlag($values['opt-gutenberg-page'] ?? false) ? 'classic' : 'block');

        $hasElementor = function_exists('oyiso_is_elementor_enabled')
            ? oyiso_is_elementor_enabled()
            : (did_action('elementor/loaded') || class_exists('\Elementor\Plugin', false) || defined('ELEMENTOR_VERSION'));
        $hasSeopress = defined('SEOPRESS_VERSION')
            || function_exists('seopress_init')
            || (function_exists('oyiso_is_plugin_enabled_for_current_site')
                && oyiso_is_plugin_enabled_for_current_site('wp-seopress/seopress.php'));

        return [
            'completed' => $completed,
            'shouldShow' => !$completed,
            'hasExistingConfig' => $hasExistingConfig,
            'hasWooCommerce' => class_exists('WooCommerce'),
            'hasElementor' => $hasElementor,
            'hasSeopress' => $hasSeopress,
            'hasAgentProviders' => is_array($providers) && $providers !== [],
            'current' => [
                'oyiso_wc_variation_swatches_enabled' => self::isTruthyFlag($values['oyiso_wc_variation_swatches_enabled'] ?? false),
                'oyiso_wc_post_product_cards_enabled' => self::isTruthyFlag($values['oyiso_wc_post_product_cards_enabled'] ?? false),
                'oyiso_wc_variation_split_enabled' => self::isTruthyFlag($values['oyiso_wc_variation_split_enabled'] ?? false),
                'oyiso_wc_product_table_enabled' => self::isTruthyFlag($values['oyiso_wc_product_table_enabled'] ?? false),
                'oyiso_wc_variation_quick_ops' => [
                    'oyiso_wc_quick_attributes_enabled' => self::isTruthyFlag($quickOps['oyiso_wc_quick_attributes_enabled'] ?? false),
                    'oyiso_wc_variation_inline_enabled' => self::isTruthyFlag($quickOps['oyiso_wc_variation_inline_enabled'] ?? false),
                    'oyiso_wc_variation_image_match_enabled' => self::isTruthyFlag($quickOps['oyiso_wc_variation_image_match_enabled'] ?? false),
                    'oyiso_wc_variation_inline_unlimited_pagination' => self::isTruthyFlag($quickOps['oyiso_wc_variation_inline_unlimited_pagination'] ?? false),
                ],
                'opt-checkout-input-protection' => self::isTruthyFlag($values['opt-checkout-input-protection'] ?? false),
                'oyiso_compliance_popup_enabled' => self::isTruthyFlag($values['oyiso_compliance_popup_enabled'] ?? false),
                'opt-disable-pingback' => self::isTruthyFlag($values['opt-disable-pingback'] ?? false),
                'opt-disable-xmlrpc' => self::isTruthyFlag($values['opt-disable-xmlrpc'] ?? false),
                'opt-disable-file-edit' => self::isTruthyFlag($values['opt-disable-file-edit'] ?? false),
                'opt-limit-login' => self::isTruthyFlag($values['opt-limit-login'] ?? false),
                'opt-registration-captcha' => self::isTruthyFlag($values['opt-registration-captcha'] ?? false),
                'opt-ban-wp-core-auto-update' => self::isTruthyFlag($values['opt-ban-wp-core-auto-update'] ?? false),
                'opt-ban-wp-plugin-auto-update' => self::isTruthyFlag($values['opt-ban-wp-plugin-auto-update'] ?? false),
                'opt-ban-wp-theme-auto-update' => self::isTruthyFlag($values['opt-ban-wp-theme-auto-update'] ?? false),
                'opt-editor-post' => $postEditorMode,
                'opt-editor-page' => $pageEditorMode,
                'oyiso_content_view_metrics_options' => [
                    'oyiso_content_view_metrics_post_show_column' => array_key_exists('oyiso_content_view_metrics_post_show_column', $viewOpts)
                        ? self::isTruthyFlag($viewOpts['oyiso_content_view_metrics_post_show_column'])
                        : $legacyViewShowCol,
                    'oyiso_content_view_metrics_product_show_column' => array_key_exists('oyiso_content_view_metrics_product_show_column', $viewOpts)
                        ? self::isTruthyFlag($viewOpts['oyiso_content_view_metrics_product_show_column'])
                        : $legacyViewShowCol,
                    'oyiso_content_view_metrics_page_show_column' => array_key_exists('oyiso_content_view_metrics_page_show_column', $viewOpts)
                        ? self::isTruthyFlag($viewOpts['oyiso_content_view_metrics_page_show_column'])
                        : $legacyViewShowCol,
                ],
                'opt-elementor-widgets' => self::isTruthyFlag($values['opt-elementor-widgets'] ?? false),
                'oyiso_seopress_remove_archive_links' => self::isTruthyFlag($values['oyiso_seopress_remove_archive_links'] ?? false),
                'agent_enabled' => self::isTruthyFlag($values['agent_enabled'] ?? false),
            ],
        ];
    }

    /**
     * Sanitizes known registered setting fields inside an imported backup payload while preserving
     * valid forward/legacy non-schema keys.
     *
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    public static function sanitizeRestoredOptions(array $data): array
    {
        $fields = self::fields();
        foreach ($fields as $id => $field) {
            if (!array_key_exists($id, $data)) {
                continue;
            }
            $raw = $data[$id];
            if (!is_scalar($raw) && !is_array($raw)) {
                $raw = '';
            }
            $data[$id] = self::sanitizeFieldValue($field, $raw);
            if (($field['type'] ?? '') === 'code_editor' && !empty($field['settings']['filesOption'])) {
                $filesKey = (string) $field['settings']['filesOption'];
                if (array_key_exists($filesKey, $data) && function_exists('oyiso_custom_code_sanitize_files')) {
                    $fallbackName = is_string($field['settings']['filename'] ?? null) ? $field['settings']['filename'] : 'snippet.html';
                    $data[$filesKey] = oyiso_custom_code_sanitize_files($data[$filesKey], $fallbackName);
                }
            }
        }
        if (class_exists('Oyiso_Email_Control')) {
            $data = Oyiso_Email_Control::stripNativeKeys($data);
        }
        return $data;
    }

    /** @return array{notice: string, errors: array<string, string>}|WP_Error */
    public static function save(string $operation, string $page, array $incoming): array|WP_Error
    {
        if (!oyiso_can_access_settings_page()) {
            return new WP_Error('oyiso_settings_forbidden', '当前账号无权保存设置。', ['status' => 403]);
        }
        return oyiso_with_settings_lock(static fn(): array|WP_Error => self::saveOptions($operation, $page, $incoming));
    }

    /** @return array{notice: string, errors: array<string, string>}|WP_Error */
    private static function saveOptions(string $operation, string $page, array $incoming): array|WP_Error
    {
        $fields = self::fields();
        $options = self::options();
        $previousOptions = $options;
        $errors = [];
        if ($operation === 'reset_page') {
            [, $pages] = self::layout();
            if (!isset($pages[$page])) return new WP_Error('oyiso_settings_page', '找不到该设置页。', ['status' => 400]);
            $options = array_replace($options, self::defaults($pages[$page]['fields']));
            foreach (self::flattenFields($pages[$page]['fields']) as $resetField) {
                if (($resetField['type'] ?? '') === 'code_editor' && !empty($resetField['settings']['filesOption'])) {
                    $options[(string) $resetField['settings']['filesOption']] = [];
                }
            }
            if ($page === 'shop/order-notifications') {
                $options['oyiso_notify_channels'] = ['wecom_webhooks' => [], 'telegram_channels' => []];
                $options['woo_notify_selected_channels'] = [];
                $options['woo_new_order_email_selected_channels'] = [];
                $options['woo_new_order_email_tg_send_mode'] = 'photo';
                unset($options['woo_notify_channels'], $options['woo_new_order_email_forward_options']);
                $options['bot_token'] = '';
                $options['tg_chatids'] = '';
            }
            if ($page === 'wp-optimize/email-control' && class_exists('Oyiso_Email_Control')) {
                Oyiso_Email_Control::resetNativeSwitches();
            }
        } elseif ($operation === 'reset_all') {
            $options = array_replace($options, self::defaults($fields));
            foreach ($fields as $resetField) {
                if (($resetField['type'] ?? '') === 'code_editor' && !empty($resetField['settings']['filesOption'])) {
                    $options[(string) $resetField['settings']['filesOption']] = [];
                }
            }
            $options['oyiso_notify_channels'] = ['wecom_webhooks' => [], 'telegram_channels' => []];
            $options['woo_notify_selected_channels'] = [];
            $options['woo_new_order_email_selected_channels'] = [];
            $options['woo_new_order_email_tg_send_mode'] = 'photo';
            unset($options['woo_notify_channels'], $options['woo_new_order_email_forward_options']);
            $options['bot_token'] = '';
            $options['tg_chatids'] = '';
            if (class_exists('Oyiso_Email_Control')) {
                Oyiso_Email_Control::resetNativeSwitches();
            }
        } elseif ($operation === 'reset_fields') {
            $ids = array_values(array_unique(array_filter(
                $incoming,
                static fn(mixed $item): bool => is_string($item) && $item !== ''
            )));
            $subset = [];
            $nestedResets = [];
            foreach ($ids as $id) {
                if (isset($fields[$id])) {
                    $subset[] = $fields[$id];
                    continue;
                }
                if (str_contains($id, '.')) {
                    [$parentId, $childId] = explode('.', $id, 2);
                    if ($parentId !== '' && $childId !== '' && isset($fields[$parentId]) && !empty($fields[$parentId]['fields']) && is_array($fields[$parentId]['fields'])) {
                        foreach (self::flattenFields($fields[$parentId]['fields']) as $childField) {
                            if (($childField['id'] ?? '') === $childId) {
                                $nestedResets[] = [$parentId, $childId, $childField];
                                break;
                            }
                        }
                    }
                }
            }
            if ($subset === [] && $nestedResets === []) {
                return new WP_Error('oyiso_settings_reset_fields', '未找到可重置的配置项。', ['status' => 400]);
            }
            if ($subset !== []) {
                $options = array_replace($options, self::defaults($subset));
            }
            foreach ($nestedResets as [$parentId, $childId, $childField]) {
                $parentVal = isset($options[$parentId]) && is_array($options[$parentId]) ? $options[$parentId] : [];
                $parentVal[$childId] = self::defaultValue($childField);
                $options[$parentId] = $parentVal;
            }
            foreach ($subset as $resetField) {
                if (($resetField['type'] ?? '') === 'code_editor' && !empty($resetField['settings']['filesOption'])) {
                    $options[(string) $resetField['settings']['filesOption']] = [];
                }
            }
            if (in_array('oyiso_notify_channels', $ids, true) || in_array('woo_notify_channels', $ids, true)) {
                $options['oyiso_notify_channels'] = ['wecom_webhooks' => [], 'telegram_channels' => []];
                $options['woo_notify_selected_channels'] = [];
                $options['woo_new_order_email_selected_channels'] = [];
                unset($options['woo_notify_channels'], $options['woo_new_order_email_forward_options']);
                $options['bot_token'] = '';
                $options['tg_chatids'] = '';
            }
            $resetNotifyEvents = in_array('woo_notify', $ids, true) || in_array('woo_notify_selected_channels', $ids, true);
            $resetNotifyScreenshots = in_array('woo_new_order_email_html_archive', $ids, true) || in_array('woo_new_order_email_selected_channels', $ids, true);
            if (($resetNotifyEvents || $resetNotifyScreenshots) && !array_key_exists('oyiso_notify_channels', $options) && function_exists('oyiso_resolve_unified_notify_config')) {
                $resolvedUnified = oyiso_resolve_unified_notify_config($options);
                $options['oyiso_notify_channels'] = $resolvedUnified['channels'];
                if (!array_key_exists('woo_notify_selected_channels', $options)) {
                    $options['woo_notify_selected_channels'] = $resolvedUnified['event_selected'];
                }
                if (!array_key_exists('woo_new_order_email_selected_channels', $options)) {
                    $options['woo_new_order_email_selected_channels'] = $resolvedUnified['screenshot_selected'];
                }
                if (!array_key_exists('woo_new_order_email_tg_send_mode', $options)) {
                    $options['woo_new_order_email_tg_send_mode'] = $resolvedUnified['tg_send_mode'];
                }
                $options['bot_token'] = '';
                $options['tg_chatids'] = '';
                unset($options['woo_notify_channels'], $options['woo_new_order_email_forward_options']);
            }
            if ($resetNotifyEvents) {
                $options['woo_notify_selected_channels'] = [];
            }
            if ($resetNotifyScreenshots) {
                $options['woo_new_order_email_selected_channels'] = [];
                $options['woo_new_order_email_tg_send_mode'] = 'photo';
            }
        } elseif ($operation === 'complete_onboarding') {
            $appliedCount = 0;
            foreach ($fields as $id => $field) {
                if (!array_key_exists($id, $incoming)) continue;
                if (class_exists('Oyiso_Email_Control') && in_array($id, Oyiso_Email_Control::NATIVE_SWITCH_KEYS, true)) {
                    continue;
                }
                $raw = $incoming[$id];
                if (!is_scalar($raw) && !is_array($raw)) continue;
                $type = $field['type'] ?? '';
                $isComposite = ($type === 'fieldset' && !empty($field['fields']) && is_array($field['fields']))
                    || ($type === 'tabbed' && !empty($field['tabs']) && is_array($field['tabs']) && !Oyiso_Admin_Settings_Fields::isSelectableTabbed($field));
                if ($isComposite && is_array($raw)) {
                    $base = isset($options[$id]) && is_array($options[$id]) ? $options[$id] : self::defaultValue($field);
                    if (!is_array($base)) {
                        $base = [];
                    }
                    $raw = array_replace($base, $raw);
                }
                $value = self::sanitizeFieldValue($field, $raw);
                if (isset($field['validate']) && is_callable($field['validate'])) {
                    $error = ($field['validate'])($raw);
                    if (!empty($error)) {
                        $errors[$id] = wp_strip_all_tags((string) $error);
                        continue;
                    }
                }
                $options[$id] = $value;
                $appliedCount++;
            }
            if ($appliedCount > 0) {
                if (class_exists('Oyiso_General_Settings')) {
                    $options = Oyiso_General_Settings::syncStorefrontBrandTargets($options, $previousOptions);
                }
                $options = apply_filters('oyiso_settings_save', $options);
                if (class_exists('Oyiso_Email_Control')) {
            $options = Oyiso_Email_Control::stripNativeKeys($options);
        }
        if (!update_option(self::OPTION, $options) && get_option(self::OPTION) !== $options) {
                    return new WP_Error('oyiso_settings_write', '设置保存失败，请重试。', ['status' => 500]);
                }
            }
            update_option(self::ONBOARDING_OPTION, [
                'completed' => true,
                'skipped' => $appliedCount === 0,
                'version' => self::pluginVersion(),
                'completed_at' => time(),
            ], false);
            return [
                'notice' => $appliedCount > 0 ? '初始配置已保存' : '已完成欢迎引导',
                'errors' => $errors,
            ];
        } elseif ($operation === 'save') {
            $touchedUnifiedNotify = array_key_exists('oyiso_notify_channels', $incoming)
                || array_key_exists('woo_notify_selected_channels', $incoming)
                || array_key_exists('woo_new_order_email_selected_channels', $incoming)
                || array_key_exists('woo_new_order_email_tg_send_mode', $incoming);
            $migratingToUnified = $touchedUnifiedNotify
                && !array_key_exists('oyiso_notify_channels', $options)
                && function_exists('oyiso_resolve_unified_notify_config');
            if ($migratingToUnified) {
                $resolvedUnified = oyiso_resolve_unified_notify_config($options);
                $options['oyiso_notify_channels'] = $resolvedUnified['channels'];
                if (!array_key_exists('woo_notify_selected_channels', $options)) {
                    $options['woo_notify_selected_channels'] = $resolvedUnified['event_selected'];
                }
                if (!array_key_exists('woo_new_order_email_selected_channels', $options)) {
                    $options['woo_new_order_email_selected_channels'] = $resolvedUnified['screenshot_selected'];
                }
                if (!array_key_exists('woo_new_order_email_tg_send_mode', $options)) {
                    $options['woo_new_order_email_tg_send_mode'] = $resolvedUnified['tg_send_mode'];
                }
            }
            if (class_exists('Oyiso_Secrets')) {
                $incoming = Oyiso_Secrets::mergeSubmittedSecrets($incoming, $options, true);
            }
            foreach ($fields as $id => $field) {
                if (!array_key_exists($id, $incoming)) continue;
                if (class_exists('Oyiso_Email_Control') && in_array($id, Oyiso_Email_Control::NATIVE_SWITCH_KEYS, true)) {
                    continue;
                }
                $raw = $incoming[$id];
                if (!is_scalar($raw) && !is_array($raw)) $raw = '';
                $value = self::sanitizeFieldValue($field, $raw);
                if (isset($field['validate']) && is_callable($field['validate'])) {
                    $error = ($field['validate'])($raw);
                    if (!empty($error)) {
                        $errors[$id] = wp_strip_all_tags((string) $error);
                        continue;
                    }
                }
                $options[$id] = $value;
                if (($field['type'] ?? '') === 'code_editor' && !empty($field['settings']['filesOption'])) {
                    $filesKey = (string) $field['settings']['filesOption'];
                    if (array_key_exists($filesKey, $incoming)) {
                        $fallbackName = is_string($field['settings']['filename'] ?? null) ? $field['settings']['filename'] : 'snippet.html';
                        $sanitizedFiles = function_exists('oyiso_custom_code_sanitize_files')
                            ? oyiso_custom_code_sanitize_files($incoming[$filesKey], $fallbackName)
                            : [];
                        $options[$filesKey] = $sanitizedFiles;
                        if ($sanitizedFiles !== [] && function_exists('oyiso_custom_code_combine_files')) {
                            $options[$id] = oyiso_custom_code_combine_files($sanitizedFiles);
                        }
                    } elseif (($previousOptions[$id] ?? null) !== $value) {
                        unset($options[$filesKey]);
                    }
                }
            }
            if ($touchedUnifiedNotify && array_key_exists('oyiso_notify_channels', $options)) {
                $options['bot_token'] = '';
                $options['tg_chatids'] = '';
                unset($options['woo_notify_channels'], $options['woo_new_order_email_forward_options']);
            } elseif (array_key_exists('woo_notify_channels', $incoming)) {
                $options['bot_token'] = '';
                $options['tg_chatids'] = '';
            }
            if (class_exists('Oyiso_Email_Control')) {
                Oyiso_Email_Control::applySubmittedNativeSwitches($incoming);
            }
        } else {
            return new WP_Error('oyiso_settings_operation', '设置操作无效。', ['status' => 400]);
        }

        if (class_exists('Oyiso_General_Settings')) {
            $options = Oyiso_General_Settings::syncStorefrontBrandTargets($options, $previousOptions);
        }
        $options = apply_filters('oyiso_settings_save', $options);
        if (function_exists('oyiso_protect_custom_code_option')) {
            $options = oyiso_protect_custom_code_option($options, $previousOptions);
        }
        if (class_exists('Oyiso_Email_Control')) {
            $options = Oyiso_Email_Control::stripNativeKeys($options);
        }
        if (!update_option(self::OPTION, $options) && get_option(self::OPTION) !== $options) {
            return new WP_Error('oyiso_settings_write', '设置保存失败，请重试。', ['status' => 500]);
        }
        return ['notice' => $operation === 'save' ? '设置已保存' : '已恢复默认设置', 'errors' => $errors];
    }

    public static function ajaxSave(): void
    {
        if (!oyiso_can_access_settings_page() || !check_ajax_referer(self::SAVE_ACTION, 'nonce', false)) {
            wp_send_json_error(['error' => '设置会话已失效或权限已变更，请刷新页面。'], 403);
        }
        $operation = isset($_POST['operation']) && is_string($_POST['operation']) ? sanitize_key(wp_unslash($_POST['operation'])) : '';
        if ($operation === 'refresh_overview') {
            $options = self::options();
            $force = !empty($_POST['force']) && (string) wp_unslash($_POST['force']) === '1';
            wp_send_json_success([
                'overview' => self::overview($options, $force),
                'onboarding' => self::onboardingState($options),
            ]);
        }
        if ($operation === 'overview_view_ranking') {
            $postType = isset($_POST['post_type']) && is_string($_POST['post_type']) ? sanitize_key(wp_unslash($_POST['post_type'])) : '';
            $range = isset($_POST['range']) && is_string($_POST['range']) ? sanitize_key(wp_unslash($_POST['range'])) : 'days7';
            $offset = isset($_POST['offset']) ? max(0, (int) wp_unslash($_POST['offset'])) : 0;
            $limit = isset($_POST['limit']) ? max(1, min(50, (int) wp_unslash($_POST['limit']))) : 10;

            $allowed = false;
            if ($postType === 'product') {
                $allowed = self::isWooCommerceActive()
                    && (current_user_can('manage_woocommerce') || current_user_can('edit_products'));
            } elseif ($postType === 'post') {
                $allowed = current_user_can('manage_options') || current_user_can('edit_posts');
            } elseif ($postType === 'page') {
                $allowed = current_user_can('manage_options') || current_user_can('edit_pages');
            }
            if (!$allowed) {
                wp_send_json_error(['error' => '无权访问该浏览量排行。'], 403);
            }
            wp_send_json_success(self::viewRankingPage($postType, $range, $offset, $limit));
        }
        $page = isset($_POST['section']) && is_string($_POST['section']) ? sanitize_text_field(wp_unslash($_POST['section'])) : '';
        $json = isset($_POST['settings']) && is_string($_POST['settings']) ? wp_unslash($_POST['settings']) : '';
        $incoming = in_array($operation, ['save', 'reset_fields', 'complete_onboarding'], true) ? json_decode($json, true) : [];
        if ($operation === 'complete_onboarding' && !is_array($incoming)) {
            $incoming = [];
        }
        if ($operation === 'save' && (!is_array($incoming) || !$incoming)) {
            wp_send_json_error(['error' => '没有收到设置字段。'], 400);
        }
        if ($operation === 'reset_fields' && (!is_array($incoming) || !$incoming)) {
            wp_send_json_error(['error' => '未指定要重置的配置项。'], 400);
        }
        $beforeBrand = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::storefrontBrandAccent(self::options())
            : '';
        $result = self::save($operation, $page, $incoming);
        if (is_wp_error($result)) {
            wp_send_json_error(['error' => $result->get_error_message()], (int) $result->get_error_data()['status']);
        }
        $options = self::options();
        self::flushOverviewCache();
        $payload = $result + [
            'overview' => self::overview($options, true),
            'onboarding' => self::onboardingState($options),
        ];
        if (class_exists('Oyiso_General_Settings')) {
            $afterBrand = Oyiso_General_Settings::storefrontBrandAccent($options);
            if ($beforeBrand !== $afterBrand || $operation !== 'save') {
                $payload['storefront_brand_accent'] = $afterBrand;
                $payload['storefront_accent_defaults'] = Oyiso_General_Settings::storefrontAccentDefaults($options);
            }
            if ($beforeBrand !== $afterBrand && in_array($operation, ['save', 'reset_fields'], true)) {
                $syncedOptions = [];
                foreach (Oyiso_General_Settings::STOREFRONT_ACCENT_TARGETS as $target) {
                    $optKey = $target['option'];
                    if (isset($options[$optKey]) && is_array($options[$optKey])) {
                        $syncedOptions[$optKey] = $options[$optKey];
                    }
                }
                if ($syncedOptions !== []) {
                    if (class_exists('Oyiso_Secrets')) {
                        $syncedOptions = Oyiso_Secrets::redactOptionsForClient($syncedOptions);
                    }
                    $payload['synced_options'] = $syncedOptions;
                }
            }
        }
        if (class_exists('Oyiso_Secrets')) {
            $payload['secret_meta'] = Oyiso_Secrets::clientSecretMeta($options);
            $payload['secret_groups'] = Oyiso_Secrets::clientGroupSecretMeta($options);
        }
        if ($operation !== 'save') {
            $clientOptions = class_exists('Oyiso_Secrets')
                ? Oyiso_Secrets::redactOptionsForClient($options)
                : $options;
            if (class_exists('Oyiso_Email_Control')) {
                $clientOptions = Oyiso_Email_Control::overlayNativeStates($clientOptions);
            }
            $payload['options'] = $clientOptions;
        }
        wp_send_json_success($payload);
    }

    private static function findFieldInList(array $fields, string $fieldId): ?array
    {
        foreach ($fields as $field) {
            if (!is_array($field)) continue;
            if (($field['id'] ?? '') === $fieldId) {
                return $field;
            }
            if (!empty($field['fields']) && is_array($field['fields'])) {
                $found = self::findFieldInList($field['fields'], $fieldId);
                if ($found !== null) return $found;
            }
            if (!empty($field['tabs']) && is_array($field['tabs'])) {
                foreach ($field['tabs'] as $tab) {
                    if (!empty($tab['fields']) && is_array($tab['fields'])) {
                        $found = self::findFieldInList($tab['fields'], $fieldId);
                        if ($found !== null) return $found;
                    }
                }
            }
        }
        return null;
    }

    public static function findFieldById(string $fieldId): ?array
    {
        foreach (self::$sections as $section) {
            $found = self::findFieldInList($section['fields'] ?? [], $fieldId);
            if ($found !== null) return $found;
        }
        return null;
    }

    public static function ajaxRefreshOptions(): void
    {
        if (!oyiso_can_access_settings_page() || !check_ajax_referer(self::SAVE_ACTION, 'nonce', false)) {
            wp_send_json_error(['error' => '设置会话已失效或权限已变更，请刷新页面。'], 403);
        }
        $fieldId = isset($_POST['field_id']) && is_string($_POST['field_id'])
            ? sanitize_text_field(wp_unslash($_POST['field_id']))
            : '';
        if ($fieldId === '') {
            wp_send_json_error(['error' => '未指定要刷新的设置项。'], 400);
        }
        $field = self::findFieldById($fieldId);
        if ($field === null || empty($field['refreshable'])) {
            wp_send_json_error(['error' => '该设置项不支持动态刷新。'], 400);
        }
        if (isset($field['options'])) {
            $options = is_callable($field['options']) ? ($field['options'])() : $field['options'];
            if (!is_array($options)) {
                $options = [];
            }
            $normalized = $options !== [] && array_is_list($options) ? $options : (object) $options;
            wp_send_json_success(['options' => $normalized]);
        }
        if (isset($field['widget_data'])) {
            $widgetData = is_callable($field['widget_data']) ? ($field['widget_data'])() : $field['widget_data'];
            wp_send_json_success(['widget_data' => is_array($widgetData) ? $widgetData : []]);
        }
        wp_send_json_error(['error' => '该设置项没有可刷新的数据源。'], 400);
    }

    public static function ajaxRevealSecret(): void
    {
        if (function_exists('nocache_headers')) {
            nocache_headers();
        }
        if (!headers_sent()) {
            header('Cache-Control: no-store, no-cache, must-revalidate, private');
        }
        if (!oyiso_can_access_settings_page() || !check_ajax_referer(self::SAVE_ACTION, 'nonce', false)) {
            wp_send_json_error(['error' => '设置会话已失效或权限已变更，请刷新页面。'], 403);
        }
        $fieldPath = isset($_POST['field_path']) && is_string($_POST['field_path'])
            ? trim(wp_unslash($_POST['field_path']))
            : '';
        $secretRef = isset($_POST['secret_ref']) && is_string($_POST['secret_ref'])
            ? trim(wp_unslash($_POST['secret_ref']))
            : '';
        if ($fieldPath === '' || !class_exists('Oyiso_Secrets')) {
            wp_send_json_error(['error' => '未指定要查看的密钥项。'], 400);
        }
        $secret = Oyiso_Secrets::resolveSecretByPath(self::options(), $fieldPath, $secretRef);
        if ($secret === '') {
            wp_send_json_error(['error' => '未找到已保存的密钥，请刷新页面后重试。'], 404);
        }
        wp_send_json_success(['value' => $secret]);
    }

    public static function suppressThirdPartyNotices(): void
    {
        $hook = is_string($GLOBALS['hook_suffix'] ?? null) ? $GLOBALS['hook_suffix'] : '';
        if ($hook === '' || !oyiso_is_settings_page_hook($hook)) {
            return;
        }
        remove_all_actions('admin_notices');
        remove_all_actions('all_admin_notices');
        remove_all_actions('user_admin_notices');
        remove_all_actions('network_admin_notices');
    }

    public static function menu(): void
    {
        add_submenu_page('plugins.php', '橘子猫头', '橘子猫头', 'manage_options', 'oyiso', [self::class, 'render']);
    }

    public static function assets(string $hook): void
    {
        if (!oyiso_is_settings_page_hook($hook) || !oyiso_can_access_settings_page()) return;
        $directory = __DIR__ . '/assets/';
        $manifest = require $directory . 'settings-view.asset.php';
        $dependencies = $manifest['dependencies'];
        $pluginFile = dirname(__DIR__, 2) . '/oyiso.php';
        if (!wp_script_is('oyiso-agent-markdown-it', 'registered')) {
            wp_register_script('oyiso-agent-markdown-it', plugins_url('src/ai-agent/assets/lib/markdown-it.min.js', $pluginFile), [], '15.0.3', true);
        }
        if (!in_array('oyiso-agent-markdown-it', $dependencies, true)) {
            $dependencies[] = 'oyiso-agent-markdown-it';
        }
        $codeEditor = wp_enqueue_code_editor(['type' => 'text/html']);
        if ($codeEditor !== false) $dependencies[] = 'code-editor';
        wp_enqueue_style('oyiso-overlayscrollbars', plugins_url('assets/overlayscrollbars.min.css', __FILE__), [], (string) filemtime($directory . 'overlayscrollbars.min.css'));
        wp_enqueue_style('oyiso-settings', plugins_url('assets/settings.css', __FILE__), ['oyiso-admin-theme', 'oyiso-overlayscrollbars', 'dashicons'], (string) filemtime($directory . 'settings.css'));
        wp_enqueue_script('oyiso-settings', plugins_url('assets/settings-view.js', __FILE__), $dependencies, $manifest['version'], true);
        wp_localize_script('oyiso-settings', 'oyisoSettings', [
            'endpoint' => admin_url('admin-ajax.php'),
            'action' => self::SAVE_ACTION,
            'refreshOptionsAction' => self::REFRESH_OPTIONS_ACTION,
            'revealSecretAction' => self::REVEAL_SECRET_ACTION,
            'nonce' => wp_create_nonce(self::SAVE_ACTION),
            'codeEditor' => $codeEditor,
        ]);
    }

    public static function render(): void
    {
        if (!oyiso_can_access_settings_page()) return;
        [$menu, $pages] = self::layout();
        $values = self::options();
        $fields = new Oyiso_Admin_Settings_Fields();
        $version = get_file_data(dirname(__DIR__, 2) . '/oyiso.php', ['version' => 'Version'])['version'];
        ?>
        <div class="wrap oyiso-settings" data-unique="oyiso">
            <form id="oyiso-settings-form" autocomplete="off" novalidate>
                <div class="oyiso-settings-layout">
                    <nav id="oyiso-settings-nav" class="oyiso-settings-nav" aria-label="插件设置"></nav>
                    <div class="oyiso-settings-workspace">
                        <div id="oyiso-settings-app"></div>
                        <div class="oyiso-settings-scroll" data-overlayscrollbars-initialize="">
                            <div class="oyiso-settings-scroll-viewport">
                                <main class="oyiso-settings-content">
                                    <section id="oyiso-settings-overview" class="oyiso-settings-section" data-section-id="overview"></section>
                                    <?php foreach ($pages as $slug => $page): ?>
                                        <section class="oyiso-settings-section" data-section-id="<?php echo esc_attr($slug); ?>" hidden>
                                            <?php
                                            $controls = $page['fields'];
                                            if (($controls[0]['type'] ?? '') === 'heading') array_shift($controls);
                                            $renderValues = class_exists('Oyiso_Email_Control')
                                                ? Oyiso_Email_Control::overlayNativeStates($values)
                                                : $values;
                                            $fields->renderPage($controls, $renderValues, self::OPTION);
                                            ?>
                                        </section>
                                    <?php endforeach; ?>
                                </main>
                            </div>
                        </div>
                    </div>
                </div>
            </form>
            <script type="application/json" id="oyiso-settings-schema"><?php echo wp_json_encode([
                'menu' => $menu, 'fields' => $fields->controls(), 'tabs' => $fields->tabs(),
                'version' => $version, 'overview' => self::overview($values),
                'onboarding' => self::onboardingState($values),
            ], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?></script>
        </div>
        <?php
    }
}

add_action('admin_menu', [Oyiso_Admin_Settings::class, 'menu']);
add_action('admin_init', [Oyiso_Admin_Settings::class, 'initialize']);
add_action('in_admin_header', [Oyiso_Admin_Settings::class, 'suppressThirdPartyNotices'], PHP_INT_MAX);
add_action('admin_enqueue_scripts', [Oyiso_Admin_Settings::class, 'assets'], 20);
add_action('wp_ajax_' . Oyiso_Admin_Settings::SAVE_ACTION, [Oyiso_Admin_Settings::class, 'ajaxSave']);
add_action('wp_ajax_' . Oyiso_Admin_Settings::REFRESH_OPTIONS_ACTION, [Oyiso_Admin_Settings::class, 'ajaxRefreshOptions']);
add_action('wp_ajax_' . Oyiso_Admin_Settings::REVEAL_SECRET_ACTION, [Oyiso_Admin_Settings::class, 'ajaxRevealSecret']);
foreach (['woocommerce_new_order', 'woocommerce_order_status_changed', 'save_post_post', 'save_post_page', 'save_post_product', 'update_option_oyiso'] as $oyisoOvHook) {
    add_action($oyisoOvHook, [Oyiso_Admin_Settings::class, 'flushOverviewCache'], 20, 0);
}
