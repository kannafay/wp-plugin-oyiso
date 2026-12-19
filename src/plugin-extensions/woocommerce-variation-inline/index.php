<?php

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Variation_Inline')) {
    final class Oyiso_WC_Variation_Inline
    {
        private const OPTION_ENABLED = 'oyiso_wc_variation_inline_enabled';
        private const OPTION_UNLIMITED_PAGINATION = 'oyiso_wc_variation_inline_unlimited_pagination';
        private const AJAX_ACTION = 'oyiso_wc_variation_inline_save';
        private const NONCE_ACTION = 'oyiso_wc_variation_inline_nonce';
        private const AJAX_GENERATE_SKU = 'oyiso_wc_variation_inline_generate_sku';
        private const OPTION_SKU_BATCH = 'oyiso_wc_variation_sku_batch_enabled';
        private const OPTION_QUICK_OPS = 'oyiso_wc_variation_quick_ops';

        public static function init(): void
        {
            if (!class_exists('WooCommerce')) {
                return;
            }
            if (self::isUnlimitedPagination()) {
                add_filter('woocommerce_admin_meta_boxes_variations_per_page', fn() => 9999);
            }

            if (self::isEnabled()) {
                add_action('admin_enqueue_scripts', [__CLASS__, 'enqueueAssets']);
            }

            if (self::isEnabled()) {
                add_action('wp_ajax_' . self::AJAX_ACTION, [__CLASS__, 'ajaxSave']);
            }

            if (self::isSkuBatchEnabled()) {
                if (!self::isEnabled()) {
                    add_action('admin_enqueue_scripts', [__CLASS__, 'enqueueSkuAssets']);
                }
            }

            // SKU 生成 AJAX：批量操作或变体快速编辑任一开启即可用
            if (self::isEnabled() || self::isSkuBatchEnabled()) {
                add_action('wp_ajax_' . self::AJAX_GENERATE_SKU, [__CLASS__, 'ajaxGenerateSku']);
            }
        }

        public static function isEnabled(): bool
        {
            return self::getSwitchValue(self::OPTION_ENABLED);
        }

        public static function isUnlimitedPagination(): bool
        {
            return self::isEnabled() && self::getSwitchValue(self::OPTION_UNLIMITED_PAGINATION);
        }

        public static function isSkuBatchEnabled(): bool
        {
            return self::isEnabled() && self::getSwitchValue(self::OPTION_SKU_BATCH);
        }

        private static function getSwitchValue(string $key): bool
        {
            $options = get_option('oyiso', []);
            $quick_ops = $options[self::OPTION_QUICK_OPS] ?? [];

            return is_array($quick_ops) && !empty($quick_ops[$key]);
        }

        public static function enqueueAssets(string $hook): void
        {
            if (!in_array($hook, ['post.php', 'post-new.php'], true)) {
                return;
            }

            $screen = get_current_screen();
            if (!$screen || $screen->post_type !== 'product') {
                return;
            }

            wp_enqueue_media();
            if (class_exists('Oyiso_WC_Admin_Modals')) {
                Oyiso_WC_Admin_Modals::enqueue();
            }
            wp_enqueue_script(
                'oyiso-wc-variation-inline',
                plugins_url('assets/variation-inline.js', __FILE__),
                ['jquery', 'wp-mediaelement', 'oyiso-wc-admin-modals'],
                (string) filemtime(__DIR__ . '/assets/variation-inline.js'),
                true
            );

            wp_localize_script('oyiso-wc-variation-inline', 'oyisoVIConfig', [
                'nonce' => wp_create_nonce(self::AJAX_ACTION),
                'ajaxurl' => admin_url('admin-ajax.php'),
                'action' => self::AJAX_ACTION,
                'variation_save_action' => 'woocommerce_save_variations',
                'variation_save_nonce' => wp_create_nonce('save-variations'),
                'wc_decimal_sep' => wc_get_price_decimal_separator(),
                'wc_thousand_sep' => wc_get_price_thousand_separator(),
                'placeholder_img_src' => wc_placeholder_img_src(),
                'generate_sku_action' => self::AJAX_GENERATE_SKU,
                'clear_covers_action' => Oyiso_WC_Variation_Bulk_Images::AJAX_ACTION,
                'product_id' => isset($_GET['post']) ? absint($_GET['post']) : 0,
                'enable_inline' => self::isEnabled(),
                'enable_sku_batch' => self::isSkuBatchEnabled(),
            ]);

            wp_enqueue_style(
                'oyiso-wc-variation-inline',
                plugins_url('assets/variation-inline.css', __FILE__),
                [],
                filemtime(__DIR__ . '/assets/variation-inline.css')
            );
        }

        public static function enqueueSkuAssets(string $hook): void
        {
            if (!in_array($hook, ['post.php', 'post-new.php'], true)) {
                return;
            }

            $screen = get_current_screen();
            if (!$screen || $screen->post_type !== 'product') {
                return;
            }

            if (class_exists('Oyiso_WC_Admin_Modals')) {
                Oyiso_WC_Admin_Modals::enqueue();
            }
            wp_enqueue_script(
                'oyiso-wc-variation-inline',
                plugins_url('assets/variation-inline.js', __FILE__),
                ['jquery', 'wp-mediaelement', 'oyiso-wc-admin-modals'],
                (string) filemtime(__DIR__ . '/assets/variation-inline.js'),
                true
            );

            wp_localize_script('oyiso-wc-variation-inline', 'oyisoVIConfig', [
                'nonce' => wp_create_nonce(self::AJAX_ACTION),
                'ajaxurl' => admin_url('admin-ajax.php'),
                'action' => self::AJAX_ACTION,
                'variation_save_action' => 'woocommerce_save_variations',
                'variation_save_nonce' => wp_create_nonce('save-variations'),
                'generate_sku_action' => self::AJAX_GENERATE_SKU,
                'clear_covers_action' => Oyiso_WC_Variation_Bulk_Images::AJAX_ACTION,
                'placeholder_img_src' => wc_placeholder_img_src(),
                'product_id' => isset($_GET['post']) ? absint($_GET['post']) : 0,
                'enable_inline' => self::isEnabled(),
                'enable_sku_batch' => self::isSkuBatchEnabled(),
            ]);

            wp_enqueue_style(
                'oyiso-wc-variation-inline',
                plugins_url('assets/variation-inline.css', __FILE__),
                [],
                filemtime(__DIR__ . '/assets/variation-inline.css')
            );
        }

        public static function ajaxSave(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $variation_id = isset($_POST['variation_id']) ? absint($_POST['variation_id']) : 0;
            $field = isset($_POST['field']) ? sanitize_text_field(wp_unslash($_POST['field'])) : '';
            $raw_value = isset($_POST['value']) ? wp_unslash($_POST['value']) : '';

            $allowed = ['regular_price', 'sale_price', 'stock_status', 'enabled', 'image_id'];
            if (!$variation_id || !in_array($field, $allowed, true)) {
                wp_send_json_error(['message' => '参数无效']);
            }

            $variation = wc_get_product($variation_id);
            if (!$variation || !$variation->is_type('variation')) {
                wp_send_json_error(['message' => '变体不存在']);
            }

            $parent_id = $variation->get_parent_id();
            if (!$parent_id || !current_user_can('edit_post', $parent_id)) {
                wp_send_json_error(['message' => '没有修改此产品的权限。'], 403);
            }

            switch ($field) {
                case 'regular_price':
                    $variation->set_regular_price($raw_value);
                    break;
                case 'sale_price':
                    $variation->set_sale_price($raw_value);
                    break;
                case 'stock_status':
                    $allowed_statuses = ['instock', 'outofstock', 'onbackorder'];
                    if (!in_array($raw_value, $allowed_statuses, true)) {
                        wp_send_json_error(['message' => '无效的库存状态']);
                    }
                    $variation->set_stock_status($raw_value);
                    break;
                case 'enabled':
                    $variation->set_status($raw_value ? 'publish' : 'private');
                    break;
                case 'image_id':
                    $image_id = absint($raw_value);
                    if ($image_id && (!wp_attachment_is_image($image_id) || !current_user_can('read_post', $image_id))) {
                        wp_send_json_error(['message' => '图片无效或没有读取此图片的权限。'], 403);
                    }
                    $variation->set_image_id($image_id);
                    break;
            }

            $variation->save();
            wp_send_json_success(['message' => '已保存']);
        }

        public static function ajaxGenerateSku(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $product_id = isset($_POST['product_id']) ? absint($_POST['product_id']) : 0;
            $mode = isset($_POST['mode']) ? sanitize_text_field(wp_unslash($_POST['mode'])) : 'missing';

            if (!$product_id) {
                wp_send_json_error(['message' => '参数无效']);
            }

            if (!in_array($mode, ['clear', 'all', 'missing', 'manual'], true)) {
                wp_send_json_error(['message' => '无效的 SKU 操作']);
            }

            $product = wc_get_product($product_id);
            if (!$product || !$product->is_type('variable')) {
                wp_send_json_error(['message' => '不是可变产品']);
            }

            if (!current_user_can('edit_post', $product_id)) {
                wp_send_json_error(['message' => '没有修改此产品的权限。'], 403);
            }

            $parent_sku = (string) get_post_meta($product_id, '_sku', true);
            $prefix = isset($_POST['prefix']) ? sanitize_text_field(wp_unslash($_POST['prefix'])) : '';
            $prefix_explicit = !empty($_POST['prefix_explicit']);
            $base_sku = $prefix_explicit ? trim($prefix) : ($prefix !== '' ? trim($prefix) : trim($parent_sku));

            $raw_sep = isset($_POST['separator']) ? (string) wp_unslash($_POST['separator']) : '-';
            $separator = in_array($raw_sep, ['-', '_', ''], true) ? $raw_sep : '-';

            $raw_suffix = isset($_POST['suffix_mode']) ? sanitize_text_field(wp_unslash($_POST['suffix_mode'])) : '';
            if (in_array($raw_suffix, ['full', 'abbr', 'seq'], true)) {
                $suffix_mode = $raw_suffix;
            } else {
                $suffix_mode = !empty($_POST['use_abbr']) ? 'abbr' : 'full';
            }

            $custom_sku = isset($_POST['custom_sku']) ? trim(sanitize_text_field(wp_unslash($_POST['custom_sku']))) : '';
            $preview_only = !empty($_POST['preview']);

            $all_variation_ids = $product->get_children();
            if (empty($all_variation_ids)) {
                // 降级：直接查数据库
                global $wpdb;
                $all_variation_ids = $wpdb->get_col($wpdb->prepare(
                    "SELECT ID FROM {$wpdb->posts} WHERE post_parent = %d AND post_type = 'product_variation' AND post_status IN ('publish', 'private', 'draft') ORDER BY menu_order ASC, ID ASC",
                    $product_id
                ));
            }
            $all_variation_ids = array_values(array_map('intval', (array) $all_variation_ids));

            $single_variation_id = isset($_POST['variation_id']) ? absint($_POST['variation_id']) : 0;
            $requested_variation_ids = self::parseRequestedVariationIds($_POST['variation_ids'] ?? null);
            if ($single_variation_id) {
                // 仅处理单个变体，校验其归属
                $single = wc_get_product($single_variation_id);
                if (!$single || !$single->is_type('variation') || (int) $single->get_parent_id() !== $product_id) {
                    wp_send_json_error(['message' => '变体不存在']);
                }
                $variation_ids = [$single_variation_id];
            } elseif (!empty($requested_variation_ids)) {
                $allowed_map = array_flip($all_variation_ids);
                $variation_ids = array_values(array_filter(
                    $requested_variation_ids,
                    static fn(int $id): bool => isset($allowed_map[$id])
                ));
            } else {
                $variation_ids = $all_variation_ids;
            }

            // 单变体手动编辑 SKU 直接保存（校验唯一性，不静默篡改）
            if ($single_variation_id && !$preview_only && $mode !== 'clear' && $custom_sku !== '') {
                $existing_id = (int) wc_get_product_id_by_sku($custom_sku);
                if ($existing_id && $existing_id !== $single_variation_id) {
                    wp_send_json_error(['message' => '该 SKU 已被其他商品或变体使用，请更换后重试。']);
                }
                update_post_meta($single_variation_id, '_sku', $custom_sku);
                if (function_exists('wc_update_product_lookup_tables_column')) {
                    wc_update_product_lookup_tables_column('sku');
                }
                wp_send_json_success([
                    'message' => sprintf('已保存 SKU：%s', $custom_sku),
                    'results' => [['variation_id' => $single_variation_id, 'sku' => $custom_sku]],
                ]);
            }

            // 多变体手动编辑 / 规则逐条微调直接保存（统一校验批次内与跨商品唯一性，支持互换 SKU）
            if (!$preview_only && $mode !== 'clear' && isset($_POST['custom_skus']) && $_POST['custom_skus'] !== '') {
                $custom_map = self::parseCustomSkuMap($_POST['custom_skus'], $variation_ids);
                if ($custom_map === null) {
                    wp_send_json_error(['message' => 'SKU 提交数据无效，请重试。']);
                }
                if (empty($custom_map)) {
                    wp_send_json_error(['message' => '没有需要保存的 SKU 更改。']);
                }

                $seen_upper = [];
                foreach ($custom_map as $vid => $sku_val) {
                    if ($sku_val === '') {
                        if ($mode !== 'manual') {
                            unset($custom_map[$vid]);
                        }
                        continue;
                    }
                    $upper = strtoupper($sku_val);
                    if (isset($seen_upper[$upper])) {
                        wp_send_json_error(['message' => sprintf('存在重复 SKU「%s」，请修改后重试。', $sku_val)]);
                    }
                    $seen_upper[$upper] = $vid;
                }

                if (empty($custom_map)) {
                    wp_send_json_error(['message' => '没有需要保存的 SKU 更改。']);
                }

                foreach ($custom_map as $vid => $sku_val) {
                    if ($sku_val === '') {
                        continue;
                    }
                    $existing_id = (int) wc_get_product_id_by_sku($sku_val);
                    if ($existing_id > 0 && $existing_id !== $vid && !array_key_exists($existing_id, $custom_map)) {
                        wp_send_json_error(['message' => sprintf('SKU「%s」已被其他商品或变体使用，请更换后重试。', $sku_val)]);
                    }
                }

                $results = [];
                $saved_count = 0;
                $cleared_count = 0;
                foreach ($custom_map as $vid => $sku_val) {
                    if ($sku_val === '') {
                        delete_post_meta($vid, '_sku');
                        $cleared_count++;
                    } else {
                        update_post_meta($vid, '_sku', $sku_val);
                        $saved_count++;
                    }
                    $results[] = ['variation_id' => $vid, 'sku' => $sku_val];
                }

                if (function_exists('wc_update_product_lookup_tables_column')) {
                    wc_update_product_lookup_tables_column('sku');
                }

                if ($saved_count > 0 && $cleared_count > 0) {
                    $msg = sprintf('SKU 保存完成：更新 %d 个，清空 %d 个', $saved_count, $cleared_count);
                } elseif ($cleared_count > 0) {
                    $msg = sprintf('已清空 %d 个变体 SKU', $cleared_count);
                } else {
                    $msg = sprintf('已保存 %d 个变体 SKU', $saved_count);
                }

                wp_send_json_success([
                    'message' => $msg,
                    'results' => $results,
                ]);
            }

            // 预收集同产品内不会被本次覆盖的已有 SKU，保证批次内冲突去重准确
            $target_map = array_flip($variation_ids);
            $used_skus = [];
            $overwritten_ids = [];
            foreach ($all_variation_ids as $sibling_id) {
                $sibling_sku = trim((string) get_post_meta($sibling_id, '_sku', true));
                $is_target = isset($target_map[$sibling_id]);
                if ($is_target && ($mode === 'all' || ($mode === 'missing' && $sibling_sku === ''))) {
                    $overwritten_ids[$sibling_id] = true;
                } elseif ($sibling_sku !== '') {
                    $used_skus[strtoupper($sibling_sku)] = true;
                }
            }

            $results = [];
            $skipped = 0;
            $sku_updated = false;
            $seq_pad = max(2, strlen((string) count($variation_ids)));
            $collision_sep = $separator !== '' ? $separator : '-';

            foreach ($variation_ids as $index => $variation_id) {
                $variation = wc_get_product($variation_id);
                if (!$variation) continue;

                $current_sku = trim((string) get_post_meta($variation_id, '_sku', true));

                if ($mode === 'clear') {
                    if ($current_sku === '') {
                        $skipped++;
                        continue;
                    }
                    if ($preview_only) {
                        $results[] = ['variation_id' => $variation_id, 'sku' => $current_sku];
                        continue;
                    }
                    delete_post_meta($variation_id, '_sku');
                    $sku_updated = true;
                    $results[] = ['variation_id' => $variation_id, 'sku' => ''];
                    continue;
                }

                $attr_labels = [];
                $attr_parts = [];
                foreach ($variation->get_attributes() as $attr_name => $attr_value) {
                    if ($attr_value && '' !== $attr_value) {
                        $attr_label = self::getVariationAttributeLabel($attr_name, $attr_value);
                        $attr_labels[] = $attr_label;
                        if ($mode !== 'manual' && $suffix_mode !== 'seq') {
                            $attr_parts[] = $suffix_mode === 'abbr'
                                ? self::abbreviateSkuAttribute($attr_label, $separator)
                                : self::sanitizeSkuSegment($attr_label, $separator);
                        }
                    }
                }

                if ($mode === 'manual') {
                    $results[] = [
                        'variation_id' => $variation_id,
                        'sku' => $current_sku,
                        'current_sku' => $current_sku,
                        'attrs' => $attr_labels,
                        'skipped' => false,
                    ];
                    continue;
                }

                $is_skipped = ($mode === 'missing' && $current_sku !== '');
                if ($is_skipped) {
                    $skipped++;
                    if ($preview_only) {
                        $results[] = [
                            'variation_id' => $variation_id,
                            'sku' => '',
                            'current_sku' => $current_sku,
                            'attrs' => $attr_labels,
                            'skipped' => true,
                        ];
                    }
                    continue;
                }

                if ($suffix_mode === 'seq') {
                    $suffix_part = str_pad((string) ($index + 1), $seq_pad, '0', STR_PAD_LEFT);
                } else {
                    $suffix_part = implode($separator, array_filter($attr_parts, static fn($p) => $p !== ''));
                }

                if ($base_sku !== '') {
                    $pending_sku = $suffix_part !== '' ? ($base_sku . $separator . $suffix_part) : $base_sku;
                } else {
                    $pending_sku = $suffix_part;
                }

                $pending_sku = strtoupper(trim($pending_sku, "-_ \t\n\r\0\x0B"));

                if ($pending_sku === '') {
                    $skipped++;
                    if ($preview_only) {
                        $results[] = [
                            'variation_id' => $variation_id,
                            'sku' => '',
                            'current_sku' => $current_sku,
                            'attrs' => $attr_labels,
                            'skipped' => true,
                        ];
                    }
                    continue;
                }

                $sku_to_set = $pending_sku;
                $is_taken = static function (string $candidate) use ($used_skus, $variation_id, $overwritten_ids): bool {
                    $upper = strtoupper($candidate);
                    if (isset($used_skus[$upper])) {
                        return true;
                    }
                    $existing_id = (int) wc_get_product_id_by_sku($candidate);
                    return $existing_id > 0
                        && $existing_id !== (int) $variation_id
                        && !isset($overwritten_ids[$existing_id]);
                };

                if ($is_taken($sku_to_set)) {
                    $resolved = false;
                    for ($n = 2; $n <= 99; $n++) {
                        $candidate = $pending_sku . $collision_sep . $n;
                        if (!$is_taken($candidate)) {
                            $sku_to_set = $candidate;
                            $resolved = true;
                            break;
                        }
                    }
                    if (!$resolved) {
                        for ($attempts = 0; $attempts < 5; $attempts++) {
                            $candidate = $pending_sku . $collision_sep . strtoupper(wp_generate_password(4, false));
                            if (!$is_taken($candidate)) {
                                $sku_to_set = $candidate;
                                $resolved = true;
                                break;
                            }
                        }
                    }
                    if (!$resolved) {
                        $skipped++;
                        continue;
                    }
                }

                $used_skus[strtoupper($sku_to_set)] = true;

                if (!$preview_only) {
                    update_post_meta($variation_id, '_sku', $sku_to_set);
                    $sku_updated = true;
                }

                $results[] = [
                    'variation_id' => $variation_id,
                    'sku' => $sku_to_set,
                    'current_sku' => $preview_only ? $current_sku : '',
                    'attrs' => $preview_only ? $attr_labels : [],
                    'skipped' => false,
                ];
            }

            if (!$preview_only && $sku_updated && function_exists('wc_update_product_lookup_tables_column')) {
                wc_update_product_lookup_tables_column('sku');
            }

            $active_count = count(array_filter($results, static fn(array $r): bool => empty($r['skipped'])));

            if ($preview_only) {
                $message = ($mode === 'clear')
                    ? sprintf('将清除 %d 个，跳过 %d 个', $active_count, $skipped)
                    : sprintf('将生成 %d 个，跳过 %d 个', $active_count, $skipped);
            } elseif ($single_variation_id) {
                if ($mode === 'clear') {
                    $message = !empty($results) ? '已删除该变体 SKU' : '该变体没有 SKU';
                } elseif (!empty($results) && !empty($results[0]['sku'])) {
                    $message = sprintf('已保存 SKU：%s', $results[0]['sku']);
                } else {
                    $message = '生成失败：该变体可能缺少属性值或 SKU 已被占用';
                }
            } else {
                $message = ($mode === 'clear')
                    ? sprintf('SKU 清除完成：清除 %d 个，跳过 %d 个', $active_count, $skipped)
                    : sprintf('SKU 生成完成：成功 %d 个，跳过 %d 个', $active_count, $skipped);
            }

            wp_send_json_success([
                'message' => $message,
                'results' => $results,
            ]);
        }

        /**
         * @param list<int> $allowed_variation_ids
         * @return array<int, string>|null
         */
        private static function parseCustomSkuMap($raw, array $allowed_variation_ids): ?array
        {
            if (is_string($raw)) {
                $decoded = json_decode(trim((string) wp_unslash($raw)), true);
            } elseif (is_array($raw)) {
                $decoded = $raw;
            } else {
                return null;
            }
            if (!is_array($decoded)) {
                return null;
            }

            $allowed_map = array_flip($allowed_variation_ids);
            $result = [];
            foreach ($decoded as $raw_id => $raw_sku) {
                $vid = absint($raw_id);
                if (!$vid || !isset($allowed_map[$vid])) {
                    continue;
                }
                if (!is_scalar($raw_sku) && $raw_sku !== null) {
                    return null;
                }
                $result[$vid] = trim(sanitize_text_field((string) ($raw_sku ?? '')));
            }

            return $result;
        }

        /** @return list<int> */
        private static function parseRequestedVariationIds($raw): array
        {
            if ($raw === null || $raw === '') {
                return [];
            }

            if (is_string($raw)) {
                $unslashed = trim((string) wp_unslash($raw));
                if ($unslashed === '') {
                    return [];
                }
                $decoded = json_decode($unslashed, true);
                $items = is_array($decoded) ? $decoded : explode(',', $unslashed);
            } elseif (is_array($raw)) {
                $items = $raw;
            } else {
                return [];
            }

            $ids = [];
            foreach ($items as $item) {
                $id = absint($item);
                if ($id > 0) {
                    $ids[$id] = $id;
                }
            }

            return array_values($ids);
        }

        private static function getVariationAttributeLabel(string $attr_name, string $attr_value): string
        {
            if (taxonomy_exists($attr_name)) {
                $term = get_term_by('slug', $attr_value, $attr_name);
                if ($term && !is_wp_error($term)) {
                    return $term->name;
                }
            }

            return $attr_value;
        }

        private static function sanitizeSkuSegment(string $value, string $separator = '-'): string
        {
            $slug = sanitize_title($value);
            if ($separator === '-') {
                return $slug;
            }
            return str_replace('-', $separator, $slug);
        }

        private static function abbreviateSkuAttribute(string $value, string $separator = '-'): string
        {
            $value = html_entity_decode($value, ENT_QUOTES, get_bloginfo('charset') ?: 'UTF-8');
            $parts = preg_split('/[&+\/|,，、;；]+/u', $value, -1, PREG_SPLIT_NO_EMPTY);
            $groups = [];

            foreach ($parts ?: [] as $part) {
                $words = preg_split('/[^\p{L}\p{N}]+/u', $part, -1, PREG_SPLIT_NO_EMPTY);
                $initials = [];

                foreach ($words ?: [] as $word) {
                    $initial = function_exists('mb_substr') ? mb_substr($word, 0, 1) : substr($word, 0, 1);
                    if ($initial !== '') {
                        $initials[] = sanitize_title($initial);
                    }
                }

                $group = implode('', array_filter($initials));
                if ($group !== '') {
                    $groups[] = $group;
                }
            }

            return implode($separator, $groups);
        }
    }
}

Oyiso_WC_Variation_Inline::init();

require_once __DIR__ . '/image-match.php';
require_once __DIR__ . '/bulk-images.php';
Oyiso_WC_Variation_Bulk_Images::init();
