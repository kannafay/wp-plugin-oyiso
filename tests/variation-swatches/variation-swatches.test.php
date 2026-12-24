<?php

declare(strict_types=1);

define('ABSPATH', __DIR__ . '/');

// Minimal WordPress / WooCommerce shims for unit-testing swatch payload compaction & markup output
if (!function_exists('oyiso_t')) {
    function oyiso_t(string $text): string
    {
        return $text;
    }
}
if (!function_exists('sanitize_key')) {
    function sanitize_key(string $key): string
    {
        return preg_replace('/[^a-z0-9_\-]/', '', strtolower($key)) ?? '';
    }
}
if (!function_exists('sanitize_title')) {
    function sanitize_title(string $title): string
    {
        return preg_replace('/[^a-z0-9_\-]/', '-', strtolower(trim($title))) ?? '';
    }
}
if (!function_exists('esc_attr')) {
    function esc_attr(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
    }
}
if (!function_exists('esc_html')) {
    function esc_html(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
    }
}
if (!function_exists('esc_url')) {
    function esc_url(string $url): string
    {
        return htmlspecialchars($url, ENT_QUOTES, 'UTF-8');
    }
}
if (!function_exists('wp_strip_all_tags')) {
    function wp_strip_all_tags(string $text): string
    {
        return trim(strip_tags($text));
    }
}
if (!function_exists('taxonomy_exists')) {
    function taxonomy_exists(string $tax): bool
    {
        return false;
    }
}
if (!function_exists('post_password_required')) {
    function post_password_required(int $postId): bool
    {
        return false;
    }
}
if (!function_exists('wc_attribute_label')) {
    function wc_attribute_label(string $name, mixed $product = null): string
    {
        return ucfirst(str_replace('pa_', '', $name));
    }
}

$GLOBALS['__oyiso_test_srcset_calls'] = 0;
if (!function_exists('image_get_intermediate_size')) {
    function image_get_intermediate_size(int $imageId, string $size): array|false
    {
        if ($imageId <= 0) {
            return false;
        }
        $dim = $size === 'thumbnail' ? '150x150' : '600x600';
        return ['url' => "https://example.test/img-{$imageId}-{$dim}.webp"];
    }
}
if (!function_exists('wp_get_attachment_image_srcset')) {
    function wp_get_attachment_image_srcset(int $imageId, string $size = 'thumbnail'): string
    {
        $GLOBALS['__oyiso_test_srcset_calls']++;
        return "https://example.test/img-{$imageId}-600x600.webp 600w, https://example.test/img-{$imageId}-300x300.webp 300w";
    }
}
if (!function_exists('wp_get_attachment_image_sizes')) {
    function wp_get_attachment_image_sizes(int $imageId, string $size = 'thumbnail'): string
    {
        return '(max-width: 600px) 100vw, 600px';
    }
}
if (!function_exists('wp_get_attachment_metadata')) {
    function wp_get_attachment_metadata(int $imageId): array
    {
        return [];
    }
}
if (!function_exists('wp_get_attachment_image_url')) {
    function wp_get_attachment_image_url(int $imageId, string $size = 'thumbnail'): string
    {
        return "https://example.test/img-{$imageId}.webp";
    }
}
if (!function_exists('add_action')) {
    function add_action(string $hook, mixed $cb, int $priority = 10, int $args = 1): void {}
}
if (!function_exists('add_filter')) {
    function add_filter(string $hook, mixed $cb, int $priority = 10, int $args = 1): void {}
}
if (!function_exists('get_option')) {
    function get_option(string $name, mixed $default = false): mixed
    {
        return $default;
    }
}

class WC_Product_Variation
{
    public function __construct(private array $d) {}
    public function exists(): bool { return true; }
    public function get_id(): int { return (int) $this->d['id']; }
    public function get_status(): string { return 'publish'; }
    public function get_variation_attributes(bool $prefix = true): array { return $this->d['attrs']; }
    public function get_image_id(): int { return (int) ($this->d['image_id'] ?? 0); }
    public function is_in_stock(): bool { return (bool) ($this->d['in_stock'] ?? true); }
    public function is_purchasable(): bool { return (bool) ($this->d['purchasable'] ?? true); }
    public function variation_is_visible(): bool { return true; }
    public function get_availability(): array { return ['availability' => $this->d['availability'] ?? 'In stock']; }
    public function get_min_purchase_quantity(): int { return (int) ($this->d['min_qty'] ?? 1); }
    public function get_max_purchase_quantity(): int { return (int) ($this->d['max_qty'] ?? -1); }
    public function get_price_html(): string { return (string) ($this->d['price_html'] ?? '<span class="amount">99,00 zł</span>'); }
    public function get_sku(): string { return (string) ($this->d['sku'] ?? ''); }
}

