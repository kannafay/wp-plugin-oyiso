<?php

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Variation_Split')) {
    final class Oyiso_WC_Variation_Split
    {
        private const OPTION_ENABLED = 'oyiso_wc_variation_split_enabled';
        private const OPTION_CONFIG = 'oyiso_wc_variation_split_options';
        private const AJAX_ACTION = 'oyiso_wc_variation_split';
        private const AJAX_PREVIEW_ACTION = 'oyiso_wc_variation_split_preview';
        private const NONCE_ACTION = 'oyiso_wc_variation_split_nonce';
        private const BULK_ACTION_KEY = 'oyiso_split_variations';

        private static ?array $settings_cache = null;

        public static function init(): void
        {
            if (!class_exists('WooCommerce') || !self::isEnabled()) {
                return;
            }

            add_filter('bulk_actions-edit-product', [__CLASS__, 'registerBulkAction']);
            add_action('admin_enqueue_scripts', [__CLASS__, 'enqueueAssets']);
            add_action('wp_ajax_' . self::AJAX_ACTION, [__CLASS__, 'ajaxSplitProduct']);
            add_action('wp_ajax_' . self::AJAX_PREVIEW_ACTION, [__CLASS__, 'ajaxPreviewProducts']);
        }

        public static function isEnabled(): bool
        {
            $options = get_option('oyiso', []);
            return !empty($options[self::OPTION_ENABLED]);
        }

        public static function getConfig(): array
        {
            if (self::$settings_cache !== null) {
                return self::$settings_cache;
            }

            $options = get_option('oyiso', []);
            $config = is_array($options[self::OPTION_CONFIG] ?? null) ? $options[self::OPTION_CONFIG] : [];
            $default_copy_fields = ['image', 'price', 'sku', 'gtin', 'stock', 'weight_dimensions', 'shipping_class', 'long_description', 'short_description', 'categories', 'tags', 'attributes', 'brand'];
            $copy_fields = array_key_exists('copy_fields', $config)
                ? (is_array($config['copy_fields']) ? $config['copy_fields'] : [])
                : $default_copy_fields;

            self::$settings_cache = [
                'naming_rule' => $config['naming_rule'] ?? '{parent} {attr}',
                'new_product_status' => $config['new_product_status'] ?? 'draft',
                'original_product_action' => $config['original_product_action'] ?? 'keep',
                'copy_fields' => $copy_fields,
            ];

            return self::$settings_cache;
        }

        public static function registerBulkAction(array $actions): array
        {
            $actions[self::BULK_ACTION_KEY] = '拆分变体为单品';
            return $actions;
        }


        public static function enqueueAssets(string $hook): void
        {
            if ($hook !== 'edit.php') {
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
                'oyiso-woocommerce-variation-split',
                plugins_url('assets/split.js', __FILE__),
                ['jquery', 'oyiso-wc-admin-modals'],
                (string) filemtime(__DIR__ . '/assets/split.js'),
                true
            );

            wp_localize_script('oyiso-woocommerce-variation-split', 'oyisoSplitConfig', [
                'nonce' => wp_create_nonce(self::AJAX_ACTION),
                'action' => self::AJAX_ACTION,
                'previewAction' => self::AJAX_PREVIEW_ACTION,
                'ajaxurl' => admin_url('admin-ajax.php'),
                'bulkActionKey' => self::BULK_ACTION_KEY,
            ]);
        }

        public static function ajaxPreviewProducts(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足'], 403);
            }

            $raw_ids = $_POST['product_ids'] ?? [];
            if (is_string($raw_ids)) {
                $decoded = json_decode(wp_unslash($raw_ids), true);
                $raw_ids = is_array($decoded) ? $decoded : [];
            }
            $product_ids = [];
            if (is_array($raw_ids)) {
                foreach ($raw_ids as $raw_id) {
                    $pid = absint($raw_id);
                    if ($pid > 0 && !in_array($pid, $product_ids, true)) {
                        $product_ids[] = $pid;
                        if (count($product_ids) >= 100) {
                            break;
                        }
                    }
                }
            }

            if (empty($product_ids)) {
                wp_send_json_error(['message' => '未提供有效的产品 ID']);
            }

            $config = self::getConfig();
            $copy_fields = $config['copy_fields'];
            $copy_sku = in_array('sku', $copy_fields, true);
            $copy_price = in_array('price', $copy_fields, true);
            $copy_image = in_array('image', $copy_fields, true);

            $post_type = get_post_type_object('product');
            $create_capability = $post_type->cap->create_posts ?? '';
            $publish_capability = $post_type->cap->publish_posts ?? '';
            $permission_error = '';

            if (!is_string($create_capability) || $create_capability === '' || !current_user_can($create_capability)) {
                $permission_error = '没有创建产品的权限。';
            } elseif (in_array($config['new_product_status'], ['publish', 'private', 'future'], true)
                && (!is_string($publish_capability) || $publish_capability === '' || !current_user_can($publish_capability))) {
                $permission_error = '没有发布产品的权限，请让管理员将新产品状态设为草稿。';
            }

            $products_data = [];
            $eligible_products = 0;
            $skipped_products = 0;
            $total_create = 0;
            $total_skip = 0;
            $seen_skus = [];

            foreach ($product_ids as $product_id) {
                $product = wc_get_product($product_id);
                $product_name = $product ? $product->get_name() : ('产品 #' . $product_id);

                if (!$product) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '产品不存在',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                if (!current_user_can('edit_post', $product_id)) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '无编辑权限',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                if (!$product->is_type('variable')) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '非可变产品',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                if ($config['original_product_action'] === 'trash' && !current_user_can('delete_post', $product_id)) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '无删除原产品权限',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                $variation_ids = array_values($product->get_children());
                if (empty($variation_ids)) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '暂无变体',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                $existing_map = self::findExistingSplitProducts($variation_ids);
                $parent_image_url = $copy_image && $product->get_image_id()
                    ? (string) (wp_get_attachment_image_url($product->get_image_id(), 'thumbnail') ?: '')
                    : '';

                $variation_rows = [];
                $product_create = 0;
                $product_skip = 0;

                foreach ($variation_ids as $variation_id) {
                    $variation = wc_get_product($variation_id);
                    if (!$variation || !($variation instanceof WC_Product_Variation)) {
                        continue;
                    }

                    $existing_id = $existing_map[$variation_id] ?? 0;
                    $already_split = $existing_id > 0;
                    $generated_name = self::generateName($product, $variation, $config['naming_rule']);

                    $sku = $copy_sku ? self::computeVariationSku($product, $variation) : '';
                    $sku_conflict = false;
                    if (!$already_split && $sku !== '') {
                        if (isset($seen_skus[$sku]) || wc_get_product_id_by_sku($sku)) {
                            $sku_conflict = true;
                        } else {
                            $seen_skus[$sku] = true;
                        }
                    }

                    $image_url = '';
                    if ($copy_image) {
                        $var_image_id = $variation->get_image_id();
                        if ($var_image_id) {
                            $image_url = (string) (wp_get_attachment_image_url($var_image_id, 'thumbnail') ?: '');
                        }
                        if ($image_url === '') {
                            $image_url = $parent_image_url;
                        }
                    }

                    $regular_price = '';
                    $sale_price = '';
                    if ($copy_price) {
                        $raw_regular = $variation->get_regular_price();
                        $raw_sale = $variation->get_sale_price();
                        if ($raw_regular !== '' && $raw_regular !== null) {
                            $regular_price = self::formatPlainPrice($raw_regular);
                        }
                        if ($raw_sale !== '' && $raw_sale !== null) {
                            $sale_price = self::formatPlainPrice($raw_sale);
                        }
                    }

                    $disabled_variation = $variation->get_status() !== 'publish';
                    $resolved_status = $disabled_variation ? 'draft' : $config['new_product_status'];

                    if ($already_split) {
                        $product_skip++;
                    } else {
                        $product_create++;
                    }

                    $variation_rows[] = [
                        'id' => $variation_id,
                        'name' => $generated_name,
                        'sku' => $sku,
                        'sku_conflict' => $sku_conflict,
                        'regular_price' => $regular_price,
                        'sale_price' => $sale_price,
                        'status' => $resolved_status,
                        'status_forced_draft' => $disabled_variation && $config['new_product_status'] !== 'draft',
                        'image_url' => $image_url,
                        'already_split' => $already_split,
                        'existing_product_id' => $existing_id,
                    ];
                }

                if (empty($variation_rows)) {
                    $skipped_products++;
                    $products_data[] = [
                        'id' => $product_id,
                        'name' => $product_name,
                        'eligible' => false,
                        'reason' => '暂无可用变体',
                        'create_count' => 0,
                        'skip_count' => 0,
                        'variations' => [],
                    ];
                    continue;
                }

                $eligible_products++;
                $total_create += $product_create;
                $total_skip += $product_skip;

                $products_data[] = [
                    'id' => $product_id,
                    'name' => $product_name,
                    'eligible' => true,
                    'reason' => '',
                    'create_count' => $product_create,
                    'skip_count' => $product_skip,
                    'variations' => $variation_rows,
                ];
            }

            wp_send_json_success([
                'config' => [
                    'naming_rule' => $config['naming_rule'],
                    'new_product_status' => $config['new_product_status'],
                    'original_product_action' => $config['original_product_action'],
                    'copy_sku' => $copy_sku,
                    'copy_price' => $copy_price,
                    'copy_image' => $copy_image,
                ],
                'permission_error' => $permission_error,
                'summary' => [
                    'total_products' => count($products_data),
                    'eligible_products' => $eligible_products,
                    'skipped_products' => $skipped_products,
                    'create_variations' => $total_create,
                    'skip_variations' => $total_skip,
                ],
                'products' => $products_data,
            ]);
        }

        private static function findExistingSplitProducts(array $variation_ids): array
        {
            $ids = array_values(array_filter(array_map('absint', $variation_ids)));
            if (empty($ids)) {
                return [];
            }

            global $wpdb;
            $placeholders = implode(',', array_fill(0, count($ids), '%d'));
            $sql = $wpdb->prepare(
                "SELECT pm.meta_value AS variation_id, MIN(p.ID) AS product_id
                 FROM {$wpdb->postmeta} pm
                 INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id
                 WHERE pm.meta_key = '_oyiso_split_from_variation'
                   AND pm.meta_value IN ({$placeholders})
                   AND p.post_type = 'product'
                   AND p.post_status IN ('publish', 'draft', 'pending', 'private')
                 GROUP BY pm.meta_value",
                ...$ids
            );

            $rows = $wpdb->get_results($sql);
            $map = [];
            if (is_array($rows)) {
                foreach ($rows as $row) {
                    $vid = absint($row->variation_id ?? 0);
                    $pid = absint($row->product_id ?? 0);
                    if ($vid > 0 && $pid > 0) {
                        $map[$vid] = $pid;
                    }
                }
            }
            return $map;
        }

        private static function computeVariationSku(WC_Product_Variable $parent, WC_Product_Variation $variation): string
        {
            $parent_sku = (string) get_post_meta($parent->get_id(), '_sku', true);
            $child_sku = (string) get_post_meta($variation->get_id(), '_sku', true);

            if (!$parent_sku && !$child_sku) {
                $pending_sku = '';
            } elseif ($parent_sku && !$child_sku) {
                $attr_slugs = [];
                foreach ($variation->get_attributes() as $attr_value) {
                    if ((string) $attr_value !== '') {
                        $attr_slugs[] = sanitize_title((string) $attr_value);
                    }
                }
                $pending_sku = $parent_sku . ($attr_slugs ? '-' . implode('-', $attr_slugs) : '');
            } elseif ($parent_sku && $child_sku) {
                $p = strtoupper($parent_sku);
                $c = strtoupper($child_sku);
                $pending_sku = str_starts_with($c, $p) ? $c : $p . '-' . $c;
            } else {
                $pending_sku = $child_sku;
            }

            return strtoupper(trim($pending_sku, '- '));
        }

        private static function formatPlainPrice($price): string
        {
            if ($price === '' || $price === null) {
                return '';
            }
            if (function_exists('wc_price')) {
                $formatted = wp_strip_all_tags(wc_price((float) $price));
                return trim(html_entity_decode($formatted, ENT_QUOTES, 'UTF-8'));
            }
            return (string) $price;
        }

        public static function ajaxSplitProduct(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $product_id = isset($_POST['product_id']) ? absint($_POST['product_id']) : 0;

            if (!$product_id) {
                wp_send_json_error(['message' => '产品 ID 无效']);
            }

            $product = wc_get_product($product_id);

            if (!$product || !$product->is_type('variable')) {
                wp_send_json_error(['message' => '产品 #' . $product_id . ' 不是可变产品']);
            }

            if (!current_user_can('edit_post', $product_id)) {
                wp_send_json_error(['message' => '没有修改此产品的权限。'], 403);
            }

            $config = self::getConfig();
            $post_type = get_post_type_object('product');
            $create_capability = $post_type->cap->create_posts ?? '';
            $publish_capability = $post_type->cap->publish_posts ?? '';

            // Validate every required operation before creating products or changing the source.
            if (!is_string($create_capability) || $create_capability === '' || !current_user_can($create_capability)) {
                wp_send_json_error(['message' => '没有创建产品的权限。'], 403);
            }
            if (in_array($config['new_product_status'], ['publish', 'private', 'future'], true)
                && (!is_string($publish_capability) || $publish_capability === '' || !current_user_can($publish_capability))) {
                wp_send_json_error(['message' => '没有发布产品的权限，请让管理员将新产品状态设为草稿。'], 403);
            }
            if ($config['original_product_action'] === 'trash' && !current_user_can('delete_post', $product_id)) {
                wp_send_json_error(['message' => '没有删除原产品的权限。'], 403);
            }

            $all_variations = $product->get_children();

            if (empty($all_variations)) {
                wp_send_json_error(['message' => '产品 #' . $product_id . ' 没有变体']);
            }

            $selected_variation_ids = null;
            if (array_key_exists('variation_ids', $_POST)) {
                $raw_vids = $_POST['variation_ids'];
                if (is_string($raw_vids)) {
                    $decoded_vids = json_decode(wp_unslash($raw_vids), true);
                    $raw_vids = is_array($decoded_vids) ? $decoded_vids : [];
                }
                $selected_variation_ids = [];
                if (is_array($raw_vids)) {
                    foreach ($raw_vids as $raw_vid) {
                        $vid = absint($raw_vid);
                        if ($vid > 0) {
                            $selected_variation_ids[$vid] = true;
                        }
                    }
                }
            }

            $variations = array_reverse($all_variations);
            $is_partial_selection = false;
            if ($selected_variation_ids !== null) {
                $variations = array_values(array_filter(
                    $variations,
                    static fn($vid) => isset($selected_variation_ids[(int) $vid])
                ));
                if (empty($variations)) {
                    wp_send_json_error(['message' => '未选择可拆分的变体']);
                }
                $is_partial_selection = count($variations) < count($all_variations);
            }

            $created = [];
            $errors = [];
            $used_skus = [];

            $skipped = 0;

            foreach ($variations as $variation_id) {
                try {
                    // 检查是否已拆分过该变体
                    $existing_posts = get_posts([
                        'post_type' => 'product',
                        'meta_key' => '_oyiso_split_from_variation',
                        'meta_value' => $variation_id,
                        'post_status' => ['publish', 'draft', 'pending', 'private'],
                        'fields' => 'ids',
                        'numberposts' => 1,
                    ]);

                    if (!empty($existing_posts)) {
                        $skipped++;
                        continue;
                    }

                    $variation = wc_get_product($variation_id);
                    if (!$variation) {
                        $errors[] = '变体 #' . $variation_id . ' 无法加载';
                        continue;
                    }

                    $result = self::createSimpleFromVariation($product, $variation, $config, $used_skus);
                    if (is_wp_error($result)) {
                        $errors[] = '变体 #' . $variation_id . ': ' . $result->get_error_message();
                    } else {
                        $created[] = $result;
                    }
                } catch (\Throwable $e) {
                    $errors[] = '变体 #' . $variation_id . ': ' . $e->getMessage();
                }
            }

            if (!empty($created) && function_exists('wc_update_product_lookup_tables_column')) {
                wc_update_product_lookup_tables_column('sku');
                wc_update_product_lookup_tables_column('global_unique_id');
            }

            // 仅在全部变体拆分成功且无失败项时才处理原产品；部分拆分或存在失败项时保留原产品
            $original_kept_for_partial = false;
            if ((!empty($created) || $skipped > 0) && $config['original_product_action'] !== 'keep') {
                $existing_all = self::findExistingSplitProducts($all_variations);
                if (!empty($errors) || count($existing_all) < count($all_variations)) {
                    $original_kept_for_partial = true;
                } else {
                    self::handleOriginalProduct($product, $config['original_product_action']);
                }
            }

            $result_message = sprintf(
                '产品「%s」拆分完成：成功 %d 个，跳过 %d 个，失败 %d 个',
                $product->get_name(),
                count($created),
                $skipped,
                count($errors)
            );
            if ($original_kept_for_partial) {
                $result_message .= '（仍有未拆分变体，原商品已保留）';
            }

            wp_send_json_success([
                'message' => $result_message,
                'created_ids' => $created,
                'errors' => $errors,
            ]);
        }

        private static function createSimpleFromVariation(
            WC_Product_Variable $parent,
            WC_Product_Variation $variation,
            array $config,
            array &$used_skus = []
        ): int|WP_Error {
            $copy_fields = $config['copy_fields'];
            $new_product = new WC_Product_Simple();

            // 命名
            $new_product->set_name(self::generateName($parent, $variation, $config['naming_rule']));

            // 状态（变体禁用时强制草稿，优先于设置）
            if ($variation->get_status() !== 'publish') {
                $new_product->set_status('draft');
            } else {
                $new_product->set_status($config['new_product_status']);
            }

            // 价格
            if (in_array('price', $copy_fields, true)) {
                $new_product->set_regular_price($variation->get_regular_price());
                $new_product->set_sale_price($variation->get_sale_price());
                if ($variation->get_date_on_sale_from()) {
                    $new_product->set_date_on_sale_from($variation->get_date_on_sale_from());
                }
                if ($variation->get_date_on_sale_to()) {
                    $new_product->set_date_on_sale_to($variation->get_date_on_sale_to());
                }
            }

            // 延迟写入变量
            $pending_sku = '';
            $pending_gtin = '';

            // SKU（延迟到保存后通过 post_meta 写入，绕过 WC 唯一性验证）
            if (in_array('sku', $copy_fields, true)) {
                $pending_sku = self::computeVariationSku($parent, $variation);
            }

            // GTIN（延迟到保存后通过 post_meta 写入，避免 WC 9.2+ 在源变体尚未移除前触发唯一性冲突异常）
            if (in_array('gtin', $copy_fields, true)) {
                if (method_exists($variation, 'get_global_unique_id')) {
                    $gtin = (string) $variation->get_global_unique_id();
                } else {
                    $gtin = (string) get_post_meta($variation->get_id(), '_gtin', true);
                }
                if ($gtin !== '') {
                    $pending_gtin = $gtin;
                }
            }

            // 库存（父级统一管理库存时 get_manage_stock() 返回 'parent'，需归一化为 true 以保留库存数量）
            if (in_array('stock', $copy_fields, true)) {
                $manage_stock = $variation->get_manage_stock();
                $new_product->set_manage_stock($manage_stock === true || $manage_stock === 'parent');
                $new_product->set_stock_quantity($variation->get_stock_quantity());
                $new_product->set_stock_status($variation->get_stock_status());
                $new_product->set_backorders($variation->get_backorders());
            }

            // 重量与尺寸（变体优先，无则取父产品）
            if (in_array('weight_dimensions', $copy_fields, true)) {
                $new_product->set_weight($variation->get_weight() ?: $parent->get_weight());
                $new_product->set_length($variation->get_length() ?: $parent->get_length());
                $new_product->set_width($variation->get_width() ?: $parent->get_width());
                $new_product->set_height($variation->get_height() ?: $parent->get_height());
            }

            // 变体图片
            if (in_array('image', $copy_fields, true)) {
                $image_id = $variation->get_image_id();
                if ($image_id) {
                    $new_product->set_image_id($image_id);
                } else {
                    // 回退到父产品主图
                    $parent_image = $parent->get_image_id();
                    if ($parent_image) {
                        $new_product->set_image_id($parent_image);
                    }
                }
            }

            // 父产品图库
            if (in_array('gallery', $copy_fields, true)) {
                $gallery_ids = $parent->get_gallery_image_ids();
                if (!empty($gallery_ids)) {
                    $new_product->set_gallery_image_ids($gallery_ids);
                }
            }

            // 产品长描述
            if (in_array('long_description', $copy_fields, true)) {
                $new_product->set_description($parent->get_description());
            }

            // 产品短描述
            if (in_array('short_description', $copy_fields, true)) {
                $new_product->set_short_description($parent->get_short_description());
            }

            // 分类
            if (in_array('categories', $copy_fields, true)) {
                $new_product->set_category_ids($parent->get_category_ids());
            }

            // 标签
            if (in_array('tags', $copy_fields, true)) {
                $new_product->set_tag_ids($parent->get_tag_ids());
            }

            // 属性（复制父产品所有属性，用于变体的属性只保留当前值）
            if (in_array('attributes', $copy_fields, true)) {
                $variation_attrs = $variation->get_attributes();
                $parent_attrs = $parent->get_attributes();
                $new_attrs = [];

                foreach ($parent_attrs as $attr_name => $parent_attr) {
                    $new_attr = new WC_Product_Attribute();
                    $new_attr->set_id($parent_attr->get_id());
                    $new_attr->set_name($parent_attr->get_name());
                    $new_attr->set_visible($parent_attr->get_visible());
                    $new_attr->set_variation(false);

                    if ($parent_attr->get_variation() && isset($variation_attrs[$attr_name]) && (string) $variation_attrs[$attr_name] !== '') {
                        // 用于变体的属性 → 只保留当前变体的值
                        $attr_value = (string) $variation_attrs[$attr_name];
                        if ($parent_attr->get_id() > 0) {
                            // 分类法属性：slug → term ID
                            $term = get_term_by('slug', $attr_value, $parent_attr->get_name());
                            $new_attr->set_options($term ? [$term->term_id] : [$attr_value]);
                        } else {
                            // 自定义属性：直接使用原始值
                            $new_attr->set_options([$attr_value]);
                        }
                    } else {
                        // 非变体属性 → 保留全部值
                        $new_attr->set_options($parent_attr->get_options());
                    }

                    $new_attrs[] = $new_attr;
                }

                if (!empty($new_attrs)) {
                    $new_product->set_attributes($new_attrs);
                }
            }

            // 运费类
            if (in_array('shipping_class', $copy_fields, true)) {
                $shipping_class_id = $variation->get_shipping_class_id();
                if (!$shipping_class_id) {
                    $shipping_class_id = $parent->get_shipping_class_id();
                }
                if ($shipping_class_id) {
                    $new_product->set_shipping_class_id($shipping_class_id);
                }
            }

            // ---- 以下为默认复制（不受选项控制） ----

            // 税务（变体优先）
            $tax_class = $variation->get_tax_class();
            $new_product->set_tax_class($tax_class !== '' ? $tax_class : $parent->get_tax_class());
            $new_product->set_tax_status($parent->get_tax_status());

            // 目录可见性
            $new_product->set_catalog_visibility($parent->get_catalog_visibility());

            // 允许评论
            $new_product->set_reviews_allowed($parent->get_reviews_allowed());

            // 购买备注
            $purchase_note = $parent->get_purchase_note();
            if ($purchase_note) {
                $new_product->set_purchase_note($purchase_note);
            }

            // 单独销售
            $new_product->set_sold_individually($parent->get_sold_individually());

            // 虚拟 / 可下载
            $new_product->set_virtual($variation->get_virtual());
            if ($variation->get_downloadable()) {
                $new_product->set_downloadable(true);
                $new_product->set_downloads($variation->get_downloads());
                $new_product->set_download_limit($variation->get_download_limit());
                $new_product->set_download_expiry($variation->get_download_expiry());
            }

            // 菜单排序
            $new_product->set_menu_order($parent->get_menu_order());

            // 保存（不含 SKU）
            $new_id = $new_product->save();

            if (!$new_id) {
                return new WP_Error('save_failed', '保存产品失败');
            }

            // 写入 SKU，冲突（含同批次内冲突）则追加随机后缀
            if ($pending_sku !== '') {
                $sku_to_set = $pending_sku;
                $attempts = 0;
                while ((isset($used_skus[strtoupper($sku_to_set)]) || wc_get_product_id_by_sku($sku_to_set)) && $attempts < 20) {
                    $sku_to_set = $pending_sku . '-' . strtoupper(wp_generate_password(4, false));
                    $attempts++;
                }
                $used_skus[strtoupper($sku_to_set)] = true;
                update_post_meta($new_id, '_sku', $sku_to_set);
            }

            // GTIN 回退写入（旧版 WC 无 set_global_unique_id 方法时）
            if (!empty($pending_gtin)) {
                update_post_meta($new_id, '_global_unique_id', $pending_gtin);
            }

            // 品牌（兼容常见品牌分类法）
            if (in_array('brand', $copy_fields, true)) {
                $brand_taxonomies = ['product_brand', 'pwb-brand', 'yith_product_brand'];
                foreach ($brand_taxonomies as $tax) {
                    if (taxonomy_exists($tax)) {
                        $terms = wp_get_object_terms($parent->get_id(), $tax, ['fields' => 'ids']);
                        if (!empty($terms) && !is_wp_error($terms)) {
                            wp_set_object_terms($new_id, $terms, $tax);
                            break;
                        }
                    }
                }
            }

            // 适配 Woodmart 主题：复制父产品的主题附加设置
            if (in_array('woodmart', $copy_fields, true)) {
                global $wpdb;
                $parent_id = $parent->get_id();
                $woodmart_metas = $wpdb->get_results($wpdb->prepare(
                    "SELECT meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key LIKE %s",
                    $parent_id,
                    $wpdb->esc_like('_woodmart_') . '%'
                ));
                if ($woodmart_metas) {
                    foreach ($woodmart_metas as $meta) {
                        $val = is_string($meta->meta_value) && is_serialized($meta->meta_value)
                            ? @unserialize($meta->meta_value, ['allowed_classes' => false])
                            : $meta->meta_value;
                        update_post_meta($new_id, $meta->meta_key, $val);
                    }
                }
            }

            // 适配 SEOPress：复制父产品的 SEO 标题和描述
            if (in_array('seopress', $copy_fields, true)) {
                $seopress_title = get_post_meta($parent->get_id(), '_seopress_titles_title', true);
                if ($seopress_title) {
                    update_post_meta($new_id, '_seopress_titles_title', $seopress_title);
                }
                
                $seopress_desc = get_post_meta($parent->get_id(), '_seopress_titles_desc', true);
                if ($seopress_desc) {
                    update_post_meta($new_id, '_seopress_titles_desc', $seopress_desc);
                }
            }

            // 标记来源
            update_post_meta($new_id, '_oyiso_split_from_parent', $parent->get_id());
            update_post_meta($new_id, '_oyiso_split_from_variation', $variation->get_id());

            return $new_id;
        }

        private static function generateName(
            WC_Product_Variable $parent,
            WC_Product_Variation $variation,
            string $template
        ): string {
            $parent_name = $parent->get_name();
            $attrs = $variation->get_attributes();
            $attr_labels = [];

            foreach ($attrs as $attr_name => $attr_value) {
                if ((string) $attr_value === '') {
                    continue;
                }
                if (taxonomy_exists($attr_name)) {
                    $term = get_term_by('slug', $attr_value, $attr_name);
                    $attr_labels[] = $term ? $term->name : $attr_value;
                } else {
                    $attr_labels[] = $attr_value;
                }
            }

            $attr_string = implode(' / ', $attr_labels);
            $sku = $variation->get_sku() ?: '';
            $variation_id = (string) $variation->get_id();

            $name = str_replace(
                ['{parent}', '{attr}', '{sku}', '{id}'],
                [$parent_name, $attr_string, $sku, $variation_id],
                $template
            );

            // 清理多余的分隔符（当占位符为空时）
            $name = preg_replace('/\s*-\s*-\s*/', ' - ', $name);
            $name = preg_replace('/\s*-\s*$/', '', $name);
            $name = preg_replace('/^\s*-\s*/', '', $name);

            return trim($name) ?: $parent_name;
        }

        private static function handleOriginalProduct(WC_Product_Variable $product, string $action): void
        {
            switch ($action) {
                case 'draft':
                    $product->set_status('draft');
                    $product->save();
                    break;
                case 'trash':
                    wp_trash_post($product->get_id());
                    break;
                case 'keep':
                default:
                    break;
            }
        }
    }
}

Oyiso_WC_Variation_Split::init();
