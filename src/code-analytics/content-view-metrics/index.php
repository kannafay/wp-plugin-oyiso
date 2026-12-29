<?php

defined('ABSPATH') || exit;

/**
 * 内容浏览量统计
 */
if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'parent'   => 'code-analytics',
        'id'       => 'content-view-metrics',
        'title'    => '内容浏览量',
        'icon'     => 'fas fa-chart-line',
        'priority' => 5,
        'fields'   => [
            [
                'type'    => 'heading',
                'content' => '内容浏览量统计',
            ],
            [
                'id'    => 'oyiso_content_view_metrics_options',
                'type'  => 'tabbed',
                'title' => '内容类型',
                'tabs'  => [
                    [
                        'title'  => '商品',
                        'icon'   => 'fas fa-box',
                        'fields' => [
                            [
                                'id'      => 'oyiso_content_view_metrics_product_enabled',
                                'type'    => 'switcher',
                                'title'   => '记录浏览量',
                                'label'   => '开启后统计商品前台浏览量。',
                                'default' => true,
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_product_show_column',
                                'type'       => 'switcher',
                                'title'      => '列表展示',
                                'label'      => '在后台商品列表新增浏览量列，关闭不影响数据采集。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => ['oyiso_content_view_metrics_product_enabled', '==', true],
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_product_polling',
                                'type'       => 'switcher',
                                'title'      => '实时轮询刷新',
                                'label'      => '每次请求完成 5 秒后通过 AJAX 自动刷新后台列表中的浏览量。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => [
                                    ['oyiso_content_view_metrics_product_enabled', '==', true],
                                    ['oyiso_content_view_metrics_product_show_column', '==', true],
                                ],
                            ],
                            [
                                'id'          => 'oyiso_content_view_metrics_product_clear',
                                'type'        => 'widget',
                                'widget'      => 'content-view-metrics-clear',
                                'title'       => '清除数据',
                                'widget_data' => static fn(): array => Oyiso_Content_View_Metrics::clearWidgetData('product'),
                            ],
                        ],
                    ],
                    [
                        'title'  => '文章',
                        'icon'   => 'fas fa-thumbtack',
                        'fields' => [
                            [
                                'id'      => 'oyiso_content_view_metrics_post_enabled',
                                'type'    => 'switcher',
                                'title'   => '记录浏览量',
                                'label'   => '开启后统计文章前台浏览量。',
                                'default' => true,
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_post_show_column',
                                'type'       => 'switcher',
                                'title'      => '列表展示',
                                'label'      => '在后台文章列表新增浏览量列，关闭不影响数据采集。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => ['oyiso_content_view_metrics_post_enabled', '==', true],
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_post_polling',
                                'type'       => 'switcher',
                                'title'      => '实时轮询刷新',
                                'label'      => '每次请求完成 5 秒后通过 AJAX 自动刷新后台列表中的浏览量。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => [
                                    ['oyiso_content_view_metrics_post_enabled', '==', true],
                                    ['oyiso_content_view_metrics_post_show_column', '==', true],
                                ],
                            ],
                            [
                                'id'          => 'oyiso_content_view_metrics_post_clear',
                                'type'        => 'widget',
                                'widget'      => 'content-view-metrics-clear',
                                'title'       => '清除数据',
                                'widget_data' => static fn(): array => Oyiso_Content_View_Metrics::clearWidgetData('post'),
                            ],
                        ],
                    ],
                    [
                        'title'  => '页面',
                        'icon'   => 'fas fa-file',
                        'fields' => [
                            [
                                'id'      => 'oyiso_content_view_metrics_page_enabled',
                                'type'    => 'switcher',
                                'title'   => '记录浏览量',
                                'label'   => '开启后统计页面前台浏览量。',
                                'default' => true,
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_page_show_column',
                                'type'       => 'switcher',
                                'title'      => '列表展示',
                                'label'      => '在后台页面列表新增浏览量列，关闭不影响数据采集。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => ['oyiso_content_view_metrics_page_enabled', '==', true],
                            ],
                            [
                                'id'         => 'oyiso_content_view_metrics_page_polling',
                                'type'       => 'switcher',
                                'title'      => '实时轮询刷新',
                                'label'      => '每次请求完成 5 秒后通过 AJAX 自动刷新后台列表中的浏览量。',
                                'default'    => false,
                                'nest'       => false,
                                'dependency' => [
                                    ['oyiso_content_view_metrics_page_enabled', '==', true],
                                    ['oyiso_content_view_metrics_page_show_column', '==', true],
                                ],
                            ],
                            [
                                'id'          => 'oyiso_content_view_metrics_page_clear',
                                'type'        => 'widget',
                                'widget'      => 'content-view-metrics-clear',
                                'title'       => '清除数据',
                                'widget_data' => static fn(): array => Oyiso_Content_View_Metrics::clearWidgetData('page'),
                            ],
                        ],
                    ],
                ],
            ],
        ],
    ]);
}