class WC_Product_Variable
{
    public function __construct(private array $d) {}
    public function exists(): bool { return true; }
    public function get_id(): int { return (int) $this->d['id']; }
    public function get_status(): string { return 'publish'; }
    public function get_name(): string { return (string) $this->d['name']; }
    public function get_permalink(): string { return (string) $this->d['permalink']; }
    public function get_image_id(): int { return (int) ($this->d['image_id'] ?? 0); }
    public function get_price_html(): string { return (string) ($this->d['price_html'] ?? '<span class="amount">99,00 zł</span>'); }
    public function get_sku(): string { return (string) ($this->d['sku'] ?? 'SKU-BASE'); }
    public function get_visible_children(): array { return $this->d['children']; }
    public function get_variation_attributes(): array { return $this->d['attributes']; }
    public function get_variation_default_attribute(string $attr): string { return ''; }
    public function is_purchasable(): bool { return true; }
    public function is_in_stock(): bool { return true; }
}

class WooCommerce {}

$GLOBALS['__oyiso_test_products'] = [];
if (!function_exists('wc_get_product')) {
    function wc_get_product(int $id): mixed
    {
        return $GLOBALS['__oyiso_test_products'][$id] ?? null;
    }
}

require_once dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-variation-swatches/data.php';
require_once dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-variation-swatches/index.php';

$passed = 0;
function assertTrue(bool $cond, string $msg): void
{
    global $passed;
    if (!$cond) {
        fwrite(STDERR, "FAIL: {$msg}\n");
        exit(1);
    }
    $passed++;
}

$samePrice = '<span class="amount">99,00 zł</span>';
$diffPrice = '<span class="amount">109,00 zł</span>';

$GLOBALS['__oyiso_test_products'][201] = new WC_Product_Variation([
    'id' => 201,
    'attrs' => ['pa_flavor' => 'mint'],
    'image_id' => 501,
    'price_html' => $samePrice,
    'sku' => 'SKU-BASE',
    'availability' => 'In stock',
]);
$GLOBALS['__oyiso_test_products'][202] = new WC_Product_Variation([
    'id' => 202,
    'attrs' => ['pa_flavor' => 'berry'],
    'image_id' => 502,
    'price_html' => $diffPrice,
    'sku' => 'SKU-BERRY',
    'availability' => 'Only 2 left',
    'min_qty' => 2,
    'max_qty' => 5,
]);
$GLOBALS['__oyiso_test_products'][100] = new WC_Product_Variable([
    'id' => 100,
    'name' => 'WGA 50000 Puffs',
    'permalink' => 'https://example.test/product/wga-50000/',
    'image_id' => 500,
    'price_html' => $samePrice,
    'sku' => 'SKU-BASE',
    'children' => [201, 202],
    'attributes' => ['pa_flavor' => ['mint', 'berry']],
]);

$settings = Oyiso_WC_Variation_Swatches::getDefaults();
$payload = Oyiso_WC_Variation_Swatches_Data::buildModalPayload(100, $settings);

assertTrue(is_array($payload), 'buildModalPayload returns array');
assertTrue($GLOBALS['__oyiso_test_srcset_calls'] === 0, 'modal payload must not trigger wp_get_attachment_image_srcset');

$term0 = $payload['attributes'][0]['terms'][0];
assertTrue(!array_key_exists('catalog_srcset', $term0), 'modal term omits unused catalog_srcset');
assertTrue(!array_key_exists('catalog_sizes', $term0), 'modal term omits unused catalog_sizes');
assertTrue(!array_key_exists('price_html', $term0), 'modal term omits unused price_html');
assertTrue(!array_key_exists('color', $term0), 'modal term omits empty color');
assertTrue($term0['image'] === 'https://example.test/img-501-150x150.webp', 'modal term preserves thumbnail image');
assertTrue($term0['catalog_image'] === 'https://example.test/img-501-600x600.webp', 'modal term preserves distinct catalog_image');

$var0 = $payload['variations'][0];
$var1 = $payload['variations'][1];
assertTrue(!array_key_exists('display_price', $var0), 'modal variation omits unused display_price');
assertTrue(!array_key_exists('price_html', $var0), 'modal variation omits price_html identical to parent');
assertTrue(!array_key_exists('sku', $var0), 'modal variation omits sku identical to parent');
assertTrue(!array_key_exists('availability_html', $var0), 'modal variation omits default In stock label');
assertTrue(!array_key_exists('min_qty', $var0), 'modal variation omits default min_qty=1');
assertTrue($var0['in_stock'] === true && $var0['is_purchasable'] === true, 'modal variation keeps explicit stock booleans');

assertTrue(($var1['price_html'] ?? '') === $diffPrice, 'modal variation keeps distinct price_html');
assertTrue(($var1['sku'] ?? '') === 'SKU-BERRY', 'modal variation keeps distinct sku');
assertTrue(($var1['availability_html'] ?? '') === 'Only 2 left', 'modal variation keeps custom availability_html');
assertTrue(($var1['min_qty'] ?? 0) === 2 && ($var1['max_qty'] ?? 0) === 5, 'modal variation keeps custom min/max qty');

