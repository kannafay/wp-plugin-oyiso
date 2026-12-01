<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/settings-fields.php';
require_once dirname(__DIR__) . '/settings-lock.php';

final class Oyiso_Admin_Settings
{
    public const OPTION = 'oyiso';
    public const SAVE_ACTION = 'oyiso_save_settings';
    private static array $sections = [];
    private const FALLBACK_PRIORITY = 100;
    private const MENU = [
        'shop' => ['店铺管理', [
            'plugin-extensions/woocommerce-product-table' => '商品工具',
            'shop/checkout-shipping' => '结账与配送',
            'notifications/telegram-bot' => 'Telegram 通知',
            'notifications/order-email-html' => '订单截图与归档',
        ]],
        'content' => ['内容运营', [
            'wp-optimize/gutenberg-editor' => '编辑器与评论',
            'plugin-extensions/elementor-widgets' => 'Elementor 小部件',
            'plugin-extensions/seopress' => 'SEOPress',
            'code-analytics/content-view-metrics' => '浏览量统计',
        ]],
        'ai-agent' => ['AI 助手', [
            'ai-agent/agent-model' => '模型配置',
            'ai-agent/agent-personalization' => '个性化',
            'ai-agent/agent-tools' => '工具权限',
            'ai-agent/agent-records' => '对话记录',
            'ai-agent/agent-files' => '附件管理',
        ]],
        'site' => ['站点维护', [
            'wp-optimize/wp-update' => '自动更新控制',
            'wp-optimize/security' => '安全防护',
            'code-analytics/custom-code' => '自定义代码',
        ]],
        'plugin' => ['插件管理', [
            'oyiso-backup' => '备份与恢复',
            'oyiso-update' => '检查更新',
            'rest-api' => 'REST API 文档',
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
                $links[] = ['id' => $slug, 'title' => $label, 'editable' => (bool) array_column($pages[$slug]['fields'], 'id')];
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

    /** Saved settings summarized for the overview. */
    private static function overview(array $values): array
    {
        $on = static fn(string $id): bool => !empty($values[$id]);
        $labels = [];
        $alerts = [];
        foreach ([
            'notifications/telegram-bot' => 'woo_notify',
            'notifications/order-email-html' => 'woo_new_order_email_html_archive',
            'plugin-extensions/elementor-widgets' => 'opt-elementor-widgets',
            'plugin-extensions/seopress' => 'oyiso_seopress_remove_archive_links',
            'ai-agent/agent-model' => 'agent_enabled',
        ] as $page => $field) {
            $labels[$page] = $on($field) ? '已启用' : '未启用';
        }
        $variant_options = array_intersect_key((array) ($values['oyiso_wc_variation_quick_ops'] ?? []), array_flip([
            'oyiso_wc_quick_attributes_enabled', 'oyiso_wc_variation_inline_enabled', 'oyiso_wc_variation_image_match_enabled',
            'oyiso_wc_variation_sku_batch_enabled', 'oyiso_wc_variation_inline_unlimited_pagination',
        ]));
        $product_count = count(array_filter($variant_options)) + (int) $on('oyiso_wc_product_table_enabled') + (int) $on('oyiso_wc_variation_split_enabled');
        $labels['plugin-extensions/woocommerce-product-table'] = $product_count . '/7 项启用';
        $labels['wp-optimize/gutenberg-editor'] = $on('opt-gutenberg-post') || $on('opt-gutenberg-page') ? '经典编辑器' : '区块编辑器';
        $labels['code-analytics/custom-code'] = $on('oyiso_custom_code_head') || $on('oyiso_custom_code_footer') ? '已配置' : '未配置';
        foreach ([
            '下单维护已开启' => 'oyiso_wc_checkout_maintenance_enabled',
            '运输方式维护已开启' => 'oyiso_wc_shipping_maintenance_enabled',
        ] as $message => $field) {
            if ($on($field)) $alerts[] = ['page' => 'shop/checkout-shipping', 'message' => $message];
        }
        $labels['shop/checkout-shipping'] = $alerts ? '维护已启用' : '维护未启用';
        $write = $on('agent_enabled') && $on('agent_write_tools');
        $labels['ai-agent/agent-tools'] = $write ? '已配置写入授权' : '默认只读';
        if ($write) $alerts[] = ['page' => 'ai-agent/agent-tools', 'message' => 'AI 助手已配置写入授权'];

        $product_url = $on('oyiso_wc_product_table_enabled') && class_exists(Oyiso_WC_Product_Table::class)
            ? esc_url_raw(Oyiso_WC_Product_Table::getRouteUrl()) : '';
        return ['labels' => $labels, 'alerts' => $alerts, 'productUrl' => $product_url];
    }

    private static function fields(): array
    {
        $fields = [];
        foreach (self::$sections as $section) {
            foreach ($section['fields'] ?? [] as $field) {
                if (!empty($field['id'])) $fields[$field['id']] = $field;
            }
        }
        return $fields;
    }

    private static function defaults(array $fields): array
    {
        $defaults = [];
        foreach ($fields as $field) {
            if (!empty($field['id'])) $defaults[$field['id']] = $field['default'] ?? '';
        }
        return $defaults;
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
        }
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
        $errors = [];
        if ($operation === 'reset_page') {
            [, $pages] = self::layout();
            if (!isset($pages[$page])) return new WP_Error('oyiso_settings_page', '找不到该设置页。', ['status' => 400]);
            $options = array_replace($options, self::defaults($pages[$page]['fields']));
        } elseif ($operation === 'reset_all') {
            $options = array_replace($options, self::defaults($fields));
        } elseif ($operation === 'save') {
            foreach ($fields as $id => $field) {
                if (!array_key_exists($id, $incoming)) continue;
                $raw = $incoming[$id];
                if (!is_scalar($raw) && !is_array($raw)) $raw = '';
                if (isset($field['sanitize']) && is_callable($field['sanitize'])) {
                    $value = ($field['sanitize'])($raw);
                } elseif (($field['sanitize'] ?? true) === false) {
                    $value = $raw;
                } else {
                    $value = is_array($raw) ? wp_kses_post_deep($raw) : wp_kses_post((string) $raw);
                }
                if (isset($field['validate']) && is_callable($field['validate'])) {
                    $error = ($field['validate'])($raw);
                    if (!empty($error)) {
                        $errors[$id] = wp_strip_all_tags((string) $error);
                        continue;
                    }
                }
                $options[$id] = $value;
            }
        } else {
            return new WP_Error('oyiso_settings_operation', '设置操作无效。', ['status' => 400]);
        }

        $options = apply_filters('oyiso_settings_save', $options);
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
        $page = isset($_POST['section']) && is_string($_POST['section']) ? sanitize_text_field(wp_unslash($_POST['section'])) : '';
        $json = isset($_POST['settings']) && is_string($_POST['settings']) ? wp_unslash($_POST['settings']) : '';
        $incoming = $operation === 'save' ? json_decode($json, true) : [];
        if ($operation === 'save' && (!is_array($incoming) || !$incoming)) {
            wp_send_json_error(['error' => '没有收到设置字段。'], 400);
        }
        $result = self::save($operation, $page, $incoming);
        if (is_wp_error($result)) {
            wp_send_json_error(['error' => $result->get_error_message()], (int) $result->get_error_data()['status']);
        }
        wp_send_json_success($result + ['overview' => self::overview(self::options())]);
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
        $codeEditor = wp_enqueue_code_editor(['type' => 'text/html']);
        if ($codeEditor !== false) $dependencies[] = 'code-editor';
        wp_enqueue_style('oyiso-settings', plugins_url('assets/settings.css', __FILE__), ['oyiso-admin-theme', 'dashicons'], (string) filemtime($directory . 'settings.css'));
        wp_enqueue_script('oyiso-settings', plugins_url('assets/settings-view.js', __FILE__), $dependencies, $manifest['version'], true);
        wp_localize_script('oyiso-settings', 'oyisoSettings', [
            'endpoint' => admin_url('admin-ajax.php'),
            'action' => self::SAVE_ACTION,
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
                        <main class="oyiso-settings-content">
                            <section id="oyiso-settings-overview" class="oyiso-settings-section" data-section-id="overview"></section>
                            <?php foreach ($pages as $slug => $page): ?>
                                <section class="oyiso-settings-section" data-section-id="<?php echo esc_attr($slug); ?>" hidden>
                                    <?php
                                    $controls = $page['fields'];
                                    if (($controls[0]['type'] ?? '') === 'heading') array_shift($controls);
                                    $fields->renderPage($controls, $values, self::OPTION);
                                    ?>
                                </section>
                            <?php endforeach; ?>
                        </main>
                    </div>
                </div>
            </form>
            <script type="application/json" id="oyiso-settings-schema"><?php echo wp_json_encode([
                'menu' => $menu, 'fields' => $fields->controls(), 'tabs' => $fields->tabs(),
                'version' => $version, 'overview' => self::overview($values),
            ], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?></script>
        </div>
        <?php
    }
}

add_action('admin_menu', [Oyiso_Admin_Settings::class, 'menu']);
add_action('admin_init', [Oyiso_Admin_Settings::class, 'initialize']);
add_action('admin_enqueue_scripts', [Oyiso_Admin_Settings::class, 'assets'], 20);
add_action('wp_ajax_' . Oyiso_Admin_Settings::SAVE_ACTION, [Oyiso_Admin_Settings::class, 'ajaxSave']);
