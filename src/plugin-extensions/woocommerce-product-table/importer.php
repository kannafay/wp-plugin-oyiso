<?php

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Product_Table_Importer')) {
    final class Oyiso_WC_Product_Table_Importer
    {
        private const SOURCE_URL_META = '_oyiso_import_source_url';
        private const MAX_CSV_VARIATIONS = 100;
        private const VALID_POST_STATUSES = ['publish', 'draft', 'pending', 'private'];
        private const BRAND_TAXONOMIES = [
            'product_brand',
            'brand',
            'pwb-brand',
            'yith_product_brand',
            'berocket_brand',
        ];

        /**
         * Export full structured product data (simple + variable + attributes + variations + images)
         * suitable for lossless JSON re-import.
         *
         * @param int[] $product_ids Optional explicit product IDs.
         * @return array<string, mixed>
         */
        public static function buildJsonExport(array $product_ids = [], bool $is_admin = false): array
        {
            $products = [];

            if (!Oyiso_WC_Product_Table::isWooCommerceAvailable()) {
                return [
                    'schema' => 'oyiso-wc-products/v1',
                    'exported_at' => current_time('c'),
                    'site_name' => get_bloginfo('name'),
                    'site_url' => home_url('/'),
                    'products' => [],
                ];
            }

            $ids = array_values(array_unique(array_filter(array_map('absint', $product_ids))));
            if ($ids === []) {
                $rows = Oyiso_WC_Product_Table::getRows();
                $ids = array_values(array_filter(array_map(static fn(array $r): int => (int) ($r['product_id'] ?? 0), $rows)));
            }

            $allowed_statuses = $is_admin ? ['publish', 'draft', 'pending', 'private', 'future'] : ['publish'];

            foreach ($ids as $product_id) {
                $status = (string) get_post_status($product_id);
                if (!in_array($status, $allowed_statuses, true)) {
                    continue;
                }
                if (!$is_admin && post_password_required($product_id)) {
                    continue;
                }

                $product = wc_get_product($product_id);
                if (!$product || $product->get_type() === 'variation') {
                    continue;
                }

                $products[] = self::serializeProduct($product, $is_admin);
            }

            return [
                'schema' => 'oyiso-wc-products/v1',
                'exported_at' => current_time('c'),
                'site_name' => get_bloginfo('name'),
                'site_url' => home_url('/'),
                'products' => $products,
            ];
        }

        /**
         * Import a single normalized product item.
         *
         * @param array<string, mixed> $item
         * @param array<string, mixed> $options
         * @return array<string, mixed>
         */
        public static function importSingle(array $item, array $options = []): array
        {
            if (!Oyiso_WC_Product_Table::isWooCommerceAvailable()) {
                return [
                    'status' => 'error',
                    'message' => '未检测到 WooCommerce，无法导入商品。',
                ];
            }

            $name = trim(sanitize_text_field((string) ($item['name'] ?? '')));
            if ($name === '') {
                return [
                    'status' => 'error',
                    'message' => '缺少商品名称。',
                ];
            }

            $conflict_mode = in_array((string) ($options['conflict_mode'] ?? 'update'), ['update', 'skip', 'create'], true)
                ? (string) $options['conflict_mode']
                : 'update';
            $default_status = in_array((string) ($options['default_status'] ?? 'draft'), self::VALID_POST_STATUSES, true)
                ? (string) $options['default_status']
                : 'draft';
            $import_images = !array_key_exists('import_images', $options) || !empty($options['import_images']);

            $sku = trim(sanitize_text_field((string) ($item['sku'] ?? '')));
            $type = self::normalizeProductType((string) ($item['type'] ?? 'simple'), $item);

            $matched_id = self::findExistingProductId($sku, $name);
            if ($matched_id > 0 && $conflict_mode === 'skip') {
                return [
                    'status' => 'skipped',
                    'product_id' => $matched_id,
                    'name' => $name,
                    'message' => '已跳过重复商品 #' . $matched_id,
                ];
            }

            $is_update = $matched_id > 0 && $conflict_mode === 'update';
            $warnings = [];

            try {
                if ($is_update) {
                    $existing = wc_get_product($matched_id);
                    if (!$existing) {
                        $is_update = false;
                        $product = self::createProductInstance($type);
                    } elseif ($existing->get_type() !== $type && in_array($type, ['simple', 'variable'], true)) {
                        wp_set_object_terms($matched_id, $type, 'product_type');
                        wc_delete_product_transients($matched_id);
                        $product = $type === 'variable' ? new WC_Product_Variable($matched_id) : new WC_Product_Simple($matched_id);
                    } else {
                        $product = $existing;
                    }
                } else {
                    $product = self::createProductInstance($type);
                }

                $product->set_name($name);

                if (!empty($item['slug'])) {
                    $slug = sanitize_title((string) $item['slug']);
                    if ($slug !== '') {
                        $product->set_slug($slug);
                    }
                }

                $item_status = self::normalizePostStatus((string) ($item['status'] ?? ''));
                if ($is_update) {
                    if ($item_status !== '') {
                        $product->set_status($item_status);
                    }
                } else {
                    $product->set_status($item_status !== '' ? $item_status : $default_status);
                }

                if (array_key_exists('description', $item) && $item['description'] !== null) {
                    $product->set_description(wp_kses_post((string) $item['description']));
                }
                if (array_key_exists('short_description', $item) && $item['short_description'] !== null) {
                    $product->set_short_description(wp_kses_post((string) $item['short_description']));
                }

                if ($sku !== '') {
                    $sku_owner = wc_get_product_id_by_sku($sku);
                    if (!$sku_owner || ($is_update && (int) $sku_owner === (int) $product->get_id())) {
                        $product->set_sku($sku);
                    } else {
                        $warnings[] = sprintf('SKU "%s" 已被商品 #%d 占用，已跳过 SKU 写入', $sku, (int) $sku_owner);
                    }
                }

                $stock_status = self::normalizeStockStatus((string) ($item['stock_status'] ?? ''));
                if ($stock_status !== '') {
                    $product->set_stock_status($stock_status);
                } elseif (!$is_update) {
                    $product->set_stock_status('instock');
                }

                if (array_key_exists('manage_stock', $item) && $item['manage_stock'] !== null && $item['manage_stock'] !== '') {
                    $manage = filter_var($item['manage_stock'], FILTER_VALIDATE_BOOLEAN);
                    $product->set_manage_stock($manage);
                    if ($manage && isset($item['stock_quantity']) && $item['stock_quantity'] !== '' && is_numeric($item['stock_quantity'])) {
                        $product->set_stock_quantity((int) $item['stock_quantity']);
                    }
                }

                if ($type !== 'variable') {
                    $regular = array_key_exists('regular_price', $item) ? self::normalizePrice($item['regular_price']) : null;
                    $sale = array_key_exists('sale_price', $item) ? self::normalizePrice($item['sale_price']) : null;
                    if ($regular !== null) {
                        $product->set_regular_price($regular);
                    }
                    if ($sale !== null) {
                        $effectiveRegular = $regular !== null ? $regular : (string) $product->get_regular_price('edit');
                        if ($sale !== '' && $effectiveRegular !== '' && (float) $sale >= (float) $effectiveRegular) {
                            $warnings[] = '销售价不低于常规价，已忽略销售价';
                        } else {
                            $product->set_sale_price($sale);
                        }
                    }
                }

                // Attributes (prepared before save so variable products have attributes registered)
                $raw_attributes = self::extractAttributes($item, $type === 'variable');
                $attr_map = [];
                if (!empty($raw_attributes)) {
                    [$wc_attributes, $attr_map] = self::buildProductAttributes($raw_attributes, $type === 'variable');
                    if (!empty($wc_attributes)) {
                        $product->set_attributes($wc_attributes);
                    }
                }

                if ($type === 'variable' && !empty($item['default_attributes']) && is_array($item['default_attributes'])) {
                    $defaults = [];
                    $charset = get_bloginfo('charset');
                    $charset = is_string($charset) && $charset !== '' ? $charset : 'UTF-8';
                    foreach ($item['default_attributes'] as $k => $v) {
                        $key = sanitize_title((string) $k);
                        $rawVal = (string) $v;
                        $val = ($key !== '' && (taxonomy_exists($key) || taxonomy_exists(rawurldecode($key))))
                            ? sanitize_title($rawVal)
                            : trim(wp_strip_all_tags(html_entity_decode($rawVal, ENT_QUOTES, $charset)));
                        if ($key !== '' && $val !== '') {
                            $defaults[$key] = $val;
                        }
                    }
                    if (!empty($defaults)) {
                        $product->set_default_attributes($defaults);
                    }
                }

                // Cover & Gallery images
                if ($import_images) {
                    $cover_url = trim((string) ($item['cover_url'] ?? ''));
                    if ($cover_url !== '') {
                        $cover_id = self::resolveOrSideloadImage($cover_url, $warnings);
                        if ($cover_id > 0) {
                            $product->set_image_id($cover_id);
                        }
                    }

                    if (!empty($item['gallery_urls']) && is_array($item['gallery_urls'])) {
                        $gallery_ids = [];
                        foreach ($item['gallery_urls'] as $gurl) {
                            $gurl = trim((string) $gurl);
                            if ($gurl === '') {
                                continue;
                            }
                            $gid = self::resolveOrSideloadImage($gurl, $warnings);
                            if ($gid > 0) {
                                $gallery_ids[] = $gid;
                            }
                        }
                        if (!empty($gallery_ids)) {
                            $product->set_gallery_image_ids(array_values(array_unique($gallery_ids)));
                        }
                    }
                }

                $product_id = (int) $product->save();
                if ($product_id <= 0) {
                    return [
                        'status' => 'error',
                        'name' => $name,
                        'message' => '保存商品失败。',
                    ];
                }

                // Taxonomies: Categories, Tags, Brands
                self::assignTerms($product_id, 'product_cat', self::extractTermList($item['categories'] ?? []));
                self::assignTerms($product_id, 'product_tag', self::extractTermList($item['tags'] ?? []));

                $brand_list = self::extractTermList($item['brands'] ?? ($item['brand'] ?? []));
                if (!empty($brand_list)) {
                    $brand_taxonomy = self::resolveBrandTaxonomy();
                    if ($brand_taxonomy !== '') {
                        self::assignTerms($product_id, $brand_taxonomy, $brand_list);
                    }
                }

                // Variable product variations
                $variation_count = 0;
                if ($type === 'variable') {
                    $variations_input = is_array($item['variations'] ?? null) ? $item['variations'] : [];
                    if (empty($variations_input) && !empty($raw_attributes)) {
                        $variations_input = self::synthesizeVariationsFromAttributes($raw_attributes, $item);
                    }
                    if (!empty($variations_input)) {
                        $variation_count = self::syncVariations($product_id, $variations_input, $attr_map, $import_images, $warnings);
                    }
                    WC_Product_Variable::sync($product_id);
                }

                wc_delete_product_transients($product_id);

                return [
                    'status' => $is_update ? 'updated' : 'created',
                    'product_id' => $product_id,
                    'name' => $name,
                    'variation_count' => $variation_count,
                    'warnings' => $warnings,
                    'message' => $is_update
                        ? ('已更新 #' . $product_id . ($variation_count > 0 ? "（{$variation_count} 个变体）" : ''))
                        : ('已创建 #' . $product_id . ($variation_count > 0 ? "（{$variation_count} 个变体）" : '')),
                ];
            } catch (Throwable $e) {
                return [
                    'status' => 'error',
                    'name' => $name,
                    'message' => $e->getMessage() ?: '导入过程中发生异常。',
                ];
            }
        }

        private static function serializeProduct($product, bool $is_admin): array
        {
            $product_id = (int) $product->get_id();
            $type = (string) $product->get_type();
            $cover_id = (int) $product->get_image_id();
            $cover_url = $cover_id > 0 ? self::getFullAttachmentUrl($cover_id) : '';

            $gallery_urls = [];
            foreach ((array) $product->get_gallery_image_ids() as $gid) {
                $url = self::getFullAttachmentUrl((int) $gid);
                if ($url !== '') {
                    $gallery_urls[] = $url;
                }
            }

            $attributes = [];
            foreach ((array) $product->get_attributes() as $attr) {
                if (!is_object($attr) || !method_exists($attr, 'get_name')) {
                    continue;
                }
                $attr_name = (string) $attr->get_name();
                $is_tax = method_exists($attr, 'is_taxonomy') && $attr->is_taxonomy();
                $label = function_exists('wc_attribute_label') ? (string) wc_attribute_label($attr_name, $product) : $attr_name;
                $options = [];
                if ($is_tax) {
                    $terms = wc_get_product_terms($product_id, $attr_name, ['fields' => 'names']);
                    if (is_array($terms)) {
                        $options = array_values(array_filter(array_map('trim', array_map('strval', $terms))));
                    }
                } else {
                    $options = array_values(array_filter(array_map('trim', array_map('strval', (array) $attr->get_options()))));
                }

                $attributes[] = [
                    'name' => $attr_name,
                    'label' => $label,
                    'options' => $options,
                    'visible' => method_exists($attr, 'get_visible') ? (bool) $attr->get_visible() : true,
                    'variation' => method_exists($attr, 'get_variation') ? (bool) $attr->get_variation() : false,
                    'is_taxonomy' => $is_tax,
                ];
            }

            $variations = [];
            if ($type === 'variable' && method_exists($product, 'get_children')) {
                foreach ((array) $product->get_children() as $child_id) {
                    $variation = wc_get_product((int) $child_id);
                    if (!$variation || !$variation->is_type('variation')) {
                        continue;
                    }
                    $var_status = (string) $variation->get_status();
                    if (!$is_admin && $var_status !== 'publish') {
                        continue;
                    }
                    $var_attrs = [];
                    foreach ((array) $variation->get_attributes() as $akey => $aval) {
                        $val_str = (string) $aval;
                        if ($val_str !== '' && taxonomy_exists($akey)) {
                            $term = get_term_by('slug', $val_str, $akey);
                            if ($term instanceof WP_Term) {
                                $val_str = (string) $term->name;
                            }
                        }
                        $var_attrs[$akey] = $val_str;
                    }

                    $var_img_id = (int) $variation->get_image_id('edit');
                    $variations[] = [
                        'id' => (int) $variation->get_id(),
                        'sku' => trim((string) $variation->get_sku('edit')),
                        'regular_price' => (string) $variation->get_regular_price('edit'),
                        'sale_price' => (string) $variation->get_sale_price('edit'),
                        'stock_status' => (string) $variation->get_stock_status('edit'),
                        'manage_stock' => (bool) $variation->get_manage_stock('edit'),
                        'stock_quantity' => $variation->get_manage_stock('edit') ? $variation->get_stock_quantity('edit') : null,
                        'enabled' => $var_status === 'publish',
                        'menu_order' => (int) $variation->get_menu_order('edit'),
                        'cover_url' => $var_img_id > 0 ? self::getFullAttachmentUrl($var_img_id) : '',
                        'attributes' => $var_attrs,
                    ];
                }
            }

            $brand_terms = [];
            $brand_tax = self::resolveBrandTaxonomyForProduct($product_id);
            if ($brand_tax !== '') {
                $brand_terms = self::getTermNames($product_id, $brand_tax);
            }

            $entry = [
                'id' => $product_id,
                'name' => (string) $product->get_name(),
                'slug' => (string) $product->get_slug(),
                'type' => $type,
                'sku' => trim((string) $product->get_sku()),
                'regular_price' => $type === 'variable' ? '' : (string) $product->get_regular_price(),
                'sale_price' => $type === 'variable' ? '' : (string) $product->get_sale_price(),
                'stock_status' => (string) $product->get_stock_status(),
                'manage_stock' => (bool) $product->get_manage_stock(),
                'stock_quantity' => $product->get_manage_stock() ? $product->get_stock_quantity() : null,
                'short_description' => (string) $product->get_short_description(),
                'description' => (string) $product->get_description(),
                'cover_url' => $cover_url,
                'gallery_urls' => $gallery_urls,
                'categories' => self::getTermNames($product_id, 'product_cat'),
                'tags' => self::getTermNames($product_id, 'product_tag'),
                'brands' => $brand_terms,
                'attributes' => $attributes,
            ];

            if ($is_admin) {
                $entry['status'] = (string) get_post_status($product_id);
            }
            if ($type === 'variable') {
                $entry['default_attributes'] = (array) $product->get_default_attributes();
                $entry['variations'] = $variations;
            }

            return $entry;
        }

        private static function getFullAttachmentUrl(int $attachment_id): string
        {
            if ($attachment_id <= 0) {
                return '';
            }
            if (function_exists('wp_get_original_image_url')) {
                $url = (string) wp_get_original_image_url($attachment_id);
                if ($url !== '') {
                    return $url;
                }
            }
            return (string) wp_get_attachment_image_url($attachment_id, 'full');
        }

        private static function getTermNames(int $product_id, string $taxonomy): array
        {
            if (!taxonomy_exists($taxonomy)) {
                return [];
            }
            $terms = wp_get_post_terms($product_id, $taxonomy, ['fields' => 'names']);
            if (is_wp_error($terms) || !is_array($terms)) {
                return [];
            }
            return array_values(array_filter(array_map('trim', array_map('strval', $terms))));
        }

        private static function resolveBrandTaxonomyForProduct(int $product_id): string
        {
            foreach (self::BRAND_TAXONOMIES as $taxonomy) {
                if (taxonomy_exists($taxonomy)) {
                    $terms = wp_get_post_terms($product_id, $taxonomy, ['fields' => 'ids']);
                    if (!is_wp_error($terms) && !empty($terms)) {
                        return $taxonomy;
                    }
                }
            }
            return '';
        }

        private static function resolveBrandTaxonomy(): string
        {
            foreach (self::BRAND_TAXONOMIES as $taxonomy) {
                if (taxonomy_exists($taxonomy)) {
                    return $taxonomy;
                }
            }
            return '';
        }

        private static function normalizeProductType(string $raw, array $item): string
        {
            $normalized = strtolower(trim($raw));
            if (in_array($normalized, ['variable', '可变产品', '可变商品'], true)) {
                return 'variable';
            }
            if (in_array($normalized, ['grouped', '组合产品', '组合商品'], true)) {
                return 'grouped';
            }
            if (in_array($normalized, ['external', '外部产品', '外部商品'], true)) {
                return 'external';
            }
            if (!empty($item['variations']) && is_array($item['variations'])) {
                return 'variable';
            }
            return 'simple';
        }

        private static function normalizePostStatus(string $raw): string
        {
            $val = strtolower(trim($raw));
            $map = [
                'publish' => 'publish',
                '已发布' => 'publish',
                '发布' => 'publish',
                'draft' => 'draft',
                '草稿' => 'draft',
                'pending' => 'pending',
                '待审' => 'pending',
                '待审核' => 'pending',
                'private' => 'private',
                '私密' => 'private',
            ];
            return $map[$val] ?? '';
        }

        private static function normalizeStockStatus(string $raw): string
        {
            $val = strtolower(trim($raw));
            $map = [
                'instock' => 'instock',
                'in stock' => 'instock',
                '有货' => 'instock',
                'outofstock' => 'outofstock',
                'out of stock' => 'outofstock',
                '缺货' => 'outofstock',
                '无货' => 'outofstock',
                'onbackorder' => 'onbackorder',
                'on backorder' => 'onbackorder',
                '预售' => 'onbackorder',
            ];
            return $map[$val] ?? '';
        }

        private static function normalizePrice($raw): ?string
        {
            if ($raw === null) {
                return null;
            }
            $str = trim((string) $raw);
            if ($str === '' || $str === '-') {
                return '';
            }
            // Take first amount from a range (e.g. "1,299.00 - 1,899.00" or "12,00 zł - 18,00 zł")
            $firstSegment = preg_split('/\s*[-–—~]\s*/u', $str, 2);
            $segment = is_array($firstSegment) && isset($firstSegment[0]) ? $firstSegment[0] : $str;
            // Remove internal thousand-grouping spaces (e.g. "1 299,50 zł" -> "1299,50 zł")
            $compact = (string) preg_replace('/(?<=\d)[\s\x{00A0}\x{202F}]+(?=\d{3}(?!\d))/u', '', $segment);
            if (!preg_match('/\d[\d.,]*/', $compact, $m)) {
                return null;
            }
            $token = rtrim($m[0], '.,');
            if ($token === '') {
                return null;
            }
            $hasComma = str_contains($token, ',');
            $hasDot = str_contains($token, '.');
            if ($hasComma && $hasDot) {
                $lastComma = strrpos($token, ',');
                $lastDot = strrpos($token, '.');
                if ($lastComma > $lastDot) {
                    // European: 1.299,50 -> 1299.50
                    $normalized = str_replace('.', '', $token);
                    $normalized = str_replace(',', '.', $normalized);
                } else {
                    // US/UK: 1,299.50 -> 1299.50
                    $normalized = str_replace(',', '', $token);
                }
            } elseif ($hasComma) {
                if (substr_count($token, ',') > 1) {
                    // Multiple commas: 1,234,567 -> 1234567
                    $normalized = str_replace(',', '', $token);
                } elseif (preg_match('/^[1-9]\d{0,2},\d{3}$/', $token)) {
                    // Single thousands comma: 1,299 -> 1299
                    $normalized = str_replace(',', '', $token);
                } else {
                    // European decimal comma: 69,00 or 0,125 -> 69.00 / 0.125
                    $normalized = str_replace(',', '.', $token);
                }
            } elseif ($hasDot && substr_count($token, '.') > 1) {
                // Multiple dots: 1.234.567 -> 1234567
                $normalized = str_replace('.', '', $token);
            } else {
                $normalized = $token;
            }

            return preg_match('/^\d+(?:\.\d+)?$/', $normalized) ? $normalized : null;
        }

        private static function findExistingProductId(string $sku, string $name): int
        {
            if ($sku !== '') {
                $by_sku = (int) wc_get_product_id_by_sku($sku);
                if ($by_sku > 0) {
                    $post = get_post($by_sku);
                    if ($post instanceof WP_Post && $post->post_type === 'product' && $post->post_status !== 'trash') {
                        return $by_sku;
                    }
                }
            }

            if ($name !== '') {
                global $wpdb;
                if (isset($wpdb)) {
                    $found = (int) $wpdb->get_var($wpdb->prepare(
                        "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status IN ('publish','draft','pending','private','future') AND post_title = %s ORDER BY ID ASC LIMIT 1",
                        $name
                    ));
                    if ($found > 0) {
                        return $found;
                    }
                }
            }

            return 0;
        }

        private static function createProductInstance(string $type)
        {
            if ($type === 'variable') {
                return new WC_Product_Variable();
            }
            if ($type === 'grouped') {
                return new WC_Product_Grouped();
            }
            if ($type === 'external') {
                return new WC_Product_External();
            }
            return new WC_Product_Simple();
        }

        private static function extractTermList($raw): array
        {
            if (is_array($raw)) {
                return array_values(array_filter(array_map('trim', array_map('strval', $raw))));
            }
            $str = trim((string) $raw);
            if ($str === '' || $str === '-') {
                return [];
            }
            $parts = preg_split('/[;；,|]+/u', $str);
            return array_values(array_filter(array_map('trim', is_array($parts) ? $parts : [])));
        }

        private static function assignTerms(int $product_id, string $taxonomy, array $names): void
        {
            if (empty($names) || !taxonomy_exists($taxonomy)) {
                return;
            }
            $term_ids = [];
            foreach ($names as $term_name) {
                $term_name = sanitize_text_field($term_name);
                if ($term_name === '') {
                    continue;
                }
                $existing = term_exists($term_name, $taxonomy);
                if ($existing) {
                    $term_ids[] = (int) (is_array($existing) ? $existing['term_id'] : $existing);
                } else {
                    $created = wp_insert_term($term_name, $taxonomy);
                    if (!is_wp_error($created) && !empty($created['term_id'])) {
                        $term_ids[] = (int) $created['term_id'];
                    }
                }
            }
            if (!empty($term_ids)) {
                wp_set_object_terms($product_id, array_values(array_unique($term_ids)), $taxonomy, false);
            }
        }

        /**
         * Normalize attributes from JSON `attributes` array or CSV `specs` string.
         *
         * @return array<int, array{name: string, label: string, options: string[], visible: bool, variation: bool, is_taxonomy: bool}>
         */
        private static function extractAttributes(array $item, bool $is_variable): array
        {
            $result = [];

            if (!empty($item['attributes']) && is_array($item['attributes'])) {
                foreach ($item['attributes'] as $attr) {
                    if (!is_array($attr)) {
                        continue;
                    }
                    $name = trim(sanitize_text_field((string) ($attr['name'] ?? ($attr['label'] ?? ''))));
                    $label = trim(sanitize_text_field((string) ($attr['label'] ?? $name)));
                    if ($name === '') {
                        continue;
                    }
                    $options = is_array($attr['options'] ?? null)
                        ? array_values(array_filter(array_map('trim', array_map('strval', $attr['options']))))
                        : self::extractTermList($attr['options'] ?? '');
                    if (empty($options)) {
                        continue;
                    }
                    $result[] = [
                        'name' => $name,
                        'label' => $label,
                        'options' => $options,
                        'visible' => !array_key_exists('visible', $attr) || (bool) $attr['visible'],
                        'variation' => array_key_exists('variation', $attr) ? (bool) $attr['variation'] : $is_variable,
                        'is_taxonomy' => !empty($attr['is_taxonomy']),
                    ];
                }
            } elseif (!empty($item['specs'])) {
                $specs_str = trim((string) $item['specs']);
                $groups = preg_split('/[;；]+/u', $specs_str);
                foreach (is_array($groups) ? $groups : [] as $group) {
                    $group = trim($group);
                    if ($group === '') {
                        continue;
                    }
                    $parts = preg_split('/[:：]/u', $group, 2);
                    if (!is_array($parts) || count($parts) !== 2) {
                        continue;
                    }
                    $label = trim(sanitize_text_field($parts[0]));
                    $vals = preg_split('/[,，|]+/u', trim($parts[1]));
                    $options = array_values(array_filter(array_map('trim', is_array($vals) ? $vals : [])));
                    if ($label === '' || empty($options)) {
                        continue;
                    }
                    $result[] = [
                        'name' => $label,
                        'label' => $label,
                        'options' => $options,
                        'visible' => true,
                        'variation' => $is_variable,
                        'is_taxonomy' => false,
                    ];
                }
            }

            return $result;
        }

        /**
         * Build WC_Product_Attribute objects and a lookup map for variation attribute resolution.
         *
         * @return array{0: array<int, WC_Product_Attribute>, 1: array<string, array{key: string, taxonomy: string}>}
         */
        private static function buildProductAttributes(array $raw_attributes, bool $is_variable): array
        {
            $wc_attributes = [];
            $attr_map = [];
            $position = 0;

            foreach ($raw_attributes as $raw) {
                $attr = new WC_Product_Attribute();
                $attr->set_position($position++);
                $attr->set_visible($raw['visible']);
                $attr->set_variation($is_variable ? $raw['variation'] : false);

                $taxonomy = self::resolveAttributeTaxonomy($raw['name'], $raw['label']);
                if ($taxonomy !== '') {
                    $attr_id = function_exists('wc_attribute_taxonomy_id_by_name')
                        ? (int) wc_attribute_taxonomy_id_by_name($taxonomy)
                        : 0;
                    $term_ids = [];
                    foreach ($raw['options'] as $opt_name) {
                        $opt_name = sanitize_text_field($opt_name);
                        if ($opt_name === '') {
                            continue;
                        }
                        $term = get_term_by('name', $opt_name, $taxonomy) ?: get_term_by('slug', sanitize_title($opt_name), $taxonomy);
                        if ($term instanceof WP_Term) {
                            $term_ids[] = (int) $term->term_id;
                        } else {
                            $inserted = wp_insert_term($opt_name, $taxonomy);
                            if (!is_wp_error($inserted) && !empty($inserted['term_id'])) {
                                $term_ids[] = (int) $inserted['term_id'];
                            }
                        }
                    }
                    $attr->set_id($attr_id);
                    $attr->set_name($taxonomy);
                    $attr->set_options(array_values(array_unique($term_ids)));

                    $entry = ['key' => $taxonomy, 'taxonomy' => $taxonomy];
                    $attr_map[strtolower($taxonomy)] = $entry;
                    $attr_map[strtolower($raw['name'])] = $entry;
                    $attr_map[strtolower($raw['label'])] = $entry;
                    $attr_map[sanitize_title($raw['label'])] = $entry;
                } else {
                    $display_name = $raw['label'] !== '' ? $raw['label'] : $raw['name'];
                    $attr->set_id(0);
                    $attr->set_name($display_name);
                    $attr->set_options($raw['options']);

                    $attr_key = sanitize_title($display_name);
                    $entry = ['key' => $attr_key, 'taxonomy' => ''];
                    $attr_map[strtolower($raw['name'])] = $entry;
                    $attr_map[strtolower($display_name)] = $entry;
                    $attr_map[$attr_key] = $entry;
                }

                $wc_attributes[] = $attr;
            }

            return [$wc_attributes, $attr_map];
        }

        private static function resolveAttributeTaxonomy(string $name, string $label): string
        {
            if (strpos($name, 'pa_') === 0 && taxonomy_exists($name)) {
                return $name;
            }
            $slug = sanitize_title($name);
            if ($slug !== '' && taxonomy_exists('pa_' . $slug)) {
                return 'pa_' . $slug;
            }
            $label_slug = sanitize_title($label);
            if ($label_slug !== '' && taxonomy_exists('pa_' . $label_slug)) {
                return 'pa_' . $label_slug;
            }
            if (function_exists('wc_get_attribute_taxonomies')) {
                foreach ((array) wc_get_attribute_taxonomies() as $tax) {
                    if (
                        strcasecmp((string) ($tax->attribute_label ?? ''), $label) === 0
                        || strcasecmp((string) ($tax->attribute_label ?? ''), $name) === 0
                    ) {
                        $candidate = 'pa_' . (string) $tax->attribute_name;
                        if (taxonomy_exists($candidate)) {
                            return $candidate;
                        }
                    }
                }
            }
            return '';
        }

        /**
         * When importing a variable product from CSV (no explicit `variations` array),
         * synthesize variations from attribute options up to MAX_CSV_VARIATIONS.
         */
        private static function synthesizeVariationsFromAttributes(array $raw_attributes, array $item): array
        {
            $var_attrs = array_values(array_filter($raw_attributes, static fn(array $a): bool => !empty($a['variation']) && !empty($a['options'])));
            if (empty($var_attrs)) {
                return [];
            }

            $combos = [[]];
            foreach ($var_attrs as $attr) {
                $next = [];
                foreach ($combos as $combo) {
                    foreach ($attr['options'] as $opt) {
                        $copy = $combo;
                        $copy[$attr['name']] = $opt;
                        $next[] = $copy;
                        if (count($next) >= self::MAX_CSV_VARIATIONS) {
                            break 2;
                        }
                    }
                }
                $combos = $next;
            }

            $regular = self::normalizePrice($item['regular_price'] ?? '');
            $sale = self::normalizePrice($item['sale_price'] ?? '');
            $stock = self::normalizeStockStatus((string) ($item['stock_status'] ?? '')) ?: 'instock';

            $variations = [];
            foreach ($combos as $idx => $attrs) {
                $variations[] = [
                    'attributes' => $attrs,
                    'regular_price' => $regular ?? '',
                    'sale_price' => $sale ?? '',
                    'stock_status' => $stock,
                    'enabled' => true,
                    'menu_order' => $idx,
                ];
            }
            return $variations;
        }

        private static function syncVariations(int $parent_id, array $variations_input, array $attr_map, bool $import_images, array &$warnings): int
        {
            $existing_by_sku = [];
            $existing_by_sig = [];

            $existing_ids = get_posts([
                'post_parent' => $parent_id,
                'post_type' => 'product_variation',
                'post_status' => ['publish', 'private', 'draft'],
                'numberposts' => -1,
                'fields' => 'ids',
            ]);
            foreach ($existing_ids as $vid) {
                $existing = wc_get_product((int) $vid);
                if (!$existing || !$existing->is_type('variation')) {
                    continue;
                }
                $vsku = trim((string) $existing->get_sku('edit'));
                if ($vsku !== '') {
                    $existing_by_sku[$vsku] = (int) $vid;
                }
                $sig = self::variationAttrSignature((array) $existing->get_attributes());
                if ($sig !== '') {
                    $existing_by_sig[$sig] = (int) $vid;
                }
            }

            $count = 0;
            foreach ($variations_input as $idx => $vdata) {
                if (!is_array($vdata)) {
                    continue;
                }

                $resolved_attrs = [];
                $raw_vattrs = is_array($vdata['attributes'] ?? null) ? $vdata['attributes'] : [];
                foreach ($raw_vattrs as $k => $v) {
                    $lookup = strtolower(trim((string) $k));
                    $meta = $attr_map[$lookup] ?? $attr_map[sanitize_title((string) $k)] ?? null;
                    $attr_key = $meta ? $meta['key'] : sanitize_title((string) $k);
                    $taxonomy = $meta ? $meta['taxonomy'] : (taxonomy_exists((string) $k) ? (string) $k : '');

                    $val = trim((string) $v);
                    if ($val !== '' && $taxonomy !== '') {
                        $term = get_term_by('slug', $val, $taxonomy)
                            ?: get_term_by('name', $val, $taxonomy)
                            ?: get_term_by('slug', sanitize_title($val), $taxonomy);
                        if ($term instanceof WP_Term) {
                            $val = (string) $term->slug;
                        } else {
                            $inserted = wp_insert_term(sanitize_text_field($val), $taxonomy);
                            if (!is_wp_error($inserted) && !empty($inserted['term_id'])) {
                                $t = get_term((int) $inserted['term_id'], $taxonomy);
                                if ($t instanceof WP_Term) {
                                    $val = (string) $t->slug;
                                }
                            }
                        }
                    }
                    if ($attr_key !== '') {
                        $resolved_attrs[$attr_key] = $val;
                    }
                }

                $vsku = trim(sanitize_text_field((string) ($vdata['sku'] ?? '')));
                $sig = self::variationAttrSignature($resolved_attrs);
                $matched_vid = 0;
                if ($vsku !== '' && isset($existing_by_sku[$vsku])) {
                    $matched_vid = $existing_by_sku[$vsku];
                } elseif ($sig !== '' && isset($existing_by_sig[$sig])) {
                    $matched_vid = $existing_by_sig[$sig];
                }

                $variation = $matched_vid > 0 ? new WC_Product_Variation($matched_vid) : new WC_Product_Variation();
                $variation->set_parent_id($parent_id);
                $variation->set_attributes($resolved_attrs);
                $variation->set_menu_order(isset($vdata['menu_order']) ? (int) $vdata['menu_order'] : (int) $idx);

                $enabled = !array_key_exists('enabled', $vdata) || (bool) $vdata['enabled'];
                $variation->set_status($enabled ? 'publish' : 'private');

                if ($vsku !== '') {
                    $owner = wc_get_product_id_by_sku($vsku);
                    if (!$owner || (int) $owner === (int) $variation->get_id()) {
                        $variation->set_sku($vsku);
                    } else {
                        $warnings[] = sprintf('变体 SKU "%s" 已被占用，已跳过', $vsku);
                    }
                }

                $regular = array_key_exists('regular_price', $vdata) ? self::normalizePrice($vdata['regular_price']) : null;
                $sale = array_key_exists('sale_price', $vdata) ? self::normalizePrice($vdata['sale_price']) : null;
                if ($regular !== null) {
                    $variation->set_regular_price($regular);
                }
                if ($sale !== null) {
                    $effectiveRegular = $regular !== null ? $regular : (string) $variation->get_regular_price('edit');
                    if ($sale === '' || $effectiveRegular === '' || (float) $sale < (float) $effectiveRegular) {
                        $variation->set_sale_price($sale);
                    }
                }

                $vstock = self::normalizeStockStatus((string) ($vdata['stock_status'] ?? ''));
                if ($vstock !== '') {
                    $variation->set_stock_status($vstock);
                }

                if (array_key_exists('manage_stock', $vdata) && $vdata['manage_stock'] !== null && $vdata['manage_stock'] !== '') {
                    $manage = filter_var($vdata['manage_stock'], FILTER_VALIDATE_BOOLEAN);
                    $variation->set_manage_stock($manage);
                    if ($manage && isset($vdata['stock_quantity']) && is_numeric($vdata['stock_quantity'])) {
                        $variation->set_stock_quantity((int) $vdata['stock_quantity']);
                    }
                }

                if ($import_images && !empty($vdata['cover_url'])) {
                    $img_id = self::resolveOrSideloadImage(trim((string) $vdata['cover_url']), $warnings);
                    if ($img_id > 0) {
                        $variation->set_image_id($img_id);
                    }
                }

                if ((int) $variation->save() > 0) {
                    $count++;
                }
            }

            return $count;
        }

        private static function variationAttrSignature(array $attrs): string
        {
            if (empty($attrs)) {
                return '';
            }
            ksort($attrs);
            $parts = [];
            foreach ($attrs as $k => $v) {
                $parts[] = strtolower((string) $k) . '=' . strtolower(trim((string) $v));
            }
            return implode('|', $parts);
        }

        private const ALLOWED_RASTER_MIMES = [
            'jpg|jpeg|jpe' => 'image/jpeg',
            'png' => 'image/png',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            'avif' => 'image/avif',
        ];

        private const MAX_REMOTE_IMAGE_BYTES = 10485760; // 10 MB

        private static function isPublicIp(string $ip): bool
        {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
                return false;
            }
            $packed = @inet_pton($ip);
            if ($packed === false) {
                return false;
            }
            if (strlen($packed) === 4) {
                $first = ord($packed[0]);
                $second = ord($packed[1]);
                // Reject RFC 6598 CGNAT (100.64.0.0/10)
                if ($first === 100 && $second >= 64 && $second <= 127) {
                    return false;
                }
                return true;
            }
            // Reject IPv4-mapped IPv6 addresses pointing to non-public IPv4 targets
            if (str_starts_with($packed, str_repeat("\x00", 10) . "\xff\xff")) {
                $mapped = @inet_ntop(substr($packed, 12, 4));
                return is_string($mapped) && self::isPublicIp($mapped);
            }
            return true;
        }

        /**
         * Validates URL scheme/port and resolves DNS (A + AAAA) ensuring all target IPs are public.
         *
         * @return array{host: string, port: int, pinned_ip: string}|WP_Error
         */
        private static function resolveSafeImageTarget(string $url)
        {
            $parts = wp_parse_url($url);
            if (!is_array($parts)) {
                return new WP_Error('oyiso_img_url', '图片地址格式无效');
            }
            $scheme = strtolower((string) ($parts['scheme'] ?? ''));
            $host = is_string($parts['host'] ?? null) ? rtrim(strtolower(trim($parts['host'], '[]')), '.') : '';
            $port = isset($parts['port']) ? (int) $parts['port'] : ($scheme === 'https' ? 443 : 80);
            if (!in_array($scheme, ['http', 'https'], true) || $host === '' || !in_array($port, [80, 443], true)) {
                return new WP_Error('oyiso_img_scheme', '仅允许从标准 HTTP/HTTPS (80/443) 公开地址拉取图片');
            }
            if (isset($parts['user']) || isset($parts['pass'])) {
                return new WP_Error('oyiso_img_creds', '图片地址不得包含内联凭据');
            }
            if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
                if (!self::isPublicIp($host)) {
                    return new WP_Error('oyiso_img_private', '图片地址指向非公网 IP，已拒绝');
                }
                return ['host' => $host, 'port' => $port, 'pinned_ip' => $host];
            }
            $ips = [];
            $recordsA = @dns_get_record($host, DNS_A);
            if (is_array($recordsA)) {
                foreach ($recordsA as $record) {
                    if (is_string($record['ip'] ?? null)) {
                        $ips[] = $record['ip'];
                    }
                }
            }
            $recordsAAAA = @dns_get_record($host, DNS_AAAA);
            if (is_array($recordsAAAA)) {
                foreach ($recordsAAAA as $record) {
                    if (is_string($record['ipv6'] ?? null)) {
                        $ips[] = $record['ipv6'];
                    }
                }
            }
            if ($ips === []) {
                $fallback = @gethostbynamel($host);
                if (is_array($fallback)) {
                    $ips = $fallback;
                }
            }
            if ($ips === []) {
                return new WP_Error('oyiso_img_dns', '无法解析图片域名');
            }
            foreach ($ips as $ip) {
                if (!self::isPublicIp($ip)) {
                    return new WP_Error('oyiso_img_private', '图片域名解析包含非公网 IP，已拒绝');
                }
            }
            return ['host' => $host, 'port' => $port, 'pinned_ip' => $ips[0]];
        }

        /**
         * Downloads a remote image with DNS pinning, IPv4/IPv6 SSRF defense, bounded redirect hops, and max byte cap.
         *
         * @return string|WP_Error Temp file path on success.
         */
        private static function safeDownloadImage(string $url)
        {
            $currentUrl = $url;
            $tmp = wp_tempnam($url);
            if (!is_string($tmp) || $tmp === '') {
                return new WP_Error('oyiso_img_tmp', '无法创建临时文件');
            }

            for ($hop = 0; $hop <= 3; $hop++) {
                $target = self::resolveSafeImageTarget($currentUrl);
                if (is_wp_error($target)) {
                    @unlink($tmp);
                    return $target;
                }

                $pinHost = $target['host'];
                $pinPort = $target['port'];
                $pinIp = $target['pinned_ip'];
                $resolveEntry = str_contains($pinIp, ':') ? "{$pinHost}:{$pinPort}:[{$pinIp}]" : "{$pinHost}:{$pinPort}:{$pinIp}";

                $curlHook = static function ($handle, $args, $reqUrl) use ($currentUrl, $resolveEntry): void {
                    if ($reqUrl !== $currentUrl || !is_object($handle)) {
                        return;
                    }
                    if (function_exists('curl_setopt')) {
                        curl_setopt($handle, CURLOPT_RESOLVE, [$resolveEntry]);
                    }
                };
                add_action('http_api_curl', $curlHook, PHP_INT_MAX - 1, 3);
                try {
                    $response = wp_remote_get($currentUrl, [
                        'timeout' => 15,
                        'redirection' => 0,
                        'stream' => true,
                        'filename' => $tmp,
                        'limit_response_size' => self::MAX_REMOTE_IMAGE_BYTES + 1,
                    ]);
                } finally {
                    remove_action('http_api_curl', $curlHook, PHP_INT_MAX - 1);
                }

                if (is_wp_error($response)) {
                    @unlink($tmp);
                    return $response;
                }

                $code = (int) wp_remote_retrieve_response_code($response);
                if (in_array($code, [301, 302, 303, 307, 308], true)) {
                    $location = wp_remote_retrieve_header($response, 'location');
                    $location = is_string($location) ? trim($location) : '';
                    if ($location === '' || $hop === 3) {
                        @unlink($tmp);
                        return new WP_Error('oyiso_img_redirect', '图片重定向次数过多或地址无效');
                    }
                    $currentUrl = class_exists('WP_Http') ? WP_Http::make_absolute_url($location, $currentUrl) : $location;
                    continue;
                }

                if ($code < 200 || $code >= 300) {
                    @unlink($tmp);
                    return new WP_Error('oyiso_img_http', sprintf('图片下载失败（HTTP %d）', $code));
                }

                $size = file_exists($tmp) ? (int) filesize($tmp) : 0;
                if ($size <= 0 || $size > self::MAX_REMOTE_IMAGE_BYTES) {
                    @unlink($tmp);
                    return new WP_Error('oyiso_img_size', '图片体积超出 10 MB 限制或为空');
                }

                return $tmp;
            }

            @unlink($tmp);
            return new WP_Error('oyiso_img_redirect', '图片重定向失败');
        }

        /**
         * Reuse existing local attachment when possible, or safely sideload remote image URL.
         */
        private static function resolveOrSideloadImage(string $url, array &$warnings): int
        {
            $url = esc_url_raw(trim($url));
            if ($url === '') {
                return 0;
            }

            // 1. Check direct local attachment URL
            if (function_exists('attachment_url_to_postid')) {
                $local_id = (int) attachment_url_to_postid($url);
                if ($local_id > 0) {
                    return $local_id;
                }
            }

            // 2. Check previously imported attachment by source URL meta
            $cached = get_posts([
                'post_type' => 'attachment',
                'post_status' => 'inherit',
                'numberposts' => 1,
                'fields' => 'ids',
                'meta_key' => self::SOURCE_URL_META,
                'meta_value' => $url,
            ]);
            if (!empty($cached)) {
                return (int) $cached[0];
            }

            // 3. Validate URL safely against SSRF (IPv4 + IPv6 + DNS pinning + bounded size)
            if (!function_exists('wp_tempnam')) {
                require_once ABSPATH . 'wp-admin/includes/file.php';
            }
            if (!function_exists('media_handle_sideload')) {
                require_once ABSPATH . 'wp-admin/includes/media.php';
            }
            if (!function_exists('wp_generate_attachment_metadata')) {
                require_once ABSPATH . 'wp-admin/includes/image.php';
            }

            $tmp = self::safeDownloadImage($url);
            if (is_wp_error($tmp)) {
                $warnings[] = '图片下载失败：' . $tmp->get_error_message();
                return 0;
            }

            $allowedMimes = array_values(self::ALLOWED_RASTER_MIMES);
            $detectedMime = function_exists('wp_get_image_mime') ? (string) wp_get_image_mime($tmp) : '';
            if ($detectedMime === '' || !in_array($detectedMime, $allowedMimes, true)) {
                @unlink($tmp);
                $warnings[] = '跳过不受支持或非光栅图片链接：' . $url;
                return 0;
            }

            $ext_map = [
                'image/jpeg' => 'jpg',
                'image/png' => 'png',
                'image/webp' => 'webp',
                'image/gif' => 'gif',
                'image/avif' => 'avif',
            ];
            $path = (string) wp_parse_url($url, PHP_URL_PATH);
            $filename = sanitize_file_name(wp_basename($path));
            $checked = $filename !== '' ? wp_check_filetype_and_ext($tmp, $filename, self::ALLOWED_RASTER_MIMES) : ['type' => false];
            if (empty($checked['type']) || !in_array((string) $checked['type'], $allowedMimes, true)) {
                $ext = $ext_map[$detectedMime] ?? 'jpg';
                $filename = 'product-image-' . substr(md5($url), 0, 8) . '.' . $ext;
                $checked = wp_check_filetype_and_ext($tmp, $filename, self::ALLOWED_RASTER_MIMES);
            }
            if (empty($checked['type']) || !in_array((string) $checked['type'], $allowedMimes, true)) {
                @unlink($tmp);
                $warnings[] = '跳过非图片链接：' . $url;
                return 0;
            }

            $file_array = [
                'name' => $filename,
                'tmp_name' => $tmp,
            ];

            $restrictMimes = static fn(): array => self::ALLOWED_RASTER_MIMES;
            add_filter('upload_mimes', $restrictMimes, PHP_INT_MAX);
            try {
                $attachment_id = media_handle_sideload($file_array, 0);
            } finally {
                remove_filter('upload_mimes', $restrictMimes, PHP_INT_MAX);
            }
            if (is_wp_error($attachment_id)) {
                @unlink($tmp);
                $warnings[] = '图片入库失败：' . $attachment_id->get_error_message();
                return 0;
            }

            update_post_meta((int) $attachment_id, self::SOURCE_URL_META, $url);

            return (int) $attachment_id;
        }
    }
}
