<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Variation_Swatches_Data', false)) {
    final class Oyiso_WC_Variation_Swatches_Data
    {
        /** @var array<int, list<array<string, mixed>>> */
        private static array $variationsCache = [];

        /** @var array<string, array{thumb: string, catalog: string, srcset: string, sizes: string}> */
        private static array $imageCache = [];

        /**
         * Resolve effective style & radius for a given attribute.
         *
         * @param array<string, mixed> $settings
         * @return array{style: string, radius: ?int}
         */
        public static function resolveAttributeAppearance(string $attributeName, array $settings): array
        {
            $defaultStyle = is_string($settings['default_style'] ?? null) ? $settings['default_style'] : 'auto_image';
            $style = $defaultStyle;
            $radius = null;

            if (taxonomy_exists($attributeName) && class_exists('Oyiso_WC_Variation_Swatches_Term_Meta')) {
                $cfg = Oyiso_WC_Variation_Swatches_Term_Meta::getAttributeConfig($attributeName);
                if ($cfg['style'] !== '') {
                    $style = $cfg['style'];
                }
                if ($cfg['radius'] !== '') {
                    $radius = max(0, min(999, (int) $cfg['radius']));
                }
            }

            return ['style' => $style, 'radius' => $radius];
        }

        /**
         * Load compact variation records once per product per request.
         *
         * @return list<array{
         *   variation_id: int,
         *   attributes: array<string, string>,
         *   image_id: int,
         *   price_html: string,
         *   display_price: float,
         *   sku: string,
         *   in_stock: bool,
         *   is_purchasable: bool,
         *   availability_html: string,
         *   min_qty: int,
         *   max_qty: int
         * }>
         */
        public static function getVariations(WC_Product_Variable $product): array
        {
            $productId = (int) $product->get_id();
            if (isset(self::$variationsCache[$productId])) {
                return self::$variationsCache[$productId];
            }

            $records = [];
            $parentImageId = (int) $product->get_image_id();
            $children = $product->get_visible_children();

            foreach ($children as $childId) {
                $variation = wc_get_product($childId);
                if (!$variation instanceof WC_Product_Variation || !$variation->exists()) {
                    continue;
                }
                if ($variation->get_status() !== 'publish') {
                    continue;
                }

                $attrs = [];
                foreach ($variation->get_variation_attributes(false) as $key => $val) {
                    $attrKey = 'attribute_' . sanitize_title((string) $key);
                    $attrs[$attrKey] = is_string($val) ? $val : '';
                }

                $imageId = (int) $variation->get_image_id();
                if ($imageId <= 0) {
                    $imageId = $parentImageId;
                }

                $inStock = $variation->is_in_stock();
                $purchasable = $variation->is_purchasable() && $variation->variation_is_visible();
                $availability = $variation->get_availability();
                $availHtml = !empty($availability['availability'])
                    ? (string) $availability['availability']
                    : ($inStock ? oyiso_t('In stock') : oyiso_t('Out of stock'));

                $minQty = max(1, (int) $variation->get_min_purchase_quantity());
                $maxQty = (int) $variation->get_max_purchase_quantity();

                $records[] = [
                    'variation_id' => (int) $variation->get_id(),
                    'attributes' => $attrs,
                    'image_id' => $imageId,
                    'price_html' => $variation->get_price_html(),
                    'display_price' => (float) wc_get_price_to_display($variation),
                    'sku' => (string) $variation->get_sku(),
                    'in_stock' => $inStock,
                    'is_purchasable' => $purchasable,
                    'availability_html' => wp_strip_all_tags($availHtml),
                    'min_qty' => $minQty,
                    'max_qty' => $maxQty,
                ];
            }

            return self::$variationsCache[$productId] = $records;
        }

        /**
         * Resolve a generated WordPress intermediate image size URL so swatches never fall back to full-size originals
         * when any smaller generated subsize exists.
         */
        public static function resolveSubsizeUrl(int $imageId, string $preferredSize = 'thumbnail', bool $preferSmallestFallback = true): string
        {
            if ($imageId <= 0) {
                return '';
            }

            $preferredSize = sanitize_key($preferredSize);
            if ($preferredSize === '' || $preferredSize === 'full') {
                $preferredSize = 'thumbnail';
            }

            $direct = image_get_intermediate_size($imageId, $preferredSize);
            if (is_array($direct) && !empty($direct['url'])) {
                return (string) $direct['url'];
            }

            $fallbackOrder = $preferSmallestFallback
                ? ['thumbnail', 'woocommerce_gallery_thumbnail', 'woocommerce_thumbnail', 'medium', 'woocommerce_single', 'medium_large']
                : ['woocommerce_thumbnail', 'medium', 'woocommerce_single', 'thumbnail', 'woocommerce_gallery_thumbnail', 'medium_large'];

            foreach ($fallbackOrder as $sizeName) {
                if ($sizeName === $preferredSize) {
                    continue;
                }
                $candidate = image_get_intermediate_size($imageId, $sizeName);
                if (is_array($candidate) && !empty($candidate['url'])) {
                    return (string) $candidate['url'];
                }
            }

            // Last-resort check: pick the smallest generated subsize in attachment metadata before ever using original file
            $meta = wp_get_attachment_metadata($imageId);
            if (is_array($meta) && !empty($meta['sizes']) && is_array($meta['sizes'])) {
                $bestName = '';
                $bestWidth = PHP_INT_MAX;
                foreach ($meta['sizes'] as $sizeName => $info) {
                    $w = is_array($info) ? (int) ($info['width'] ?? 0) : 0;
                    if ($w > 0 && $w < $bestWidth) {
                        $bestWidth = $w;
                        $bestName = (string) $sizeName;
                    }
                }
                if ($bestName !== '') {
                    $picked = image_get_intermediate_size($imageId, $bestName);
                    if (is_array($picked) && !empty($picked['url'])) {
                        return (string) $picked['url'];
                    }
                }
            }

            return (string) (wp_get_attachment_image_url($imageId, $preferredSize) ?: '');
        }

        /** @return array{thumb: string, catalog: string, srcset: string, sizes: string} */
        public static function getImageUrls(int $imageId, string $swatchSize = 'thumbnail'): array
        {
            if ($imageId <= 0) {
                return ['thumb' => '', 'catalog' => '', 'srcset' => '', 'sizes' => ''];
            }
            $swatchSize = sanitize_key($swatchSize) ?: 'thumbnail';
            $cacheKey = $imageId . ':' . $swatchSize;
            if (isset(self::$imageCache[$cacheKey])) {
                return self::$imageCache[$cacheKey];
            }

            $thumb = self::resolveSubsizeUrl($imageId, $swatchSize, true);
            $catalog = self::resolveSubsizeUrl($imageId, 'woocommerce_thumbnail', false) ?: $thumb;
            $srcset = (string) (wp_get_attachment_image_srcset($imageId, 'woocommerce_thumbnail') ?: '');
            $sizes = (string) (wp_get_attachment_image_sizes($imageId, 'woocommerce_thumbnail') ?: '');

            return self::$imageCache[$cacheKey] = [
                'thumb' => $thumb,
                'catalog' => $catalog,
                'srcset' => $srcset,
                'sizes' => $sizes,
            ];
        }

        /**
         * Map each attribute option value -> best variation image URLs + availability.
         *
         * Also captures a `__wildcard__` entry (key `''`) when WooCommerce variations use
         * "Any <attribute>" so card swatches and stock resolution handle wildcard variations accurately.
         *
         * @return array<string, array{thumb: string, catalog: string, srcset: string, sizes: string, in_stock: bool, price_html: string, variation_id: int}>
         */
        public static function buildAttributeValueMap(WC_Product_Variable $product, string $attributeName, string $swatchSize = 'thumbnail'): array
        {
            $attrKey = 'attribute_' . sanitize_title($attributeName);
            $variations = self::getVariations($product);
            $parentImageId = (int) $product->get_image_id();
            $map = [];

            foreach ($variations as $v) {
                $val = $v['attributes'][$attrKey] ?? '';
                $isAvailable = $v['in_stock'] && $v['is_purchasable'];
                $hasOwnImage = $v['image_id'] > 0 && $v['image_id'] !== $parentImageId;

                if (!isset($map[$val])) {
                    $imgs = self::getImageUrls($v['image_id'], $swatchSize);
                    $map[$val] = [
                        'thumb' => $imgs['thumb'],
                        'catalog' => $imgs['catalog'],
                        'srcset' => $imgs['srcset'],
                        'sizes' => $imgs['sizes'],
                        'in_stock' => $isAvailable,
                        'price_html' => $v['price_html'],
                        'variation_id' => $v['variation_id'],
                        '_has_own_img' => $hasOwnImage,
                    ];
                } else {
                    if ($isAvailable && !$map[$val]['in_stock']) {
                        $map[$val]['in_stock'] = true;
                        $map[$val]['variation_id'] = $v['variation_id'];
                        $map[$val]['price_html'] = $v['price_html'];
                    } elseif ($isAvailable) {
                        $map[$val]['in_stock'] = true;
                    }
                    if (!$map[$val]['_has_own_img'] && $hasOwnImage) {
                        $imgs = self::getImageUrls($v['image_id'], $swatchSize);
                        $map[$val]['thumb'] = $imgs['thumb'];
                        $map[$val]['catalog'] = $imgs['catalog'];
                        $map[$val]['srcset'] = $imgs['srcset'];
                        $map[$val]['sizes'] = $imgs['sizes'];
                        $map[$val]['_has_own_img'] = true;
                    }
                }
            }

            foreach ($map as &$entry) {
                unset($entry['_has_own_img']);
            }
            unset($entry);

            return $map;
        }

        /**
         * Build normalized term items for an attribute on a variable product.
         *
         * @param list<string> $options
         * @param array<string, mixed> $settings
         * @return array{
         *   name: string,
         *   key: string,
         *   label: string,
         *   style: string,
         *   radius: ?int,
         *   default: string,
         *   terms: list<array{slug: string, label: string, color: string, color_secondary: string, image: string, catalog_image: string, catalog_srcset: string, catalog_sizes: string, in_stock: bool, price_html: string}>
         * }
         */
        public static function buildAttributeDescriptor(
            WC_Product_Variable $product,
            string $attributeName,
            array $options,
            array $settings
        ): array {
            $swatchSize = is_string($settings['swatch_image_size'] ?? null) && $settings['swatch_image_size'] !== ''
                ? $settings['swatch_image_size']
                : 'thumbnail';
            $appearance = self::resolveAttributeAppearance($attributeName, $settings);
            $valueMap = self::buildAttributeValueMap($product, $attributeName, $swatchSize);
            $isTax = taxonomy_exists($attributeName);
            $attrKey = 'attribute_' . sanitize_title($attributeName);
            $defaultVal = (string) $product->get_variation_default_attribute($attributeName);

            $termsBySlug = [];
            if ($isTax) {
                $wpTerms = wc_get_product_terms((int) $product->get_id(), $attributeName, ['fields' => 'all']);
                if (is_array($wpTerms)) {
                    foreach ($wpTerms as $t) {
                        if ($t instanceof WP_Term) {
                            $termsBySlug[$t->slug] = $t;
                        }
                    }
                }
            }

            $orderedOptions = $isTax && $termsBySlug !== []
                ? array_values(array_intersect(array_keys($termsBySlug), $options))
                : array_values($options);
            foreach ($options as $opt) {
                if (!in_array($opt, $orderedOptions, true)) {
                    $orderedOptions[] = $opt;
                }
            }

            $wildcard = $valueMap[''] ?? null;
            $terms = [];
            foreach ($orderedOptions as $opt) {
                $opt = (string) $opt;
                $label = $opt;
                $color = '';
                $colorSecondary = '';
                $customImage = '';

                if ($isTax && isset($termsBySlug[$opt])) {
                    $termObj = $termsBySlug[$opt];
                    $label = html_entity_decode($termObj->name, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                    if (class_exists('Oyiso_WC_Variation_Swatches_Term_Meta')) {
                        $meta = Oyiso_WC_Variation_Swatches_Term_Meta::getTermMeta((int) $termObj->term_id, $swatchSize);
                        $color = $meta['color'];
                        $colorSecondary = $meta['color_secondary'];
                        $customImage = $meta['image_url'];
                    }
                } else {
                    $label = html_entity_decode($opt, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                }

                $specific = $valueMap[$opt] ?? null;
                $effective = $specific;
                if ($wildcard !== null) {
                    if ($effective === null) {
                        $effective = $wildcard;
                    } elseif (!$effective['in_stock'] && $wildcard['in_stock']) {
                        $effective = [
                            'thumb' => $effective['thumb'] !== '' ? $effective['thumb'] : $wildcard['thumb'],
                            'catalog' => $effective['catalog'] !== '' ? $effective['catalog'] : $wildcard['catalog'],
                            'srcset' => $effective['srcset'] !== '' ? $effective['srcset'] : $wildcard['srcset'],
                            'sizes' => $effective['sizes'] !== '' ? $effective['sizes'] : $wildcard['sizes'],
                            'in_stock' => true,
                            'price_html' => $wildcard['price_html'] !== '' ? $wildcard['price_html'] : $effective['price_html'],
                            'variation_id' => $wildcard['variation_id'],
                        ];
                    }
                }

                $thumb = $customImage !== '' ? $customImage : ($effective['thumb'] ?? '');
                $catalog = $effective['catalog'] ?? $thumb;

                $terms[] = [
                    'slug' => $opt,
                    'label' => $label,
                    'color' => $color,
                    'color_secondary' => $colorSecondary,
                    'image' => $thumb,
                    'catalog_image' => $catalog,
                    'catalog_srcset' => $effective['srcset'] ?? '',
                    'catalog_sizes' => $effective['sizes'] ?? '',
                    'in_stock' => $effective !== null ? $effective['in_stock'] : false,
                    'price_html' => $effective['price_html'] ?? '',
                    'variation_id' => $effective !== null ? (int) $effective['variation_id'] : 0,
                ];
            }

            return [
                'name' => $attributeName,
                'key' => $attrKey,
                'label' => html_entity_decode(wc_attribute_label($attributeName, $product), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
                'style' => $appearance['style'],
                'radius' => $appearance['radius'],
                'default' => $defaultVal,
                'terms' => $terms,
            ];
        }

        /**
         * Pick primary attribute for product card preview.
         *
         * @param array<string, list<string>> $attributes
         * @param array<string, mixed> $settings
         */
        public static function pickPrimaryAttribute(array $attributes, array $settings): string
        {
            $preferred = is_string($settings['card_primary_attribute'] ?? null) ? trim($settings['card_primary_attribute']) : '';
            if ($preferred !== '' && isset($attributes[$preferred])) {
                return $preferred;
            }
            $keys = array_keys($attributes);
            return isset($keys[0]) ? (string) $keys[0] : '';
        }

        /** Whether a variable product has at least one published, purchasable, in-stock variation. */
        public static function hasPurchasableVariations(WC_Product_Variable $product): bool
        {
            foreach (self::getVariations($product) as $v) {
                if ($v['in_stock'] && $v['is_purchasable']) {
                    return true;
                }
            }
            return false;
        }

        /**
         * Build lightweight payload for product card (`hybrid` or `inline`).
         *
         * @param array<string, mixed> $settings
         * @return array<string, mixed>|null
         */
        public static function buildCardData(WC_Product_Variable $product, array $settings): ?array
        {
            $attributes = $product->get_variation_attributes();
            if ($attributes === []) {
                return null;
            }

            $mode = is_string($settings['card_mode'] ?? null) ? $settings['card_mode'] : 'hybrid';
            if ($mode === 'off' || $mode === 'modal') {
                return null;
            }

            $primaryName = self::pickPrimaryAttribute($attributes, $settings);
            if ($primaryName === '') {
                return null;
            }

            if ($mode === 'hybrid') {
                $primary = self::buildAttributeDescriptor($product, $primaryName, (array) $attributes[$primaryName], $settings);
                return [
                    'product_id' => (int) $product->get_id(),
                    'mode' => 'hybrid',
                    'attribute_count' => count($attributes),
                    'primary' => $primary,
                ];
            }

            // Inline mode: include all attributes + compact variation matching matrix
            $descriptors = [];
            foreach ($attributes as $attrName => $opts) {
                $descriptors[] = self::buildAttributeDescriptor($product, (string) $attrName, (array) $opts, $settings);
            }

            $swatchSize = is_string($settings['swatch_image_size'] ?? null) && $settings['swatch_image_size'] !== ''
                ? $settings['swatch_image_size']
                : 'thumbnail';
            $compactVariations = [];
            foreach (self::getVariations($product) as $v) {
                $imgs = self::getImageUrls($v['image_id'], $swatchSize);
                $compactVariations[] = [
                    'id' => $v['variation_id'],
                    'attrs' => $v['attributes'],
                    'price_html' => $v['price_html'],
                    'image' => $imgs['catalog'],
                    'srcset' => $imgs['srcset'],
                    'sizes' => $imgs['sizes'],
                    'in_stock' => $v['in_stock'],
                    'purchasable' => $v['is_purchasable'],
                ];
            }

            return [
                'product_id' => (int) $product->get_id(),
                'mode' => 'inline',
                'attribute_count' => count($attributes),
                'attributes' => $descriptors,
                'variations' => $compactVariations,
            ];
        }

        /**
         * Build full on-demand modal payload for REST endpoint.
         *
         * @param array<string, mixed> $settings
         * @return array<string, mixed>|WP_Error
         */
        public static function buildModalPayload(int $productId, array $settings): array|WP_Error
        {
            $product = wc_get_product($productId);
            if (!$product instanceof WC_Product_Variable || !$product->exists()) {
                return new WP_Error('oyiso_swatch_not_variable', oyiso_t('Product not found or not variable.'), ['status' => 404]);
            }

            if ($product->get_status() !== 'publish' && !current_user_can('edit_post', $productId)) {
                return new WP_Error('oyiso_swatch_forbidden', oyiso_t('Product is unavailable.'), ['status' => 404]);
            }

            $attributes = $product->get_variation_attributes();
            $descriptors = [];
            foreach ($attributes as $attrName => $opts) {
                $descriptors[] = self::buildAttributeDescriptor($product, (string) $attrName, (array) $opts, $settings);
            }

            $swatchSize = is_string($settings['swatch_image_size'] ?? null) && $settings['swatch_image_size'] !== ''
                ? $settings['swatch_image_size']
                : 'thumbnail';
            $defaultImgs = self::getImageUrls((int) $product->get_image_id(), $swatchSize);
            $variations = [];
            foreach (self::getVariations($product) as $v) {
                $imgs = self::getImageUrls($v['image_id'], $swatchSize);
                $variations[] = [
                    'variation_id' => $v['variation_id'],
                    'attributes' => $v['attributes'],
                    'price_html' => $v['price_html'],
                    'display_price' => $v['display_price'],
                    'sku' => $v['sku'],
                    'image' => $imgs['catalog'] ?: $defaultImgs['catalog'],
                    'thumb' => $imgs['thumb'] ?: $defaultImgs['thumb'],
                    'in_stock' => $v['in_stock'],
                    'is_purchasable' => $v['is_purchasable'],
                    'availability_html' => $v['availability_html'],
                    'min_qty' => $v['min_qty'],
                    'max_qty' => $v['max_qty'],
                ];
            }

            return [
                'product_id' => $productId,
                'title' => html_entity_decode($product->get_name(), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
                'permalink' => (string) $product->get_permalink(),
                'price_html' => $product->get_price_html(),
                'sku' => (string) $product->get_sku(),
                'image' => $defaultImgs['catalog'],
                'thumb' => $defaultImgs['thumb'],
                'attributes' => $descriptors,
                'variations' => $variations,
            ];
        }
    }
}