// Card markup strips data-srcset/data-sizes and redundant data-price-html, and emits minifier-safe --oyiso-auto-max-h
$cardHtml = Oyiso_WC_Variation_Swatches::buildCardSwatchesMarkup($GLOBALS['__oyiso_test_products'][100], $settings);
assertTrue(!str_contains($cardHtml, 'data-srcset='), 'card swatch markup omits bloated data-srcset');
assertTrue(!str_contains($cardHtml, 'data-sizes='), 'card swatch markup omits data-sizes');
assertTrue(str_contains($cardHtml, 'data-image="https://example.test/img-501-600x600.webp"'), 'card swatch keeps data-image');
assertTrue(substr_count($cardHtml, 'data-price-html=') === 1, 'card swatch only emits data-price-html when price differs from parent');
assertTrue(str_contains($cardHtml, '--oyiso-auto-max-h:40px;'), '1-row 32px card emits exact --oyiso-auto-max-h:40px');

$twoRowSettings = array_merge($settings, ['card_max_rows' => 2, 'card_swatch_size' => 32]);
$twoRowCardHtml = Oyiso_WC_Variation_Swatches::buildCardSwatchesMarkup($GLOBALS['__oyiso_test_products'][100], $twoRowSettings);
assertTrue(str_contains($twoRowCardHtml, '--oyiso-auto-max-h:78px;'), '2-row 32px card emits exact --oyiso-auto-max-h:78px');

// Single-product markup omits card-only data-image and data-price-html
$descriptor = Oyiso_WC_Variation_Swatches_Data::buildAttributeDescriptor(
    $GLOBALS['__oyiso_test_products'][100],
    'pa_flavor',
    ['mint', 'berry'],
    $settings
);
$singleHtml = Oyiso_WC_Variation_Swatches::renderSwatchGroupHtml($descriptor, [
    'selected' => '',
    'context' => 'single',
    'oos_behavior' => 'cross',
    'show_tooltip' => true,
    'attr_name' => 'attribute_pa_flavor',
]);
assertTrue(!str_contains($singleHtml, 'data-image='), 'single product swatch omits unused card data-image');
assertTrue(!str_contains($singleHtml, 'data-price-html='), 'single product swatch omits unused card data-price-html');
assertTrue(!str_contains($singleHtml, 'data-srcset='), 'single product swatch omits unused data-srcset');

// "all" limit mode renders every visible swatch with zero auto-row attrs and no +N button
$allModeSettings = array_merge($settings, [
    'card_limit_mode' => 'all',
    'card_max_swatches' => 1,
    'theme_mode' => 'dark',
]);
$allModeCardHtml = Oyiso_WC_Variation_Swatches::buildCardSwatchesMarkup($GLOBALS['__oyiso_test_products'][100], $allModeSettings);
assertTrue(!str_contains($allModeCardHtml, 'data-oyiso-auto-rows='), 'all limit mode must not emit data-oyiso-auto-rows');
assertTrue(!str_contains($allModeCardHtml, 'oyiso-swatch--more'), 'all limit mode must not emit +N overflow button');
assertTrue(substr_count($allModeCardHtml, 'role="radio"') === 2, 'all limit mode renders every variation swatch');
assertTrue(str_contains($allModeCardHtml, 'data-oyiso-theme="dark"'), 'card markup emits configured theme_mode attribute');

// Sanitization & dark accent contrast lifting
$sanitized = Oyiso_WC_Variation_Swatches::sanitizeSettings([
    'card_limit_mode' => 'all',
    'modal_default_view' => 'list',
    'theme_mode' => 'dark',
]);
assertTrue($sanitized['card_limit_mode'] === 'all', 'sanitizeSettings accepts card_limit_mode=all');
assertTrue($sanitized['modal_default_view'] === 'list', 'sanitizeSettings accepts modal_default_view=list');
assertTrue($sanitized['theme_mode'] === 'dark', 'sanitizeSettings accepts theme_mode=dark');

$sanitizedBad = Oyiso_WC_Variation_Swatches::sanitizeSettings([
    'card_limit_mode' => 'bogus',
    'modal_default_view' => 'grid99',
    'theme_mode' => 'neon',
]);
assertTrue($sanitizedBad['card_limit_mode'] === 'auto', 'invalid card_limit_mode falls back to auto');
assertTrue($sanitizedBad['modal_default_view'] === 'small', 'invalid modal_default_view falls back to small');
assertTrue($sanitizedBad['theme_mode'] === 'auto', 'invalid theme_mode falls back to auto');

$darkNearBlack = Oyiso_WC_Variation_Swatches::resolveDarkAccentPair('#111827', '#ffffff');
assertTrue($darkNearBlack['accent'] === '#f1f5f9' && $darkNearBlack['on_accent'] === '#111827', 'near-black accent lifts cleanly on dark surfaces');
$darkVivid = Oyiso_WC_Variation_Swatches::resolveDarkAccentPair('#2563eb', '#ffffff');
assertTrue($darkVivid['accent'] === '#2563eb' && $darkVivid['on_accent'] === '#ffffff', 'vivid brand accent keeps its hue on dark surfaces');

echo "OK ({$passed} assertions passed)\n";
