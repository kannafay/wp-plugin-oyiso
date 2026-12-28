<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once dirname(__DIR__, 2) . '/i18n.php';
require_once __DIR__ . '/data.php';

if (!class_exists('Oyiso_WC_Variation_Swatches', false)) {
    final class Oyiso_WC_Variation_Swatches
    {
        private const OPTION_ENABLED = 'oyiso_wc_variation_swatches_enabled';
        private const OPTION_SETTINGS = 'oyiso_wc_variation_swatches_options';
        private const ASSET_HANDLE = 'oyiso-wc-variation-swatches';
        private const AJAX_ACTION = 'oyiso_swatch_add_to_cart';

        private static bool $modalRendered = false;
        private static bool $assetsEnqueued = false;
        private static bool $swatchesRendered = false;

        /** @var array<int, bool> */
        private static array $renderedInLoop = [];

        /** @var array<int, bool> */
        private static array $modalPreloadIds = [];

        public static function init(): void
        {
            if (!class_exists('WooCommerce')) {
                return;
            }
            add_action('rest_api_init', [self::class, 'registerRestRoutes']);
            add_action('wp_ajax_' . self::AJAX_ACTION, [self::class, 'handleAjaxAddToCart']);
            add_action('wp_ajax_nopriv_' . self::AJAX_ACTION, [self::class, 'handleAjaxAddToCart']);

            if (!self::isEnabled()) {
                return;
            }

            add_action('wp_enqueue_scripts', [self::class, 'enqueueFrontendAssets'], 25);
            add_action('wp_footer', [self::class, 'renderModalShell'], 15);

            $settings = self::getSettings();

            // Single product page swatches (replaces native dropdown visually while preserving WC native events)
            if ($settings['single_enabled']) {
                add_filter('woocommerce_dropdown_variation_attribute_options_html', [self::class, 'filterDropdownHtml'], 20, 2);
            }

            // Product cards (Classic WC Loop + Elementor + WoodMart + WC Block Themes)
            if ($settings['card_mode'] !== 'off') {
                add_action('woocommerce_after_shop_loop_item_title', [self::class, 'renderClassicCardSwatches'], 15);
                add_filter('woocommerce_loop_add_to_cart_link', [self::class, 'filterClassicLoopButton'], 20, 3);
                add_filter('render_block_woocommerce/product-button', [self::class, 'filterBlockProductButton'], 20, 3);
            }
        }

        public static function isEnabled(): bool
        {
            $options = get_option('oyiso', []);
            return is_array($options) && in_array($options[self::OPTION_ENABLED] ?? false, [true, 1, '1', 'true', 'yes'], true);
        }

        /** @return array{
         *   card_mode: string,
         *   card_max_swatches: int,
         *   card_primary_attribute: string,
         *   card_update_image: bool,
         *   modal_show_sku: bool,
         *   single_enabled: bool,
         *   single_show_selected: bool,
         *   oos_behavior: string,
         *   show_tooltip: bool,
         *   default_style: string,
         *   border_radius: int,
         *   swatch_size: int,
         *   card_swatch_size: int,
         *   accent_color: string
         * }
         */
        private static function defaultAccentColor(): string
        {
            return class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::defaultStorefrontAccent('#111827')
                : '#111827';
        }

        public static function getDefaults(): array
        {
            return [
                'card_mode' => 'hybrid',
                'card_limit_mode' => 'auto',
                'card_max_rows' => 1,
                'card_max_swatches' => 5,
                'card_primary_attribute' => '',
                'card_update_image' => true,
                'modal_show_sku' => true,
                'modal_default_view' => 'small',
                'after_add_to_cart' => 'drawer',
                'single_enabled' => true,
                'single_show_selected' => true,
                'oos_behavior' => 'cross',
                'show_tooltip' => true,
                'default_style' => 'auto_image',
                'swatch_image_size' => 'thumbnail',
                'border_radius' => 6,
                'swatch_size' => 42,
                'card_swatch_size' => 32,
                'tooltip_font_size' => 12,
                'theme_mode' => 'auto',
                'accent_mode' => 'follow',
                'accent_color' => self::defaultAccentColor(),
                'accent_text_mode' => 'auto',
                'accent_text_color' => '#ffffff',
            ];
        }

        /** @return array<string, mixed> */
        public static function accentWidgetData(): array
        {
            $meta = class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::storefrontAccentWidgetMeta(self::OPTION_SETTINGS, 'accent_color', '#111827')
                : ['default' => self::defaultAccentColor()];
            return $meta + [
                'channel' => 'swatches',
                'presets' => [
                    ['color' => '#111827', 'label' => '曜石黑'],
                    ['color' => '#2563eb', 'label' => '科技蓝'],
                    ['color' => '#16a34a', 'label' => '森绿'],
                    ['color' => '#0f766e', 'label' => '深青'],
                    ['color' => '#e11d48', 'label' => '绯红'],
                    ['color' => '#7c3aed', 'label' => '暮紫'],
                    ['color' => '#c2410c', 'label' => '焦糖橙'],
                ],
            ];
        }

        /** @return array{default: string, presets: list<array{color: string, label: string}>} */
        public static function accentTextWidgetData(): array
        {
            return [
                'default' => self::getDefaults()['accent_text_color'],
                'presets' => [
                    ['color' => '#ffffff', 'label' => '纯白'],
                    ['color' => '#111827', 'label' => '曜石黑'],
                    ['color' => '#e2e8f0', 'label' => '浅云灰'],
                    ['color' => '#334155', 'label' => '深岩灰'],
                    ['color' => '#fef08a', 'label' => '暖米黄'],
                ],
            ];
        }

        private static function relativeLuminance(string $hex): float
        {
            $clean = ltrim($hex, '#');
            if (strlen($clean) === 3) {
                $clean = $clean[0] . $clean[0] . $clean[1] . $clean[1] . $clean[2] . $clean[2];
            }
            if (strlen($clean) !== 6) {
                return 0.0;
            }
            $lin = static function (int $ch): float {
                $c = $ch / 255.0;
                return $c <= 0.04045 ? ($c / 12.92) : pow(($c + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * $lin(hexdec(substr($clean, 0, 2)))
                + 0.7152 * $lin(hexdec(substr($clean, 2, 2)))
                + 0.0722 * $lin(hexdec(substr($clean, 4, 2)));
        }

        private static function contrastingText(string $hex): string
        {
            $clean = ltrim($hex, '#');
            if (strlen($clean) === 3) {
                $clean = $clean[0] . $clean[0] . $clean[1] . $clean[1] . $clean[2] . $clean[2];
            }
            if (strlen($clean) !== 6) {
                return '#ffffff';
            }
            $r = hexdec(substr($clean, 0, 2)) / 255;
            $g = hexdec(substr($clean, 2, 2)) / 255;
            $b = hexdec(substr($clean, 4, 2)) / 255;
            $lum = 0.2126 * $r + 0.7152 * $g + 0.0722 * $b;
            return $lum > 0.62 ? '#111827' : '#ffffff';
        }

        /** @return array{accent: string, on_accent: string} */
        public static function resolveDarkAccentPair(string $accentHex, string $onAccent): array
        {
            // Lift near-black accents (such as factory default #111827) onto dark surfaces so borders, prices & CTAs stay crisp.
            if (self::relativeLuminance($accentHex) < 0.08) {
                return [
                    'accent' => '#f1f5f9',
                    'on_accent' => '#111827',
                ];
            }
            return [
                'accent' => $accentHex,
                'on_accent' => $onAccent,
            ];
        }

        /** @return array<string, mixed> */
        public static function getSettings(): array
        {
            $options = get_option('oyiso', []);
            $settings = self::sanitizeSettings(is_array($options) ? ($options[self::OPTION_SETTINGS] ?? []) : []);
            if (($settings['accent_mode'] ?? 'follow') === 'follow') {
                $settings['accent_color'] = self::defaultAccentColor();
            }
            return $settings;
        }

        /** @return array<string, mixed> */
        public static function sanitizeSettings(mixed $value): array
        {
            $defaults = self::getDefaults();
            if (!is_array($value)) {
                return $defaults;
            }

            $out = $defaults;

            $cardMode = is_string($value['card_mode'] ?? null) ? trim($value['card_mode']) : '';
            if (in_array($cardMode, ['hybrid', 'modal', 'inline', 'off'], true)) {
                $out['card_mode'] = $cardMode;
            }

            $limitMode = is_string($value['card_limit_mode'] ?? null) ? trim($value['card_limit_mode']) : '';
            if (in_array($limitMode, ['auto', 'fixed', 'all'], true)) {
                $out['card_limit_mode'] = $limitMode;
            }

            if (isset($value['card_max_rows']) && is_numeric($value['card_max_rows'])) {
                $out['card_max_rows'] = max(1, min(5, (int) $value['card_max_rows']));
            }

            if (isset($value['card_max_swatches']) && is_numeric($value['card_max_swatches'])) {
                $out['card_max_swatches'] = max(0, min(99, (int) $value['card_max_swatches']));
            }

            if (is_string($value['card_primary_attribute'] ?? null)) {
                $rawAttr = trim($value['card_primary_attribute']);
                if ($rawAttr === '') {
                    $out['card_primary_attribute'] = '';
                } else {
                    $validAttrs = array_keys(self::getAttributeSelectOptions());
                    if (in_array($rawAttr, $validAttrs, true)) {
                        $out['card_primary_attribute'] = $rawAttr;
                    } else {
                        $titled = sanitize_title($rawAttr);
                        $out['card_primary_attribute'] = in_array($titled, $validAttrs, true)
                            ? $titled
                            : (str_starts_with($titled, 'pa_') && taxonomy_exists($titled) ? $titled : '');
                    }
                }
            }

            foreach (['card_update_image', 'modal_show_sku', 'single_enabled', 'single_show_selected', 'show_tooltip'] as $boolKey) {
                if (array_key_exists($boolKey, $value)) {
                    $out[$boolKey] = in_array($value[$boolKey], [true, 1, '1', 'true', 'yes'], true);
                }
            }

            $modalDefaultView = is_string($value['modal_default_view'] ?? null) ? trim($value['modal_default_view']) : '';
            if (in_array($modalDefaultView, ['small', 'large', 'list'], true)) {
                $out['modal_default_view'] = $modalDefaultView;
            }

            $afterAdd = is_string($value['after_add_to_cart'] ?? null) ? trim($value['after_add_to_cart']) : '';
            if (in_array($afterAdd, ['stay', 'drawer', 'redirect'], true)) {
                $out['after_add_to_cart'] = $afterAdd;
            }

            $oos = is_string($value['oos_behavior'] ?? null) ? trim($value['oos_behavior']) : '';
            if (in_array($oos, ['cross', 'blur', 'hide'], true)) {
                $out['oos_behavior'] = $oos;
            }

            $style = is_string($value['default_style'] ?? null) ? trim($value['default_style']) : '';
            if (in_array($style, ['auto_image', 'image_label', 'label'], true)) {
                $out['default_style'] = $style;
            }

            if (is_string($value['swatch_image_size'] ?? null)) {
                $imgSize = sanitize_key($value['swatch_image_size']);
                $allowedSizes = array_keys(self::getImageSizeOptions());
                if ($imgSize !== '' && $imgSize !== 'full' && in_array($imgSize, $allowedSizes, true)) {
                    $out['swatch_image_size'] = $imgSize;
                }
            }

            if (isset($value['border_radius']) && is_numeric($value['border_radius'])) {
                $out['border_radius'] = max(0, min(999, (int) $value['border_radius']));
            }

            if (isset($value['swatch_size']) && is_numeric($value['swatch_size'])) {
                $out['swatch_size'] = max(20, min(72, (int) $value['swatch_size']));
            }

            if (isset($value['card_swatch_size']) && is_numeric($value['card_swatch_size'])) {
                $out['card_swatch_size'] = max(18, min(56, (int) $value['card_swatch_size']));
            }

            if (isset($value['tooltip_font_size']) && is_numeric($value['tooltip_font_size'])) {
                $out['tooltip_font_size'] = max(10, min(20, (int) $value['tooltip_font_size']));
            }

            $themeMode = is_string($value['theme_mode'] ?? null) ? trim($value['theme_mode']) : '';
            if (in_array($themeMode, ['auto', 'light', 'dark'], true)) {
                $out['theme_mode'] = $themeMode;
            }

            $out['accent_mode'] = class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::resolveStorefrontAccentMode($value, 'accent_color', '#111827')
                : (in_array(trim((string) ($value['accent_mode'] ?? '')), ['follow', 'custom'], true) ? trim((string) $value['accent_mode']) : 'follow');

            if (is_string($value['accent_color'] ?? null)) {
                $rawAccent = trim($value['accent_color']);
                if ($rawAccent === '') {
                    $out['accent_color'] = '';
                } else {
                    $hex = sanitize_hex_color($rawAccent);
                    if ($hex) {
                        $out['accent_color'] = strtolower($hex);
                    }
                }
            }

            $accentTextMode = is_string($value['accent_text_mode'] ?? null) ? trim($value['accent_text_mode']) : '';
            if (in_array($accentTextMode, ['auto', 'custom'], true)) {
                $out['accent_text_mode'] = $accentTextMode;
            }

            if (is_string($value['accent_text_color'] ?? null)) {
                $rawAccentText = trim($value['accent_text_color']);
                if ($rawAccentText === '') {
                    $out['accent_text_color'] = '';
                } else {
                    $hex = sanitize_hex_color($rawAccentText);
                    if ($hex) {
                        $out['accent_text_color'] = strtolower($hex);
                    }
                }
            }

            return $out;
        }

        /** @return array<string, string> */
        public static function getImageSizeOptions(): array
        {
            $options = [];
            if (function_exists('wp_get_registered_image_subsizes')) {
                $subsizes = wp_get_registered_image_subsizes();
                foreach ($subsizes as $name => $info) {
                    if (!is_string($name) || $name === '' || $name === 'full') {
                        continue;
                    }
                    $w = is_array($info) ? (int) ($info['width'] ?? 0) : 0;
                    $h = is_array($info) ? (int) ($info['height'] ?? 0) : 0;
                    if ($w > 0 && $w <= 800) {
                        $dim = $h > 0 ? "{$w}×{$h}" : "{$w}×auto";
                        $options[$name] = "{$name} ({$dim})";
                    }
                }
            }

            if ($options === []) {
                $options = [
                    'thumbnail' => 'thumbnail (150×150)',
                    'woocommerce_gallery_thumbnail' => 'woocommerce_gallery_thumbnail (150×auto)',
                    'woocommerce_thumbnail' => 'woocommerce_thumbnail (300×300)',
                    'medium' => 'medium (300×300)',
                ];
            }

            return $options;
        }

        /** @return array<string, string> */
        public static function getAttributeSelectOptions(): array
        {
            $options = ['' => '自动选择首个可变属性'];
            if (!function_exists('wc_get_attribute_taxonomies')) {
                return $options;
            }

            foreach (wc_get_attribute_taxonomies() as $tax) {
                $slug = wc_attribute_taxonomy_name($tax->attribute_name);
                $label = trim((string) ($tax->attribute_label ?: $tax->attribute_name));
                $options[$slug] = $label . ' (' . $slug . ')';
            }

            return $options;
        }

        public static function registerRestRoutes(): void
        {
            register_rest_route('oyiso/v1', '/variation-swatches/product/(?P<id>\d+)', [
                'methods' => WP_REST_Server::READABLE,
                'permission_callback' => '__return_true',
                'callback' => [self::class, 'restGetProduct'],
                'args' => [
                    'id' => [
                        'type' => 'integer',
                        'minimum' => 1,
                        'required' => true,
                    ],
                ],
            ]);
        }

        /** @param WP_REST_Request<array<string, mixed>> $request */
        public static function restGetProduct(WP_REST_Request $request): WP_REST_Response|WP_Error
        {
            if (!self::isEnabled()) {
                return new WP_Error('oyiso_swatches_disabled', oyiso_t('Variation swatches are disabled.'), ['status' => 404]);
            }

            $productId = absint($request->get_param('id'));
            $payload = Oyiso_WC_Variation_Swatches_Data::buildModalPayload($productId, self::getSettings());
            if (is_wp_error($payload)) {
                return $payload;
            }

            $product = function_exists('wc_get_product') ? wc_get_product($productId) : null;
            $isPublic = $product instanceof WC_Product && $product->get_status() === 'publish' && !post_password_required($productId);
            $cacheControl = $isPublic ? 'public, max-age=60' : 'private, no-store';

            return new WP_REST_Response($payload, 200, ['Cache-Control' => $cacheControl]);
        }

        public static function handleAjaxAddToCart(): void
        {
            if (!self::isEnabled()) {
                wp_send_json_error(['message' => oyiso_t('Variation swatches are disabled.')], 403);
            }

            $nonce = isset($_POST['nonce']) && is_string($_POST['nonce']) ? wp_unslash($_POST['nonce']) : '';
            if (!self::verifyAddToCartRequest($nonce)) {
                wp_send_json_error(['message' => oyiso_t('Security check failed. Please refresh and try again.')], 403);
            }

            $productId = isset($_POST['product_id']) ? absint($_POST['product_id']) : 0;
            $variationId = isset($_POST['variation_id']) ? absint($_POST['variation_id']) : 0;
            $quantity = isset($_POST['quantity']) ? max(1, absint($_POST['quantity'])) : 1;
            $rawVariation = isset($_POST['variation']) && is_array($_POST['variation']) ? wp_unslash($_POST['variation']) : [];

            $variation = [];
            foreach ($rawVariation as $key => $val) {
                if (!is_string($key) || !str_starts_with($key, 'attribute_') || !is_scalar($val)) {
                    continue;
                }
                $attrSlug = sanitize_title(substr($key, 10));
                $cleanKey = 'attribute_' . $attrSlug;
                $rawVal = (string) $val;
                if (taxonomy_exists($attrSlug) || taxonomy_exists(rawurldecode($attrSlug))) {
                    $variation[$cleanKey] = sanitize_title($rawVal);
                } else {
                    $charset = get_bloginfo('charset');
                    $variation[$cleanKey] = trim(wp_strip_all_tags(html_entity_decode($rawVal, ENT_QUOTES, is_string($charset) && $charset !== '' ? $charset : 'UTF-8')));
                }
            }

            $product = wc_get_product($productId);
            if (!$product instanceof WC_Product_Variable || !$product->exists() || $product->get_status() !== 'publish' || post_password_required($productId)) {
                wp_send_json_error(['message' => oyiso_t('Product not found or unavailable.')], 404);
            }

            if ($variationId <= 0) {
                $dataStore = WC_Data_Store::load('product');
                if (method_exists($dataStore, 'find_matching_product_variation')) {
                    $variationId = (int) $dataStore->find_matching_product_variation($product, $variation);
                }
            }

            $variationObj = $variationId > 0 ? wc_get_product($variationId) : null;
            if (!$variationObj instanceof WC_Product_Variation || (int) $variationObj->get_parent_id() !== $productId) {
                wp_send_json_error(['message' => oyiso_t('Please select valid product options.')], 400);
            }

            if (!$variationObj->is_purchasable() || !$variationObj->is_in_stock()) {
                wp_send_json_error(['message' => oyiso_t('This variation is currently out of stock.')], 400);
            }

            $passed = apply_filters('woocommerce_add_to_cart_validation', true, $productId, $quantity, $variationId, $variation);
            if (!$passed) {
                $msg = self::pullWooErrorNotice(oyiso_t('Could not add this item to cart.'));
                wp_send_json_error(['message' => $msg], 400);
            }

            if (!WC()->cart) {
                wc_load_cart();
            }

            $cartItemKey = WC()->cart ? WC()->cart->add_to_cart($productId, $quantity, $variationId, $variation) : false;
            if (!$cartItemKey) {
                $msg = self::pullWooErrorNotice(oyiso_t('Could not add this item to cart.'));
                wp_send_json_error(['message' => $msg], 400);
            }

            do_action('woocommerce_ajax_added_to_cart', $productId);

            // Prevent third-party add-to-cart hooks from leaking stale green WC notices onto the next page load
            $settings = self::getSettings();
            if (function_exists('wc_clear_notices') && ($settings['after_add_to_cart'] ?? 'drawer') !== 'redirect') {
                wc_clear_notices();
            }

            // Capture WooCommerce refreshed fragments cleanly for classic & theme mini-carts
            ob_start();
            woocommerce_mini_cart();
            $miniCart = (string) ob_get_clean();

            $fragments = apply_filters('woocommerce_add_to_cart_fragments', [
                'div.widget_shopping_cart_content' => '<div class="widget_shopping_cart_content">' . $miniCart . '</div>',
            ]);

            $cartHash = WC()->cart ? WC()->cart->get_cart_hash() : '';
            $cartCount = WC()->cart ? (int) WC()->cart->get_cart_contents_count() : 0;

            wp_send_json_success([
                'cart_item_key' => $cartItemKey,
                'cart_hash' => $cartHash,
                'cart_count' => $cartCount,
                'fragments' => $fragments,
                'cart_url' => wc_get_cart_url(),
                'message' => oyiso_t('Added to cart'),
            ]);
        }

        private static function pullWooErrorNotice(string $fallback): string
        {
            if (!function_exists('wc_get_notices')) {
                return $fallback;
            }
            $notices = wc_get_notices('error');
            wc_clear_notices();
            if (!is_array($notices) || $notices === []) {
                return $fallback;
            }
            $first = $notices[0];
            $text = is_array($first) ? ($first['notice'] ?? '') : (is_string($first) ? $first : '');
            $clean = trim(wp_strip_all_tags((string) $text));
            return $clean !== '' ? $clean : $fallback;
        }

        private static function verifyAddToCartRequest(string $nonce): bool
        {
            if ($nonce !== '' && wp_verify_nonce($nonce, self::AJAX_ACTION)) {
                return true;
            }
            // Logged-in sessions always require a valid WordPress nonce (never full-page cached).
            if (is_user_logged_in()) {
                return false;
            }
            // Anonymous shoppers on long-TTL full-page caches may carry an expired HTML nonce.
            // Require a CORS-preflighted custom header plus same-origin host match (matching WC public add-to-cart).
            $customHeader = isset($_SERVER['HTTP_X_OYISO_SWATCH_REQUEST']) ? trim((string) $_SERVER['HTTP_X_OYISO_SWATCH_REQUEST']) : '';
            if ($customHeader !== '1') {
                return false;
            }
            $siteHost = strtolower((string) wp_parse_url(home_url('/'), PHP_URL_HOST));
            if ($siteHost === '') {
                return false;
            }
            foreach (['HTTP_ORIGIN', 'HTTP_REFERER'] as $headerKey) {
                $raw = isset($_SERVER[$headerKey]) && is_string($_SERVER[$headerKey]) ? trim($_SERVER[$headerKey]) : '';
                if ($raw === '') {
                    continue;
                }
                $host = strtolower((string) wp_parse_url($raw, PHP_URL_HOST));
                if ($host === '' || $host !== $siteHost) {
                    return false;
                }
            }
            return true;
        }

        private static function shouldEnqueueUpfront(): bool
        {
            $should = (function_exists('is_woocommerce') && is_woocommerce())
                || (function_exists('is_shop') && is_shop())
                || (function_exists('is_product_taxonomy') && is_product_taxonomy())
                || (function_exists('is_product') && is_product())
                || (function_exists('is_cart') && is_cart())
                || is_front_page()
                || is_search();

            if (!$should && is_singular()) {
                $post = get_queried_object();
                if ($post instanceof WP_Post) {
                    $content = (string) $post->post_content;
                    if (
                        str_contains($content, 'wp:woocommerce/')
                        || preg_match('/\[(?:products|product_page|featured_products|sale_products|best_selling_products|top_rated_products|recent_products|product_category|related_products)\b/i', $content) === 1
                        || (string) get_post_meta($post->ID, '_elementor_data', true) !== ''
                    ) {
                        $should = true;
                    }
                }
            }

            return (bool) apply_filters('oyiso_wc_variation_swatches_enqueue', $should);
        }

        public static function enqueueFrontendAssets(): void
        {
            if (is_admin() || !self::shouldEnqueueUpfront()) {
                return;
            }
            self::enqueueAssetsNow();
        }

        private static function enqueueAssetsNow(): void
        {
            if (is_admin() || self::$assetsEnqueued) {
                return;
            }
            self::$assetsEnqueued = true;

            $settings = self::getSettings();
            $cssPath = __DIR__ . '/assets/swatches.css';
            $jsPath = __DIR__ . '/assets/swatches.js';
            $styleDeps = [];
            $scriptDeps = [];

            if ($settings['card_mode'] !== 'off') {
                $osCssPath = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.css';
                $osJsPath = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.js';
                $deferArgs = version_compare((string) ($GLOBALS['wp_version'] ?? '0'), '6.3', '>=')
                    ? ['in_footer' => true, 'strategy' => 'defer']
                    : true;
                if (is_file($osCssPath)) {
                    wp_enqueue_style(
                        'oyiso-overlayscrollbars',
                        plugins_url('../../admin/assets/overlayscrollbars.min.css', __FILE__),
                        [],
                        (string) filemtime($osCssPath)
                    );
                    $styleDeps[] = 'oyiso-overlayscrollbars';
                }
                if (is_file($osJsPath)) {
                    wp_enqueue_script(
                        'oyiso-overlayscrollbars',
                        plugins_url('../../admin/assets/overlayscrollbars.min.js', __FILE__),
                        [],
                        (string) filemtime($osJsPath),
                        $deferArgs
                    );
                }
            }

            wp_enqueue_style(
                self::ASSET_HANDLE,
                plugins_url('assets/swatches.css', __FILE__),
                $styleDeps,
                is_file($cssPath) ? (string) filemtime($cssPath) : null
            );

            $accent = $settings['accent_color'] !== '' ? $settings['accent_color'] : self::defaultAccentColor();
            $onAccent = ($settings['accent_text_mode'] === 'custom' && $settings['accent_text_color'] !== '')
                ? $settings['accent_text_color']
                : self::contrastingText($accent);
            $darkPair = self::resolveDarkAccentPair($accent, $onAccent);
            $inlineCss = sprintf(
                ':root{--oyiso-swatch-radius:%dpx;--oyiso-swatch-size:%dpx;--oyiso-card-swatch-size:%dpx;--oyiso-swatch-tooltip-size:%dpx;--oyiso-swatch-accent:%s;--oyiso-swatch-on-accent:%s;--oyiso-swatch-dark-accent:%s;--oyiso-swatch-dark-on-accent:%s;}',
                $settings['border_radius'],
                $settings['swatch_size'],
                $settings['card_swatch_size'],
                $settings['tooltip_font_size'],
                $accent,
                $onAccent,
                $darkPair['accent'],
                $darkPair['on_accent']
            );
            wp_add_inline_style(self::ASSET_HANDLE, $inlineCss);

            $scriptArgs = version_compare((string) ($GLOBALS['wp_version'] ?? '0'), '6.3', '>=')
                ? ['in_footer' => true, 'strategy' => 'defer']
                : true;
            wp_enqueue_script(
                self::ASSET_HANDLE,
                plugins_url('assets/swatches.js', __FILE__),
                $scriptDeps,
                is_file($jsPath) ? (string) filemtime($jsPath) : null,
                $scriptArgs
            );

            wp_localize_script(self::ASSET_HANDLE, 'oyisoVariationSwatches', [
                'restUrl' => esc_url_raw(rest_url('oyiso/v1/variation-swatches/product/')),
                'ajaxUrl' => admin_url('admin-ajax.php'),
                'ajaxAction' => self::AJAX_ACTION,
                'nonce' => wp_create_nonce(self::AJAX_ACTION),
                'cartUrl' => function_exists('wc_get_cart_url') ? wc_get_cart_url() : '',
                'settings' => [
                    'cardMode' => $settings['card_mode'],
                    'cardLimitMode' => $settings['card_limit_mode'],
                    'cardMaxRows' => $settings['card_max_rows'],
                    'cardMaxSwatches' => $settings['card_max_swatches'],
                    'cardUpdateImage' => $settings['card_update_image'],
                    'modalShowSku' => $settings['modal_show_sku'],
                    'modalDefaultView' => $settings['modal_default_view'],
                    'afterAddToCart' => $settings['after_add_to_cart'],
                    'singleShowSelected' => $settings['single_show_selected'],
                    'oosBehavior' => $settings['oos_behavior'],
                    'showTooltip' => $settings['show_tooltip'],
                    'themeMode' => $settings['theme_mode'],
                ],
                'i18n' => [
                    'selectOptions' => oyiso_t('Select options'),
                    'addToCart' => oyiso_t('Add to cart'),
                    'adding' => oyiso_t('Adding…'),
                    'added' => oyiso_t('Added to cart'),
                    'viewCart' => oyiso_t('View cart'),
                    'viewProduct' => oyiso_t('View details'),
                    'outOfStock' => oyiso_t('Out of stock'),
                    'inStock' => oyiso_t('In stock'),
                    'unavailable' => oyiso_t('Unavailable'),
                    'chooseOptions' => oyiso_t('Please select options'),
                    'loading' => oyiso_t('Loading options…'),
                    'loadError' => oyiso_t('Unable to load product options. Please try again.'),
                    'close' => oyiso_t('Close'),
                    'quantity' => oyiso_t('Quantity'),
                    'decrease' => oyiso_t('Decrease quantity'),
                    'increase' => oyiso_t('Increase quantity'),
                    'sku' => oyiso_t('SKU'),
                    'more' => oyiso_t('More'),
                    'less' => oyiso_t('Less'),
                    'viewMode' => oyiso_t('View mode'),
                    'viewSmall' => oyiso_t('Small grid'),
                    'viewLarge' => oyiso_t('Large grid'),
                    'viewList' => oyiso_t('List'),
                ],
            ]);
        }

        public static function renderModalShell(): void
        {
            if (is_admin() || self::$modalRendered || (!self::$assetsEnqueued && !self::$swatchesRendered)) {
                return;
            }
            $settings = self::getSettings();
            if ($settings['card_mode'] === 'off' && !$settings['show_tooltip'] && !$settings['single_enabled']) {
                return;
            }
            self::$modalRendered = true;
            $themeMode = in_array($settings['theme_mode'] ?? 'auto', ['auto', 'light', 'dark'], true)
                ? (string) $settings['theme_mode']
                : 'auto';
            $modalDefaultView = in_array($settings['modal_default_view'] ?? 'small', ['small', 'large', 'list'], true)
                ? (string) $settings['modal_default_view']
                : 'small';
            ?>
            <div id="oyiso-swatch-tooltip" class="oyiso-swatch-tooltip" role="tooltip" aria-hidden="true" data-oyiso-theme="<?php echo esc_attr($themeMode); ?>"></div>
            <div id="oyiso-swatch-toast" class="oyiso-swatch-toast" role="status" aria-live="polite" data-oyiso-theme="<?php echo esc_attr($themeMode); ?>"></div>
            <?php if ($settings['card_mode'] !== 'off'): ?>
                <div id="oyiso-swatch-modal" class="oyiso-swatch-modal" aria-hidden="true" data-oos-behavior="<?php echo esc_attr($settings['oos_behavior']); ?>" data-oyiso-theme="<?php echo esc_attr($themeMode); ?>" data-oyiso-modal-view="<?php echo esc_attr($modalDefaultView); ?>">
                    <div class="oyiso-swatch-modal__backdrop" data-oyiso-modal-close></div>
                    <div class="oyiso-swatch-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="oyiso-swatch-modal-title" tabindex="-1"></div>
                </div>
                <?php
                $preloadLimit = max(0, (int) apply_filters('oyiso_wc_variation_swatches_preload_limit', 12));
                $preloadMaxBytes = max(0, (int) apply_filters('oyiso_wc_variation_swatches_preload_max_bytes', 65536));
                if ($preloadLimit > 0 && self::$modalPreloadIds !== []) {
                    $preloaded = [];
                    $count = 0;
                    $estimatedBytes = 2;
                    foreach (array_keys(self::$modalPreloadIds) as $pid) {
                        if (++$count > $preloadLimit) {
                            break;
                        }
                        $payload = Oyiso_WC_Variation_Swatches_Data::buildModalPayload((int) $pid, $settings);
                        if (is_wp_error($payload)) {
                            continue;
                        }
                        $entryJson = wp_json_encode($payload, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
                        if (!is_string($entryJson)) {
                            continue;
                        }
                        $entryBytes = strlen($entryJson) + strlen((string) $pid) + 6;
                        if ($preloadMaxBytes > 0 && $preloaded !== [] && ($estimatedBytes + $entryBytes) > $preloadMaxBytes) {
                            break;
                        }
                        $preloaded[(string) $pid] = $payload;
                        $estimatedBytes += $entryBytes;
                    }
                    if ($preloaded !== []) {
                        echo '<script type="application/json" id="oyiso-swatch-preload">'
                            . wp_json_encode($preloaded, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT)
                            . '</script>';
                    }
                }
                ?>
            <?php endif;
        }

        /**
         * Single product page: preserve original <select> (visually hidden) and render swatches right after it.
         *
         * @param array<string, mixed> $args
         */
        public static function filterDropdownHtml(string $html, array $args): string
        {
            $product = $args['product'] ?? null;
            $attribute = is_string($args['attribute'] ?? null) ? $args['attribute'] : '';
            $options = is_array($args['options'] ?? null) ? $args['options'] : [];

            if (!$product instanceof WC_Product_Variable || $attribute === '' || $options === []) {
                return $html;
            }

            $settings = self::getSettings();
            $descriptor = Oyiso_WC_Variation_Swatches_Data::buildAttributeDescriptor($product, $attribute, $options, $settings);
            if ($descriptor['terms'] === []) {
                return $html;
            }

            $selected = isset($args['selected']) && is_scalar($args['selected']) ? (string) $args['selected'] : '';
            $attrName = isset($args['name']) && is_string($args['name']) && $args['name'] !== ''
                ? $args['name']
                : 'attribute_' . sanitize_title($attribute);

            $swatchesHtml = self::renderSwatchGroupHtml($descriptor, [
                'selected' => $selected,
                'context' => 'single',
                'oos_behavior' => $settings['oos_behavior'],
                'show_tooltip' => $settings['show_tooltip'],
                'attr_name' => $attrName,
            ]);

            if (preg_match('/<select\b[^>]*\bclass=(["\'])(.*?)\1/i', $html)) {
                $hiddenSelect = preg_replace(
                    '/(<select\b[^>]*\bclass=(["\']))(.*?)(\2)/i',
                    '$1$3 oyiso-swatch-native-select$4',
                    $html,
                    1
                );
            } else {
                $hiddenSelect = preg_replace('/<select\b/i', '<select class="oyiso-swatch-native-select"', $html, 1);
            }
            if (is_string($hiddenSelect)) {
                $hiddenSelect = preg_replace('/<select\b/i', '<select tabindex="-1" aria-hidden="true"', $hiddenSelect, 1);
            }
            if (!is_string($hiddenSelect)) {
                $hiddenSelect = $html;
            }

            self::$swatchesRendered = true;
            self::enqueueAssetsNow();

            $themeMode = in_array($settings['theme_mode'] ?? 'auto', ['auto', 'light', 'dark'], true)
                ? (string) $settings['theme_mode']
                : 'auto';

            return '<div class="oyiso-swatch-field" data-oyiso-swatch-field="' . esc_attr($attrName) . '" data-oyiso-attr-label="' . esc_attr($descriptor['label']) . '" data-oyiso-theme="' . esc_attr($themeMode) . '">'
                . $hiddenSelect
                . $swatchesHtml
                . '</div>';
        }

        public static function renderClassicCardSwatches(): void
        {
            global $product;
            if (!$product instanceof WC_Product_Variable) {
                return;
            }

            $productId = (int) $product->get_id();
            $settings = self::getSettings();
            $markup = self::buildCardSwatchesMarkup($product, $settings);
            if ($markup === '') {
                return;
            }

            self::$swatchesRendered = true;
            self::enqueueAssetsNow();
            self::$renderedInLoop[$productId] = true;
            echo $markup; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
        }

        /** @param mixed $args */
        public static function filterClassicLoopButton(mixed $html, mixed $product = null, mixed $args = []): mixed
        {
            if (!is_string($html) || !$product instanceof WC_Product_Variable) {
                return $html;
            }

            $settings = self::getSettings();
            $mode = $settings['card_mode'];
            if ($mode === 'off') {
                return $html;
            }

            // Never hijack "Read more" buttons on out-of-stock or unpurchasable variable products.
            if (!$product->is_purchasable() || !$product->is_in_stock() || !Oyiso_WC_Variation_Swatches_Data::hasPurchasableVariations($product)) {
                return $html;
            }

            $productId = (int) $product->get_id();
            return self::injectTriggerAttributes($html, $productId, $mode);
        }

        /**
         * WooCommerce Block Theme compatibility (Product Collection / Query Loop / Twenty Twenty-Five).
         *
         * @param array<string, mixed> $parsedBlock
         */
        public static function filterBlockProductButton(mixed $blockContent, mixed $parsedBlock = [], mixed $block = null): mixed
        {
            if (!is_string($blockContent) || !$block instanceof WP_Block) {
                return $blockContent;
            }
            if ($blockContent === '') {
                return $blockContent;
            }

            $settings = self::getSettings();
            $mode = $settings['card_mode'];
            if ($mode === 'off') {
                return $blockContent;
            }

            $postId = isset($block->context['postId']) ? absint($block->context['postId']) : 0;
            if ($postId <= 0) {
                global $product;
                $postId = $product instanceof WC_Product ? (int) $product->get_id() : 0;
            }
            if ($postId <= 0) {
                return $blockContent;
            }

            $productObj = wc_get_product($postId);
            if (!$productObj instanceof WC_Product_Variable) {
                return $blockContent;
            }

            // Never hijack "Read more" buttons on out-of-stock or unpurchasable variable products.
            if (!$productObj->is_purchasable() || !$productObj->is_in_stock() || !Oyiso_WC_Variation_Swatches_Data::hasPurchasableVariations($productObj)) {
                return $blockContent;
            }

            $updatedButton = self::injectTriggerAttributes($blockContent, $postId, $mode);
            $swatchesMarkup = '';
            if (!empty(self::$renderedInLoop[$postId])) {
                // Consume the classic-loop dedup flag for this card so a second card for the same product still renders swatches.
                unset(self::$renderedInLoop[$postId]);
            } else {
                $swatchesMarkup = self::buildCardSwatchesMarkup($productObj, $settings);
            }

            return $swatchesMarkup . $updatedButton;
        }

        private static function injectTriggerAttributes(string $html, int $productId, string $mode): string
        {
            self::$swatchesRendered = true;
            self::enqueueAssetsNow();
            if ($productId > 0) {
                self::$modalPreloadIds[$productId] = true;
            }
            if (str_contains($html, 'data-oyiso-swatch-trigger=')) {
                return $html;
            }

            $attrs = sprintf(
                ' data-oyiso-swatch-trigger="%d" data-oyiso-swatch-mode="%s"',
                $productId,
                esc_attr($mode)
            );

            $replaced = preg_replace('/<(a|button)\b/i', '<$1' . $attrs, $html, 1);
            return is_string($replaced) ? $replaced : $html;
        }

        /** @param array<string, mixed> $settings */
        public static function buildCardSwatchesMarkup(WC_Product_Variable $product, array $settings): string
        {
            if (!$product->is_purchasable() || !$product->is_in_stock() || !Oyiso_WC_Variation_Swatches_Data::hasPurchasableVariations($product)) {
                return '';
            }

            $cardData = Oyiso_WC_Variation_Swatches_Data::buildCardData($product, $settings);
            if ($cardData === null) {
                return '';
            }

            $productId = (int) $product->get_id();
            $mode = (string) $cardData['mode'];
            $rawLimitMode = is_string($settings['card_limit_mode'] ?? null) ? $settings['card_limit_mode'] : 'auto';
            $limitMode = in_array($rawLimitMode, ['auto', 'fixed', 'all'], true) ? $rawLimitMode : 'auto';
            $themeMode = in_array($settings['theme_mode'] ?? 'auto', ['auto', 'light', 'dark'], true)
                ? (string) $settings['theme_mode']
                : 'auto';
            $maxRows = max(1, min(5, (int) ($settings['card_max_rows'] ?? 1)));
            $cardSwatchSize = max(18, (int) ($settings['card_swatch_size'] ?? 32));
            $autoMaxHeight = $cardSwatchSize * $maxRows + 6 * ($maxRows - 1) + 8;
            $maxSwatches = (int) $settings['card_max_swatches'];
            $oosBehavior = (string) $settings['oos_behavior'];
            $showTooltip = (bool) $settings['show_tooltip'];

            if ($mode === 'hybrid') {
                $primary = $cardData['primary'];
                $terms = self::filterVisibleTerms($primary['terms'], $oosBehavior);
                if ($terms === []) {
                    return '';
                }

                $totalTerms = count($terms);
                $moreLabel = oyiso_t('Select options');
                $autoAttrs = '';

                if ($limitMode === 'auto') {
                    $perRowCap = max(8, (int) ceil(600 / max(24, $cardSwatchSize + 6)));
                    $renderCap = max(12, $maxRows * $perRowCap);
                    $shown = array_slice($terms, 0, $renderCap);
                    $initialOverflow = $totalTerms - count($shown);
                    $moreClasses = $initialOverflow > 0
                        ? 'oyiso-swatch oyiso-swatch--more'
                        : 'oyiso-swatch oyiso-swatch--more is-auto-hidden';
                    $extraButton = sprintf(
                        '<button type="button" class="%s" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="%d" data-oyiso-swatch-mode="modal" aria-label="%s"%s>%s</button>',
                        $moreClasses,
                        $productId,
                        esc_attr($moreLabel),
                        $showTooltip ? ' data-oyiso-tooltip="' . esc_attr($moreLabel) . '"' : '',
                        $initialOverflow > 0 ? '+' . $initialOverflow : '+0'
                    );
                    $autoAttrs = sprintf(
                        ' data-oyiso-auto-rows="%d" data-oyiso-total-terms="%d" style="--oyiso-auto-rows:%d;--oyiso-auto-max-h:%dpx;"',
                        $maxRows,
                        $totalTerms,
                        $maxRows,
                        $autoMaxHeight
                    );
                } elseif ($limitMode === 'all') {
                    $shown = $terms;
                    $extraButton = '';
                } else {
                    $shown = $maxSwatches > 0 ? array_slice($terms, 0, $maxSwatches) : $terms;
                    $overflow = $totalTerms - count($shown);
                    $extraButton = $overflow > 0
                        ? sprintf(
                            '<button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-swatch-trigger="%d" data-oyiso-swatch-mode="modal" aria-label="%s"%s>+%d</button>',
                            $productId,
                            esc_attr($moreLabel),
                            $showTooltip ? ' data-oyiso-tooltip="' . esc_attr($moreLabel) . '"' : '',
                            $overflow
                        )
                        : '';
                }

                $descriptor = $primary;
                $descriptor['terms'] = $shown;

                $groupHtml = self::renderSwatchGroupHtml($descriptor, [
                    'selected' => '',
                    'context' => 'card',
                    'oos_behavior' => $oosBehavior,
                    'show_tooltip' => $showTooltip,
                    'attr_name' => $primary['key'],
                    'extra_html' => $extraButton,
                    'parent_price_html' => (string) $product->get_price_html(),
                ]);

                $singleAttr = (int) ($cardData['attribute_count'] ?? 0) === 1 ? '1' : '0';
                return sprintf(
                    '<div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="%d" data-oyiso-mode="hybrid" data-oyiso-single-attr="%s" data-oos-behavior="%s" data-oyiso-theme="%s"%s>%s</div>',
                    $productId,
                    $singleAttr,
                    esc_attr($oosBehavior),
                    esc_attr($themeMode),
                    $autoAttrs,
                    $groupHtml
                );
            }

            // Inline mode
            $attributes = $cardData['attributes'];
            $rows = '';
            foreach ($attributes as $index => $attr) {
                $terms = self::filterVisibleTerms($attr['terms'], $oosBehavior);
                if ($terms === []) {
                    continue;
                }

                $isPrimary = $index === 0;
                $useAuto = $isPrimary && $limitMode === 'auto';
                $overflow = ($isPrimary && $limitMode === 'fixed' && $maxSwatches > 0) ? max(0, count($terms) - $maxSwatches) : 0;
                $attrCopy = $attr;
                $attrCopy['terms'] = $terms;

                $extraAutoExpand = '';
                $rowAutoAttrs = '';
                if ($useAuto) {
                    $expandLabel = oyiso_t('More');
                    $extraAutoExpand = sprintf(
                        '<button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-inline-expand data-oyiso-auto-more="1" aria-expanded="false" aria-label="%s"%s>+0</button>',
                        esc_attr($expandLabel),
                        $showTooltip ? ' data-oyiso-tooltip="' . esc_attr($expandLabel) . '"' : ''
                    );
                    $rowAutoAttrs = sprintf(
                        ' data-oyiso-auto-rows="%d" data-oyiso-total-terms="%d" style="--oyiso-auto-rows:%d;--oyiso-auto-max-h:%dpx;"',
                        $maxRows,
                        count($terms),
                        $maxRows,
                        $autoMaxHeight
                    );
                }

                $groupHtml = self::renderSwatchGroupHtml($attrCopy, [
                    'selected' => $attr['default'],
                    'context' => 'card-inline',
                    'oos_behavior' => $oosBehavior,
                    'show_tooltip' => $showTooltip,
                    'attr_name' => $attr['key'],
                    'collapse_after' => $overflow > 0 ? $maxSwatches : 0,
                    'extra_html' => $extraAutoExpand,
                ]);

                $attrLabel = rtrim(trim((string) $attr['label']), ":：\t\n\r\0\x0B") . ':';
                $rows .= '<div class="oyiso-card-swatches__row" data-oyiso-inline-attr="' . esc_attr($attr['key']) . '"' . $rowAutoAttrs . '>'
                    . '<div class="oyiso-card-swatches__head"><span class="oyiso-card-swatches__label">' . esc_html($attrLabel) . '</span><span class="oyiso-card-swatches__selected" data-oyiso-selected-label></span></div>'
                    . $groupHtml
                    . '</div>';
            }

            if ($rows === '') {
                return '';
            }

            $variationsJson = wp_json_encode($cardData['variations']);
            return sprintf(
                '<div class="oyiso-card-swatches oyiso-card-swatches--inline" data-oyiso-card-swatches="%d" data-oyiso-mode="inline" data-oos-behavior="%s" data-oyiso-theme="%s" data-oyiso-variations="%s">%s</div>',
                $productId,
                esc_attr($oosBehavior),
                esc_attr($themeMode),
                esc_attr(is_string($variationsJson) ? $variationsJson : '[]'),
                $rows
            );
        }

        /**
         * @param list<array<string, mixed>> $terms
         * @return list<array<string, mixed>>
         */
        private static function filterVisibleTerms(array $terms, string $oosBehavior): array
        {
            if ($oosBehavior !== 'hide') {
                return $terms;
            }
            return array_values(array_filter($terms, static fn(array $t): bool => !empty($t['in_stock'])));
        }

        /**
         * @param array<string, mixed> $descriptor
         * @param array<string, mixed> $opts
         */
        public static function renderSwatchGroupHtml(array $descriptor, array $opts): string
        {
            $style = (string) ($descriptor['style'] ?? 'auto_image');
            $radius = $descriptor['radius'] ?? null;
            $terms = is_array($descriptor['terms'] ?? null) ? $descriptor['terms'] : [];
            $selected = (string) ($opts['selected'] ?? '');
            $context = (string) ($opts['context'] ?? 'single');
            $oosBehavior = (string) ($opts['oos_behavior'] ?? 'cross');
            $showTooltip = (bool) ($opts['show_tooltip'] ?? true);
            $attrName = (string) ($opts['attr_name'] ?? '');
            $extraHtml = (string) ($opts['extra_html'] ?? '');
            $collapseAfter = (int) ($opts['collapse_after'] ?? 0);
            $parentPriceHtml = (string) ($opts['parent_price_html'] ?? '');

            $styleAttr = is_int($radius) ? ' style="--oyiso-swatch-radius:' . $radius . 'px;"' : '';
            $buttons = '';
            $hiddenCount = 0;

            foreach ($terms as $idx => $term) {
                $slug = (string) ($term['slug'] ?? '');
                $label = (string) ($term['label'] ?? $slug);
                $inStock = !array_key_exists('in_stock', $term) || !empty($term['in_stock']);
                $isOos = !$inStock;

                if ($isOos && $oosBehavior === 'hide' && $context !== 'single') {
                    continue;
                }

                $isCollapsed = $collapseAfter > 0 && $idx >= $collapseAfter;
                if ($isCollapsed) {
                    $hiddenCount++;
                }

                $buttons .= self::renderSingleSwatchButton($term, $style, [
                    'selected' => $selected !== '' && $selected === $slug,
                    'oos' => $isOos,
                    'context' => $context,
                    'show_tooltip' => $showTooltip,
                    'attr_name' => $attrName,
                    'collapsed' => $isCollapsed,
                    'parent_price_html' => $parentPriceHtml,
                ]);
            }

            if ($hiddenCount > 0) {
                $expandLabel = oyiso_t('More');
                $buttons .= sprintf(
                    '<button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-inline-expand aria-expanded="false" aria-label="%s"%s>+%d</button>',
                    esc_attr($expandLabel),
                    $showTooltip ? ' data-oyiso-tooltip="' . esc_attr($expandLabel) . '"' : '',
                    $hiddenCount
                );
            }

            return sprintf(
                '<div class="oyiso-swatches oyiso-swatches--%s" role="radiogroup" aria-label="%s" data-oyiso-attr="%s" data-oos-behavior="%s"%s>%s%s</div>',
                esc_attr($context),
                esc_attr((string) ($descriptor['label'] ?? '')),
                esc_attr($attrName),
                esc_attr($oosBehavior),
                $styleAttr,
                $buttons,
                $extraHtml
            );
        }

        /**
         * @param array<string, mixed> $term
         * @param array<string, mixed> $opts
         */
        private static function renderSingleSwatchButton(array $term, string $style, array $opts): string
        {
            $slug = (string) ($term['slug'] ?? '');
            $label = (string) ($term['label'] ?? $slug);
            $image = (string) ($term['image'] ?? '');
            $catalogImage = (string) ($term['catalog_image'] ?? $image);
            $catalogSrcset = (string) ($term['catalog_srcset'] ?? '');
            $catalogSizes = (string) ($term['catalog_sizes'] ?? '');
            $color = (string) ($term['color'] ?? '');
            $colorSecondary = (string) ($term['color_secondary'] ?? '');
            $priceHtml = (string) ($term['price_html'] ?? '');
            $variationId = (int) ($term['variation_id'] ?? 0);

            $selected = !empty($opts['selected']);
            $oos = !empty($opts['oos']);
            $showTooltip = !empty($opts['show_tooltip']);
            $collapsed = !empty($opts['collapsed']);

            // Resolve actual visual variant with clean fallback when image/color is missing
            $resolvedStyle = $style;
            if ($resolvedStyle === 'auto_image' && $image === '') {
                $resolvedStyle = 'label';
            } elseif ($resolvedStyle === 'image_label' && $image === '') {
                $resolvedStyle = 'label';
            } elseif ($resolvedStyle === 'color' && $color === '') {
                $resolvedStyle = 'label';
            }

            $classes = ['oyiso-swatch', 'oyiso-swatch--' . str_replace('_', '-', $resolvedStyle)];
            if ($selected) {
                $classes[] = 'is-selected';
            }
            if ($oos) {
                $classes[] = 'is-oos';
            }
            if ($collapsed) {
                $classes[] = 'is-collapsed';
            }

            $context = (string) ($opts['context'] ?? 'single');
            $needsTooltip = $showTooltip && (
                in_array($resolvedStyle, ['auto_image', 'color'], true)
                || (in_array($context, ['card', 'card-inline'], true) && in_array($resolvedStyle, ['label', 'image_label'], true))
            );
            $tooltipText = $oos ? ($label . ' (' . oyiso_t('Out of stock') . ')') : $label;

            $attrs = [
                'type="button"',
                'class="' . esc_attr(implode(' ', $classes)) . '"',
                'role="radio"',
                'aria-checked="' . ($selected ? 'true' : 'false') . '"',
                'aria-label="' . esc_attr($label) . '"',
                'data-value="' . esc_attr($slug) . '"',
                'data-label="' . esc_attr($label) . '"',
            ];

            $isCardContext = $context === 'card' || $context === 'card-inline';
            $parentPriceHtml = (string) ($opts['parent_price_html'] ?? '');

            if ($needsTooltip) {
                $attrs[] = 'data-oyiso-tooltip="' . esc_attr($tooltipText) . '"';
            }
            if ($isCardContext && $catalogImage !== '') {
                $attrs[] = 'data-image="' . esc_url($catalogImage) . '"';
            }
            if ($context === 'card' && $priceHtml !== '' && $priceHtml !== $parentPriceHtml) {
                $attrs[] = 'data-price-html="' . esc_attr($priceHtml) . '"';
            }
            if ($context === 'card' && $variationId > 0 && !$oos) {
                $attrs[] = 'data-variation-id="' . $variationId . '"';
            }
            if ($collapsed) {
                $attrs[] = 'data-oyiso-collapsed="1"';
            }

            if ($resolvedStyle === 'auto_image') {
                $inner = '<span class="oyiso-swatch__media"><img src="' . esc_url($image) . '" alt="' . esc_attr($label) . '" loading="lazy" decoding="async" /></span>';
            } elseif ($resolvedStyle === 'image_label') {
                $inner = '<span class="oyiso-swatch__thumb"><img src="' . esc_url($image) . '" alt="" loading="lazy" decoding="async" /></span>'
                    . '<span class="oyiso-swatch__text">' . esc_html($label) . '</span>';
            } elseif ($resolvedStyle === 'color') {
                $bg = $colorSecondary !== ''
                    ? sprintf('linear-gradient(135deg, %s 50%%, %s 50%%)', $color, $colorSecondary)
                    : $color;
                $inner = '<span class="oyiso-swatch__color" style="background:' . esc_attr($bg) . ';"></span>';
            } else {
                $inner = '<span class="oyiso-swatch__text">' . esc_html($label) . '</span>';
            }

            return '<button ' . implode(' ', $attrs) . '>' . $inner . '</button>';
        }
    }

    Oyiso_WC_Variation_Swatches::init();
}
