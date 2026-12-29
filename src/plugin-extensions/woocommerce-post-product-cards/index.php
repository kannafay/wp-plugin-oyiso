<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once dirname(__DIR__, 2) . '/i18n.php';

final class Oyiso_WC_Post_Product_Cards
{
    public const OPTION_ENABLED = 'oyiso_wc_post_product_cards_enabled';
    public const OPTION_SETTINGS = 'oyiso_wc_post_product_cards_options';
    public const META_KEY = '_oyiso_post_product_cards';
    public const NONCE_ACTION = 'oyiso_post_product_cards_save';
    public const NONCE_FIELD = 'oyiso_post_product_cards_nonce';
    public const PAYLOAD_FIELD = 'oyiso_post_product_cards_payload';
    public const AJAX_SEARCH_ACTION = 'oyiso_post_product_cards_search';
    public const AJAX_SEARCH_NONCE = 'oyiso_post_product_cards_search_nonce';
    public const AJAX_PREVIEW_ACTION = 'oyiso_post_product_cards_preview';
    public const AJAX_PREVIEW_NONCE = 'oyiso_post_product_cards_preview_nonce';
    public const FRONTEND_STYLE_HANDLE = 'oyiso-post-product-cards';
    public const METABOX_ASSET_HANDLE = 'oyiso-post-product-cards-metabox';
    public const SHORTCODE = 'oyiso_product_cards';
    public const MAX_ITEMS = 12;

    /** @var list<string> */
    public const TEMPLATES = ['editorial', 'showcase', 'minimal', 'spotlight', 'compact', 'glass'];

    /** @var list<string> */
    public const PLACEMENTS = ['smart_inline', 'after_content', 'before_content', 'after_first_p', 'manual_only'];

    private static bool $rendering = false;

    private static function defaultAccentColor(): string
    {
        return class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::defaultStorefrontAccent('#3858e9')
            : '#3858e9';
    }

    /** @return array<string, mixed> */
    public static function getDefaults(): array
    {
        return [
            'template' => 'editorial',
            'theme' => 'light',
            'accent_mode' => 'follow',
            'accent' => self::defaultAccentColor(),
            'placement' => 'smart_inline',
            'section_title' => '',
            'cta_text' => oyiso_t('Shop Now'),
            'show_price' => true,
            'show_attributes' => true,
            'show_excerpt' => true,
            'open_new_tab' => true,
            'nofollow' => false,
        ];
    }

    /** @return list<array{id: string, label: string, desc: string}> */
    public static function getTemplateDefinitions(): array
    {
        return [
            ['id' => 'editorial', 'label' => '横版推荐', 'desc' => '左图右文，价格与按钮独立右列'],
            ['id' => 'showcase', 'label' => '橱窗网格', 'desc' => '大图置顶，多商品自动双列展示'],
            ['id' => 'minimal', 'label' => '极简线条', 'desc' => '上下细线收束，轻盈融入正文'],
            ['id' => 'spotlight', 'label' => '焦点展台', 'desc' => '浅色展台底座，主推高转化样式'],
            ['id' => 'compact', 'label' => '紧凑横条', 'desc' => '低高度单行条幅，减少阅读打断'],
            ['id' => 'glass', 'label' => '质感层卡', 'desc' => '柔光层次边框，明暗两色均通透'],
        ];
    }

    /** @return array<string, string> */
    public static function getPlacementLabels(): array
    {
        return [
            'smart_inline' => '智能穿插',
            'after_content' => '文章末尾',
            'before_content' => '文章开头',
            'after_first_p' => '首段之后',
            'manual_only' => '仅短代码',
        ];
    }

    public static function normalizeHexColor(mixed $value, string $fallback = '#3858e9'): string
    {
        if (!is_string($value)) {
            return $fallback;
        }
        $trimmed = strtolower(trim($value));
        if (!preg_match('/^#(?:[\da-f]{3}|[\da-f]{6})$/', $trimmed)) {
            return $fallback;
        }
        if (strlen($trimmed) === 4) {
            return '#' . $trimmed[1] . $trimmed[1] . $trimmed[2] . $trimmed[2] . $trimmed[3] . $trimmed[3];
        }
        return $trimmed;
    }

    /** @return array<string, string> */
    public static function computeAccentVars(string $accentHex): array
    {
        $accent = self::normalizeHexColor($accentHex, '#3858e9');
        $r = hexdec(substr($accent, 1, 2)) / 255;
        $g = hexdec(substr($accent, 3, 2)) / 255;
        $b = hexdec(substr($accent, 5, 2)) / 255;

        $lin = static fn(float $c): float => $c <= 0.04045 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        $lum = 0.2126 * $lin($r) + 0.7152 * $lin($g) + 0.0722 * $lin($b);
        $onAccent = (($lum + 0.05) / 0.05) > (1.05 / ($lum + 0.05)) ? '#000000' : '#ffffff';

        if ($lum < 0.04) {
            $hover = sprintf(
                '#%02x%02x%02x',
                min(255, (int) round($r * 255) + 22),
                min(255, (int) round($g * 255) + 22),
                min(255, (int) round($b * 255) + 22)
            );
        } else {
            $hover = sprintf(
                '#%02x%02x%02x',
                max(0, (int) round($r * 255 * 0.88)),
                max(0, (int) round($g * 255 * 0.88)),
                max(0, (int) round($b * 255 * 0.88))
            );
        }

        $darkAccent = $lum < 0.06 ? '#f4f4f5' : $accent;
        $darkHover = $lum < 0.06 ? '#ffffff' : $hover;
        $onDarkAccent = $lum < 0.06 ? '#111827' : $onAccent;

        return [
            '--oyiso-pc-accent' => $accent,
            '--oyiso-pc-on-accent' => $onAccent,
            '--oyiso-pc-accent-hover' => $hover,
            '--oyiso-pc-accent-soft' => sprintf('rgba(%d, %d, %d, 0.10)', (int) round($r * 255), (int) round($g * 255), (int) round($b * 255)),
            '--oyiso-pc-accent-border' => sprintf('rgba(%d, %d, %d, 0.24)', (int) round($r * 255), (int) round($g * 255), (int) round($b * 255)),
            '--oyiso-pc-dark-accent' => $darkAccent,
            '--oyiso-pc-on-dark-accent' => $onDarkAccent,
            '--oyiso-pc-dark-accent-hover' => $darkHover,
        ];
    }

    /** @param array<string, mixed>|null $raw */
    public static function getSettings(?array $raw = null): array
    {
        $defaults = self::getDefaults();
        if ($raw === null) {
            $all = get_option('oyiso', []);
            $raw = is_array($all) && is_array($all[self::OPTION_SETTINGS] ?? null)
                ? $all[self::OPTION_SETTINGS]
                : [];
        }
        $settings = self::sanitizeSettings($raw, $defaults);
        if (($settings['accent_mode'] ?? 'follow') === 'follow') {
            $settings['accent'] = self::defaultAccentColor();
        }
        return $settings;
    }

    public static function isEnabled(?array $allOptions = null): bool
    {
        if ($allOptions === null) {
            $saved = get_option('oyiso', []);
            $allOptions = is_array($saved) ? $saved : [];
        }
        return !empty($allOptions[self::OPTION_ENABLED]);
    }

    /**
     * @param mixed $input
     * @param array<string, mixed>|null $defaults
     * @return array<string, mixed>
     */
    public static function sanitizeSettings(mixed $input, ?array $defaults = null): array
    {
        $base = $defaults ?? self::getDefaults();
        $data = is_array($input) ? $input : [];

        $template = is_string($data['template'] ?? null) ? trim($data['template']) : $base['template'];
        if (!in_array($template, self::TEMPLATES, true)) {
            $template = $base['template'];
        }

        $theme = is_string($data['theme'] ?? null) && trim($data['theme']) === 'dark' ? 'dark' : 'light';
        $accentMode = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::resolveStorefrontAccentMode($data, 'accent', '#3858e9')
            : (in_array(trim((string) ($data['accent_mode'] ?? '')), ['follow', 'custom'], true) ? trim((string) $data['accent_mode']) : 'follow');
        $accent = self::normalizeHexColor($data['accent'] ?? $base['accent'], (string) $base['accent']);

        $placement = is_string($data['placement'] ?? null) ? trim($data['placement']) : $base['placement'];
        if (!in_array($placement, self::PLACEMENTS, true)) {
            $placement = $base['placement'];
        }

        $sectionTitle = is_string($data['section_title'] ?? null)
            ? sanitize_text_field(mb_substr(trim($data['section_title']), 0, 60))
            : (string) $base['section_title'];

        $ctaRaw = is_string($data['cta_text'] ?? null) ? sanitize_text_field(mb_substr(trim($data['cta_text']), 0, 32)) : '';
        $ctaText = $ctaRaw !== '' ? $ctaRaw : (string) $base['cta_text'];

        $toBool = static function (array $src, string $key, bool $fallback): bool {
            if (!array_key_exists($key, $src)) {
                return $fallback;
            }
            $val = $src[$key];
            if (is_bool($val)) {
                return $val;
            }
            return !in_array(strtolower(trim((string) $val)), ['', '0', 'false', 'no', 'off'], true);
        };

        return [
            'template' => $template,
            'theme' => $theme,
            'accent_mode' => $accentMode,
            'accent' => $accent,
            'placement' => $placement,
            'section_title' => $sectionTitle,
            'cta_text' => $ctaText,
            'show_price' => $toBool($data, 'show_price', (bool) $base['show_price']),
            'show_attributes' => $toBool($data, 'show_attributes', (bool) $base['show_attributes']),
            'show_excerpt' => $toBool($data, 'show_excerpt', (bool) $base['show_excerpt']),
            'open_new_tab' => $toBool($data, 'open_new_tab', (bool) $base['open_new_tab']),
            'nofollow' => $toBool($data, 'nofollow', (bool) $base['nofollow']),
        ];
    }

