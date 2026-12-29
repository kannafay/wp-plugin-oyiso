<?php

defined('ABSPATH') || exit;

require_once __DIR__ . '/importer.php';

if (!function_exists('oyiso_wc_product_table_sanitize_slug')) {
    function oyiso_wc_product_table_sanitize_slug($value): string
    {
        return Oyiso_WC_Product_Table::sanitizeSlug($value);
    }
}

if (!function_exists('oyiso_wc_product_table_sanitize_extra_fields')) {
    function oyiso_wc_product_table_sanitize_extra_fields($value): array
    {
        return Oyiso_WC_Product_Table::sanitizeExtraFields($value);
    }
}

if (!function_exists('oyiso_wc_product_table_sanitize_access_mode')) {
    function oyiso_wc_product_table_sanitize_access_mode($value): string
    {
        return Oyiso_WC_Product_Table::sanitizeAccessMode($value);
    }
}

if (!function_exists('oyiso_wc_product_table_sanitize_access_key')) {
    function oyiso_wc_product_table_sanitize_access_key($value): string
    {
        return Oyiso_WC_Product_Table::sanitizeAccessKey($value);
    }
}

if (!class_exists('Oyiso_WC_Product_Table')) {
    final class Oyiso_WC_Product_Table
    {
        private const OPTION_ENABLED = 'oyiso_wc_product_table_enabled';
        private const OPTION_CONFIG = 'oyiso_wc_product_table_options';
        private const REWRITE_STATE_OPTION = 'oyiso_wc_product_table_rewrite_state';
        private const QUERY_VAR = 'oyiso_wc_product_table';
        private const EXPORT_JSON_ACTION = 'oyiso_wc_product_table_export_json';
        private const VARIATIONS_ACTION = 'oyiso_wc_product_table_variations';
        private const REFRESH_ROWS_ACTION = 'oyiso_wc_product_table_rows';
        private const IMPORT_ITEM_ACTION = 'oyiso_wc_product_table_import_item';
        private const EXPORT_NONCE_ACTION = 'oyiso_wc_product_table_export';
        private const IMPORT_NONCE_ACTION = 'oyiso_wc_product_table_import';
        private const ACCESS_KEY_QUERY_PARAM = 'key';
        private const ACCESS_KEY_COOKIE = 'oyiso_wc_pt_key';
        private const ACCESS_MODES = ['public', 'admin', 'token'];
        private const DEFAULT_SLUG = 'catalog';
        private const DEFAULT_EXTRA_FIELDS = [
            'cover',
            'link',
            'brand',
            'type',
            'regular_price',
            'sale_price',
            'specs',
            'stock_status',
        ];
        private const LEGACY_DEFAULT_EXTRA_FIELDS = [
            'cover',
            'type',
            'regular_price',
            'sale_price',
            'stock_status',
        ];
        private const OPTIONAL_FIELD_DEFINITIONS = [
            'cover' => '产品封面',
            'link' => '产品链接',
            'brand' => '品牌',
            'type' => '产品类型',
            'regular_price' => '常规价',
            'sale_price' => '销售价',
            'specs' => '产品规格',
            'sku' => 'SKU',
            'categories' => '产品分类',
            'tags' => '产品标签',
            'stock_status' => '库存状态',
        ];
        private const BRAND_TAXONOMY_CANDIDATES = [
            'product_brand',
            'brand',
            'pwb-brand',
            'yith_product_brand',
            'berocket_brand',
        ];
        private const STOCK_STATUS_LABELS = [
            'instock' => '有货',
            'outofstock' => '缺货',
            'onbackorder' => '预售',
        ];
        private const POST_STATUS_LABELS = [
            'publish' => '已发布',
            'draft' => '草稿',
            'pending' => '待审',
            'private' => '私密',
            'future' => '计划',
        ];
        private const ADMIN_POST_STATUSES = ['publish', 'draft', 'pending', 'private', 'future'];
        private static ?array $rows = null;
        private static ?array $columns = null;
        private static ?bool $is_admin_viewer = null;

        public static function init(): void
        {
            if (!class_exists('WooCommerce')) {
                return;
            }
            add_action('init', [self::class, 'registerRewrite'], 20);
            add_action('init', [self::class, 'maybeSyncRewriteState'], 99);
            add_filter('query_vars', [self::class, 'registerQueryVar']);
            add_filter('redirect_canonical', [self::class, 'filterCanonicalRedirect'], 10, 2);
            add_action('template_redirect', [self::class, 'maybeRenderPage']);
            add_filter('wp_robots', [self::class, 'filterRobots'], 999);
            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);
            add_action('wp_ajax_' . self::EXPORT_JSON_ACTION, [self::class, 'ajaxExportJson']);
            add_action('wp_ajax_nopriv_' . self::EXPORT_JSON_ACTION, [self::class, 'ajaxExportJson']);
            add_action('wp_ajax_' . self::VARIATIONS_ACTION, [self::class, 'ajaxGetVariations']);
            add_action('wp_ajax_nopriv_' . self::VARIATIONS_ACTION, [self::class, 'ajaxGetVariations']);
            add_action('wp_ajax_' . self::REFRESH_ROWS_ACTION, [self::class, 'ajaxGetRows']);
            add_action('wp_ajax_' . self::IMPORT_ITEM_ACTION, [self::class, 'ajaxImportItem']);
            foreach (['save_post_product', 'deleted_post', 'woocommerce_update_product', 'woocommerce_product_set_stock_status', 'update_option_oyiso'] as $cacheHook) {
                add_action($cacheHook, [self::class, 'flushRowsCache'], 20, 0);
            }
        }

        public static function enqueueAdminAssets(string $hook): void
        {
            if (!oyiso_is_settings_page_hook($hook)) {
                return;
            }
        }

        public static function registerRewrite(): void
        {
            add_rewrite_tag('%' . self::QUERY_VAR . '%', '([^&]+)');

            $settings = self::getSettings();

            if (!$settings['enabled']) {
                return;
            }

            add_rewrite_rule(
                '^' . preg_quote($settings['slug'], '/') . '/?$',
                'index.php?' . self::QUERY_VAR . '=1',
                'top'
            );
        }

        public static function maybeSyncRewriteState(): void
        {
            if (!is_admin()) {
                return;
            }
            $settings = self::getSettings();
            $signature = self::getRewriteSignature($settings);
            $stored_signature = (string) get_option(self::REWRITE_STATE_OPTION, '');

            if ($signature === $stored_signature) {
                return;
            }

            flush_rewrite_rules(false);
            update_option(self::REWRITE_STATE_OPTION, $signature, false);
        }

        public static function registerQueryVar(array $vars): array
        {
            $vars[] = self::QUERY_VAR;

            return $vars;
        }

        public static function filterCanonicalRedirect($redirect_url, $requested_url)
        {
            if (!self::isCurrentRequest()) {
                return $redirect_url;
            }

            $normalized_requested_url = self::normalizeUrlWithoutTrailingSlash((string) $requested_url);
            if ($normalized_requested_url === (string) $requested_url) {
                return false;
            }

            return $normalized_requested_url;
        }

        public static function enqueueAssets(): void
        {
            if (!self::isCurrentRequest()) {
                return;
            }

            $os_css_path = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.css';
            $admin_theme_css_path = dirname(__DIR__, 2) . '/admin/assets/admin-theme.css';
            $style_deps = [];

            if (file_exists($os_css_path)) {
                wp_enqueue_style(
                    'oyiso-overlayscrollbars',
                    plugins_url('../../admin/assets/overlayscrollbars.min.css', __FILE__),
                    [],
                    (string) filemtime($os_css_path)
                );
                $style_deps[] = 'oyiso-overlayscrollbars';
            }

            if (file_exists($admin_theme_css_path)) {
                wp_enqueue_style(
                    'oyiso-admin-theme',
                    plugins_url('../../admin/assets/admin-theme.css', __FILE__),
                    $style_deps,
                    (string) filemtime($admin_theme_css_path)
                );
                if (class_exists('Oyiso_General_Settings')) {
                    $accent_css = Oyiso_General_Settings::buildAdminAccentCss();
                    if ($accent_css !== '') {
                        wp_add_inline_style('oyiso-admin-theme', $accent_css);
                    }
                }
                $style_deps[] = 'oyiso-admin-theme';
            }

            $style_path = __DIR__ . '/assets/css/product-table.css';
            $script_path = __DIR__ . '/assets/js/product-table.js';
            $asset_path = __DIR__ . '/assets/js/product-table.asset.php';
            $asset = file_exists($asset_path) ? include $asset_path : [];
            $deps = is_array($asset['dependencies'] ?? null) ? $asset['dependencies'] : [];
            $script_ver = !empty($asset['version'])
                ? (string) $asset['version']
                : (file_exists($script_path) ? (string) filemtime($script_path) : '2.0.0');

            wp_enqueue_style(
                'oyiso-wc-product-table',
                plugins_url('assets/css/product-table.css', __FILE__),
                $style_deps,
                file_exists($style_path) ? (string) filemtime($style_path) : '2.0.0'
            );

            wp_enqueue_script(
                'oyiso-wc-product-table',
                plugins_url('assets/js/product-table.js', __FILE__),
                $deps,
                $script_ver,
                true
            );
        }

        public static function filterRobots(array $robots): array
        {
            if (!self::isCurrentRequest()) {
                return $robots;
            }

            return [
                'noindex' => true,
                'nofollow' => true,
            ];
        }

        /**
         * Print only the required stylesheets and admin-bar support styles without
         * invoking wp_head(), keeping the standalone catalog page completely free of
         * theme CSS and SEO metadata (canonical, OG, Twitter, JSON-LD, feeds, etc.).
         */
        public static function printHeadAssets(): void
        {
            self::enqueueAssets();

            $style_handles = ['oyiso-wc-product-table'];
            $show_admin_bar = function_exists('is_admin_bar_showing') && is_admin_bar_showing();
            if ($show_admin_bar) {
                $style_handles[] = 'admin-bar';
            }

            if (function_exists('wp_site_icon')) {
                wp_site_icon();
            }

            wp_print_styles($style_handles);

            if ($show_admin_bar) {
                if (function_exists('_admin_bar_bump_cb')) {
                    _admin_bar_bump_cb();
                }
                if (function_exists('oyiso_admin_bar_update_dot_css')) {
                    oyiso_admin_bar_update_dot_css();
                }
            }
        }

        /**
         * Print only the catalog React bundle (plus admin-bar markup/script when active),
         * avoiding third-party wp_footer() scripts and storefront injections.
         */
        public static function printFooterAssets(): void
        {
            $script_handles = ['oyiso-wc-product-table'];
            $show_admin_bar = function_exists('is_admin_bar_showing') && is_admin_bar_showing();

            if ($show_admin_bar) {
                if (function_exists('wp_admin_bar_render')) {
                    wp_admin_bar_render();
                }
                $script_handles[] = 'admin-bar';
            }

            wp_print_scripts($script_handles);
        }

        public static function maybeRenderPage(): void
        {
            if (!self::isCurrentRequest()) {
                return;
            }

            $is_fallback_query = isset($_GET[self::QUERY_VAR]);
            $requested_url = self::getCurrentRequestUrl();
            $normalized_url = $requested_url !== '' ? self::normalizeUrlWithoutTrailingSlash($requested_url) : '';

            if (!$is_fallback_query && $requested_url !== '' && $normalized_url !== $requested_url) {
                wp_safe_redirect($normalized_url, 301);
                exit;
            }

            $settings = self::getSettings();
            if (!$settings['enabled']) {
                global $wp_query;

                if ($wp_query instanceof WP_Query) {
                    $wp_query->set_404();
                }

                status_header(404);

                return;
            }

            global $wp_query;

            if ($wp_query instanceof WP_Query) {
                $wp_query->is_404 = false;
            }

            if (!headers_sent()) {
                header('X-Robots-Tag: noindex, nofollow', true);
                header('Referrer-Policy: no-referrer', true);
            }

            nocache_headers();

            $provided_key = self::getProvidedAccessKey();
            $has_valid_cookie = self::hasValidAccessCookie($settings);

            if (
                $settings['access_mode'] === 'token'
                && !self::isAdminViewer()
                && !$has_valid_cookie
                && self::isAccessKeyRateLimited()
            ) {
                status_header(429);
                self::renderAccessGate($settings['access_mode'], false, true);
                exit;
            }

            if (!self::canCurrentViewerAccess()) {
                if ($settings['access_mode'] === 'token' && $provided_key !== '') {
                    self::recordAccessKeyFailure();
                }
                status_header(403);
                self::renderAccessGate($settings['access_mode'], $provided_key !== '');
                exit;
            }

            if (
                $settings['access_mode'] === 'token'
                && !self::isAdminViewer()
                && $settings['access_key'] !== ''
                && $provided_key !== ''
                && !headers_sent()
            ) {
                self::clearAccessKeyFailures();
                $cookie_value = hash_hmac('sha256', $settings['access_key'], wp_salt('auth'));
                setcookie(self::ACCESS_KEY_COOKIE, $cookie_value, [
                    'expires' => time() + 12 * HOUR_IN_SECONDS,
                    'path' => '/',
                    'secure' => is_ssl(),
                    'httponly' => true,
                    'samesite' => 'Lax',
                ]);
                // PRG / clean-URL redirect so ?key= never lingers in browser history or Referer headers.
                $clean_url = isset($_GET[self::QUERY_VAR]) ? self::getFallbackUrl(false) : self::getRouteUrl(false);
                wp_safe_redirect($clean_url, 303);
                exit;
            }

            status_header(200);

            require __DIR__ . '/template.php';
            exit;
        }

        public static function isCurrentRequest(): bool
        {
            return (string) get_query_var(self::QUERY_VAR, '') === '1';
        }

        public static function isWooCommerceAvailable(): bool
        {
            return class_exists('WooCommerce') && function_exists('wc_get_product');
        }

        public static function isAdminViewer(): bool
        {
            if (self::$is_admin_viewer !== null) {
                return self::$is_admin_viewer;
            }

            return self::$is_admin_viewer = is_user_logged_in() && (current_user_can('manage_options') || current_user_can('manage_woocommerce'));
        }

        private const ROWS_CACHE_PREFIX = 'oyiso_pt_rows_v1_';
        private const ROWS_CACHE_TTL = 300;

        public static function resetCache(): void
        {
            self::$rows = null;
            self::$columns = null;
            self::flushRowsCache();
        }

        public static function flushRowsCache(): void
        {
            self::$rows = null;
            global $wpdb;
            if (isset($wpdb) && is_object($wpdb) && !empty($wpdb->options) && method_exists($wpdb, 'query') && method_exists($wpdb, 'prepare')) {
                $likeA = $wpdb->esc_like('_transient_' . self::ROWS_CACHE_PREFIX) . '%';
                $likeB = $wpdb->esc_like('_transient_timeout_' . self::ROWS_CACHE_PREFIX) . '%';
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

        private static function consumePublicApiRateLimit(string $bucket, int $max, int $windowSeconds): bool
        {
            if (self::isAdminViewer()) {
                return true;
            }
            global $wpdb;
            $base = self::accessKeyRateOptionName();
            if ($base === null || !isset($wpdb) || !is_object($wpdb)) {
                return true;
            }
            $key = '_oyiso_pt_' . $bucket . '_' . substr(md5($base), 0, 24);
            for ($retry = 0; $retry < 6; $retry++) {
                $now = time();
                $previous = $wpdb->get_var($wpdb->prepare('SELECT option_value FROM %i WHERE option_name = %s', $wpdb->options, $key));
                $expires = $now + $windowSeconds;
                $count = 0;
                if (is_string($previous) && preg_match('/^(\d+):(\d+)$/D', $previous, $m) && (int) $m[1] > $now) {
                    $expires = (int) $m[1];
                    $count = (int) $m[2];
                }
                if ($count >= $max) {
                    return false;
                }
                $next = $expires . ':' . ($count + 1);
                $updated = !is_string($previous)
                    ? $wpdb->query($wpdb->prepare("INSERT IGNORE INTO %i (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $wpdb->options, $key, $next))
                    : $wpdb->query($wpdb->prepare('UPDATE %i SET option_value = %s WHERE option_name = %s AND option_value = %s', $wpdb->options, $next, $key, $previous));
                if ($updated === 1 || $updated === false) {
                    return true;
                }
            }
            return false;
        }

        public static function getBootstrapPayload(): array
        {
            $settings = self::getSettings();
            $summary = self::getSummary();
            $columns = self::getColumns();
            $rows = self::getRows();
            $is_admin = self::isAdminViewer();

            $column_list = [];
            foreach ($columns as $key => $col) {
                $column_list[] = [
                    'key' => $key,
                    'label' => (string) ($col['label'] ?? $key),
                    'locked' => $key === 'name',
                ];
            }

            $serialized_rows = [];
            foreach ($rows as $row) {
                $export_csv = [];
                $export_md = [];
                foreach (array_keys($columns) as $col_key) {
                    $export_csv[$col_key] = self::getCellExportValue($col_key, $row, 'csv');
                    $export_md[$col_key] = self::getCellExportValue($col_key, $row, 'markdown');
                }

                $specs_parsed = [];
                if (!empty($row['specs_groups']) && is_array($row['specs_groups'])) {
                    foreach ($row['specs_groups'] as $group) {
                        $label = trim((string) ($group['label'] ?? ''));
                        $values = array_values(array_filter(array_map('trim', (array) ($group['values'] ?? [])), static fn($v) => $v !== ''));
                        if (empty($values)) {
                            continue;
                        }
                        $val_str = implode('，', $values);
                        $specs_parsed[] = [
                            'label' => $label,
                            'value' => $val_str,
                            'values' => $values,
                            'raw' => $label !== '' ? ($label . ': ' . $val_str) : $val_str,
                        ];
                    }
                } else {
                    foreach ((array) ($row['specs_items'] ?? []) as $spec_item) {
                        $raw = trim((string) $spec_item);
                        if ($raw === '') {
                            continue;
                        }
                        $parts = explode(':', $raw, 2);
                        if (count($parts) === 2) {
                            $val_str = trim($parts[1]);
                            $specs_parsed[] = [
                                'label' => trim($parts[0]),
                                'value' => $val_str,
                                'values' => array_values(array_filter(array_map('trim', preg_split('/[，,、；;]+/u', $val_str) ?: []))),
                                'raw' => $raw,
                            ];
                        } else {
                            $specs_parsed[] = [
                                'label' => '',
                                'value' => $raw,
                                'values' => [$raw],
                                'raw' => $raw,
                            ];
                        }
                    }
                }

                $split_terms = static function (string $val): array {
                    if ($val === '') {
                        return [];
                    }
                    return array_values(array_filter(array_map('trim', explode('；', $val)), static fn($v) => $v !== ''));
                };

                $serialized_rows[] = [
                    'product_id' => (int) $row['product_id'],
                    'name' => (string) $row['name'],
                    'sort_name' => (string) $row['sort_name'],
                    'link' => (string) $row['link'],
                    'edit_url' => $is_admin ? (string) ($row['edit_url'] ?? '') : '',
                    'cover_url' => (string) $row['cover_url'],
                    'cover_thumb_url' => (string) ($row['cover_thumb_url'] ?? $row['cover_url']),
                    'brand' => (string) $row['brand'],
                    'brands' => $split_terms((string) $row['brand']),
                    'type' => (string) $row['type'],
                    'type_key' => (string) ($row['type_key'] ?? 'simple'),
                    'regular_price' => (string) $row['regular_price'],
                    'regular_price_num' => $row['regular_price_num'] ?? null,
                    'sale_price' => (string) $row['sale_price'],
                    'sale_price_num' => $row['sale_price_num'] ?? null,
                    'specs_items' => $specs_parsed,
                    'sku' => (string) $row['sku'],
                    'categories' => (string) $row['categories'],
                    'category_list' => $split_terms((string) $row['categories']),
                    'tags' => (string) $row['tags'],
                    'tag_list' => $split_terms((string) $row['tags']),
                    'stock_status' => (string) $row['stock_status'],
                    'stock_status_key' => (string) $row['stock_status_key'],
                    'status_key' => (string) $row['status_key'],
                    'status_label' => (string) $row['status_label'],
                    'variation_count' => (int) ($row['variation_count'] ?? 0),
                    'search_text' => self::getRowSearchText($row),
                    'export_csv' => $export_csv,
                    'export_markdown' => $export_md,
                ];
            }

            $ajax = [
                'url' => admin_url('admin-ajax.php'),
                'export_json_action' => self::EXPORT_JSON_ACTION,
                'variations_action' => self::VARIATIONS_ACTION,
                'export_nonce' => wp_create_nonce(self::EXPORT_NONCE_ACTION),
            ];
            if ($is_admin) {
                $ajax['refresh_action'] = self::REFRESH_ROWS_ACTION;
                $ajax['import_action'] = self::IMPORT_ITEM_ACTION;
                $ajax['import_nonce'] = wp_create_nonce(self::IMPORT_NONCE_ACTION);
            }

            return [
                'slug' => $settings['slug'],
                'fallback_url' => self::getFallbackUrl(),
                'is_admin' => $is_admin,
                'summary' => array_merge($summary, [
                    'total_count' => count($rows),
                    'generated_short' => date('m-d', strtotime($summary['generated_at'])),
                    'access_mode' => $settings['access_mode'],
                ]),
                'columns' => $column_list,
                'status_filters' => $is_admin ? self::POST_STATUS_LABELS : (object) [],
                'stock_filters' => [
                    'instock' => '有货',
                    'onbackorder' => '预售',
                    'outofstock' => '缺货',
                ],
                'rows' => $serialized_rows,
                'ajax' => $ajax,
            ];
        }

        public static function ajaxExportJson(): void
        {
            if (!self::getSettings()['enabled']) {
                wp_send_json_error(['message' => '商品目录未启用。'], 403);
            }
            if (!self::canCurrentViewerAccess()) {
                wp_send_json_error(['message' => '无权访问商品目录。'], 403);
            }
            if (!check_ajax_referer(self::EXPORT_NONCE_ACTION, 'nonce', false)) {
                wp_send_json_error(['message' => '安全校验失败，请刷新页面后重试。'], 403);
            }
            if (!self::consumePublicApiRateLimit('exp', 20, 300)) {
                wp_send_json_error(['message' => '请求过于频繁，请稍后再试。'], 429);
            }

            $raw_ids = $_POST['product_ids'] ?? [];
            if (is_string($raw_ids)) {
                $decoded = json_decode(wp_unslash($raw_ids), true);
                $raw_ids = is_array($decoded) ? $decoded : array_filter(explode(',', $raw_ids));
            }
            $ids = is_array($raw_ids) ? array_values(array_unique(array_filter(array_map('absint', $raw_ids)))) : [];
            if (!self::isAdminViewer() && count($ids) > 200) {
                $ids = array_slice($ids, 0, 200);
            }

            $payload = Oyiso_WC_Product_Table_Importer::buildJsonExport($ids, self::isAdminViewer());
            wp_send_json_success($payload);
        }

        public static function ajaxGetVariations(): void
        {
            if (!self::getSettings()['enabled']) {
                wp_send_json_error(['message' => '商品目录未启用。'], 403);
            }
            if (!self::canCurrentViewerAccess()) {
                wp_send_json_error(['message' => '无权访问商品目录。'], 403);
            }
            if (!check_ajax_referer(self::EXPORT_NONCE_ACTION, 'nonce', false)) {
                wp_send_json_error(['message' => '安全校验失败，请刷新页面后重试。'], 403);
            }
            if (!self::consumePublicApiRateLimit('var', 60, 300)) {
                wp_send_json_error(['message' => '请求过于频繁，请稍后再试。'], 429);
            }
            if (!self::isWooCommerceAvailable()) {
                wp_send_json_error(['message' => '未检测到 WooCommerce。'], 400);
            }

            $product_id = absint($_POST['product_id'] ?? 0);
            if ($product_id <= 0) {
                wp_send_json_error(['message' => '无效的商品 ID。'], 400);
            }

            $is_admin = self::isAdminViewer();
            $status = (string) get_post_status($product_id);
            $allowed_statuses = $is_admin ? self::ADMIN_POST_STATUSES : ['publish'];
            if (!in_array($status, $allowed_statuses, true)) {
                wp_send_json_error(['message' => '商品不存在或无权查看。'], 404);
            }
            if (!$is_admin && post_password_required($product_id)) {
                wp_send_json_error(['message' => '商品受密码保护。'], 403);
            }

            $product = wc_get_product($product_id);
            if (!$product || !$product->is_type('variable')) {
                wp_send_json_success(['product_id' => $product_id, 'variations' => []]);
            }

            $child_ids = $is_admin
                ? (array) $product->get_children()
                : (method_exists($product, 'get_visible_children') ? (array) $product->get_visible_children() : (array) $product->get_children());

            $variations = [];
            foreach ($child_ids as $child_id) {
                $variation = wc_get_product((int) $child_id);
                if (!$variation || !$variation->is_type('variation')) {
                    continue;
                }
                $var_status = (string) $variation->get_status();
                if (!$is_admin && $var_status !== 'publish') {
                    continue;
                }

                $attrs = [];
                $value_parts = [];
                foreach ((array) $variation->get_attributes() as $attr_key => $attr_val) {
                    $attr_label = function_exists('wc_attribute_label')
                        ? (string) wc_attribute_label((string) $attr_key, $product)
                        : (string) $attr_key;
                    $val_str = trim((string) $attr_val);
                    if ($val_str !== '' && taxonomy_exists((string) $attr_key)) {
                        $term = get_term_by('slug', $val_str, (string) $attr_key);
                        if ($term instanceof WP_Term) {
                            $val_str = html_entity_decode((string) $term->name, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                        }
                    }
                    $display_val = $val_str !== '' ? $val_str : '任意';
                    $attrs[] = [
                        'label' => trim(html_entity_decode($attr_label, ENT_QUOTES | ENT_HTML5, 'UTF-8')),
                        'value' => $display_val,
                    ];
                    $value_parts[] = $display_val;
                }

                $reg_raw = (string) $variation->get_regular_price();
                $sale_raw = (string) $variation->get_sale_price();
                $stock_key = (string) $variation->get_stock_status();
                $manage_stock = (bool) $variation->get_manage_stock();
                $stock_qty = $manage_stock ? $variation->get_stock_quantity() : null;

                $var_img_id = (int) $variation->get_image_id('edit');
                $cover_url = '';
                $cover_thumb_url = '';
                if ($var_img_id > 0) {
                    if (function_exists('wp_get_original_image_url')) {
                        $cover_url = (string) wp_get_original_image_url($var_img_id);
                    }
                    if ($cover_url === '') {
                        $cover_url = (string) wp_get_attachment_image_url($var_img_id, 'full');
                    }
                    $cover_thumb_url = (string) (wp_get_attachment_image_url($var_img_id, 'woocommerce_thumbnail') ?: wp_get_attachment_image_url($var_img_id, 'thumbnail') ?: $cover_url);
                }

                $own_sku = trim((string) $variation->get_sku('edit'));
                $effective_sku = trim((string) $variation->get_sku('view'));

                $variations[] = [
                    'id' => (int) $variation->get_id(),
                    'label' => !empty($value_parts) ? implode(' / ', $value_parts) : ('#' . (int) $variation->get_id()),
                    'attributes' => $attrs,
                    'sku' => $own_sku,
                    'inherited_sku' => $effective_sku,
                    'link' => (string) $variation->get_permalink(),
                    'regular_price' => $reg_raw !== '' ? self::formatPriceAmount($reg_raw) : '',
                    'sale_price' => $sale_raw !== '' ? self::formatPriceAmount($sale_raw) : '',
                    'stock_status' => self::getStockStatusLabel($stock_key),
                    'stock_status_key' => $stock_key,
                    'manage_stock' => $manage_stock,
                    'stock_quantity' => $stock_qty !== null ? (int) $stock_qty : null,
                    'enabled' => $var_status === 'publish',
                    'cover_url' => $cover_url,
                    'cover_thumb_url' => $cover_thumb_url,
                ];
            }

            wp_send_json_success([
                'product_id' => $product_id,
                'variations' => $variations,
            ]);
        }

        public static function ajaxGetRows(): void
        {
            if (!self::isAdminViewer()) {
                wp_send_json_error(['message' => '权限不足。'], 403);
            }
            if (!check_ajax_referer(self::IMPORT_NONCE_ACTION, 'nonce', false)) {
                wp_send_json_error(['message' => '安全校验失败，请刷新页面后重试。'], 403);
            }

            self::resetCache();
            $payload = self::getBootstrapPayload();
            wp_send_json_success([
                'summary' => $payload['summary'],
                'rows' => $payload['rows'],
            ]);
        }

        public static function ajaxImportItem(): void
        {
            if (!self::isAdminViewer()) {
                wp_send_json_error(['message' => '仅管理员可执行商品导入。'], 403);
            }
            if (!check_ajax_referer(self::IMPORT_NONCE_ACTION, 'nonce', false)) {
                wp_send_json_error(['message' => '安全校验失败，请刷新页面后重试。'], 403);
            }

            $raw_item = isset($_POST['item']) ? wp_unslash($_POST['item']) : '';
            $item = is_string($raw_item) ? json_decode($raw_item, true) : (is_array($raw_item) ? $raw_item : null);
            if (!is_array($item)) {
                wp_send_json_error(['message' => '无效的商品数据格式。'], 400);
            }

            $options = [
                'conflict_mode' => sanitize_key((string) ($_POST['conflict_mode'] ?? 'update')),
                'default_status' => sanitize_key((string) ($_POST['default_status'] ?? 'draft')),
                'import_images' => !isset($_POST['import_images']) || filter_var(wp_unslash($_POST['import_images']), FILTER_VALIDATE_BOOLEAN),
            ];

            $result = Oyiso_WC_Product_Table_Importer::importSingle($item, $options);
            if (($result['status'] ?? '') === 'error') {
                wp_send_json_error($result);
            }
            wp_send_json_success($result);
        }

        public static function sanitizeSlug($value): string
        {
            $raw = trim((string) $value);
            if ($raw === '') {
                return self::DEFAULT_SLUG;
            }
            $segments = array_values(array_filter(array_map(
                static fn(string $seg): string => sanitize_title($seg),
                explode('/', str_replace('\\', '/', $raw))
            ), static fn(string $seg): bool => $seg !== ''));

            return !empty($segments) ? implode('/', $segments) : self::DEFAULT_SLUG;
        }

        public static function sanitizeAccessMode($value): string
        {
            $mode = sanitize_key((string) $value);

            return in_array($mode, self::ACCESS_MODES, true) ? $mode : 'admin';
        }

        public static function sanitizeAccessKey($value): string
        {
            $clean = preg_replace('/[^A-Za-z0-9_-]/', '', (string) $value);

            return substr((string) $clean, 0, 64);
        }

        private static function hasValidAccessCookie(array $settings): bool
        {
            $expected = (string) ($settings['access_key'] ?? '');
            if ($expected === '' || empty($_COOKIE[self::ACCESS_KEY_COOKIE])) {
                return false;
            }
            $cookie_raw = (string) wp_unslash($_COOKIE[self::ACCESS_KEY_COOKIE]);
            $expected_hash = hash_hmac('sha256', $expected, wp_salt('auth'));
            return hash_equals($expected_hash, $cookie_raw);
        }

        private static function accessKeyRateOptionName(): ?string
        {
            $ip = class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::getClientIp()
                : (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '');
            if (!is_string($ip) || !filter_var($ip, FILTER_VALIDATE_IP)) {
                return null;
            }
            $packed = @inet_pton($ip);
            if ($packed === false) {
                return null;
            }
            if (strlen($packed) === 16 && str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
                $packed = substr($packed, 12);
            }
            $normalized = @inet_ntop($packed);
            $hash = hash_hmac('sha256', is_string($normalized) ? $normalized : $ip, wp_salt('auth'));
            return '_oyiso_pt_rl_' . substr($hash, 0, 40);
        }

        private static function isAccessKeyRateLimited(): bool
        {
            global $wpdb;
            $key = self::accessKeyRateOptionName();
            if ($key === null || !isset($wpdb) || !is_object($wpdb)) {
                return false;
            }
            $raw = $wpdb->get_var($wpdb->prepare('SELECT option_value FROM %i WHERE option_name = %s', $wpdb->options, $key));
            if (!is_string($raw) || !preg_match('/^(\d+):(\d+)$/D', $raw, $m)) {
                return false;
            }
            return (int) $m[1] > time() && (int) $m[2] >= 10;
        }

        private static function recordAccessKeyFailure(): void
        {
            global $wpdb;
            $key = self::accessKeyRateOptionName();
            if ($key === null || !isset($wpdb) || !is_object($wpdb)) {
                return;
            }
            $window = 15 * MINUTE_IN_SECONDS;
            for ($retry = 0; $retry < 6; $retry++) {
                $now = time();
                $previous = $wpdb->get_var($wpdb->prepare('SELECT option_value FROM %i WHERE option_name = %s', $wpdb->options, $key));
                $expires = $now + $window;
                $count = 0;
                if (is_string($previous) && preg_match('/^(\d+):(\d+)$/D', $previous, $m) && (int) $m[1] > $now) {
                    $expires = (int) $m[1];
                    $count = (int) $m[2];
                }
                $next = $expires . ':' . ($count + 1);
                $updated = !is_string($previous)
                    ? $wpdb->query($wpdb->prepare("INSERT IGNORE INTO %i (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $wpdb->options, $key, $next))
                    : $wpdb->query($wpdb->prepare('UPDATE %i SET option_value = %s WHERE option_name = %s AND option_value = %s', $wpdb->options, $next, $key, $previous));
                if ($updated === 1 || $updated === false) {
                    return;
                }
            }
        }

        private static function clearAccessKeyFailures(): void
        {
            global $wpdb;
            $key = self::accessKeyRateOptionName();
            if ($key === null || !isset($wpdb) || !is_object($wpdb)) {
                return;
            }
            $wpdb->delete($wpdb->options, ['option_name' => $key]);
        }

        public static function canCurrentViewerAccess(): bool
        {
            $settings = self::getSettings();
            $mode = $settings['access_mode'];

            if ($mode === 'public') {
                return true;
            }

            if (self::isAdminViewer()) {
                return true;
            }

            if ($mode === 'admin') {
                return false;
            }

            // Token access mode
            $expected = $settings['access_key'];
            if ($expected === '') {
                return false;
            }

            if (self::hasValidAccessCookie($settings)) {
                return true;
            }

            if (self::isAccessKeyRateLimited()) {
                return false;
            }

            $provided = self::getProvidedAccessKey();
            if ($provided !== '' && hash_equals($expected, $provided)) {
                return true;
            }

            return false;
        }

        private static function getProvidedAccessKey(): string
        {
            if (isset($_POST['access_key'])) {
                return self::sanitizeAccessKey(wp_unslash((string) $_POST['access_key']));
            }
            if (isset($_GET[self::ACCESS_KEY_QUERY_PARAM])) {
                return self::sanitizeAccessKey(wp_unslash((string) $_GET[self::ACCESS_KEY_QUERY_PARAM]));
            }

            return '';
        }

        private static function renderAccessGate(string $mode, bool $invalid_key = false, bool $rate_limited = false): void
        {
            $site_name = get_bloginfo('name');
            $route_url = isset($_GET[self::QUERY_VAR]) ? self::getFallbackUrl(false) : self::getRouteUrl(false);
            $login_url = wp_login_url(self::getCurrentRequestUrl() ?: $route_url);
            $is_token = $mode === 'token';
            $title = $is_token ? '需要访问密钥 - ' . $site_name : '仅管理员可访问 - ' . $site_name;
            ?><!doctype html>
<html <?php language_attributes(); ?>>
<head>
    <meta charset="<?php bloginfo('charset'); ?>">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <meta name="referrer" content="no-referrer">
    <title><?php echo esc_html($title); ?></title>
    <style>
        *{box-sizing:border-box}
        body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#fff;color:#141926;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Segoe UI","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
        .gate{width:min(380px,100%);padding:28px 24px;border:1px solid #e5ebf4;border-radius:12px;background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.06)}
        .gate h1{margin:0 0 6px;font-size:16px;font-weight:600;color:#141926}
        .gate p{margin:0 0 18px;font-size:13px;color:#76829a;line-height:1.55}
        .gate-form{display:flex;gap:8px}
        .gate-input{flex:1;min-width:0;height:36px;padding:0 11px;border:1px solid #d4deec;border-radius:8px;font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#141926;outline:none;transition:border-color 140ms,box-shadow 140ms}
        .gate-input:focus{border-color:#3858e9;box-shadow:0 0 0 3px rgba(56,88,233,.22)}
        .gate-btn{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 16px;border:0;border-radius:8px;background:#3858e9;color:#fff;font:500 13px/1 inherit;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background-color 140ms}
        .gate-btn:hover{background:#2444d6}
        .gate-err{margin:10px 0 0;font-size:12.5px;color:#dc2626}
    </style>
</head>
<body>
    <main class="gate">
        <?php if ($is_token): ?>
            <h1>需要访问密钥</h1>
            <p>该商品目录已开启密钥保护，请输入访问密钥继续查看。</p>
            <?php if ($rate_limited): ?>
                <p class="gate-err">尝试次数过多，请 15 分钟后再试。</p>
            <?php else: ?>
                <form class="gate-form" method="post" action="<?php echo esc_url($route_url); ?>">
                    <input class="gate-input" type="password" name="access_key" placeholder="输入访问密钥" autocomplete="off" autofocus required>
                    <button class="gate-btn" type="submit">进入</button>
                </form>
                <?php if ($invalid_key): ?>
                    <p class="gate-err">密钥不正确，请核对后重试。</p>
                <?php endif; ?>
            <?php endif; ?>
        <?php else: ?>
            <h1>仅管理员可访问</h1>
            <p>当前商品目录已设置为仅管理员可见，请登录管理员账号后访问。</p>
            <a class="gate-btn" href="<?php echo esc_url($login_url); ?>">登录 WordPress 后台</a>
        <?php endif; ?>
    </main>
</body>
</html><?php
        }

        public static function sanitizeExtraFields($value): array
        {
            if (!is_array($value)) {
                return [];
            }

            $sanitized = [];

            foreach (array_keys(self::OPTIONAL_FIELD_DEFINITIONS) as $field_key) {
                if (in_array($field_key, $value, true)) {
                    $sanitized[] = $field_key;
                }
            }

            return $sanitized;
        }

        public static function getOptionalFieldOptions(): array
        {
            return self::OPTIONAL_FIELD_DEFINITIONS;
        }

        public static function getGroupedOptionalFieldOptions(): array
        {
            return [
                '基础信息' => [
                    'cover' => self::OPTIONAL_FIELD_DEFINITIONS['cover'],
                    'link' => self::OPTIONAL_FIELD_DEFINITIONS['link'],
                    'brand' => self::OPTIONAL_FIELD_DEFINITIONS['brand'],
                    'type' => self::OPTIONAL_FIELD_DEFINITIONS['type'],
                    'sku' => self::OPTIONAL_FIELD_DEFINITIONS['sku'],
                ],
                '价格与规格' => [
                    'regular_price' => self::OPTIONAL_FIELD_DEFINITIONS['regular_price'],
                    'sale_price' => self::OPTIONAL_FIELD_DEFINITIONS['sale_price'],
                    'specs' => self::OPTIONAL_FIELD_DEFINITIONS['specs'],
                ],
                '分类与库存' => [
                    'categories' => self::OPTIONAL_FIELD_DEFINITIONS['categories'],
                    'tags' => self::OPTIONAL_FIELD_DEFINITIONS['tags'],
                    'stock_status' => self::OPTIONAL_FIELD_DEFINITIONS['stock_status'],
                ],
            ];
        }

        public static function getSettings(): array
        {
            $options = get_option('oyiso', []);

            if (!is_array($options)) {
                $options = [];
            }

            $config = isset($options[self::OPTION_CONFIG]) && is_array($options[self::OPTION_CONFIG])
                ? $options[self::OPTION_CONFIG]
                : [];

            // 兼容旧版顶层 key
            if (empty($config) && isset($options['oyiso_wc_product_table_slug'])) {
                $config = [
                    'slug' => $options['oyiso_wc_product_table_slug'] ?? self::DEFAULT_SLUG,
                    'extra_fields' => $options['oyiso_wc_product_table_extra_fields'] ?? self::DEFAULT_EXTRA_FIELDS,
                ];
            }

            return [
                'enabled' => !empty($options[self::OPTION_ENABLED]),
                'slug' => self::sanitizeSlug($config['slug'] ?? self::DEFAULT_SLUG),
                'access_mode' => self::sanitizeAccessMode($config['access_mode'] ?? 'admin'),
                'access_key' => self::sanitizeAccessKey($config['access_key'] ?? ''),
                'extra_fields' => self::resolveExtraFields($config),
            ];
        }

        public static function getRouteUrl(bool $include_key = false): string
        {
            $settings = self::getSettings();
            $url = untrailingslashit(home_url('/' . ltrim($settings['slug'], '/')));
            if ($include_key && $settings['access_mode'] === 'token' && $settings['access_key'] !== '') {
                return add_query_arg(self::ACCESS_KEY_QUERY_PARAM, $settings['access_key'], $url);
            }

            return $url;
        }

        public static function getFallbackUrl(bool $include_key = false): string
        {
            $settings = self::getSettings();
            $args = [self::QUERY_VAR => '1'];
            if ($include_key && $settings['access_mode'] === 'token' && $settings['access_key'] !== '') {
                $args[self::ACCESS_KEY_QUERY_PARAM] = $settings['access_key'];
            }

            return add_query_arg($args, home_url('/'));
        }

        public static function getColumns(): array
        {
            if (self::$columns !== null) {
                return self::$columns;
            }

            $extra_fields = self::getSettings()['extra_fields'];
            $columns = [];

            if (in_array('cover', $extra_fields, true)) {
                $columns['cover'] = ['label' => '产品封面'];
            }

            $columns['name'] = ['label' => '产品名称'];

            if (in_array('link', $extra_fields, true)) {
                $columns['link'] = ['label' => '产品链接'];
            }

            foreach (['brand', 'type', 'regular_price', 'sale_price', 'specs', 'sku', 'categories', 'tags', 'stock_status'] as $field_key) {
                if (in_array($field_key, $extra_fields, true)) {
                    $columns[$field_key] = ['label' => self::OPTIONAL_FIELD_DEFINITIONS[$field_key]];
                }
            }

            self::$columns = $columns;

            return self::$columns;
        }

        public static function getRows(): array
        {
            if (self::$rows !== null) {
                return self::$rows;
            }

            if (!self::isWooCommerceAvailable()) {
                return self::$rows = [];
            }

            $is_admin = self::isAdminViewer();
            $settings = self::getSettings();
            $currency = function_exists('get_woocommerce_currency') ? (string) get_woocommerce_currency() : '';
            $cache_key = self::ROWS_CACHE_PREFIX . ($is_admin ? 'adm_' : 'pub_') . substr(md5(implode(',', $settings['extra_fields']) . '|' . $currency), 0, 12);
            $cached = function_exists('get_transient') ? get_transient($cache_key) : false;
            if (is_array($cached)) {
                return self::$rows = $cached;
            }

            $query = new WP_Query([
                'post_type' => 'product',
                'post_status' => $is_admin ? self::ADMIN_POST_STATUSES : 'publish',
                'posts_per_page' => -1,
                'fields' => 'ids',
                'orderby' => 'ID',
                'order' => 'ASC',
                'no_found_rows' => true,
                // Prime postmeta and term caches upfront since buildRow() reads meta, prices, SKU, covers, and taxonomies per product.
                'update_post_meta_cache' => true,
                'update_post_term_cache' => true,
            ]);

            $rows = [];

            foreach ($query->posts as $product_id) {
                $product = wc_get_product($product_id);

                if (!$product || $product->get_type() === 'variation') {
                    continue;
                }

                if (!$is_admin && post_password_required($product_id)) {
                    continue;
                }

                $rows[] = self::buildRow($product);
            }

            usort($rows, static function (array $left, array $right): int {
                $compare = strcmp($left['sort_name'], $right['sort_name']);

                if ($compare !== 0) {
                    return $compare;
                }

                return $left['product_id'] <=> $right['product_id'];
            });

            if (function_exists('set_transient')) {
                set_transient($cache_key, $rows, self::ROWS_CACHE_TTL);
            }

            return self::$rows = $rows;
        }

        public static function getSummary(): array
        {
            $settings = self::getSettings();

            return [
                'site_name' => get_bloginfo('name'),
                'site_url' => home_url('/'),
                'page_url' => self::getRouteUrl(),
                'slug' => $settings['slug'],
                'generated_at' => current_time('Y-m-d H:i:s'),
                'product_count' => count(array_filter(self::getRows(), static function (array $row): bool {
                    return ($row['status_key'] ?? 'publish') === 'publish';
                })),
                'column_count' => count(self::getColumns()),
                'has_woo' => self::isWooCommerceAvailable(),
            ];
        }

        public static function getPublishStatusFilters(): array
        {
            if (!self::isAdminViewer()) {
                return [];
            }

            return self::POST_STATUS_LABELS;
        }

        public static function getRowSearchText(array $row): string
        {
            $fragments = [
                $row['name'],
                $row['link'],
                $row['brand'],
                $row['type'],
                $row['regular_price'],
                $row['sale_price'],
                $row['sku'],
                implode(' ', $row['specs_items']),
                $row['categories'],
                $row['tags'],
                $row['stock_status'],
                self::isAdminViewer() ? ($row['status_label'] ?? '') : '',
            ];

            return strtolower(implode(' ', array_filter($fragments)));
        }

        public static function getCellDisplayHtml(string $column_key, array $row): string
        {
            switch ($column_key) {
                case 'cover':
                    if ($row['cover_url'] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    return sprintf(
                        '<div class="oyiso-product-table__thumb"><img src="%1$s" alt="%2$s" loading="lazy" decoding="async"></div>',
                        esc_url($row['cover_url']),
                        esc_attr($row['name'])
                    );

                case 'name':
                    return sprintf(
                        '<div class="oyiso-product-table__name"><strong>%1$s</strong><span>#%2$d</span>%3$s</div>',
                        esc_html($row['name']),
                        (int) $row['product_id'],
                        self::renderStatusBadge($row)
                    );

                case 'link':
                    if ($row['link'] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    return sprintf(
                        '<a class="oyiso-product-table__link" href="%1$s" target="_blank" rel="noopener noreferrer">%2$s</a>',
                        esc_url($row['link']),
                        esc_html($row['link'])
                    );

                case 'type':
                    return self::renderBadge($row['type'], 'neutral');

                case 'brand':
                    if ($row['brand'] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    $items = array_map('trim', explode('；', $row['brand']));
                    $chips = array_map(static function (string $item): string {
                        return '<span class="oyiso-product-table__chip oyiso-product-table__chip--muted">' . esc_html($item) . '</span>';
                    }, array_filter($items));

                    return '<div class="oyiso-product-table__chips">' . implode('', $chips) . '</div>';

                case 'regular_price':
                case 'sale_price':
                    if ($row[$column_key] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    return '<span class="oyiso-product-table__price">' . esc_html($row[$column_key]) . '</span>';

                case 'specs':
                    if (empty($row['specs_items'])) {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    return self::renderSpecsBlock($row['specs_items']);

                case 'sku':
                    if ($row['sku'] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    return '<code class="oyiso-product-table__code">' . esc_html($row['sku']) . '</code>';

                case 'categories':
                case 'tags':
                    if ($row[$column_key] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    $items = array_map('trim', explode('；', $row[$column_key]));
                    $chips = array_map(static function (string $item): string {
                        return '<span class="oyiso-product-table__chip oyiso-product-table__chip--muted">' . esc_html($item) . '</span>';
                    }, array_filter($items));

                    return '<div class="oyiso-product-table__chips">' . implode('', $chips) . '</div>';

                case 'stock_status':
                    if ($row['stock_status'] === '') {
                        return '<span class="oyiso-product-table__empty">-</span>';
                    }

                    $tone = $row['stock_status_key'] === 'instock'
                        ? 'success'
                        : ($row['stock_status_key'] === 'outofstock' ? 'danger' : 'warning');

                    return self::renderBadge($row['stock_status'], $tone);
            }

            return '<span class="oyiso-product-table__empty">-</span>';
        }

        public static function getCellExportValue(string $column_key, array $row, string $format = 'csv'): string
        {
            switch ($column_key) {
                case 'cover':
                    if ($row['cover_url'] === '') {
                        return '';
                    }

                    return $format === 'markdown'
                        ? '![](' . $row['cover_url'] . ')'
                        : $row['cover_url'];

                case 'name':
                    return $row['name'];

                case 'link':
                    return $row['link'];

                case 'brand':
                case 'type':
                case 'regular_price':
                case 'sale_price':
                case 'sku':
                case 'categories':
                case 'tags':
                case 'stock_status':
                    return (string) $row[$column_key];

                case 'specs':
                    return implode('；', $row['specs_items']);
            }

            return '';
        }

        private static function getRewriteSignature(array $settings): string
        {
            return ($settings['enabled'] ? '1:' : '0:') . $settings['slug'];
        }

        private static function getCurrentRequestUrl(): string
        {
            $request_uri = isset($_SERVER['REQUEST_URI']) ? (string) wp_unslash($_SERVER['REQUEST_URI']) : '';

            if ($request_uri === '') {
                return '';
            }

            $home_parts = wp_parse_url(home_url('/'));
            if (is_array($home_parts) && !empty($home_parts['host'])) {
                $scheme = $home_parts['scheme'] ?? (is_ssl() ? 'https' : 'http');
                $host = $home_parts['host'];
                $port = isset($home_parts['port']) ? ':' . $home_parts['port'] : '';
                return $scheme . '://' . $host . $port . '/' . ltrim($request_uri, '/');
            }

            return home_url($request_uri);
        }

        private static function normalizeUrlWithoutTrailingSlash(string $url): string
        {
            $parts = wp_parse_url($url);

            if (!is_array($parts) || empty($parts['host'])) {
                return untrailingslashit($url);
            }

            $scheme = $parts['scheme'] ?? (is_ssl() ? 'https' : 'http');
            $host = $parts['host'];
            $port = isset($parts['port']) ? ':' . $parts['port'] : '';
            $path = isset($parts['path']) ? untrailingslashit($parts['path']) : '';
            $query = isset($parts['query']) ? '?' . $parts['query'] : '';
            $fragment = isset($parts['fragment']) ? '#' . $parts['fragment'] : '';

            return $scheme . '://' . $host . $port . $path . $query . $fragment;
        }

        private static function buildRow($product): array
        {
            $product_id = (int) $product->get_id();
            $specs_groups = self::getProductSpecsGroups($product);
            $specs_items = array_map(static function (array $group): string {
                $val = implode('，', $group['values']);
                return $group['label'] !== '' ? ($group['label'] . ': ' . $val) : $val;
            }, $specs_groups);
            $link = get_permalink($product_id);
            $cover_url = '';
            $cover_thumb_url = '';
            $image_id = (int) $product->get_image_id();

            if ($image_id > 0) {
                if (function_exists('wp_get_original_image_url')) {
                    $cover_url = (string) wp_get_original_image_url($image_id);
                }

                if ($cover_url === '') {
                    $cover_url = (string) wp_get_attachment_image_url($image_id, 'full');
                }

                $cover_thumb_url = (string) (wp_get_attachment_image_url($image_id, 'woocommerce_thumbnail') ?: wp_get_attachment_image_url($image_id, 'thumbnail') ?: $cover_url);
            }

            $type_key = (string) $product->get_type();
            if ($type_key === 'variable' && method_exists($product, 'get_children')) {
                $variation_count = self::isAdminViewer()
                    ? count((array) $product->get_children())
                    : (method_exists($product, 'get_visible_children') ? count((array) $product->get_visible_children()) : count((array) $product->get_children()));
            } else {
                $variation_count = 0;
            }
            $edit_url = (self::isAdminViewer() && function_exists('get_edit_post_link'))
                ? (string) get_edit_post_link($product_id, 'raw')
                : '';

            return [
                'product_id' => $product_id,
                'sort_name' => (string) $product->get_name(),
                'name' => (string) $product->get_name(),
                'link' => is_string($link) ? $link : '',
                'edit_url' => $edit_url,
                'cover_url' => $cover_url,
                'cover_thumb_url' => $cover_thumb_url,
                'brand' => self::getProductBrandText($product_id, $product),
                'type' => self::getProductTypeLabel($product),
                'type_key' => $type_key,
                'regular_price' => self::getProductPriceText($product, 'regular'),
                'regular_price_num' => self::getProductNumericPrice($product, 'regular'),
                'sale_price' => self::getProductPriceText($product, 'sale'),
                'sale_price_num' => self::getProductNumericPrice($product, 'sale'),
                'specs_items' => $specs_items,
                'specs_groups' => $specs_groups,
                'sku' => trim((string) $product->get_sku()),
                'categories' => self::getProductTermsText($product_id, 'product_cat'),
                'tags' => self::getProductTermsText($product_id, 'product_tag'),
                'stock_status' => self::getStockStatusLabel((string) $product->get_stock_status()),
                'stock_status_key' => (string) $product->get_stock_status(),
                'status_key' => (string) get_post_status($product_id),
                'status_label' => self::getPostStatusLabel((string) get_post_status($product_id)),
                'variation_count' => $variation_count,
            ];
        }

        /** @return array{min: string, max: string} */
        private static function getVariableSalePriceRange($product): array
        {
            if (!method_exists($product, 'get_variation_prices')) {
                return ['min' => '', 'max' => ''];
            }
            $prices = $product->get_variation_prices(false);
            $salePrices = is_array($prices['sale_price'] ?? null) ? $prices['sale_price'] : [];
            $regularPrices = is_array($prices['regular_price'] ?? null) ? $prices['regular_price'] : [];
            $discounted = [];
            foreach ($salePrices as $vid => $sale) {
                $saleStr = (string) $sale;
                $regularStr = isset($regularPrices[$vid]) ? (string) $regularPrices[$vid] : '';
                if ($saleStr !== '' && is_numeric($saleStr) && $regularStr !== '' && is_numeric($regularStr) && (float) $saleStr < (float) $regularStr) {
                    $discounted[] = $saleStr;
                }
            }
            if ($discounted === []) {
                return ['min' => '', 'max' => ''];
            }
            usort($discounted, static fn(string $a, string $b): int => (float) $a <=> (float) $b);
            return [
                'min' => $discounted[0],
                'max' => $discounted[count($discounted) - 1],
            ];
        }

        private static function getProductNumericPrice($product, string $price_type): ?float
        {
            if ($product->is_type('variable')) {
                if ($price_type === 'regular') {
                    $val = method_exists($product, 'get_variation_regular_price')
                        ? (string) $product->get_variation_regular_price('min', false)
                        : '';
                } elseif ($price_type === 'sale') {
                    $val = self::getVariableSalePriceRange($product)['min'];
                } else {
                    $val = '';
                }
                return $val !== '' && is_numeric($val) ? (float) $val : null;
            }
            $val = $price_type === 'regular' ? (string) $product->get_regular_price() : (string) $product->get_sale_price();
            return $val !== '' && is_numeric($val) ? (float) $val : null;
        }

        private static function getPostStatusLabel(string $status_key): string
        {
            return self::POST_STATUS_LABELS[$status_key] ?? ($status_key !== '' ? $status_key : '');
        }

        private static function getProductTypeLabel($product): string
        {
            $type = (string) $product->get_type();
            $labels = [
                'simple' => '简单产品',
                'variable' => '可变产品',
                'grouped' => '组合产品',
                'external' => '外部产品',
            ];

            if (isset($labels[$type])) {
                return $labels[$type];
            }

            if (function_exists('wc_get_product_types')) {
                $types = wc_get_product_types();

                if (!empty($types[$type])) {
                    return (string) $types[$type];
                }
            }

            return $type !== '' ? $type : '未知类型';
        }

        private static function resolveExtraFields(array $config): array
        {
            if (!array_key_exists('extra_fields', $config)) {
                return self::DEFAULT_EXTRA_FIELDS;
            }

            $extra_fields = self::sanitizeExtraFields($config['extra_fields']);

            if ($extra_fields === self::LEGACY_DEFAULT_EXTRA_FIELDS) {
                $extra_fields = self::DEFAULT_EXTRA_FIELDS;
            }

            return $extra_fields;
        }

        private static function getProductPriceText($product, string $price_type): string
        {
            if ($product->is_type('variable')) {
                $min = '';
                $max = '';

                if ($price_type === 'regular' && method_exists($product, 'get_variation_regular_price')) {
                    $min = (string) $product->get_variation_regular_price('min', false);
                    $max = (string) $product->get_variation_regular_price('max', false);
                }

                if ($price_type === 'sale') {
                    $saleRange = self::getVariableSalePriceRange($product);
                    $min = $saleRange['min'];
                    $max = $saleRange['max'];
                }

                if ($min === '' && $max === '') {
                    return '';
                }

                if ($min !== '' && $max !== '' && (float) $min !== (float) $max) {
                    return self::formatPriceAmount($min) . ' - ' . self::formatPriceAmount($max);
                }

                return self::formatPriceAmount($min !== '' ? $min : $max);
            }

            $value = $price_type === 'regular'
                ? (string) $product->get_regular_price()
                : (string) $product->get_sale_price();

            return $value !== '' ? self::formatPriceAmount($value) : '';
        }

        private static function formatPriceAmount($amount): string
        {
            if ($amount === '' || $amount === null) {
                return '';
            }

            if (function_exists('oyiso_wc_price')) {
                return (string) oyiso_wc_price($amount);
            }

            if (function_exists('wc_price')) {
                $price = wc_price($amount, ['html_format' => false]);
                $price = wp_strip_all_tags($price);

                return html_entity_decode($price, ENT_QUOTES, 'UTF-8');
            }

            return (string) $amount;
        }

        private static function getProductSpecsGroups($product): array
        {
            $attributes = $product->get_attributes();

            if (empty($attributes) || !is_array($attributes)) {
                return [];
            }

            $groups = [];
            $product_id = (int) $product->get_id();

            foreach ($attributes as $attribute) {
                if (!is_object($attribute) || !method_exists($attribute, 'get_name')) {
                    continue;
                }

                $attribute_name = (string) $attribute->get_name();
                $attribute_label = function_exists('wc_attribute_label')
                    ? wc_attribute_label($attribute_name)
                    : $attribute_name;
                $values = self::getAttributeValues($product_id, $attribute);

                if (empty($values)) {
                    continue;
                }

                $groups[] = [
                    'label' => trim((string) $attribute_label),
                    'values' => $values,
                ];
            }

            return $groups;
        }

        private static function getProductSpecsItems($product): array
        {
            return array_map(static function (array $group): string {
                $val = implode('，', $group['values']);
                return $group['label'] !== '' ? ($group['label'] . ': ' . $val) : $val;
            }, self::getProductSpecsGroups($product));
        }

        private static function getProductBrandText(int $product_id, $product): string
        {
            foreach (self::BRAND_TAXONOMY_CANDIDATES as $taxonomy) {
                $terms = self::getProductTermsText($product_id, $taxonomy);

                if ($terms !== '') {
                    return $terms;
                }
            }

            $attributes = method_exists($product, 'get_attributes')
                ? $product->get_attributes()
                : [];

            if (empty($attributes) || !is_array($attributes)) {
                return '';
            }

            foreach ($attributes as $attribute) {
                if (!is_object($attribute) || !method_exists($attribute, 'get_name')) {
                    continue;
                }

                $attribute_name = (string) $attribute->get_name();
                $attribute_label = function_exists('wc_attribute_label')
                    ? wc_attribute_label($attribute_name)
                    : $attribute_name;
                $normalized_name = strtolower($attribute_name);
                $normalized_label = strtolower((string) $attribute_label);

                if (
                    strpos($normalized_name, 'brand') === false
                    && strpos($normalized_label, 'brand') === false
                    && trim((string) $attribute_label) !== '品牌'
                ) {
                    continue;
                }

                $values = self::getAttributeValues($product_id, $attribute);

                if (!empty($values)) {
                    return implode('；', $values);
                }
            }

            return '';
        }

        private static function getAttributeValues(int $product_id, $attribute): array
        {
            if (method_exists($attribute, 'is_taxonomy') && $attribute->is_taxonomy()) {
                $terms = function_exists('wc_get_product_terms')
                    ? wc_get_product_terms($product_id, $attribute->get_name(), ['fields' => 'names'])
                    : [];

                return array_values(array_filter(array_map(static function ($term): string {
                    return trim(html_entity_decode(wp_strip_all_tags((string) $term), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                }, is_array($terms) ? $terms : [])));
            }

            $options = method_exists($attribute, 'get_options')
                ? (array) $attribute->get_options()
                : [];

            return array_values(array_filter(array_map(static function ($option): string {
                return trim(html_entity_decode(wp_strip_all_tags((string) $option), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            }, $options)));
        }

        private static function getProductTermsText(int $product_id, string $taxonomy): string
        {
            if (!taxonomy_exists($taxonomy)) {
                return '';
            }

            $terms = wp_get_post_terms($product_id, $taxonomy, ['fields' => 'names']);

            if (is_wp_error($terms) || empty($terms)) {
                return '';
            }

            $terms = array_map(static function ($term): string {
                return trim(html_entity_decode(wp_strip_all_tags((string) $term), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            }, $terms);

            return implode('；', array_filter($terms));
        }

        private static function getStockStatusLabel(string $stock_status): string
        {
            return self::STOCK_STATUS_LABELS[$stock_status] ?? ($stock_status !== '' ? $stock_status : '');
        }

        private static function renderStatusBadge(array $row): string
        {
            if (!self::isAdminViewer()) {
                return '';
            }

            $status_key = (string) ($row['status_key'] ?? '');

            if ($status_key === '' || $status_key === 'publish') {
                return '';
            }

            return sprintf(
                '<span class="oyiso-product-table__status oyiso-product-table__status--%1$s">%2$s</span>',
                esc_attr($status_key),
                esc_html((string) ($row['status_label'] ?? $status_key))
            );
        }

        private static function renderBadge(string $label, string $tone): string
        {
            if ($label === '') {
                return '<span class="oyiso-product-table__empty">-</span>';
            }

            return sprintf(
                '<span class="oyiso-product-table__badge oyiso-product-table__badge--%1$s">%2$s</span>',
                esc_attr($tone),
                esc_html($label)
            );
        }

        private static function renderSpecChip(string $item): string
        {
            $item = trim($item);

            if ($item === '') {
                return '';
            }

            $parts = explode(':', $item, 2);

            if (count($parts) !== 2) {
                return '<span class="oyiso-product-table__chip oyiso-product-table__chip--spec">' . esc_html($item) . '</span>';
            }

            $label = trim($parts[0]);
            $value = trim($parts[1]);

            return sprintf(
                '<span class="oyiso-product-table__chip oyiso-product-table__chip--spec"><span class="oyiso-product-table__spec-label">%1$s</span><span class="oyiso-product-table__spec-value">%2$s</span></span>',
                esc_html($label),
                esc_html($value)
            );
        }

        private static function renderSpecsBlock(array $items): string
        {
            $chips = implode('', array_filter(array_map([self::class, 'renderSpecChip'], $items)));

            if ($chips === '') {
                return '<span class="oyiso-product-table__empty">-</span>';
            }

            if (!self::shouldCollapseSpecs($items)) {
                return '<div class="oyiso-product-table__specs-wrapper" style="display: flex; align-items: flex-start; gap: 8px;"><div class="oyiso-product-table__chips oyiso-product-table__chips--specs" style="flex: 1;">' . $chips . '</div><span class="oyiso-product-table__specs-copy" data-action="copy-specs" title="复制规格" style="margin-left: 0; margin-top: 2px;"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></span></div>';
            }

            return sprintf(
                '<details class="oyiso-product-table__specs-details"><summary class="oyiso-product-table__specs-summary"><span class="oyiso-product-table__specs-summary-text">查看规格</span><span class="oyiso-product-table__specs-summary-count">%d 项</span><span class="oyiso-product-table__specs-copy" data-action="copy-specs" title="复制规格"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></span></summary><div class="oyiso-product-table__chips oyiso-product-table__chips--specs">%s</div></details>',
                count($items),
                $chips
            );
        }

        private static function shouldCollapseSpecs(array $items): bool
        {
            if (count($items) >= 3) {
                return true;
            }

            $total_length = 0;

            foreach ($items as $item) {
                $total_length += function_exists('mb_strlen')
                    ? mb_strlen((string) $item)
                    : strlen((string) $item);
            }

            return $total_length > 90;
        }
    }
}

Oyiso_WC_Product_Table::init();