if (!class_exists('Oyiso_Content_View_Metrics')) {
    final class Oyiso_Content_View_Metrics {
        private const COLUMN_KEY = 'oyiso_view_count';
        private const META_KEY = '_oyiso_view_count';
        private const DAILY_META_KEY = '_oyiso_daily_view_counts';
        private const HOURLY_META_KEY = '_oyiso_hourly_view_counts';
        private const LEGACY_META_KEY = '_oyiso_click_count';
        private const VIEW_META_KEYS = [
            self::META_KEY,
            self::DAILY_META_KEY,
            self::HOURLY_META_KEY,
            self::LEGACY_META_KEY,
        ];
        private const LEGACY_OPTION_ENABLED = 'oyiso_content_view_metrics_enabled';
        private const LEGACY_OPTION_SHOW_COLUMN = 'oyiso_content_view_metrics_show_column';
        private const OPTION_GROUP = 'oyiso_content_view_metrics_options';
        private const POLLING_ACTION = 'oyiso_content_view_metrics_poll';
        private const POLLING_NONCE_ACTION = 'oyiso_content_view_metrics_poll';
        private const CLEAR_TYPE_ACTION = 'oyiso_content_view_metrics_clear_type';
        private const CLEAR_TYPE_NONCE_ACTION = 'oyiso_content_view_metrics_clear_type';
        private const CLEAR_POST_ACTION = 'oyiso_content_view_metrics_clear_post';
        private const CLEAR_POST_NONCE_ACTION = 'oyiso_content_view_metrics_clear_post';
        private const POLLING_MAX_POSTS = 100;
        private const POST_TYPE_LABELS = [
            'post' => '文章',
            'product' => '商品',
            'page' => '页面',
        ];
        private static bool $strippingMeta = false;
        private const POST_TYPE_OPTIONS = [
            'post' => [
                'tracking' => 'oyiso_content_view_metrics_post_enabled',
                'column' => 'oyiso_content_view_metrics_post_show_column',
                'polling' => 'oyiso_content_view_metrics_post_polling',
            ],
            'product' => [
                'tracking' => 'oyiso_content_view_metrics_product_enabled',
                'column' => 'oyiso_content_view_metrics_product_show_column',
                'polling' => 'oyiso_content_view_metrics_product_polling',
            ],
            'page' => [
                'tracking' => 'oyiso_content_view_metrics_page_enabled',
                'column' => 'oyiso_content_view_metrics_page_show_column',
                'polling' => 'oyiso_content_view_metrics_page_polling',
            ],
        ];

        public static function init(): void {
            // 无论采集开关与列表开关状态如何，复制内容时都不应带走历史浏览量
            add_filter('woocommerce_duplicate_product_exclude_meta', [self::class, 'excludeDuplicateMeta']);
            add_action('woocommerce_product_duplicate', [self::class, 'stripDuplicateProductViews'], 10, 2);
            add_filter('duplicate_post_excludelist_filter', [self::class, 'excludeDuplicateMeta']);
            add_action('dp_duplicate_post', [self::class, 'stripDuplicatedPostViews'], 20, 2);
            add_action('dp_duplicate_page', [self::class, 'stripDuplicatedPostViews'], 20, 2);
            add_action('duplicate_post_post_copy', [self::class, 'stripDuplicatedPostViews'], 20, 2);
            add_action('duplicate_post_page_copy', [self::class, 'stripDuplicatedPostViews'], 20, 2);
            add_action('mtphr_post_duplicator_created', [self::class, 'stripDuplicatedPostViewsById'], 20, 2);
            add_action('post_duplicator_created', [self::class, 'stripDuplicatedPostViewsById'], 20, 2);
            add_action('added_post_meta', [self::class, 'guardDuplicateMetaCopy'], 10, 4);

            // 清除浏览量 AJAX（设置页按类型/全部清除 + 列表单条清除）
            add_action('wp_ajax_' . self::CLEAR_TYPE_ACTION, [self::class, 'ajaxClearPostType']);
            add_action('wp_ajax_' . self::CLEAR_POST_ACTION, [self::class, 'ajaxClearPost']);

            $tracked_post_types = self::getEnabledPostTypes('tracking');
            if ($tracked_post_types !== []) {
                add_action('template_redirect', [self::class, 'trackView']);
                add_action('wp_footer', [self::class, 'renderCachedViewBeacon'], 99);
                add_action('rest_api_init', [self::class, 'registerBeaconRoute']);
            }

            $active_polling_post_types = self::getActivePollingPostTypes();
            if ($active_polling_post_types !== []) {
                add_action('wp_ajax_' . self::POLLING_ACTION, [self::class, 'pollMetrics']);
            }

            $visible_post_types = self::getVisibleColumnPostTypes();
            if ($visible_post_types === []) {
                return;
            }

            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);
            add_action('admin_head-edit.php', [self::class, 'renderAdminStyles']);
            add_action('pre_get_posts', [self::class, 'applyColumnSorting']);
            add_filter('posts_clauses', [self::class, 'applyColumnSortingClauses'], 10, 2);
            add_filter('post_row_actions', [self::class, 'addRowAction'], 20, 2);
            add_filter('page_row_actions', [self::class, 'addRowAction'], 20, 2);

            foreach ($visible_post_types as $post_type) {
                add_filter("manage_{$post_type}_posts_columns", [self::class, 'addColumn'], 99);
                add_filter("manage_edit-{$post_type}_sortable_columns", [self::class, 'addSortableColumn']);
                add_action("manage_{$post_type}_posts_custom_column", [self::class, 'renderColumn'], 10, 2);
            }
        }

        /** @param mixed $exclude_meta */
        public static function excludeDuplicateMeta($exclude_meta): array {
            $list = is_array($exclude_meta) ? $exclude_meta : [];
            return array_values(array_unique(array_merge($list, self::VIEW_META_KEYS)));
        }

        public static function stripDuplicateProductViews($duplicate, $product = null): void {
            if (!is_object($duplicate)) {
                return;
            }
            if (method_exists($duplicate, 'delete_meta_data')) {
                foreach (self::VIEW_META_KEYS as $key) {
                    $duplicate->delete_meta_data($key);
                }
            }
            $duplicate_id = method_exists($duplicate, 'get_id') ? (int) $duplicate->get_id() : 0;
            if ($duplicate_id > 0) {
                self::clearPostViews($duplicate_id);
            }
        }

        public static function stripDuplicatedPostViews($new_post_id, $original_post = null): void {
            $post_id = (int) $new_post_id;
            if ($post_id > 0) {
                self::clearPostViews($post_id);
            }
        }

        public static function stripDuplicatedPostViewsById($original_id, $duplicate_id): void {
            $post_id = (int) $duplicate_id;
            if ($post_id > 0) {
                self::clearPostViews($post_id);
            }
        }

        private static function isDuplicateAdminAction(): bool {
            if (!is_admin() || wp_doing_ajax()) {
                return false;
            }
            $action = '';
            if (isset($_REQUEST['action']) && is_string($_REQUEST['action'])) {
                $action = trim((string) wp_unslash($_REQUEST['action']));
            }
            if ($action === '') {
                return false;
            }
            return preg_match('/duplicate|clone|copy_post|copy_product/i', $action) === 1;
        }

        public static function guardDuplicateMetaCopy($meta_id, $object_id, $meta_key, $meta_value): void {
            if (self::$strippingMeta || !in_array((string) $meta_key, self::VIEW_META_KEYS, true)) {
                return;
            }
            if (!self::isDuplicateAdminAction()) {
                return;
            }
            $post_id = (int) $object_id;
            if ($post_id <= 0) {
                return;
            }
            self::$strippingMeta = true;
            try {
                delete_post_meta($post_id, (string) $meta_key);
                wp_cache_delete($post_id, 'post_meta');
            } finally {
                self::$strippingMeta = false;
            }
        }

        private static function flushOverviewCaches(): void {
            if (class_exists('Oyiso_Admin_Settings') && method_exists('Oyiso_Admin_Settings', 'flushOverviewCache')) {
                Oyiso_Admin_Settings::flushOverviewCache();
            }
        }

        public static function clearPostViews(int $post_id): bool {
            if ($post_id <= 0) {
                return false;
            }
            $deleted = false;
            self::$strippingMeta = true;
            try {
                foreach (self::VIEW_META_KEYS as $key) {
                    if (delete_post_meta($post_id, $key)) {
                        $deleted = true;
                    }
                }
                wp_cache_delete($post_id, 'post_meta');
            } finally {
                self::$strippingMeta = false;
            }
            if ($deleted) {
                self::flushOverviewCaches();
            }
            return $deleted;
        }

        public static function clearPostTypeViews(string $post_type): int {
            $targets = $post_type === 'all'
                ? array_keys(self::POST_TYPE_OPTIONS)
                : (isset(self::POST_TYPE_OPTIONS[$post_type]) ? [$post_type] : []);
            if ($targets === []) {
                return 0;
            }

            global $wpdb;
            if (!isset($wpdb) || !is_object($wpdb) || empty($wpdb->postmeta) || empty($wpdb->posts)) {
                return 0;
            }

            $type_placeholders = implode(', ', array_fill(0, count($targets), '%s'));
            $key_placeholders = implode(', ', array_fill(0, count(self::VIEW_META_KEYS), '%s'));
            $params = array_merge($targets, self::VIEW_META_KEYS);

            $ids_sql = $wpdb->prepare(
                "SELECT DISTINCT pm.post_id
                 FROM {$wpdb->postmeta} pm
                 INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
                 WHERE p.post_type IN ({$type_placeholders})
                   AND pm.meta_key IN ({$key_placeholders})",
                $params
            );
            $affected_ids = is_string($ids_sql)
                ? array_values(array_filter(array_map('intval', (array) $wpdb->get_col($ids_sql))))
                : [];

            $delete_sql = $wpdb->prepare(
                "DELETE pm FROM {$wpdb->postmeta} pm
                 INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
                 WHERE p.post_type IN ({$type_placeholders})
                   AND pm.meta_key IN ({$key_placeholders})",
                $params
            );
            if (is_string($delete_sql)) {
                $wpdb->query($delete_sql);
            }

            foreach ($affected_ids as $pid) {
                wp_cache_delete($pid, 'post_meta');
            }
            self::flushOverviewCaches();

            return count($affected_ids);
        }

        public static function countPostsWithViews(string $post_type): int {
            if (!isset(self::POST_TYPE_OPTIONS[$post_type])) {
                return 0;
            }
            global $wpdb;
            if (!isset($wpdb) || !is_object($wpdb) || empty($wpdb->postmeta) || empty($wpdb->posts)) {
                return 0;
            }
            $key_placeholders = implode(', ', array_fill(0, count(self::VIEW_META_KEYS), '%s'));
            $sql = $wpdb->prepare(
                "SELECT COUNT(DISTINCT pm.post_id)
                 FROM {$wpdb->postmeta} pm
                 INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
                 WHERE p.post_type = %s
                   AND pm.meta_key IN ({$key_placeholders})
                   AND pm.meta_value <> ''
                   AND pm.meta_value <> '0'",
                array_merge([$post_type], self::VIEW_META_KEYS)
            );
            return is_string($sql) ? max(0, (int) $wpdb->get_var($sql)) : 0;
        }

        /** @return array<string, mixed> */
        public static function clearWidgetData(string $post_type): array {
            $type = isset(self::POST_TYPE_OPTIONS[$post_type]) ? $post_type : 'post';
            return [
                'postType' => $type,
                'label' => self::POST_TYPE_LABELS[$type] ?? '内容',
                'count' => self::countPostsWithViews($type),
                'ajaxUrl' => admin_url('admin-ajax.php'),
                'action' => self::CLEAR_TYPE_ACTION,
                'nonce' => wp_create_nonce(self::CLEAR_TYPE_NONCE_ACTION),
            ];
        }

        public static function ajaxClearPostType(): void {
            check_ajax_referer(self::CLEAR_TYPE_NONCE_ACTION, 'nonce');
            if (!current_user_can('manage_options')) {
                wp_send_json_error(['message' => '无权限清除浏览量数据。'], 403);
            }
            $post_type = isset($_POST['post_type'])
                ? sanitize_key((string) wp_unslash($_POST['post_type']))
                : '';
            if ($post_type !== 'all' && !isset(self::POST_TYPE_OPTIONS[$post_type])) {
                wp_send_json_error(['message' => '无效的内容类型。'], 400);
            }
            $cleared = self::clearPostTypeViews($post_type);
            $label = $post_type === 'all' ? '全部内容' : (self::POST_TYPE_LABELS[$post_type] ?? '内容');
            $message = $cleared > 0
                ? sprintf('已清除 %d 条%s浏览量数据。', $cleared, $label)
                : sprintf('当前没有需要清除的%s浏览量数据。', $label);
            wp_send_json_success([
                'cleared' => $cleared,
                'count' => $post_type === 'all' ? 0 : self::countPostsWithViews($post_type),
                'message' => $message,
            ]);
        }

        public static function ajaxClearPost(): void {
            check_ajax_referer(self::CLEAR_POST_NONCE_ACTION, 'nonce');
            $post_id = isset($_POST['post_id']) ? absint($_POST['post_id']) : 0;
            if ($post_id <= 0) {
                wp_send_json_error(['message' => '无效的内容 ID。'], 400);
            }
            $post = get_post($post_id);
            if (!$post instanceof WP_Post || !isset(self::POST_TYPE_OPTIONS[$post->post_type])) {
                wp_send_json_error(['message' => '不支持清除该内容的浏览量。'], 404);
            }
            if (!current_user_can('edit_post', $post_id)) {
                wp_send_json_error(['message' => '无权限清除此条记录的浏览量。'], 403);
            }
            self::clearPostViews($post_id);
            $empty = self::getEmptyViewMetrics();
            wp_send_json_success([
                'post_id' => $post_id,
                'hash' => self::getMetricsHash($empty),
                'html' => self::renderMetricsMarkup($post_id, $empty),
                'message' => '已清除该条浏览量数据。',
            ]);
        }

        /**
         * @param array<string, string> $actions
         * @param WP_Post $post
         * @return array<string, string>
         */
        public static function addRowAction(array $actions, $post): array {
            if (!$post instanceof WP_Post) {
                return $actions;
            }
            if (!in_array($post->post_type, self::getVisibleColumnPostTypes(), true)) {
                return $actions;
            }
            if (!current_user_can('edit_post', $post->ID)) {
                return $actions;
            }
            if (self::getViewCount((int) $post->ID) <= 0) {
                return $actions;
            }
            $title = wp_strip_all_tags(get_the_title($post->ID));
            $actions['oyiso_clear_views'] = sprintf(
                '<a href="#" class="oyiso-view-clear-link" data-oyiso-clear-views-post="%d" data-oyiso-clear-views-title="%s">清除浏览量</a>',
                (int) $post->ID,
                esc_attr($title)
            );
            return $actions;
        }

        private static function shouldSkipCurrentRequest(): bool {
            $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
            if ($method === 'HEAD' || $method === 'OPTIONS') {
                return true;
            }
            foreach (['HTTP_PURPOSE', 'HTTP_X_PURPOSE', 'HTTP_SEC_PURPOSE', 'HTTP_X_MOZ'] as $header) {
                $val = strtolower((string) ($_SERVER[$header] ?? ''));
                if ($val !== '' && (str_contains($val, 'prefetch') || str_contains($val, 'prerender') || str_contains($val, 'preview'))) {
                    return true;
                }
            }
            $ua = strtolower((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
            if ($ua !== '' && preg_match('/bot|crawl|spider|slurp|mediapartners|bingpreview|facebookexternalhit|whatsapp|telegrambot|twitterbot|linkedinbot|headlesschrome|lighthouse|pingdom|uptimerobot|curl\/|wget\/|python-requests|go-http-client/i', $ua) === 1) {
                return true;
            }
            return false;
        }

        public static function trackView(): void {
            if (
                is_admin()
                || is_preview()
                || is_feed()
                || wp_doing_ajax()
                || (function_exists('wp_is_json_request') && wp_is_json_request())
                || self::shouldSkipCurrentRequest()
            ) {
                return;
            }

            $tracked_post_types = self::getEnabledPostTypes('tracking');
            if ($tracked_post_types === [] || !is_singular($tracked_post_types)) {
                return;
            }

            $post_id = (int) get_queried_object_id();
            if ($post_id <= 0 || get_post_status($post_id) !== 'publish') {
                return;
            }

            self::incrementViewCount($post_id);
        }

        /**
         * Emits a minimal footer beacon that fires ONLY when the HTML came from a full-page cache
         * (client timestamp > 5s ahead of server render timestamp), avoiding double-counting uncached hits.
         */
        public static function renderCachedViewBeacon(): void {
            if (is_admin() || is_preview() || is_feed()) {
                return;
            }
            $tracked_post_types = self::getEnabledPostTypes('tracking');
            if ($tracked_post_types === [] || !is_singular($tracked_post_types)) {
                return;
            }
            $post_id = (int) get_queried_object_id();
            if ($post_id <= 0 || get_post_status($post_id) !== 'publish') {
                return;
            }
            $endpoint = rest_url('oyiso/v1/views/hit');
            $renderTs = time();
            printf(
                '<script>(function(){var t=%d;if(Math.floor(Date.now()/1000)-t<=5)return;var u=%s,b=JSON.stringify({post_id:%d});if(navigator.sendBeacon){navigator.sendBeacon(u,new Blob([b],{type:"application/json"}));}else if(window.fetch){fetch(u,{method:"POST",headers:{"Content-Type":"application/json"},body:b,keepalive:true}).catch(function(){});}})();</script>' . "\n",
                $renderTs,
                wp_json_encode($endpoint),
                $post_id
            );
        }

        public static function registerBeaconRoute(): void {
            register_rest_route('oyiso/v1', '/views/hit', [
                'methods' => 'POST',
                'callback' => [self::class, 'handleBeaconHit'],
                'permission_callback' => '__return_true',
                'args' => [
                    'post_id' => [
                        'type' => 'integer',
                        'required' => true,
                        'minimum' => 1,
                    ],
                ],
            ]);
        }

        public static function handleBeaconHit(WP_REST_Request $request): WP_REST_Response {
            if (self::shouldSkipCurrentRequest()) {
                return new WP_REST_Response(['ok' => true, 'skipped' => true], 200);
            }
            $post_id = absint($request->get_param('post_id'));
            $tracked = self::getEnabledPostTypes('tracking');
            if ($post_id <= 0 || $tracked === []) {
                return new WP_REST_Response(['ok' => false], 400);
            }
            $post = get_post($post_id);
            if (!$post instanceof WP_Post || $post->post_status !== 'publish' || !in_array($post->post_type, $tracked, true)) {
                return new WP_REST_Response(['ok' => false], 404);
            }
            // Lightweight per-IP + post dedup (30s) via object cache / transient
            $ip = class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::getClientIp()
                : (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '');
            if ($ip !== '') {
                $dedupKey = 'oyiso_vh_' . substr(hash_hmac('sha256', $ip . '|' . $post_id, wp_salt('auth')), 0, 20);
                if (wp_cache_get($dedupKey, 'oyiso_views') !== false) {
                    return new WP_REST_Response(['ok' => true, 'dedup' => true], 200);
                }
                wp_cache_set($dedupKey, 1, 'oyiso_views', 30);
            }
            self::incrementViewCount($post_id);
            return new WP_REST_Response(['ok' => true], 200);
        }

        public static function addColumn(array $columns): array {
            $columns[self::COLUMN_KEY] = '浏览量';
            return $columns;
        }

        public static function addSortableColumn(array $columns): array {
            $columns[self::COLUMN_KEY] = self::COLUMN_KEY;
            return $columns;
        }

        public static function applyColumnSorting(WP_Query $query): void {
            if (
                !is_admin()
                || !$query->is_main_query()
                || $query->get('orderby') !== self::COLUMN_KEY
            ) {
                return;
            }

            $post_type = $query->get('post_type');

            if (is_array($post_type)) {
                $is_supported = count(array_intersect($post_type, self::getVisibleColumnPostTypes())) > 0;
            } else {
                $is_supported = in_array((string) ($post_type ?: 'post'), self::getVisibleColumnPostTypes(), true);
            }

            if (!$is_supported) {
                return;
            }

            $query->set('oyiso_view_count_sort', true);
            $query->set('orderby', 'none');
        }

        public static function applyColumnSortingClauses(array $clauses, WP_Query $query): array {
            if (!is_admin() || !$query->get('oyiso_view_count_sort')) {
                return $clauses;
            }

            global $wpdb;

            $alias = 'oyiso_view_count_meta';
            $join = " LEFT JOIN {$wpdb->postmeta} AS {$alias} ON ({$wpdb->posts}.ID = {$alias}.post_id AND {$alias}.meta_key = '" . esc_sql(self::META_KEY) . "')";

            if (strpos($clauses['join'], " {$alias} ") === false) {
                $clauses['join'] .= $join;
            }

            $order = strtoupper((string) $query->get('order')) === 'ASC' ? 'ASC' : 'DESC';
            $clauses['orderby'] = "CAST(COALESCE({$alias}.meta_value, '0') AS UNSIGNED) {$order}, {$wpdb->posts}.ID DESC";

            return $clauses;
        }

        public static function renderColumn(string $column, int $post_id): void {
            if ($column !== self::COLUMN_KEY) {
                return;
            }

            echo self::renderMetricsMarkup($post_id);
        }

        public static function enqueueAdminAssets(string $hook): void {
            if ($hook !== 'edit.php') {
                return;
            }

            $screen = get_current_screen();
            if (!$screen || !in_array($screen->post_type, self::getVisibleColumnPostTypes(), true)) {
                return;
            }

            $sparkline_script = __DIR__ . '/assets/js/admin-sparkline.js';
            if (is_readable($sparkline_script)) {
                wp_enqueue_script(
                    'oyiso-content-view-metrics-sparkline',
                    plugins_url('assets/js/admin-sparkline.js', __FILE__),
                    [],
                    (string) filemtime($sparkline_script),
                    true
                );
                wp_localize_script('oyiso-content-view-metrics-sparkline', 'oyisoContentViewMetricsClear', [
                    'ajaxUrl' => admin_url('admin-ajax.php'),
                    'action' => self::CLEAR_POST_ACTION,
                    'nonce' => wp_create_nonce(self::CLEAR_POST_NONCE_ACTION),
                ]);
            }

            if (in_array($screen->post_type, self::getActivePollingPostTypes(), true)) {
                self::enqueuePollingAssets($hook);
            }
        }

        public static function enqueuePollingAssets(string $hook): void {
            if ($hook !== 'edit.php') {
                return;
            }

            $screen = get_current_screen();
            if (!$screen || !in_array($screen->post_type, self::getActivePollingPostTypes(), true)) {
                return;
            }

            $script_path = __DIR__ . '/assets/js/admin-polling.js';
            if (!is_readable($script_path)) {
                return;
            }

            wp_enqueue_script(
                'oyiso-content-view-metrics-polling',
                plugins_url('assets/js/admin-polling.js', __FILE__),
                ['jquery'],
                (string) filemtime($script_path),
                true
            );

            wp_localize_script('oyiso-content-view-metrics-polling', 'oyisoContentViewMetricsPolling', [
                'ajaxUrl' => admin_url('admin-ajax.php'),
                'action' => self::POLLING_ACTION,
                'nonce' => wp_create_nonce(self::POLLING_NONCE_ACTION),
                'postType' => $screen->post_type,
                'pollInterval' => 5000,
                'requestTimeout' => 10000,
                'retryDelay' => 5000,
            ]);
        }

        public static function pollMetrics(): void {
            check_ajax_referer(self::POLLING_NONCE_ACTION, 'nonce');

            $post_type = isset($_POST['post_type'])
                ? sanitize_key((string) wp_unslash($_POST['post_type']))
                : '';

            if (
                !isset(self::POST_TYPE_OPTIONS[$post_type])
                || !in_array($post_type, self::getActivePollingPostTypes(), true)
            ) {
                wp_send_json_error(['message' => '当前内容类型未启用浏览量实时刷新。'], 400);
            }

            $post_type_object = get_post_type_object($post_type);
            $edit_capability = $post_type_object && isset($post_type_object->cap->edit_posts)
                ? (string) $post_type_object->cap->edit_posts
                : 'edit_posts';

            if (!current_user_can($edit_capability)) {
                wp_send_json_error(['message' => '无权限读取浏览量数据。'], 403);
            }

            $raw_post_ids = isset($_POST['post_ids'])
                ? (array) wp_unslash($_POST['post_ids'])
                : [];
            $post_ids = array_values(array_unique(array_filter(array_map('absint', $raw_post_ids))));
            $post_ids = array_slice($post_ids, 0, self::POLLING_MAX_POSTS);
            $post_ids = array_values(array_filter($post_ids, static function (int $post_id) use ($post_type): bool {
                return get_post_type($post_id) === $post_type && current_user_can('read_post', $post_id);
            }));

            if ($post_ids === []) {
                wp_send_json_error(['message' => '没有可刷新的内容。'], 400);
            }

            $state_json = isset($_POST['state'])
                ? (string) wp_unslash($_POST['state'])
                : '{}';
            $client_state = json_decode($state_json, true);
            $client_state = is_array($client_state) ? $client_state : [];
            $items = [];
            $metrics_by_post_id = self::getViewMetricsBatch($post_ids);

            foreach ($post_ids as $post_id) {
                $metrics = $metrics_by_post_id[$post_id] ?? self::getEmptyViewMetrics();
                $hash = self::getMetricsHash($metrics);

                if ((string) ($client_state[(string) $post_id] ?? '') === $hash) {
                    continue;
                }

                $items[(string) $post_id] = [
                    'hash' => $hash,
                    'html' => self::renderMetricsMarkup($post_id, $metrics),
                ];
            }

            wp_send_json_success([
                'changed' => $items !== [],
                'items' => $items,
            ]);
        }

        public static function renderAdminStyles(): void {
            $screen = get_current_screen();
            if (!$screen || !in_array($screen->post_type, self::getVisibleColumnPostTypes(), true)) {
                return;
            }
            ?>
            <style>
            @media screen and (min-width: 783px) {
                .wp-list-table .column-<?php echo esc_attr(self::COLUMN_KEY); ?> {
                    width: 120px;
                    text-align: left;
                }
            }
            .oyiso-view-metrics {
                position: relative;
                display: inline-flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 5px;
                width: 96px;
                max-width: 100%;
                margin: 0;
                padding: 0;
                color: #4c576e;
                font-size: 12px;
                line-height: 1;
                box-sizing: border-box;
            }
            .oyiso-view-chart {
                position: relative;
                display: block;
                width: 96px;
                height: 28px;
            }
            .oyiso-view-sparkline {
                display: block;
                width: 96px;
                height: 28px;
                overflow: visible;
            }
            .oyiso-view-sparkline__area {
                stroke: none;
            }
            .oyiso-view-sparkline__line {
                fill: none;
                stroke: var(--oyiso-color-accent, #3858e9);
                stroke-linecap: round;
                stroke-linejoin: round;
                stroke-width: 1.5;
            }
            .oyiso-view-metrics.is-empty .oyiso-view-sparkline__line {
                stroke: #cbd5e1;
                stroke-width: 1.25;
            }
            .oyiso-view-total {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 3px;
                min-width: 0;
                max-width: 100%;
                height: 18px;
                padding: 0 7px;
                border: 1px solid var(--oyiso-border, #e5ebf4);
                border-radius: var(--oyiso-radius-pill, 999px);
                background: var(--oyiso-sidebar, #f7f9fc);
                color: #141926;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
                box-sizing: border-box;
                transition: border-color 180ms ease, background-color 180ms ease;
            }
            .oyiso-view-metrics.is-updated .oyiso-view-total {
                border-color: var(--oyiso-color-accent-border, rgba(56, 88, 233, 0.32));
                background: var(--oyiso-color-primary-soft, #eef2ff);
            }
            .oyiso-view-total strong {
                font-size: 11px;
                font-weight: 600;
                line-height: 1;
                color: #141926;
            }
            .oyiso-view-total span {
                color: #76829a;
                font-size: 10px;
                font-weight: 500;
                line-height: 1;
            }
            .oyiso-view-footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 4px;
                width: 100%;
                max-width: 100%;
            }
            .oyiso-view-clear-btn {
                flex: none;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 18px;
                height: 18px;
                padding: 0;
                border: 0;
                border-radius: 5px;
                background: transparent;
                color: #94a3b8;
                cursor: pointer;
                opacity: 0;
                pointer-events: none;
                transition: opacity 150ms ease, background-color 150ms ease, color 150ms ease;
            }
            tr:hover .oyiso-view-clear-btn,
            .oyiso-view-metrics:hover .oyiso-view-clear-btn,
            .oyiso-view-metrics:focus-within .oyiso-view-clear-btn,
            .oyiso-view-clear-btn:focus-visible {
                opacity: 1;
                pointer-events: auto;
            }
            @media (hover: none) {
                .oyiso-view-clear-btn {
                    opacity: 0.72;
                    pointer-events: auto;
                }
            }
            .oyiso-view-clear-btn:hover:not(:disabled),
            .oyiso-view-clear-btn:focus-visible:not(:disabled) {
                background: rgba(220, 38, 38, 0.1);
                color: #dc2626;
                outline: none;
            }
            .oyiso-view-clear-btn:disabled {
                opacity: 0.4;
                cursor: default;
            }
            .oyiso-view-clear-link {
                color: #b32d2e;
            }
            .oyiso-view-clear-link:hover {
                color: #dc2626;
            }
            .oyiso-view-tooltip-point {
                position: absolute;
                top: 0;
                z-index: 2;
                width: 16px;
                height: 28px;
                transform: translateX(-50%);
                cursor: default;
                outline: none;
            }
            .oyiso-view-cursor {
                position: absolute;
                left: var(--oyiso-cursor-x, 0%);
                top: 2px;
                bottom: 2px;
                z-index: 1;
                width: 1px;
                background: color-mix(in srgb, var(--oyiso-color-accent, #3858e9) 24%, transparent);
                opacity: 0;
                transform: translateX(-50%);
                pointer-events: none;
                transition:
                    left 180ms cubic-bezier(0.22, 1, 0.36, 1),
                    opacity 140ms ease;
                will-change: left, opacity;
            }
            .oyiso-view-metrics.is-empty .oyiso-view-cursor {
                background: rgba(148, 163, 184, 0.35);
            }
            .oyiso-view-dot {
                position: absolute;
                left: var(--oyiso-cursor-x, 0%);
                top: var(--oyiso-cursor-y, 50%);
                z-index: 1;
                width: 7px;
                height: 7px;
                box-sizing: border-box;
                border: 1.5px solid #fff;
                border-radius: 999px;
                background: var(--oyiso-color-accent, #3858e9);
                box-shadow: 0 0 0 2.5px var(--oyiso-ring, rgba(56, 88, 233, 0.22)), 0 1px 3px rgba(15, 23, 42, 0.16);
                opacity: 0;
                transform: translate(-50%, -50%) scale(0.7);
                pointer-events: none;
                transition:
                    left 180ms cubic-bezier(0.22, 1, 0.36, 1),
                    top 180ms cubic-bezier(0.22, 1, 0.36, 1),
                    opacity 140ms ease,
                    transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
                will-change: left, top, opacity, transform;
            }
            .oyiso-view-metrics.is-empty .oyiso-view-dot {
                background: #94a3b8;
                box-shadow: 0 0 0 2.5px rgba(148, 163, 184, 0.22);
            }
            .oyiso-view-chart.is-instant .oyiso-view-cursor,
            .oyiso-view-chart.is-instant .oyiso-view-dot {
                transition: none !important;
            }
            .oyiso-view-chart.is-active .oyiso-view-cursor {
                opacity: 1;
            }
            .oyiso-view-chart.is-active .oyiso-view-dot {
                opacity: 1;
                transform: translate(-50%, -50%) scale(1);
            }
            .oyiso-view-tooltip-sizer {
                position: fixed;
                top: -9999px;
                left: -9999px;
                display: inline-flex;
                align-items: center;
                gap: 6px;
                padding: 5px 9px;
                width: max-content;
                box-sizing: border-box;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", sans-serif;
                font-size: 11px;
                font-weight: 500;
                line-height: 1.3;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
                visibility: hidden;
                pointer-events: none;
            }
            .oyiso-view-tooltip-floating {
                --oyiso-tip-x: 0px;
                --oyiso-tip-y: 0px;
                position: fixed;
                top: 0;
                left: 0;
                z-index: 170020;
                padding: 0;
                border-radius: var(--oyiso-radius-sm, 6px);
                background: #141926;
                color: #fff;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", sans-serif;
                font-size: 11px;
                font-weight: 500;
                line-height: 1.3;
                white-space: nowrap;
                font-variant-numeric: tabular-nums;
                overflow: hidden;
                box-shadow: 0 8px 20px -4px rgba(15, 23, 42, 0.24), 0 2px 6px rgba(15, 23, 42, 0.12);
                pointer-events: none;
                visibility: hidden;
                opacity: 0;
                transform: translate3d(var(--oyiso-tip-x), calc(var(--oyiso-tip-y) + 5px), 0) scale(0.96);
                transition:
                    opacity 150ms ease,
                    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    width 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    height 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    visibility 0ms linear 180ms;
                will-change: transform, width, height, opacity;
            }
            .oyiso-view-tooltip-floating.is-visible {
                visibility: visible;
                opacity: 1;
                transform: translate3d(var(--oyiso-tip-x), var(--oyiso-tip-y), 0) scale(1);
                transition:
                    opacity 150ms ease,
                    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    width 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    height 220ms cubic-bezier(0.22, 1, 0.36, 1),
                    visibility 0ms;
            }
            .oyiso-view-tooltip__inner {
                position: absolute;
                top: 50%;
                left: 50%;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                padding: 5px 9px;
                box-sizing: border-box;
                transform: translate3d(-50%, -50%, 0);
                opacity: 1;
                filter: blur(0px);
                transition:
                    opacity 160ms cubic-bezier(0.22, 1, 0.36, 1) 35ms,
                    filter 160ms cubic-bezier(0.22, 1, 0.36, 1) 35ms;
                will-change: opacity, filter;
            }
            .oyiso-view-tooltip__inner.is-entering {
                opacity: 0;
                filter: blur(2px);
            }
            .oyiso-view-tooltip__inner.is-leaving {
                opacity: 0;
                filter: blur(2px);
                transition: opacity 105ms ease-out, filter 105ms ease-out;
            }
            .oyiso-view-tooltip-floating.is-instant,
            .oyiso-view-tooltip-floating.is-instant .oyiso-view-tooltip__inner {
                transition: none !important;
            }
            .oyiso-view-tooltip__dot {
                flex: none;
                width: 6px;
                height: 6px;
                border-radius: 999px;
                background: #60a5fa;
            }
            .oyiso-view-tooltip__dot.is-empty {
                background: #94a3b8;
            }
            .oyiso-view-tooltip__date {
                color: rgba(255, 255, 255, 0.72);
                font-weight: 400;
            }
            .oyiso-view-tooltip__value {
                color: #fff;
                font-weight: 600;
            }
            @media (prefers-reduced-motion: reduce) {
                .oyiso-view-total,
                .oyiso-view-clear-btn,
                .oyiso-view-cursor,
                .oyiso-view-dot,
                .oyiso-view-tooltip-floating,
                .oyiso-view-tooltip__inner {
                    transition: none;
                }
            }
            </style>
            <?php
        }

        private static function getVisibleColumnPostTypes(): array {
            return array_values(array_intersect(
                self::getEnabledPostTypes('tracking'),
                self::getEnabledPostTypes('column')
            ));
        }

        private static function getActivePollingPostTypes(): array {
            return array_values(array_intersect(
                self::getEnabledPostTypes('tracking'),
                self::getEnabledPostTypes('column'),
                self::getEnabledPostTypes('polling')
            ));
        }

        private static function getEnabledPostTypes(string $setting): array {
            $options = get_option('oyiso', []);
            $options = is_array($options) ? $options : [];
            $content_options = $options[self::OPTION_GROUP] ?? [];
            $content_options = is_array($content_options) ? $content_options : [];
            if ($setting === 'tracking') {
                $legacy_option = self::LEGACY_OPTION_ENABLED;
            } elseif ($setting === 'column') {
                $legacy_option = self::LEGACY_OPTION_SHOW_COLUMN;
            } else {
                $legacy_option = '';
            }
            $default = $setting === 'tracking';
            $post_types = [];

            foreach (self::POST_TYPE_OPTIONS as $post_type => $option_keys) {
                $option_key = $option_keys[$setting] ?? '';
                if ($option_key === '') {
                    continue;
                }

                if (array_key_exists($option_key, $content_options)) {
                    $enabled = !empty($content_options[$option_key]);
                } elseif ($legacy_option !== '' && array_key_exists($legacy_option, $options)) {
                    $enabled = !empty($options[$legacy_option]);
                } else {
                    $enabled = $default;
                }

                if ($enabled) {
                    $post_types[] = $post_type;
                }
            }

            return $post_types;
        }

        private static function renderMetricsMarkup(int $post_id, ?array $metrics = null): string {
            $metrics = $metrics ?? self::getViewMetrics($post_id);
            $chart = self::buildSparklineChart($metrics['recent_days']);
            $metrics_hash = self::getMetricsHash($metrics);
            $total_display = self::formatCompactCount((int) $metrics['total']);
            $classes = 'oyiso-view-metrics' . ($chart['has_activity'] ? '' : ' is-empty');
            $gradient_id = 'oyiso-view-fill-' . $post_id;

            ob_start();
            echo '<span class="' . esc_attr($classes) . '" data-oyiso-view-metrics data-post-id="' . esc_attr((string) $post_id) . '" data-metrics-hash="' . esc_attr($metrics_hash) . '">';
            echo '<span class="oyiso-view-chart">';
            echo '<svg class="oyiso-view-sparkline" viewBox="0 0 96 28" role="img" aria-label="最近 7 天每日浏览量趋势">';
            if ($chart['has_activity']) {
                echo '<defs><linearGradient id="' . esc_attr($gradient_id) . '" x1="0" x2="0" y1="0" y2="1">';
                echo '<stop offset="5%" stop-color="var(--oyiso-color-accent, #3858e9)" stop-opacity="0.34"/>';
                echo '<stop offset="68%" stop-color="var(--oyiso-color-accent, #3858e9)" stop-opacity="0.10"/>';
                echo '<stop offset="100%" stop-color="var(--oyiso-color-accent, #3858e9)" stop-opacity="0"/>';
                echo '</linearGradient></defs>';
                echo '<path class="oyiso-view-sparkline__area" d="' . esc_attr($chart['area']) . '" fill="url(#' . esc_attr($gradient_id) . ')"></path>';
            }
            echo '<path class="oyiso-view-sparkline__line" d="' . esc_attr($chart['line']) . '"></path>';
            echo '</svg>';
            echo '<span class="oyiso-view-cursor" aria-hidden="true"></span>';
            echo '<span class="oyiso-view-dot" aria-hidden="true"></span>';
            foreach ($chart['points'] as $point) {
                $count_label = number_format_i18n((int) $point['count']);
                echo '<span class="oyiso-view-tooltip-point" tabindex="0" aria-label="' . esc_attr($point['date'] . ' · ' . $count_label) . '" data-date="' . esc_attr($point['date']) . '" data-count="' . esc_attr($count_label) . '" data-x="' . esc_attr((string) $point['x_percent']) . '" data-y="' . esc_attr((string) $point['y_percent']) . '" style="left:' . esc_attr((string) $point['x_percent']) . '%;"></span>';
            }
            echo '</span>';
            echo '<span class="oyiso-view-footer">';
            echo '<span class="oyiso-view-total"><span>总</span><strong>' . esc_html($total_display) . '</strong></span>';
            if ((int) $metrics['total'] > 0 && current_user_can('edit_post', $post_id)) {
                $post_title = wp_strip_all_tags(get_the_title($post_id));
                echo '<button type="button" class="oyiso-view-clear-btn" data-oyiso-clear-views-post="' . esc_attr((string) $post_id) . '" data-oyiso-clear-views-title="' . esc_attr($post_title) . '" aria-label="清除浏览量" title="清除浏览量"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg></button>';
            }
            echo '</span>';
            echo '</span>';

            $markup = ob_get_clean();
            return is_string($markup) ? $markup : '';
        }

        private static function getMetricsHash(array $metrics): string {
            return md5((string) wp_json_encode($metrics));
        }

        private static function getViewCount(int $post_id): int {
            $views = (int) get_post_meta($post_id, self::META_KEY, true);

            if ($views > 0) {
                return $views;
            }

            return max(0, (int) get_post_meta($post_id, self::LEGACY_META_KEY, true));
        }

        private static function siteNow(): DateTimeImmutable {
            if (function_exists('current_datetime')) {
                return current_datetime();
            }
            $tz = function_exists('wp_timezone') ? wp_timezone() : new DateTimeZone('UTC');
            return new DateTimeImmutable('now', $tz);
        }

        private static function getViewMetrics(int $post_id): array {
            $daily_counts = self::getDailyViewCounts($post_id);
            $now = self::siteNow();

            return [
                'total' => self::getViewCount($post_id),
                'recent_days' => self::getRecentDailyCounts($daily_counts, $now, 7),
            ];
        }

        private static function getViewMetricsBatch(array $post_ids): array {
            global $wpdb;

            $post_ids = array_values(array_unique(array_filter(array_map('absint', $post_ids))));
            if ($post_ids === []) {
                return [];
            }

            $id_placeholders = implode(', ', array_fill(0, count($post_ids), '%d'));
            $query = "SELECT post_id, meta_key, meta_value
                FROM {$wpdb->postmeta}
                WHERE post_id IN ({$id_placeholders})
                AND meta_key IN (%s, %s, %s)";
            $query_params = array_merge($post_ids, [self::META_KEY, self::DAILY_META_KEY, self::LEGACY_META_KEY]);
            $prepared_query = $wpdb->prepare($query, $query_params);
            $rows = is_string($prepared_query) ? $wpdb->get_results($prepared_query, ARRAY_A) : [];
            $raw_metrics = [];

            foreach ($post_ids as $post_id) {
                $raw_metrics[$post_id] = [
                    'total' => 0,
                    'legacy_total' => 0,
                    'daily_counts' => [],
                ];
            }

            foreach ((array) $rows as $row) {
                $post_id = (int) ($row['post_id'] ?? 0);
                $meta_key = (string) ($row['meta_key'] ?? '');
                if (!isset($raw_metrics[$post_id])) {
                    continue;
                }

                if ($meta_key === self::META_KEY) {
                    $raw_metrics[$post_id]['total'] = max(
                        $raw_metrics[$post_id]['total'],
                        max(0, (int) ($row['meta_value'] ?? 0))
                    );
                } elseif ($meta_key === self::LEGACY_META_KEY) {
                    $raw_metrics[$post_id]['legacy_total'] = max(
                        $raw_metrics[$post_id]['legacy_total'],
                        max(0, (int) ($row['meta_value'] ?? 0))
                    );
                } elseif ($meta_key === self::DAILY_META_KEY) {
                    $raw_daily = $row['meta_value'] ?? '';
                    $daily_counts = is_string($raw_daily) && is_serialized($raw_daily)
                        ? @unserialize($raw_daily, ['allowed_classes' => false])
                        : (is_array($raw_daily) ? $raw_daily : null);
                    if (is_array($daily_counts)) {
                        $raw_metrics[$post_id]['daily_counts'] = $daily_counts;
                    }
                }
            }

            $now = self::siteNow();
            $metrics_by_post_id = [];
            foreach ($raw_metrics as $post_id => $raw_metric) {
                $total = $raw_metric['total'] > 0
                    ? $raw_metric['total']
                    : $raw_metric['legacy_total'];
                $metrics_by_post_id[$post_id] = [
                    'total' => $total,
                    'recent_days' => self::getRecentDailyCounts(
                        self::normalizeDailyViewCounts($raw_metric['daily_counts']),
                        $now,
                        7
                    ),
                ];
            }

            return $metrics_by_post_id;
        }

        private static function getEmptyViewMetrics(): array {
            return [
                'total' => 0,
                'recent_days' => self::getRecentDailyCounts([], self::siteNow(), 7),
            ];
        }

        private static function getRecentDailyCounts(array $daily_counts, DateTimeImmutable $now, int $days): array {
            $counts = [];
            $todayStart = $now->setTime(0, 0, 0);

            for ($index = $days - 1; $index >= 0; $index--) {
                $date = $todayStart->modify('-' . $index . ' days')->format('Y-m-d');
                $counts[] = [
                    'date' => $date,
                    'count' => (int) ($daily_counts[$date] ?? 0),
                ];
            }

            return $counts;
        }

        private static function buildSparklineChart(array $days): array {
            $width = 96;
            $height = 28;
            $padding_x = 2.0;
            $padding_top = 4.0;
            $baseline = 26.0;
            $max = 0;
            foreach ($days as $day) {
                $max = max($max, (int) ($day['count'] ?? 0));
            }

            $values = array_values($days);
            $count_points = count($values);
            $last_index = max(1, $count_points - 1);
            $points = [];

            foreach ($values as $index => $day) {
                $date = (string) ($day['date'] ?? '');
                $count = (int) ($day['count'] ?? 0);
                $x = $padding_x + (($width - ($padding_x * 2)) * ($index / $last_index));
                $y = $max > 0
                    ? $baseline - (($baseline - $padding_top) * ($count / $max))
                    : $baseline;

                $points[] = [
                    'date' => $date,
                    'count' => $count,
                    'edge' => $index === 0 ? 'start' : ($index === $last_index ? 'end' : 'middle'),
                    'x' => round($x, 2),
                    'y' => round($y, 2),
                    'x_percent' => round(($x / $width) * 100, 2),
                    'y_percent' => round(($y / $height) * 100, 2),
                ];
            }

            $line = self::buildMonotonePath($points, $padding_top, $baseline);
            $first_x = $points[0]['x'] ?? $padding_x;
            $last_x = $points[$count_points - 1]['x'] ?? ($width - $padding_x);
            $area = $line !== ''
                ? $line . ' L' . self::formatSvgNumber($last_x) . ' ' . self::formatSvgNumber($baseline)
                    . ' L' . self::formatSvgNumber($first_x) . ' ' . self::formatSvgNumber($baseline) . ' Z'
                : '';

            return [
                'line' => $line,
                'area' => $area,
                'has_activity' => $max > 0,
                'points' => $points,
            ];
        }

        private static function buildMonotonePath(array $points, float $min_y, float $max_y): string {
            $n = count($points);
            if ($n === 0) {
                return '';
            }
            if ($n === 1) {
                return 'M' . self::formatSvgNumber($points[0]['x']) . ' ' . self::formatSvgNumber($points[0]['y']);
            }

            $dx = [];
            $slopes = [];
            for ($i = 0; $i < $n - 1; $i++) {
                $h = (float) $points[$i + 1]['x'] - (float) $points[$i]['x'];
                $dx[$i] = $h;
                $slopes[$i] = $h > 0.0
                    ? (((float) $points[$i + 1]['y'] - (float) $points[$i]['y']) / $h)
                    : 0.0;
            }

            $tangents = array_fill(0, $n, 0.0);

            for ($i = 1; $i < $n - 1; $i++) {
                if (($slopes[$i - 1] * $slopes[$i]) <= 0.0) {
                    $tangents[$i] = 0.0;
                } else {
                    $h_prev = $dx[$i - 1];
                    $h_next = $dx[$i];
                    $tangents[$i] = (3.0 * ($h_prev + $h_next)) / (
                        ((2.0 * $h_next + $h_prev) / $slopes[$i - 1])
                        + (($h_next + 2.0 * $h_prev) / $slopes[$i])
                    );
                }
            }

            // Smooth eased boundary tangents: round into peaks/valleys cleanly without overshoot
            if ($n === 2) {
                $tangents[0] = 0.0;
                $tangents[1] = 0.0;
            } else {
                $tangents[0] = ($slopes[0] * $slopes[1]) > 0.0 ? ($slopes[0] * 0.5) : 0.0;
                $tangents[$n - 1] = ($slopes[$n - 2] * $slopes[$n - 3]) > 0.0 ? ($slopes[$n - 2] * 0.5) : 0.0;
            }

            $commands = ['M' . self::formatSvgNumber($points[0]['x']) . ' ' . self::formatSvgNumber($points[0]['y'])];

            for ($i = 0; $i < $n - 1; $i++) {
                $h = $dx[$i];
                $step = $h / 3.0;
                $x0 = (float) $points[$i]['x'];
                $y0 = (float) $points[$i]['y'];
                $x1 = (float) $points[$i + 1]['x'];
                $y1 = (float) $points[$i + 1]['y'];

                $cp1_x = $x0 + $step;
                $cp1_y = max($min_y, min($max_y, $y0 + ($step * $tangents[$i])));
                $cp2_x = $x1 - $step;
                $cp2_y = max($min_y, min($max_y, $y1 - ($step * $tangents[$i + 1])));

                $commands[] = 'C' . self::formatSvgNumber($cp1_x) . ' ' . self::formatSvgNumber($cp1_y)
                    . ' ' . self::formatSvgNumber($cp2_x) . ' ' . self::formatSvgNumber($cp2_y)
                    . ' ' . self::formatSvgNumber($x1) . ' ' . self::formatSvgNumber($y1);
            }

            return implode(' ', $commands);
        }

        private static function formatSvgNumber(float $value): string {
            $rounded = round($value, 2);
            if ($rounded == 0.0) {
                return '0';
            }

            return rtrim(rtrim(number_format($rounded, 2, '.', ''), '0'), '.');
        }

        private static function formatCompactCount(int $count): string {
            if ($count >= 10000) {
                $value = round($count / 10000, $count >= 100000 ? 1 : 2);
                return rtrim(rtrim((string) $value, '0'), '.') . '万';
            }

            return number_format_i18n($count);
        }

        private static function incrementViewCount(int $post_id): void {
            global $wpdb;
            $incremented = false;
            if (isset($wpdb) && is_object($wpdb) && !empty($wpdb->postmeta)) {
                $updated = $wpdb->query($wpdb->prepare(
                    "UPDATE {$wpdb->postmeta}
                     SET meta_value = CAST(meta_value AS UNSIGNED) + 1
                     WHERE post_id = %d AND meta_key = %s
                     ORDER BY meta_id ASC
                     LIMIT 1",
                    $post_id,
                    self::META_KEY
                ));
                if (is_int($updated) && $updated > 0) {
                    $incremented = true;
                    wp_cache_delete($post_id, 'post_meta');
                }
            }
            if (!$incremented) {
                $views = self::getViewCount($post_id) + 1;
                if (!add_post_meta($post_id, self::META_KEY, $views, true)) {
                    update_post_meta($post_id, self::META_KEY, $views);
                }
            }

            $now = self::siteNow();
            $today = $now->format('Y-m-d');
            $daily_counts = self::getDailyViewCounts($post_id);
            $daily_counts[$today] = (int) ($daily_counts[$today] ?? 0) + 1;

            self::pruneDailyViewCounts($daily_counts, $now);
            update_post_meta($post_id, self::DAILY_META_KEY, $daily_counts);

            $hour_key = $now->format('Y-m-d H');
            $hourly_counts = self::getHourlyViewCounts($post_id);
            $hourly_counts[$hour_key] = (int) ($hourly_counts[$hour_key] ?? 0) + 1;

            self::pruneHourlyViewCounts($hourly_counts, $now);
            update_post_meta($post_id, self::HOURLY_META_KEY, $hourly_counts);
        }

        private static function getHourlyViewCounts(int $post_id): array {
            $hourly_counts = get_post_meta($post_id, self::HOURLY_META_KEY, true);

            if (!is_array($hourly_counts)) {
                return [];
            }

            $normalized = [];
            foreach ($hourly_counts as $hour => $count) {
                if (!is_string($hour) || !preg_match('/^\d{4}-\d{2}-\d{2} \d{2}$/', $hour)) {
                    continue;
                }

                $normalized[$hour] = max(0, (int) $count);
            }

            return $normalized;
        }

        private static function pruneHourlyViewCounts(array &$hourly_counts, DateTimeImmutable $now): void {
            $cutoffKey = $now->modify('-48 hours')->format('Y-m-d H');

            foreach (array_keys($hourly_counts) as $hour) {
                if (!is_string($hour) || strcmp($hour, $cutoffKey) < 0) {
                    unset($hourly_counts[$hour]);
                }
            }
        }

        private static function getDailyViewCounts(int $post_id): array {
            $daily_counts = get_post_meta($post_id, self::DAILY_META_KEY, true);

            if (!is_array($daily_counts)) {
                return [];
            }

            return self::normalizeDailyViewCounts($daily_counts);
        }

        private static function normalizeDailyViewCounts(array $daily_counts): array {
            $normalized = [];
            foreach ($daily_counts as $date => $count) {
                if (!is_string($date) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
                    continue;
                }

                $normalized[$date] = max(0, (int) $count);
            }

            return $normalized;
        }

        private static function pruneDailyViewCounts(array &$daily_counts, ?DateTimeImmutable $now = null): void {
            $ref = $now ?? self::siteNow();
            $cutoffDay = $ref->setTime(0, 0, 0)->modify('-370 days')->format('Y-m-d');

            foreach (array_keys($daily_counts) as $date) {
                if (!is_string($date) || strcmp($date, $cutoffDay) < 0) {
                    unset($daily_counts[$date]);
                }
            }
        }
    }
}

Oyiso_Content_View_Metrics::init();