    /**
     * Sanitize per-post metabox meta payload.
     *
     * @param mixed $raw
     * @return array{placement: string, section_title: string, items: list<array{product_id: int, variation_id: int, badge: string}>}
     */
    public static function sanitizePostMeta(mixed $raw): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            $raw = is_array($decoded) ? $decoded : [];
        }
        if (!is_array($raw)) {
            $raw = [];
        }

        $placement = is_string($raw['placement'] ?? null) ? trim($raw['placement']) : 'default';
        if ($placement !== 'default' && !in_array($placement, self::PLACEMENTS, true)) {
            $placement = 'default';
        }

        $sectionTitle = is_string($raw['section_title'] ?? null)
            ? sanitize_text_field(mb_substr(trim($raw['section_title']), 0, 60))
            : '';

        $items = [];
        $seen = [];
        $rawItems = is_array($raw['items'] ?? null) ? $raw['items'] : [];
        foreach ($rawItems as $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $productId = isset($entry['product_id']) ? (int) $entry['product_id'] : 0;
            $variationId = isset($entry['variation_id']) ? (int) $entry['variation_id'] : 0;
            if ($productId <= 0 && $variationId <= 0) {
                continue;
            }
            if ($productId <= 0 && $variationId > 0) {
                $productId = (int) wp_get_post_parent_id($variationId);
            }
            if ($productId <= 0) {
                continue;
            }
            $dedupeKey = $productId . ':' . max(0, $variationId);
            if (isset($seen[$dedupeKey])) {
                continue;
            }
            $seen[$dedupeKey] = true;

            $badge = is_string($entry['badge'] ?? null)
                ? sanitize_text_field(mb_substr(trim($entry['badge']), 0, 24))
                : '';

            $items[] = [
                'product_id' => $productId,
                'variation_id' => max(0, $variationId),
                'badge' => $badge,
            ];
            if (count($items) >= self::MAX_ITEMS) {
                break;
            }
        }

        return [
            'placement' => $placement,
            'section_title' => $sectionTitle,
            'items' => $items,
        ];
    }

    /** @return array{placement: string, section_title: string, items: list<array{product_id: int, variation_id: int, badge: string}>} */
    public static function getPostMeta(int $postId): array
    {
        if ($postId <= 0) {
            return ['placement' => 'default', 'section_title' => '', 'items' => []];
        }
        $raw = get_post_meta($postId, self::META_KEY, true);
        return self::sanitizePostMeta($raw);
    }

    public static function register(): void
    {
        add_action('admin_enqueue_scripts', [self::class, 'enqueueSettingsPreviewStyle'], 25);

        if (!class_exists('WooCommerce') || !self::isEnabled()) {
            return;
        }

        add_shortcode(self::SHORTCODE, [self::class, 'renderShortcode']);
        add_action('wp_enqueue_scripts', [self::class, 'enqueueFrontendAssets'], 25);
        add_filter('the_content', [self::class, 'filterPostContent'], 25);

        if (did_action('init')) {
            self::registerPostMeta();
        } else {
            add_action('init', [self::class, 'registerPostMeta'], 20);
        }

        if (is_admin()) {
            add_action('add_meta_boxes', [self::class, 'registerMetaBox']);
            add_action('save_post_post', [self::class, 'saveMetaBox'], 10, 2);
            add_action('admin_enqueue_scripts', [self::class, 'enqueueMetaboxAssets'], 25);
            add_action('wp_ajax_' . self::AJAX_SEARCH_ACTION, [self::class, 'ajaxSearchProducts']);
            add_action('wp_ajax_' . self::AJAX_PREVIEW_ACTION, [self::class, 'ajaxPreviewShortcode']);
        }
    }

    public static function registerPostMeta(): void
    {
        if (!function_exists('register_post_meta')) {
            return;
        }
        register_post_meta('post', self::META_KEY, [
            'type' => 'object',
            'single' => true,
            'default' => [
                'placement' => 'default',
                'section_title' => '',
                'items' => [],
            ],
            'sanitize_callback' => static fn(mixed $value): array => self::sanitizePostMeta($value),
            'auth_callback' => static fn(bool $allowed, string $metaKey, int $postId): bool => current_user_can('edit_post', $postId),
            'show_in_rest' => [
                'schema' => [
                    'type' => 'object',
                    'additionalProperties' => false,
                    'properties' => [
                        'placement' => [
                            'type' => 'string',
                            'enum' => array_merge(['default'], self::PLACEMENTS),
                            'default' => 'default',
                        ],
                        'section_title' => [
                            'type' => 'string',
                            'default' => '',
                        ],
                        'items' => [
                            'type' => 'array',
                            'maxItems' => self::MAX_ITEMS,
                            'default' => [],
                            'items' => [
                                'type' => 'object',
                                'additionalProperties' => false,
                                'properties' => [
                                    'product_id' => ['type' => 'integer', 'minimum' => 0],
                                    'variation_id' => ['type' => 'integer', 'minimum' => 0],
                                    'badge' => ['type' => 'string'],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ]);
    }

    public static function enqueuePreviewStylesheet(): void
    {
        self::enqueueCardStylesheet();
    }

    public static function enqueueSettingsPreviewStyle(string $hook): void
    {
        if (!function_exists('oyiso_is_settings_page_hook') || !oyiso_is_settings_page_hook($hook)) {
            return;
        }
        self::enqueueCardStylesheet();
    }

    private static function enqueueCardStylesheet(): void
    {
        $cssFile = __DIR__ . '/assets/post-product-cards.css';
        $cssUrl = plugin_dir_url(__FILE__) . 'assets/post-product-cards.css';
        $ver = file_exists($cssFile) ? (string) filemtime($cssFile) : '2.0.0';
        wp_enqueue_style(self::FRONTEND_STYLE_HANDLE, $cssUrl, [], $ver);
    }

    public static function enqueueFrontendAssets(): void
    {
        if (!is_singular()) {
            return;
        }
        $postId = (int) get_queried_object_id();
        if ($postId <= 0) {
            return;
        }
        $post = get_post($postId);
        $hasShortcode = $post instanceof WP_Post && (
            has_shortcode($post->post_content, self::SHORTCODE)
            || preg_match('/\[' . preg_quote(self::SHORTCODE, '/') . '(?:\s|\])/', $post->post_content) === 1
        );
        if (!$hasShortcode) {
            if (!is_singular('post')) {
                return;
            }
            $meta = self::getPostMeta($postId);
            if ($meta['items'] === []) {
                return;
            }
        }
        self::enqueueCardStylesheet();
    }

    public static function registerMetaBox(): void
    {
        add_meta_box(
            'oyiso-post-product-cards',
            '文章产品卡片',
            [self::class, 'renderMetaBox'],
            'post',
            'normal',
            'default'
        );
    }

    public static function renderMetaBox(WP_Post $post): void
    {
        wp_nonce_field(self::NONCE_ACTION, self::NONCE_FIELD);
        $meta = self::getPostMeta((int) $post->ID);
        printf(
            '<input type="hidden" id="oyiso-ppc-payload" name="%s" value="%s" />',
            esc_attr(self::PAYLOAD_FIELD),
            esc_attr(wp_json_encode($meta) ?: '{}')
        );
        echo '<div id="oyiso-post-product-cards-root" class="oyiso-ppc-metabox-host"></div>';
    }

    public static function saveMetaBox(int $postId, WP_Post $post): void
    {
        if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) {
            return;
        }
        if (wp_is_post_revision($postId) || $post->post_type !== 'post') {
            return;
        }
        if (empty($_POST[self::NONCE_FIELD]) || !is_string($_POST[self::NONCE_FIELD])) {
            return;
        }
        if (!wp_verify_nonce(wp_unslash($_POST[self::NONCE_FIELD]), self::NONCE_ACTION)) {
            return;
        }
        if (!current_user_can('edit_post', $postId)) {
            return;
        }
        if (!isset($_POST[self::PAYLOAD_FIELD])) {
            return;
        }

        $raw = wp_unslash((string) $_POST[self::PAYLOAD_FIELD]);
        $clean = self::sanitizePostMeta($raw);

        if ($clean['items'] === [] && $clean['placement'] === 'default' && $clean['section_title'] === '') {
            delete_post_meta($postId, self::META_KEY);
            return;
        }

        update_post_meta($postId, self::META_KEY, $clean);
    }

    public static function enqueueMetaboxAssets(string $hook): void
    {
        if (!in_array($hook, ['post.php', 'post-new.php'], true)) {
            return;
        }
        $screen = function_exists('get_current_screen') ? get_current_screen() : null;
        if (!$screen || $screen->post_type !== 'post') {
            return;
        }

        $baseDir = __DIR__ . '/assets/';
        $baseUrl = plugin_dir_url(__FILE__) . 'assets/';
        $assetFile = $baseDir . 'post-product-cards-metabox.asset.php';
        $asset = file_exists($assetFile) ? (array) require $assetFile : [];
        $deps = isset($asset['dependencies']) && is_array($asset['dependencies'])
            ? $asset['dependencies']
            : ['wp-element'];
        $jsVer = is_string($asset['version'] ?? null)
            ? $asset['version']
            : (file_exists($baseDir . 'post-product-cards-metabox.js') ? (string) filemtime($baseDir . 'post-product-cards-metabox.js') : '2.0.0');
        $cssVer = file_exists($baseDir . 'post-product-cards-metabox.css') ? (string) filemtime($baseDir . 'post-product-cards-metabox.css') : '2.0.0';

        $styleDeps = [];
        $osCssFile = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.css';
        if (file_exists($osCssFile)) {
            wp_enqueue_style(
                'oyiso-overlayscrollbars',
                plugins_url('../../admin/assets/overlayscrollbars.min.css', __FILE__),
                [],
                (string) filemtime($osCssFile)
            );
            $styleDeps[] = 'oyiso-overlayscrollbars';
        }

        wp_enqueue_style(self::METABOX_ASSET_HANDLE, $baseUrl . 'post-product-cards-metabox.css', $styleDeps, $cssVer);
        self::enqueueCardStylesheet();
        wp_enqueue_script(self::METABOX_ASSET_HANDLE, $baseUrl . 'post-product-cards-metabox.js', $deps, $jsVer, true);

        $postId = isset($_GET['post']) && is_numeric($_GET['post']) ? (int) $_GET['post'] : 0;
        $meta = self::getPostMeta($postId);
        $hydrated = self::hydrateItemsForAdmin($meta['items']);
        $settings = self::getSettings();
        $taxonomies = self::getFilterTaxonomiesForAdmin();

        wp_localize_script(self::METABOX_ASSET_HANDLE, 'oyisoPostProductCards', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'searchAction' => self::AJAX_SEARCH_ACTION,
            'searchNonce' => wp_create_nonce(self::AJAX_SEARCH_NONCE),
            'maxItems' => self::MAX_ITEMS,
            'placement' => $meta['placement'],
            'sectionTitle' => $meta['section_title'],
            'globalPlacement' => $settings['placement'],
            'globalPlacementLabel' => self::getPlacementLabels()[$settings['placement']] ?? '智能穿插',
            'items' => $hydrated,
            'categories' => $taxonomies['categories'],
            'brands' => $taxonomies['brands'],
            'shortcode' => '[' . self::SHORTCODE . ']',
            'settingsUrl' => function_exists('oyiso_get_settings_page_url')
                ? oyiso_get_settings_page_url() . '#tab=shop/storefront-display'
                : admin_url('plugins.php?page=oyiso#tab=shop/storefront-display'),
        ]);
    }

    /**
     * Build compact category & brand filter lists for the product picker modal.
     *
     * @return array{
     *   categories: list<array{id: int, name: string, count: int, depth: int}>,
     *   brands: list<array{id: int, name: string, count: int}>
     * }
     */
    public static function getFilterTaxonomiesForAdmin(): array
    {
        $categories = [];
        if (taxonomy_exists('product_cat')) {
            $rawCats = get_terms([
                'taxonomy' => 'product_cat',
                'hide_empty' => true,
                'orderby' => 'name',
                'order' => 'ASC',
            ]);
            if (is_array($rawCats) && $rawCats !== []) {
                $byParent = [];
                $existingIds = [];
                foreach ($rawCats as $term) {
                    if ($term instanceof WP_Term) {
                        $existingIds[(int) $term->term_id] = true;
                    }
                }
                foreach ($rawCats as $term) {
                    if (!$term instanceof WP_Term) {
                        continue;
                    }
                    $parentId = (int) $term->parent;
                    if ($parentId > 0 && !isset($existingIds[$parentId])) {
                        $parentId = 0;
                    }
                    $byParent[$parentId][] = $term;
                }
                $walk = static function (int $parentId, int $depth) use (&$walk, &$byParent, &$categories): void {
                    if (empty($byParent[$parentId]) || $depth > 4) {
                        return;
                    }
                    foreach ($byParent[$parentId] as $term) {
                        $categories[] = [
                            'id' => (int) $term->term_id,
                            'name' => html_entity_decode((string) $term->name, ENT_QUOTES, 'UTF-8'),
                            'count' => (int) $term->count,
                            'depth' => $depth,
                        ];
                        $walk((int) $term->term_id, $depth + 1);
                    }
                };
                $walk(0, 0);
            }
        }

        $brands = [];
        if (taxonomy_exists('product_brand')) {
            $rawBrands = get_terms([
                'taxonomy' => 'product_brand',
                'hide_empty' => true,
                'orderby' => 'name',
                'order' => 'ASC',
            ]);
            if (is_array($rawBrands)) {
                foreach ($rawBrands as $term) {
                    if (!$term instanceof WP_Term) {
                        continue;
                    }
                    $brands[] = [
                        'id' => (int) $term->term_id,
                        'name' => html_entity_decode((string) $term->name, ENT_QUOTES, 'UTF-8'),
                        'count' => (int) $term->count,
                    ];
                }
            }
        }

        return [
            'categories' => $categories,
            'brands' => $brands,
        ];
    }

    /**
     * Format readable variation attribute pairs for display.
     *
     * @return list<array{label: string, value: string}>
     */
    public static function formatVariationAttributes(WC_Product_Variation $variation, ?WC_Product $parent = null): array
    {
        $rawAttrs = $variation->get_variation_attributes(false);
        $result = [];
        foreach ($rawAttrs as $attrKey => $attrVal) {
            if (!is_string($attrVal) || $attrVal === '') {
                continue;
            }
            $taxonomy = str_starts_with($attrKey, 'attribute_') ? substr($attrKey, 10) : $attrKey;
            $label = function_exists('wc_attribute_label')
                ? (string) wc_attribute_label($taxonomy, $parent ?? $variation)
                : $taxonomy;
            $displayVal = $attrVal;
            if (taxonomy_exists($taxonomy)) {
                $term = get_term_by('slug', $attrVal, $taxonomy);
                if ($term instanceof WP_Term) {
                    $displayVal = $term->name;
                }
            }
            $result[] = [
                'label' => wp_strip_all_tags($label),
                'value' => wp_strip_all_tags($displayVal),
            ];
        }
        return $result;
    }

    /** @return list<array<string, mixed>> */
    public static function getProductVariationsSummary(WC_Product $product): array
    {
        if (!$product->is_type('variable')) {
            return [];
        }
        $list = [];
        $childIds = $product->get_children();
        foreach ($childIds as $vid) {
            $variation = wc_get_product((int) $vid);
            if (!$variation instanceof WC_Product_Variation) {
                continue;
            }
            if ($variation->get_status() !== 'publish') {
                continue;
            }
            $attrs = self::formatVariationAttributes($variation, $product);
            $attrText = implode(' / ', array_map(static fn(array $a): string => $a['value'], $attrs));
            $imgId = (int) ($variation->get_image_id() ?: $product->get_image_id());
            $thumb = $imgId > 0 ? (string) wp_get_attachment_image_url($imgId, 'thumbnail') : '';
            if ($thumb === '' && function_exists('wc_placeholder_img_src')) {
                $thumb = (string) wc_placeholder_img_src('thumbnail');
            }
            $list[] = [
                'id' => (int) $variation->get_id(),
                'label' => $attrText !== '' ? $attrText : ('#' . $variation->get_id()),
                'attributes' => $attrs,
                'sku' => (string) $variation->get_sku(),
                'priceText' => html_entity_decode(wp_strip_all_tags($variation->get_price_html()), ENT_QUOTES, 'UTF-8'),
                'inStock' => $variation->is_in_stock(),
                'stockStatus' => (string) $variation->get_stock_status(),
                'thumb' => $thumb,
            ];
        }
        usort($list, static function (array $a, array $b): int {
            $stockDiff = ($a['inStock'] ? 0 : 1) <=> ($b['inStock'] ? 0 : 1);
            if ($stockDiff !== 0) {
                return $stockDiff;
            }
            $labelDiff = strcasecmp((string) $a['label'], (string) $b['label']);
            if ($labelDiff !== 0) {
                return $labelDiff;
            }
            return ((int) $a['id']) <=> ((int) $b['id']);
        });
        return $list;
    }

    private static function isPublicProduct(WC_Product $product): bool
    {
        return $product->get_status() === 'publish' && !post_password_required((int) $product->get_id());
    }

    private static function canCurrentUserInspectProduct(WC_Product $product): bool
    {
        if (self::isPublicProduct($product)) {
            return true;
        }
        $productId = (int) $product->get_id();
        if ($productId <= 0 || $product->get_status() === 'trash') {
            return false;
        }
        if (post_password_required($productId)) {
            return current_user_can('edit_post', $productId);
        }
        if ($product->get_status() === 'private') {
            return current_user_can('read_post', $productId) || current_user_can('edit_post', $productId);
        }
        return current_user_can('edit_post', $productId);
    }

    /**
     * @param list<array{product_id: int, variation_id: int, badge: string}> $items
     * @return list<array<string, mixed>>
     */
    private static function hydrateItemsForAdmin(array $items): array
    {
        if (!function_exists('wc_get_product')) {
            return [];
        }
        $hydrated = [];
        foreach ($items as $entry) {
            $product = wc_get_product($entry['product_id']);
            if (!$product instanceof WC_Product || !self::canCurrentUserInspectProduct($product)) {
                continue;
            }
            $variation = null;
            $variationId = $entry['variation_id'];
            if ($variationId > 0) {
                $candidate = wc_get_product($variationId);
                if ($candidate instanceof WC_Product_Variation && (int) $candidate->get_parent_id() === (int) $product->get_id()) {
                    $variation = $candidate;
                } else {
                    $variationId = 0;
                }
            }

            $active = $variation ?? $product;
            $parentImgId = (int) $product->get_image_id();
            $parentThumb = $parentImgId > 0 ? (string) wp_get_attachment_image_url($parentImgId, 'thumbnail') : '';
            if ($parentThumb === '' && function_exists('wc_placeholder_img_src')) {
                $parentThumb = (string) wc_placeholder_img_src('thumbnail');
            }
            $imgId = (int) ($active->get_image_id() ?: $parentImgId);
            $thumb = $imgId > 0 ? (string) wp_get_attachment_image_url($imgId, 'thumbnail') : $parentThumb;
            $attrs = $variation instanceof WC_Product_Variation
                ? self::formatVariationAttributes($variation, $product)
                : [];
            $variations = $product->is_type('variable') ? self::getProductVariationsSummary($product) : [];

            $parentPriceText = html_entity_decode(wp_strip_all_tags($product->get_price_html()), ENT_QUOTES, 'UTF-8');
            $hydrated[] = [
                'product_id' => (int) $product->get_id(),
                'variation_id' => $variationId,
                'badge' => $entry['badge'],
                'type' => $product->get_type(),
                'title' => $product->get_name(),
                'variationLabel' => implode(' / ', array_map(static fn(array $a): string => $a['value'], $attrs)),
                'sku' => (string) ($active->get_sku() ?: $product->get_sku()),
                'priceText' => html_entity_decode(wp_strip_all_tags($active->get_price_html()), ENT_QUOTES, 'UTF-8'),
                'inStock' => $active->is_in_stock(),
                'stockStatus' => (string) $active->get_stock_status(),
                'thumb' => $thumb,
                'parentSku' => (string) $product->get_sku(),
                'parentPriceText' => $parentPriceText,
                'parentInStock' => $product->is_in_stock(),
                'parentStockStatus' => (string) $product->get_stock_status(),
                'parentThumb' => $parentThumb,
                'permalink' => (string) $active->get_permalink(),
                'variations' => $variations,
            ];
        }
        return $hydrated;
    }

    /**
     * Search, filter & paginate WooCommerce products by title, content, SKU (including partial & variation SKU), or ID.
     *
     * @param array{stock?: string, type?: string, category?: int, brand?: int, sort?: string} $filters
     * @return array{
     *   products: list<array<string, mixed>>,
     *   page: int,
     *   perPage: int,
     *   total: int,
     *   totalPages: int,
     *   hasMore: bool
     * }
     */
    public static function searchProducts(string $query = '', int $page = 1, int $perPage = 20, array $filters = []): array
    {
        global $wpdb;

        $query = trim($query);
        $page = max(1, $page);
        $perPage = max(1, min(50, $perPage));
        $offset = ($page - 1) * $perPage;
        $searchStatuses = current_user_can('read_private_products') ? ['publish', 'private'] : ['publish'];

        $stockFilter = is_string($filters['stock'] ?? null) ? trim($filters['stock']) : '';
        if (!in_array($stockFilter, ['instock', 'outofstock'], true)) {
            $stockFilter = '';
        }
        $typeFilter = is_string($filters['type'] ?? null) ? trim($filters['type']) : '';
        if (!in_array($typeFilter, ['simple', 'variable'], true)) {
            $typeFilter = '';
        }
        $categoryId = max(0, (int) ($filters['category'] ?? 0));
        $brandId = max(0, (int) ($filters['brand'] ?? 0));
        $sort = is_string($filters['sort'] ?? null) ? trim($filters['sort']) : 'alpha_asc';
        if (!in_array($sort, ['alpha_asc', 'alpha_desc', 'date_desc', 'price_asc', 'price_desc'], true)) {
            $sort = 'alpha_asc';
        }

        $whereParts = ["p.post_type = 'product'"];
        $whereParams = [];

        $statusPlaceholders = implode(', ', array_fill(0, count($searchStatuses), '%s'));
        $whereParts[] = "p.post_status IN ({$statusPlaceholders})";
        foreach ($searchStatuses as $status) {
            $whereParams[] = $status;
        }

        if (!current_user_can('edit_others_products') && !current_user_can('manage_woocommerce')) {
            $whereParts[] = "(p.post_password = '' OR p.post_author = %d)";
            $whereParams[] = get_current_user_id();
        }

        if ($stockFilter === 'instock') {
            $whereParts[] = "NOT EXISTS (SELECT 1 FROM {$wpdb->postmeta} pms_f WHERE pms_f.post_id = p.ID AND pms_f.meta_key = '_stock_status' AND pms_f.meta_value = 'outofstock')";
        } elseif ($stockFilter === 'outofstock') {
            $whereParts[] = "EXISTS (SELECT 1 FROM {$wpdb->postmeta} pms_f WHERE pms_f.post_id = p.ID AND pms_f.meta_key = '_stock_status' AND pms_f.meta_value = 'outofstock')";
        }

        if ($typeFilter !== '') {
            $whereParts[] = "EXISTS (SELECT 1 FROM {$wpdb->term_relationships} tr_t INNER JOIN {$wpdb->term_taxonomy} tt_t ON tt_t.term_taxonomy_id = tr_t.term_taxonomy_id INNER JOIN {$wpdb->terms} tm_t ON tm_t.term_id = tt_t.term_id WHERE tr_t.object_id = p.ID AND tt_t.taxonomy = 'product_type' AND tm_t.slug = %s)";
            $whereParams[] = $typeFilter;
        }

        if ($categoryId > 0 && taxonomy_exists('product_cat')) {
            $catIds = [$categoryId];
            $children = get_term_children($categoryId, 'product_cat');
            if (is_array($children)) {
                foreach ($children as $cid) {
                    $catIds[] = (int) $cid;
                }
            }
            $catIds = array_values(array_unique(array_filter($catIds, static fn(int $id): bool => $id > 0)));
            $catPlaceholders = implode(', ', array_fill(0, count($catIds), '%d'));
            $whereParts[] = "EXISTS (SELECT 1 FROM {$wpdb->term_relationships} tr_c INNER JOIN {$wpdb->term_taxonomy} tt_c ON tt_c.term_taxonomy_id = tr_c.term_taxonomy_id WHERE tr_c.object_id = p.ID AND tt_c.taxonomy = 'product_cat' AND tt_c.term_id IN ({$catPlaceholders}))";
            foreach ($catIds as $cid) {
                $whereParams[] = $cid;
            }
        }

        if ($brandId > 0 && taxonomy_exists('product_brand')) {
            $brandIds = [$brandId];
            $children = get_term_children($brandId, 'product_brand');
            if (is_array($children)) {
                foreach ($children as $bid) {
                    $brandIds[] = (int) $bid;
                }
            }
            $brandIds = array_values(array_unique(array_filter($brandIds, static fn(int $id): bool => $id > 0)));
            $brandPlaceholders = implode(', ', array_fill(0, count($brandIds), '%d'));
            $whereParts[] = "EXISTS (SELECT 1 FROM {$wpdb->term_relationships} tr_b INNER JOIN {$wpdb->term_taxonomy} tt_b ON tt_b.term_taxonomy_id = tr_b.term_taxonomy_id WHERE tr_b.object_id = p.ID AND tt_b.taxonomy = 'product_brand' AND tt_b.term_id IN ({$brandPlaceholders}))";
            foreach ($brandIds as $bid) {
                $whereParams[] = $bid;
            }
        }

        $orderPrefixSql = '';
        $orderParams = [];

        if ($query !== '') {
            $tokens = preg_split('/\s+/u', $query, -1, PREG_SPLIT_NO_EMPTY);
            $tokens = is_array($tokens) ? array_slice($tokens, 0, 6) : [$query];

            $orBranches = [];
            $orParams = [];

            if ($tokens !== []) {
                $tokenAndParts = [];
                foreach ($tokens as $token) {
                    $tokenLike = '%' . $wpdb->esc_like($token) . '%';
                    $tokenAndParts[] = '(p.post_title LIKE %s OR p.post_excerpt LIKE %s OR p.post_content LIKE %s)';
                    $orParams[] = $tokenLike;
                    $orParams[] = $tokenLike;
                    $orParams[] = $tokenLike;
                }
                $orBranches[] = '(' . implode(' AND ', $tokenAndParts) . ')';
            }

            $fullLike = '%' . $wpdb->esc_like($query) . '%';
            $orBranches[] = "EXISTS (SELECT 1 FROM {$wpdb->postmeta} pm WHERE pm.post_id = p.ID AND pm.meta_key = '_sku' AND pm.meta_value LIKE %s)";
            $orParams[] = $fullLike;

            $orBranches[] = "EXISTS (SELECT 1 FROM {$wpdb->posts} v INNER JOIN {$wpdb->postmeta} vm ON vm.post_id = v.ID AND vm.meta_key = '_sku' WHERE v.post_parent = p.ID AND v.post_type = 'product_variation' AND v.post_status = 'publish' AND vm.meta_value LIKE %s)";
            $orParams[] = $fullLike;

            if (ctype_digit($query)) {
                $orBranches[] = 'p.ID = %d';
                $orParams[] = (int) $query;
            }

            $whereParts[] = '(' . implode(' OR ', $orBranches) . ')';
            $whereParams = array_merge($whereParams, $orParams);

            if ($sort === 'alpha_asc') {
                $orderPrefixSql = "CASE
                    WHEN EXISTS (SELECT 1 FROM {$wpdb->postmeta} pme WHERE pme.post_id = p.ID AND pme.meta_key = '_sku' AND pme.meta_value = %s) THEN 0
                    WHEN p.post_title LIKE %s THEN 1
                    ELSE 2
                END ASC, ";
                $orderParams[] = $query;
                $orderParams[] = $wpdb->esc_like($query) . '%';
            }
        }

        $whereSql = implode(' AND ', $whereParts);

        $countSql = $wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->posts} p WHERE {$whereSql}",
            $whereParams
        );
        $total = is_string($countSql) ? (int) $wpdb->get_var($countSql) : 0;
        $totalPages = $total > 0 ? (int) ceil($total / $perPage) : 0;

        $stockOrderSql = "CASE
            WHEN EXISTS (SELECT 1 FROM {$wpdb->postmeta} pms WHERE pms.post_id = p.ID AND pms.meta_key = '_stock_status' AND pms.meta_value = 'outofstock') THEN 1
            ELSE 0
        END ASC, ";

        $priceExpr = "(SELECT MIN(CAST(pmp.meta_value AS DECIMAL(18,4))) FROM {$wpdb->postmeta} pmp WHERE pmp.post_id = p.ID AND pmp.meta_key = '_price' AND pmp.meta_value != '')";
        $sortOrderSql = match ($sort) {
            'alpha_desc' => 'LOWER(p.post_title) DESC, p.ID DESC',
            'date_desc' => 'p.post_date DESC, p.ID DESC',
            'price_asc' => "CASE WHEN {$priceExpr} IS NULL THEN 1 ELSE 0 END ASC, {$priceExpr} ASC, LOWER(p.post_title) ASC, p.ID ASC",
            'price_desc' => "CASE WHEN {$priceExpr} IS NULL THEN 1 ELSE 0 END ASC, {$priceExpr} DESC, LOWER(p.post_title) ASC, p.ID ASC",
            default => 'LOWER(p.post_title) ASC, p.ID ASC',
        };

        $found = [];
        $matchedIds = [];
        if ($total > 0 && $offset < $total) {
            $idsSql = $wpdb->prepare(
                "SELECT p.ID FROM {$wpdb->posts} p WHERE {$whereSql} ORDER BY {$stockOrderSql}{$orderPrefixSql}{$sortOrderSql} LIMIT %d OFFSET %d",
                array_merge($whereParams, $orderParams, [$perPage, $offset])
            );
            $matchedIds = is_string($idsSql) ? array_map('intval', (array) $wpdb->get_col($idsSql)) : [];
            if ($matchedIds !== []) {
                if (function_exists('_prime_post_caches')) {
                    _prime_post_caches($matchedIds, false, true);
                }
                if (function_exists('update_object_term_cache')) {
                    update_object_term_cache($matchedIds, 'product');
                }
                foreach ($matchedIds as $pid) {
                    $prod = wc_get_product($pid);
                    if ($prod instanceof WC_Product && self::canCurrentUserInspectProduct($prod)) {
                        $found[] = $prod;
                    }
                }
            }
        }

        // Prime post + meta caches in batch for thumbnails and variations to avoid N+1 lookups.
        $primeIds = [];
        foreach ($found as $product) {
            $imgId = (int) $product->get_image_id();
            if ($imgId > 0) {
                $primeIds[] = $imgId;
            }
            if ($product->is_type('variable') && method_exists($product, 'get_children')) {
                foreach (array_slice((array) $product->get_children(), 0, 60) as $childId) {
                    $primeIds[] = (int) $childId;
                }
            }
        }
        if ($primeIds !== [] && function_exists('_prime_post_caches')) {
            _prime_post_caches(array_values(array_unique($primeIds)), false, true);
        }

        $results = [];
        foreach ($found as $product) {
            $pid = (int) $product->get_id();
            $imgId = (int) $product->get_image_id();
            $thumb = $imgId > 0 ? (string) wp_get_attachment_image_url($imgId, 'thumbnail') : '';
            if ($thumb === '' && function_exists('wc_placeholder_img_src')) {
                $thumb = (string) wc_placeholder_img_src('thumbnail');
            }
            $variations = $product->is_type('variable') ? self::getProductVariationsSummary($product) : [];

            $catNames = [];
            $prodCats = get_the_terms($pid, 'product_cat');
            if (is_array($prodCats)) {
                $nonDefault = [];
                $allNames = [];
                foreach ($prodCats as $ct) {
                    if (!$ct instanceof WP_Term) {
                        continue;
                    }
                    $decoded = html_entity_decode((string) $ct->name, ENT_QUOTES, 'UTF-8');
                    $allNames[] = $decoded;
                    if ($ct->slug !== 'uncategorized') {
                        $nonDefault[] = $decoded;
                    }
                }
                $catNames = array_slice($nonDefault !== [] ? $nonDefault : $allNames, 0, 2);
            }

            $results[] = [
                'id' => $pid,
                'type' => $product->get_type(),
                'title' => $product->get_name(),
                'sku' => (string) $product->get_sku(),
                'priceText' => html_entity_decode(wp_strip_all_tags($product->get_price_html()), ENT_QUOTES, 'UTF-8'),
                'inStock' => $product->is_in_stock(),
                'stockStatus' => (string) $product->get_stock_status(),
                'categories' => $catNames,
                'thumb' => $thumb,
                'permalink' => (string) $product->get_permalink(),
                'variationCount' => count($variations),
                'variations' => $variations,
            ];
        }

        return [
            'products' => $results,
            'page' => $page,
            'perPage' => $perPage,
            'total' => $total,
            'totalPages' => $totalPages,
            'hasMore' => $page < $totalPages,
        ];
    }

    public static function ajaxSearchProducts(): void
    {
        check_ajax_referer(self::AJAX_SEARCH_NONCE, 'nonce');

        if (!current_user_can('edit_posts')) {
            wp_send_json_error(['message' => '无权搜索商品。'], 403);
        }
        if (!function_exists('wc_get_product')) {
            wp_send_json_error(['message' => 'WooCommerce 未启用。'], 400);
        }

        $query = isset($_REQUEST['q']) && is_string($_REQUEST['q']) ? trim(wp_unslash($_REQUEST['q'])) : '';
        $page = isset($_REQUEST['page']) && is_numeric($_REQUEST['page']) ? (int) $_REQUEST['page'] : 1;
        $perPage = isset($_REQUEST['per_page']) && is_numeric($_REQUEST['per_page']) ? (int) $_REQUEST['per_page'] : 20;
        $filters = [
            'stock' => isset($_REQUEST['stock']) && is_string($_REQUEST['stock']) ? trim(wp_unslash($_REQUEST['stock'])) : '',
            'type' => isset($_REQUEST['type']) && is_string($_REQUEST['type']) ? trim(wp_unslash($_REQUEST['type'])) : '',
            'category' => isset($_REQUEST['category']) && is_numeric($_REQUEST['category']) ? (int) $_REQUEST['category'] : 0,
            'brand' => isset($_REQUEST['brand']) && is_numeric($_REQUEST['brand']) ? (int) $_REQUEST['brand'] : 0,
            'sort' => isset($_REQUEST['sort']) && is_string($_REQUEST['sort']) ? trim(wp_unslash($_REQUEST['sort'])) : 'alpha_asc',
        ];

        wp_send_json_success(self::searchProducts($query, $page, $perPage, $filters));
    }

    /**
     * Resolve live WooCommerce product/variation data into a renderable card payload.
     *
     * @param array{product_id: int, variation_id: int, badge: string} $entry
     * @return array<string, mixed>|null
     */
    public static function resolveCardData(array $entry, bool $allowEditorAuthorized = false): ?array
    {
        if (!function_exists('wc_get_product')) {
            return null;
        }
        $product = wc_get_product($entry['product_id']);
        if (!$product instanceof WC_Product) {
            return null;
        }
        $allowed = $allowEditorAuthorized
            ? self::canCurrentUserInspectProduct($product)
            : self::isPublicProduct($product);
        if (!$allowed) {
            return null;
        }

        $variation = null;
        if (!empty($entry['variation_id'])) {
            $candidate = wc_get_product((int) $entry['variation_id']);
            if ($candidate instanceof WC_Product_Variation
                && (int) $candidate->get_parent_id() === (int) $product->get_id()
                && $candidate->get_status() === 'publish'
            ) {
                $variation = $candidate;
            }
        }

        $active = $variation ?? $product;
        $imgId = (int) ($active->get_image_id() ?: $product->get_image_id());
        $imageUrl = $imgId > 0 ? (string) wp_get_attachment_image_url($imgId, 'woocommerce_thumbnail') : '';
        if ($imageUrl === '' && $imgId > 0) {
            $imageUrl = (string) wp_get_attachment_image_url($imgId, 'medium');
        }
        if ($imageUrl === '' && function_exists('wc_placeholder_img_src')) {
            $imageUrl = (string) wc_placeholder_img_src('woocommerce_thumbnail');
        }

        $attrs = [];
        $optionCount = 0;
        if ($variation instanceof WC_Product_Variation) {
            $attrs = self::formatVariationAttributes($variation, $product);
        } elseif ($product->is_type('variable')) {
            $optionCount = count($product->get_visible_children());
        }

        $discountPercent = 0;
        if ($active->is_on_sale()) {
            $reg = (float) $active->get_regular_price();
            $sale = (float) $active->get_sale_price();
            if ($reg > 0 && $sale > 0 && $sale < $reg) {
                $discountPercent = (int) round((($reg - $sale) / $reg) * 100);
            }
        }

        $excerptSource = '';
        if ($variation instanceof WC_Product_Variation && trim((string) $variation->get_description()) !== '') {
            $excerptSource = (string) $variation->get_description();
        }
        if ($excerptSource === '') {
            $excerptSource = (string) ($product->get_short_description() ?: $product->get_description());
        }
        $excerptClean = trim(preg_replace('/\s+/u', ' ', wp_strip_all_tags(strip_shortcodes($excerptSource))) ?? '');
        if (mb_strlen($excerptClean) > 100) {
            $excerptClean = rtrim(mb_substr($excerptClean, 0, 98)) . '…';
        }

        return [
            'product_id' => (int) $product->get_id(),
            'variation_id' => $variation instanceof WC_Product_Variation ? (int) $variation->get_id() : 0,
            'title' => $product->get_name(),
            'url' => (string) $active->get_permalink(),
            'image' => $imageUrl,
            'price_html' => (string) $active->get_price_html(),
            'on_sale' => $active->is_on_sale(),
            'discount_percent' => $discountPercent,
            'in_stock' => $active->is_in_stock(),
            'badge' => $entry['badge'] ?? '',
            'attributes' => $attrs,
            'option_count' => $optionCount,
            'excerpt' => $excerptClean,
            'sku' => (string) ($active->get_sku() ?: $product->get_sku()),
        ];
    }

    /**
     * Render one or more cards as self-contained semantic HTML.
     *
     * @param list<array<string, mixed>> $cards
     * @param array<string, mixed> $settings
     */
    public static function renderCardsHtml(array $cards, array $settings, string $sectionTitle = ''): string
    {
        if ($cards === []) {
            return '';
        }

        $template = in_array($settings['template'] ?? '', self::TEMPLATES, true) ? (string) $settings['template'] : 'editorial';
        $theme = ($settings['theme'] ?? 'light') === 'dark' ? 'dark' : 'light';
        $vars = self::computeAccentVars((string) ($settings['accent'] ?? self::defaultAccentColor()));
        $styleParts = [];
        foreach ($vars as $k => $v) {
            $styleParts[] = $k . ':' . $v;
        }
        $styleAttr = implode(';', $styleParts);

        $count = count($cards);
        $layout = $count === 1 ? 'single' : ($template === 'showcase' ? 'grid' : 'stack');
        $ctaText = trim((string) ($settings['cta_text'] ?? ''));
        if ($ctaText === '') {
            $ctaText = oyiso_t('Shop Now');
        }
        $outOfStockLabel = oyiso_t('Out of Stock');
        $optionsTpl = oyiso_t('%d Options');

        $targetAttr = !empty($settings['open_new_tab']) ? ' target="_blank"' : '';
        $relTokens = [];
        if (!empty($settings['open_new_tab'])) {
            $relTokens[] = 'noopener';
        }
        if (!empty($settings['nofollow'])) {
            $relTokens[] = 'nofollow';
            $relTokens[] = 'sponsored';
        }
        $relAttr = $relTokens !== [] ? ' rel="' . esc_attr(implode(' ', $relTokens)) . '"' : '';

        $arrowSvg = '<svg class="oyiso-pc-cta-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

        $html = sprintf(
            '<aside class="oyiso-pc-group" data-template="%s" data-theme="%s" data-layout="%s" data-count="%d" style="%s">',
            esc_attr($template),
            esc_attr($theme),
            esc_attr($layout),
            $count,
            esc_attr($styleAttr)
        );

        if ($sectionTitle !== '') {
            $html .= '<div class="oyiso-pc-group-head"><span class="oyiso-pc-group-title">' . esc_html($sectionTitle) . '</span></div>';
        }

        $html .= '<div class="oyiso-pc-list">';
        foreach ($cards as $card) {
            $url = esc_url((string) ($card['url'] ?? '#'));
            $title = esc_html((string) ($card['title'] ?? ''));
            $imgUrl = esc_url((string) ($card['image'] ?? ''));
            $badge = trim((string) ($card['badge'] ?? ''));
            $discount = (int) ($card['discount_percent'] ?? 0);
            $inStock = !array_key_exists('in_stock', $card) || !empty($card['in_stock']);
            $attrs = is_array($card['attributes'] ?? null) ? $card['attributes'] : [];
            $optionCount = (int) ($card['option_count'] ?? 0);
            $excerpt = (string) ($card['excerpt'] ?? '');
            $priceHtml = (string) ($card['price_html'] ?? '');

            $html .= '<article class="oyiso-pc-card' . ($inStock ? '' : ' is-out-of-stock') . '" data-product-id="' . (int) ($card['product_id'] ?? 0) . '" data-variation-id="' . (int) ($card['variation_id'] ?? 0) . '">';

            // Media
            $html .= '<a class="oyiso-pc-media" href="' . $url . '"' . $targetAttr . $relAttr . ' aria-label="' . $title . '">';
            if ($imgUrl !== '') {
                $html .= '<img class="oyiso-pc-img" src="' . $imgUrl . '" alt="' . $title . '" loading="lazy" decoding="async" />';
            } else {
                $html .= '<span class="oyiso-pc-img-placeholder" aria-hidden="true"></span>';
            }
            if ($discount > 0) {
                $html .= '<span class="oyiso-pc-sale-tag">-' . $discount . '%</span>';
            }
            $html .= '</a>';

            // Content body
            $html .= '<div class="oyiso-pc-body">';
            if ($badge !== '' || !$inStock) {
                $html .= '<div class="oyiso-pc-badges">';
                if ($badge !== '') {
                    $html .= '<span class="oyiso-pc-badge">' . esc_html($badge) . '</span>';
                }
                if (!$inStock) {
                    $html .= '<span class="oyiso-pc-stock-tag">' . esc_html($outOfStockLabel) . '</span>';
                }
                $html .= '</div>';
            }

            $html .= '<a class="oyiso-pc-title" href="' . $url . '"' . $targetAttr . $relAttr . '>' . $title . '</a>';

            if (!empty($settings['show_attributes']) && ($attrs !== [] || $optionCount > 0)) {
                $html .= '<div class="oyiso-pc-attrs">';
                if ($attrs !== []) {
                    foreach ($attrs as $pair) {
                        $lbl = trim((string) ($pair['label'] ?? ''));
                        $val = trim((string) ($pair['value'] ?? ''));
                        if ($val === '') {
                            continue;
                        }
                        $html .= '<span class="oyiso-pc-attr-chip">';
                        if ($lbl !== '') {
                            $html .= '<span class="oyiso-pc-attr-key">' . esc_html($lbl) . ':</span> ';
                        }
                        $html .= esc_html($val) . '</span>';
                    }
                } elseif ($optionCount > 0) {
                    $html .= '<span class="oyiso-pc-attr-chip oyiso-pc-attr-chip--muted">' . esc_html(sprintf($optionsTpl, $optionCount)) . '</span>';
                }
                $html .= '</div>';
            }

            if (!empty($settings['show_excerpt']) && $excerpt !== '') {
                $html .= '<p class="oyiso-pc-excerpt">' . esc_html($excerpt) . '</p>';
            }
            $html .= '</div>';

            // Footer / Action area (price + CTA)
            $html .= '<div class="oyiso-pc-footer">';
            if (!empty($settings['show_price']) && $priceHtml !== '') {
                $html .= '<div class="oyiso-pc-price">' . wp_kses_post($priceHtml) . '</div>';
            }
            $html .= '<a class="oyiso-pc-cta" href="' . $url . '"' . $targetAttr . $relAttr . '><span>' . esc_html($ctaText) . '</span>' . $arrowSvg . '</a>';
            $html .= '</div>';

            $html .= '</article>';
        }
        $html .= '</div></aside>';

        return $html;
    }

    /**
     * Find safe top-level insertion points in article HTML.
     *
     * Rules to prevent interrupting reading flow or breaking HTML:
     * - Never inside containers (div, section, article, details, table, ul, ol, dl, blockquote, pre, figure, form, aside, etc.)
     * - Never after empty/spacer/image-only paragraphs
     * - Never immediately after a lead-in paragraph ending with ":" / "：" or followed by a list/table/quote/code/figure/image
     * - Preserves Gutenberg block comment boundaries (advances past closing `<!-- /wp:... -->` comments)
     * - Marks offsets directly before a top-level `<h2>`/`<h3>` (after either `</p>` or a completed top-level list/table/quote/figure block) as preferred natural section breaks
     *
     * @return list<array{offset: int, before_heading: bool, kind: string}>
     */
    public static function findSafeInsertionPoints(string $content): array
    {
        if ($content === '') {
            return [];
        }

        $protected = [
            'div', 'section', 'article', 'details', 'table', 'ul', 'ol', 'dl',
            'blockquote', 'pre', 'figure', 'form', 'script', 'style', 'aside', 'header', 'footer', 'nav',
        ];
        $sectionEndingBlocks = ['table', 'ul', 'ol', 'dl', 'blockquote', 'pre', 'figure'];
        $pattern = '/<(\/)?(p|div|section|article|details|table|ul|ol|dl|blockquote|pre|figure|form|script|style|aside|header|footer|nav)\b[^>]*>/i';
        if (!preg_match_all($pattern, $content, $matches, PREG_OFFSET_CAPTURE)) {
            return [];
        }

        $depth = 0;
        $pStart = -1;
        $points = [];

        foreach ($matches[0] as $i => $full) {
            $tagHtml = $full[0];
            $offset = (int) $full[1];
            $isClosing = $matches[1][$i][0] === '/';
            $tagName = strtolower($matches[2][$i][0]);

            if (in_array($tagName, $protected, true)) {
                if ($isClosing) {
                    $wasTopLevelBlock = ($depth === 1 && in_array($tagName, $sectionEndingBlocks, true));
                    $depth = max(0, $depth - 1);
                    if ($wasTopLevelBlock && $depth === 0) {
                        $endPos = $offset + strlen($tagHtml);
                        $afterSlice = substr($content, $endPos, 512);
                        if (preg_match('/^\s*<!--\s*\/wp:[a-z0-9\/_-]+\s*-->/i', $afterSlice, $closeComment) === 1) {
                            $endPos += strlen($closeComment[0]);
                            $afterSlice = substr($content, $endPos, 512);
                        }
                        $afterClean = preg_replace('/^(?:\s|<!--[\s\S]*?-->)+/', '', $afterSlice) ?? '';
                        if (preg_match('/^<h[23]\b/i', $afterClean) === 1) {
                            $points[] = [
                                'offset' => $endPos,
                                'before_heading' => true,
                                'kind' => 'block',
                            ];
                        }
                    }
                } else {
                    $depth++;
                }
                continue;
            }

            if ($tagName === 'p' && $depth === 0) {
                if (!$isClosing) {
                    $pStart = $offset + strlen($tagHtml);
                } else {
                    $inner = $pStart >= 0 ? substr($content, $pStart, max(0, $offset - $pStart)) : '';
                    $cleanInner = trim(html_entity_decode(wp_strip_all_tags($inner), ENT_QUOTES, 'UTF-8'));
                    $endPos = $offset + strlen($tagHtml);
                    $pStart = -1;

                    // Skip empty / spacer / image-only paragraphs
                    if ($cleanInner === '' || $cleanInner === "\u{00A0}") {
                        continue;
                    }

                    // Skip lead-in sentences ending with ":" or "："
                    if (preg_match('/[:：]\s*$/u', $cleanInner) === 1) {
                        continue;
                    }

                    // Keep Gutenberg paragraph block comments intact
                    $afterSlice = substr($content, $endPos, 512);
                    if (preg_match('/^\s*<!--\s*\/wp:paragraph\s*-->/i', $afterSlice, $closeComment) === 1) {
                        $endPos += strlen($closeComment[0]);
                        $afterSlice = substr($content, $endPos, 512);
                    }

                    // Peek at the next meaningful HTML element (skip whitespace & WP block comments)
                    $afterClean = preg_replace('/^(?:\s|<!--[\s\S]*?-->)+/', '', $afterSlice) ?? '';

                    // Never split a paragraph from its directly following list/table/code/quote/figure/image
                    if (preg_match('/^<(?:ul|ol|dl|table|pre|blockquote|figure|img)\b/i', $afterClean) === 1) {
                        continue;
                    }
                    if (preg_match('/^<p\b[^>]*>\s*<img\b/i', $afterClean) === 1) {
                        continue;
                    }

                    $beforeHeading = preg_match('/^<h[23]\b/i', $afterClean) === 1;
                    $points[] = [
                        'offset' => $endPos,
                        'before_heading' => $beforeHeading,
                        'kind' => 'paragraph',
                    ];
                }
            }
        }

        return $points;
    }

    /**
     * Backwards-compatible list of safe top-level closing </p> byte offsets.
     *
     * @return list<int>
     */
    public static function findSafeParagraphEndOffsets(string $content): array
    {
        $paragraphs = array_values(array_filter(
            self::findSafeInsertionPoints($content),
            static fn(array $pt): bool => $pt['kind'] === 'paragraph'
        ));
        return array_map(static fn(array $pt): int => $pt['offset'], $paragraphs);
    }

    /**
     * Inject rendered product cards into post HTML according to the chosen insertion rule.
     *
     * @param list<array<string, mixed>> $cards
     * @param array<string, mixed> $settings
     */
    public static function injectIntoContent(string $content, array $cards, array $settings, string $placement = 'smart_inline', string $sectionTitle = ''): string
    {
        if ($cards === [] || $placement === 'manual_only') {
            return $content;
        }

        // If author already used the manual shortcode, respect manual placement and avoid duplicating.
        if (
            has_shortcode($content, self::SHORTCODE)
            || preg_match('/\[' . preg_quote(self::SHORTCODE, '/') . '(?:\s|\])/', $content) === 1
            || str_contains($content, 'class="oyiso-pc-group"')
        ) {
            return $content;
        }

        $count = count($cards);

        if ($placement === 'before_content') {
            return self::renderCardsHtml($cards, $settings, $sectionTitle) . "\n" . $content;
        }

        if ($placement === 'after_content') {
            return $content . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle);
        }

        $points = self::findSafeInsertionPoints($content);
        $paragraphPoints = array_values(array_filter($points, static fn(array $pt): bool => $pt['kind'] === 'paragraph'));
        $pCount = count($paragraphPoints);

        if ($placement === 'after_first_p') {
            $firstPoint = $paragraphPoints[0] ?? ($points[0] ?? null);
            if ($firstPoint !== null) {
                $pos = $firstPoint['offset'];
                return substr($content, 0, $pos) . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle) . "\n" . substr($content, $pos);
            }
            return self::renderCardsHtml($cards, $settings, $sectionTitle) . "\n" . $content;
        }

        // Default: smart_inline (anti-interruption priority: section breaks before <h2>/<h3>, min spacing >= 2 paragraphs, else group at end)
        $sectionPoints = array_values(array_filter($points, static fn(array $pt): bool => $pt['before_heading']));
        $totalPoints = count($points);

        // Case 1: Single card -> prefer natural section break around middle (if article has >= 3 safe blocks), else >= 4 paragraphs; short posts append cleanly.
        if ($count === 1) {
            if ($sectionPoints !== [] && $totalPoints >= 3) {
                $target = $sectionPoints[(int) floor(count($sectionPoints) / 2)]['offset'];
                return substr($content, 0, $target) . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle) . "\n" . substr($content, $target);
            }
            if ($pCount >= 4) {
                $targetIdx = max(1, min($pCount - 2, (int) floor($pCount * 0.45)));
                $pos = $paragraphPoints[$targetIdx]['offset'];
                return substr($content, 0, $pos) . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle) . "\n" . substr($content, $pos);
            }
            return $content . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle);
        }

        // Case 2a: Multi-card in structured article with enough natural <h2>/<h3> section breaks -> place strictly between sections.
        $sectionCount = count($sectionPoints);
        if ($sectionCount >= $count && $totalPoints >= ($count + 1)) {
            $chosen = [];
            for ($i = 0; $i < $count; $i++) {
                $idx = min($sectionCount - 1, (int) floor((($i + 1) * $sectionCount) / ($count + 1)));
                if ($chosen !== [] && $idx <= end($chosen)) {
                    $idx = min($sectionCount - 1, end($chosen) + 1);
                }
                $chosen[] = $idx;
            }
            $result = $content;
            for ($i = $count - 1; $i >= 0; $i--) {
                $pos = $sectionPoints[$chosen[$i]]['offset'];
                $cardHtml = self::renderCardsHtml([$cards[$i]], $settings, '');
                $result = substr($result, 0, $pos) . "\n" . $cardHtml . "\n" . substr($result, $pos);
            }
            return $result;
        }

        // Case 2b: Multi-card in long unstructured post -> require >= 2 paragraphs between adjacent cards (pCount >= count * 3).
        if ($pCount >= ($count * 3)) {
            $slots = [];
            $step = $pCount / ($count + 1);
            for ($i = 0; $i < $count; $i++) {
                $idx = (int) round(($i + 1) * $step) - 1;
                $idx = max(1, min($pCount - 2, $idx));
                if ($slots !== [] && $idx < end($slots) + 2) {
                    $idx = min($pCount - 2, end($slots) + 2);
                }
                $slots[$i] = $idx;
            }
            if (count(array_unique($slots)) === $count) {
                $result = $content;
                for ($i = $count - 1; $i >= 0; $i--) {
                    $pos = $paragraphPoints[$slots[$i]]['offset'];
                    $cardHtml = self::renderCardsHtml([$cards[$i]], $settings, '');
                    $result = substr($result, 0, $pos) . "\n" . $cardHtml . "\n" . substr($result, $pos);
                }
                return $result;
            }
        }

        // Case 3: Short/medium post -> never crowd paragraphs; group cleanly into one unified showcase at the end.
        return $content . "\n" . self::renderCardsHtml($cards, $settings, $sectionTitle);
    }

    public static function filterPostContent(string $content): string
    {
        if (self::$rendering || is_admin() || !is_singular('post') || !in_the_loop() || !is_main_query()) {
            return $content;
        }
        $postId = (int) get_the_ID();
        if ($postId <= 0) {
            return $content;
        }
        $meta = self::getPostMeta($postId);
        if ($meta['items'] === []) {
            return $content;
        }

        self::$rendering = true;
        try {
            $settings = self::getSettings();
            $placement = $meta['placement'] !== 'default' ? $meta['placement'] : (string) $settings['placement'];
            $sectionTitle = $meta['section_title'] !== '' ? $meta['section_title'] : (string) $settings['section_title'];

            $cards = [];
            foreach ($meta['items'] as $entry) {
                $resolved = self::resolveCardData($entry);
                if ($resolved !== null) {
                    $cards[] = $resolved;
                }
            }
            if ($cards === []) {
                return $content;
            }

            return self::injectIntoContent($content, $cards, $settings, $placement, $sectionTitle);
        } finally {
            self::$rendering = false;
        }
    }

    /**
     * Build a clean, AI-friendly declarative shortcode string for a single product/variation.
     */
    public static function buildItemShortcode(int $productId, int $variationId = 0, string $badge = ''): string
    {
        if ($productId <= 0 && $variationId <= 0) {
            return '[' . self::SHORTCODE . ']';
        }
        $parts = [self::SHORTCODE];
        if ($productId > 0) {
            $parts[] = 'id="' . $productId . '"';
        }
        if ($variationId > 0) {
            $parts[] = 'variation="' . $variationId . '"';
        }
        $cleanBadge = trim(str_replace(['[', ']', '"'], '', sanitize_text_field(mb_substr($badge, 0, 24))));
        if ($cleanBadge !== '') {
            $parts[] = 'badge="' . $cleanBadge . '"';
        }
        return '[' . implode(' ', $parts) . ']';
    }

    /**
     * Parse declarative shortcode attributes (`id`/`product_id`, `variation`/`variation_id`, `ids`, `badge`).
     * Returns empty array when no declarative product attributes were specified (signals post-meta fallback).
     *
     * @param array<string, mixed> $atts
     * @return list<array{product_id: int, variation_id: int, badge: string}>
     */
    public static function parseDeclarativeShortcodeItems(array $atts): array
    {
        $rawIds = is_string($atts['ids'] ?? null) ? trim($atts['ids']) : '';
        $idPrimary = is_scalar($atts['id'] ?? null) ? trim((string) $atts['id']) : '';
        $idAlias = is_scalar($atts['product_id'] ?? null) ? trim((string) $atts['product_id']) : '';
        $rawId = $idPrimary !== '' ? $idPrimary : $idAlias;
        $varPrimary = is_scalar($atts['variation'] ?? null) ? trim((string) $atts['variation']) : '';
        $varAlias = is_scalar($atts['variation_id'] ?? null) ? trim((string) $atts['variation_id']) : '';
        $rawVar = $varPrimary !== '' ? $varPrimary : $varAlias;
        $badge = is_string($atts['badge'] ?? null)
            ? sanitize_text_field(mb_substr(trim($atts['badge']), 0, 24))
            : '';

        $entries = [];
        if ($rawIds !== '') {
            $tokens = preg_split('/[\s,]+/', $rawIds, -1, PREG_SPLIT_NO_EMPTY) ?: [];
            foreach ($tokens as $idx => $token) {
                if (preg_match('/^(\d+)(?::(\d+))?$/', trim($token), $m) !== 1) {
                    continue;
                }
                $entries[] = [
                    'product_id' => (int) $m[1],
                    'variation_id' => isset($m[2]) ? (int) $m[2] : 0,
                    'badge' => ($idx === 0 && count($tokens) === 1) ? $badge : '',
                ];
            }
        } elseif ($rawId !== '' || $rawVar !== '') {
            $entries[] = [
                'product_id' => is_numeric($rawId) ? (int) $rawId : 0,
                'variation_id' => is_numeric($rawVar) ? (int) $rawVar : 0,
                'badge' => $badge,
            ];
        }

        if ($entries === []) {
            return [];
        }

        return self::sanitizePostMeta(['items' => $entries])['items'];
    }

    /**
     * Resolve shortcode attributes into rendered HTML and structured metadata (shared by frontend shortcode & editor live preview).
     *
     * @param array<string, mixed> $rawAtts
     * @param array{placement: string, section_title: string, items: list<array{product_id: int, variation_id: int, badge: string}>}|null $metaOverride
     * @return array{html: string, count: int, template: string, theme: string, mode: string, items: list<array<string, mixed>>}
     */
    public static function resolveShortcodeOutput(array $rawAtts, int $postId = 0, ?array $metaOverride = null, bool $allowEditorAuthorized = false): array
    {
        $parsed = shortcode_atts([
            'index' => '0',
            'id' => '',
            'product_id' => '',
            'variation' => '',
            'variation_id' => '',
            'ids' => '',
            'badge' => '',
            'title' => '',
            'template' => '',
            'theme' => '',
            'accent' => '',
        ], $rawAtts, self::SHORTCODE);

        $settings = self::getSettings();
        $tplOverride = is_string($parsed['template']) ? trim($parsed['template']) : '';
        if ($tplOverride !== '' && in_array($tplOverride, self::TEMPLATES, true)) {
            $settings['template'] = $tplOverride;
        }
        $themeOverride = is_string($parsed['theme']) ? trim($parsed['theme']) : '';
        if ($themeOverride === 'light' || $themeOverride === 'dark') {
            $settings['theme'] = $themeOverride;
        }
        $accentOverride = is_string($parsed['accent']) ? trim($parsed['accent']) : '';
        if ($accentOverride !== '' && preg_match('/^#(?:[\da-f]{3}|[\da-f]{6})$/i', $accentOverride) === 1) {
            $settings['accent'] = self::normalizeHexColor($accentOverride, (string) $settings['accent']);
        }

        $declarativeItems = self::parseDeclarativeShortcodeItems($parsed);
        $hasDeclarativeAttrs = trim((string) $parsed['id']) !== ''
            || trim((string) $parsed['product_id']) !== ''
            || trim((string) $parsed['variation']) !== ''
            || trim((string) $parsed['variation_id']) !== ''
            || trim((string) $parsed['ids']) !== '';
        $isDeclarative = $hasDeclarativeAttrs || $declarativeItems !== [];
        $titleOverride = is_string($parsed['title']) ? sanitize_text_field(mb_substr(trim($parsed['title']), 0, 60)) : '';

        if ($isDeclarative) {
            $sourceItems = $declarativeItems;
            $sectionTitle = $titleOverride;
            $index = 0;
        } else {
            $meta = $metaOverride ?? ($postId > 0 ? self::getPostMeta($postId) : ['placement' => 'default', 'section_title' => '', 'items' => []]);
            $sourceItems = $meta['items'];
            $sectionTitle = $titleOverride !== ''
                ? $titleOverride
                : ($meta['section_title'] !== '' ? $meta['section_title'] : (string) $settings['section_title']);
            $index = (int) $parsed['index'];
        }

        $cards = [];
        foreach ($sourceItems as $entry) {
            $resolved = self::resolveCardData($entry, $allowEditorAuthorized);
            if ($resolved !== null) {
                $cards[] = $resolved;
            }
        }

        if ($cards === []) {
            return [
                'html' => '',
                'count' => 0,
                'template' => (string) $settings['template'],
                'theme' => (string) $settings['theme'],
                'mode' => $isDeclarative ? 'declarative' : 'meta',
                'items' => [],
            ];
        }

        if ($index > 0) {
            if (!isset($cards[$index - 1])) {
                return [
                    'html' => '',
                    'count' => 0,
                    'template' => (string) $settings['template'],
                    'theme' => (string) $settings['theme'],
                    'mode' => 'meta',
                    'items' => [],
                ];
            }
            $selected = [$cards[$index - 1]];
            $html = self::renderCardsHtml($selected, $settings, $titleOverride);
        } else {
            $selected = $cards;
            $html = self::renderCardsHtml($selected, $settings, $sectionTitle);
        }

        return [
            'html' => $html,
            'count' => count($selected),
            'template' => (string) $settings['template'],
            'theme' => (string) $settings['theme'],
            'mode' => $isDeclarative ? 'declarative' : 'meta',
            'items' => array_map(static fn(array $c): array => [
                'product_id' => (int) $c['product_id'],
                'variation_id' => (int) $c['variation_id'],
                'title' => (string) $c['title'],
                'badge' => (string) $c['badge'],
            ], $selected),
        ];
    }

    /** @param array<string, mixed>|string $atts */
    public static function renderShortcode(array|string $atts = []): string
    {
        $rawAtts = is_array($atts) ? $atts : [];
        $postId = (int) get_the_ID();
        $resolved = self::resolveShortcodeOutput($rawAtts, $postId);
        if ($resolved['html'] === '') {
            return '';
        }
        self::enqueueCardStylesheet();
        return $resolved['html'];
    }

    public static function ajaxPreviewShortcode(): void
    {
        check_ajax_referer(self::AJAX_PREVIEW_NONCE, 'nonce');

        if (!current_user_can('edit_posts')) {
            wp_send_json_error(['message' => '无权预览商品卡片。'], 403);
        }

        $rawShortcode = isset($_REQUEST['shortcode']) && is_string($_REQUEST['shortcode'])
            ? trim(wp_unslash($_REQUEST['shortcode']))
            : '';
        $postId = isset($_REQUEST['post_id']) && is_numeric($_REQUEST['post_id']) ? (int) $_REQUEST['post_id'] : 0;
        if ($postId > 0 && !current_user_can('edit_post', $postId)) {
            wp_send_json_error(['message' => '无权预览此文章的商品卡片。'], 403);
        }
        $rawMetaPayload = isset($_REQUEST['meta_payload']) && is_string($_REQUEST['meta_payload'])
            ? wp_unslash($_REQUEST['meta_payload'])
            : '';

        if (preg_match('/^\[' . preg_quote(self::SHORTCODE, '/') . '(?:\s+([^\]]*))?\]$/', $rawShortcode, $match) !== 1) {
            wp_send_json_error(['message' => '无效的产品卡片短代码格式。'], 400);
        }

        $attrString = isset($match[1]) ? trim($match[1]) : '';
        $parsedAtts = $attrString !== '' ? shortcode_parse_atts($attrString) : [];
        if (!is_array($parsedAtts)) {
            $parsedAtts = [];
        }

        $metaOverride = null;
        if ($rawMetaPayload !== '') {
            $decoded = json_decode($rawMetaPayload, true);
            if (is_array($decoded)) {
                $metaOverride = self::sanitizePostMeta($decoded);
            }
        }

        $result = self::resolveShortcodeOutput($parsedAtts, $postId, $metaOverride, true);
        wp_send_json_success($result);
    }

    /** @return array<string, mixed> */
    public static function templateWidgetData(): array
    {
        $settings = self::getSettings();
        return [
            'channel' => 'post-product-cards',
            'default' => 'editorial',
            'theme' => $settings['theme'],
            'accent' => $settings['accent'],
            'templates' => self::getTemplateDefinitions(),
        ];
    }

    /** @return array<string, mixed> */
    public static function accentWidgetData(): array
    {
        $settings = self::getSettings();
        $meta = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::storefrontAccentWidgetMeta(self::OPTION_SETTINGS, 'accent', '#3858e9')
            : ['default' => self::defaultAccentColor()];
        return $meta + [
            'channel' => 'post-product-cards',
            'theme' => $settings['theme'],
            'presets' => [
                ['color' => '#3858e9', 'label' => '橘子钴蓝'],
                ['color' => '#18181b', 'label' => '曜石黑'],
                ['color' => '#0f766e', 'label' => '深青'],
                ['color' => '#059669', 'label' => '翠绿'],
                ['color' => '#d97706', 'label' => '琥珀'],
                ['color' => '#e11d48', 'label' => '绯红'],
            ],
        ];
    }

    /** @return array<string, mixed> */
    public static function previewWidgetData(): array
    {
        $settings = self::getSettings();
        $sampleCards = self::buildPreviewSampleCards();
        return [
            'channel' => 'post-product-cards',
            'settingsRoot' => 'oyiso[' . self::OPTION_SETTINGS . ']',
            'defaults' => self::getDefaults(),
            'initial' => $settings,
            'templates' => self::TEMPLATES,
            'optionsLabel' => oyiso_t('%d Options'),
            'samples' => $sampleCards,
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function buildPreviewSampleCards(): array
    {
        $samples = [];
        if (function_exists('wc_get_products')) {
            $products = wc_get_products(['status' => 'publish', 'limit' => 2, 'return' => 'objects']);
            foreach ($products as $prod) {
                if (!$prod instanceof WC_Product) {
                    continue;
                }
                $varId = 0;
                if ($prod->is_type('variable')) {
                    $children = $prod->get_visible_children();
                    if (!empty($children)) {
                        $varId = (int) $children[0];
                    }
                }
                $resolved = self::resolveCardData([
                    'product_id' => (int) $prod->get_id(),
                    'variation_id' => $varId,
                    'badge' => $samples === [] ? oyiso_t('Editor Pick') : '',
                ]);
                if ($resolved !== null) {
                    $samples[] = $resolved;
                }
            }
        }

        if (count($samples) < 2) {
            $currency = function_exists('get_woocommerce_currency_symbol') ? get_woocommerce_currency_symbol() : '$';
            if ($samples === []) {
                $samples[] = [
                    'product_id' => 0,
                    'variation_id' => 0,
                    'title' => 'Aura Pro Wireless Studio',
                    'url' => '#preview',
                    'image' => '',
                    'price_html' => '<del aria-hidden="true"><span class="woocommerce-Price-amount amount">' . esc_html($currency) . '129.00</span></del> <ins><span class="woocommerce-Price-amount amount">' . esc_html($currency) . '99.00</span></ins>',
                    'on_sale' => true,
                    'discount_percent' => 23,
                    'in_stock' => true,
                    'badge' => oyiso_t('Editor Pick'),
                    'attributes' => [['label' => 'Color', 'value' => 'Midnight Slate']],
                    'option_count' => 0,
                    'excerpt' => 'Lightweight precision build with long-lasting battery and crisp balanced profile.',
                ];
            }
            $samples[] = [
                'product_id' => 0,
                'variation_id' => 0,
                'title' => 'Nordic Ceramic Pour-Over Kit',
                'url' => '#preview',
                'image' => '',
                'price_html' => '<span class="woocommerce-Price-amount amount">' . esc_html($currency) . '58.00</span>',
                'on_sale' => false,
                'discount_percent' => 0,
                'in_stock' => true,
                'badge' => '',
                'attributes' => [],
                'option_count' => 4,
                'excerpt' => 'Matte stoneware dripper paired with borosilicate server for daily brewing.',
            ];
        }

        return $samples;
    }
}

Oyiso_WC_Post_Product_Cards::register();
