<?php

declare(strict_types=1);

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
};

$check(class_exists('Oyiso_WC_Post_Product_Cards'), 'Oyiso_WC_Post_Product_Cards class is loaded.');

// 1. Settings sanitization & defaults
$sanitized = Oyiso_WC_Post_Product_Cards::sanitizeSettings([
    'template' => 'glass',
    'theme' => 'dark',
    'accent' => '#abc',
    'placement' => 'after_first_p',
    'section_title' => 'Featured Gear',
    'cta_text' => 'Buy Now',
    'show_price' => '1',
    'show_attributes' => '0',
    'show_excerpt' => '1',
    'open_new_tab' => '0',
    'nofollow' => '1',
]);
$check($sanitized['template'] === 'glass', 'Valid template preserved.');
$check($sanitized['theme'] === 'dark', 'Dark theme preserved.');
$check($sanitized['accent'] === '#aabbcc', '3-digit hex expanded cleanly.');
$check($sanitized['placement'] === 'after_first_p', 'Valid placement preserved.');
$check($sanitized['show_attributes'] === false && $sanitized['nofollow'] === true, 'Boolean switches sanitized accurately.');

$fallback = Oyiso_WC_Post_Product_Cards::sanitizeSettings([
    'template' => 'nonexistent',
    'theme' => 'rainbow',
    'accent' => 'javascript:alert(1)',
    'placement' => 'bogus',
]);
$check($fallback['template'] === 'editorial', 'Invalid template falls back to editorial.');
$check($fallback['theme'] === 'light', 'Invalid theme falls back to light.');
$check($fallback['accent'] === '#3858e9', 'Invalid accent falls back safely.');
$check($fallback['placement'] === 'smart_inline', 'Invalid placement falls back to smart_inline.');
$check(Oyiso_WC_Post_Product_Cards::getDefaults()['cta_text'] === 'Shop Now', 'Default CTA follows storefront site locale (en_US -> Shop Now, not admin user Chinese).');
$check(oyiso_translate_for_locale('Shop Now', 'pl_PL') === 'Kup teraz', 'Polish storefront locale translates Shop Now cleanly.');
$check(oyiso_translate_for_locale('Shop Now', 'zh_CN') === '立即选购', 'Chinese storefront locale translates Shop Now cleanly.');

// 2. Post meta sanitization & deduplication (same variable product with different variations allowed; duplicates removed)
$meta = Oyiso_WC_Post_Product_Cards::sanitizePostMeta(json_encode([
    'placement' => 'after_content',
    'section_title' => 'Top Picks',
    'items' => [
        ['product_id' => 100, 'variation_id' => 0, 'badge' => '主力'],
        ['product_id' => 100, 'variation_id' => 101, 'badge' => '热销口味'],
        ['product_id' => 100, 'variation_id' => 101, 'badge' => '重复项'],
        ['product_id' => 100, 'variation_id' => 102, 'badge' => ''],
        ['product_id' => 0, 'variation_id' => 0, 'badge' => '无效项'],
    ],
]));
$check($meta['placement'] === 'after_content', 'Per-post placement sanitized.');
$check(count($meta['items']) === 3, 'Deduplicates identical product+variation pairs while allowing multiple variations of same parent.');
$check($meta['items'][1]['variation_id'] === 101 && $meta['items'][2]['variation_id'] === 102, 'Preserves distinct variation IDs.');

// 3. Safe paragraph detection (never splits inside table, list, blockquote, or empty paragraphs)
$articleHtml = '<p>First intro paragraph.</p>'
    . '<table><tbody><tr><td><p>Inside table cell</p></td></tr></tbody></table>'
    . '<ul><li><p>Inside list</p></li></ul>'
    . '<blockquote><p>Inside quote</p></blockquote>'
    . '<p>&nbsp;</p>'
    . '<p>Second body paragraph.</p>'
    . '<p>Third body paragraph.</p>'
    . '<p>Fourth body paragraph.</p>'
    . '<p>Fifth closing paragraph.</p>';

$offsets = Oyiso_WC_Post_Product_Cards::findSafeParagraphEndOffsets($articleHtml);
$check(count($offsets) === 5, 'Finds exactly 5 safe top-level non-empty paragraphs (ignoring table/list/quote/spacer).');

// 4. Smart insertion rules
$cardA = [
    'product_id' => 1, 'variation_id' => 11, 'title' => 'Alpha Pod', 'url' => 'https://example.com/p/alpha?attribute_pa_flavor=mint',
    'image' => 'https://example.com/a.jpg', 'price_html' => '<span>$29.00</span>', 'on_sale' => false, 'discount_percent' => 0,
    'in_stock' => true, 'badge' => 'Top Pick', 'attributes' => [['label' => 'Flavor', 'value' => 'Mint']], 'option_count' => 0, 'excerpt' => 'Crisp mint.',
];
$cardB = [
    'product_id' => 2, 'variation_id' => 0, 'title' => 'Beta Kit', 'url' => 'https://example.com/p/beta',
    'image' => 'https://example.com/b.jpg', 'price_html' => '<del>$50</del> <ins>$40</ins>', 'on_sale' => true, 'discount_percent' => 20,
    'in_stock' => true, 'badge' => '', 'attributes' => [], 'option_count' => 6, 'excerpt' => 'Compact kit.',
];
$baseSettings = Oyiso_WC_Post_Product_Cards::getDefaults();

// 4a. Single card in 5-paragraph post -> inserted inline around 40% (not at end, not before p1)
$singleInjected = Oyiso_WC_Post_Product_Cards::injectIntoContent($articleHtml, [$cardA], $baseSettings, 'smart_inline');
$posCard = strpos($singleInjected, 'oyiso-pc-group');
$posP1 = strpos($singleInjected, 'First intro paragraph.');
$posP5 = strpos($singleInjected, 'Fifth closing paragraph.');
$check($posCard !== false && $posCard > $posP1 && $posCard < $posP5, 'Smart inline places single card inside article body.');
$check(str_contains($singleInjected, 'Flavor:</span> Mint') && str_contains($singleInjected, 'Top Pick'), 'Rendered HTML includes readable variation attribute and custom badge.');

// 4b. Multi-card (2 cards) in 5-paragraph long post (>= 2*2+1=5) -> evenly distributed as 2 separate inline cards
$multiLong = Oyiso_WC_Post_Product_Cards::injectIntoContent($articleHtml, [$cardA, $cardB], $baseSettings, 'smart_inline');
$check(substr_count($multiLong, '<aside class="oyiso-pc-group"') === 2, 'Smart inline distributes 2 cards evenly in long 5-paragraph article.');
$check(strpos($multiLong, 'Alpha Pod') < strpos($multiLong, 'Beta Kit'), 'Preserves card ordering during inline distribution.');

// 4c. Multi-card (2 cards) in short 2-paragraph post -> grouped showcase at end
$shortHtml = '<p>Short intro.</p><p>Short conclusion.</p>';
$multiShort = Oyiso_WC_Post_Product_Cards::injectIntoContent($shortHtml, [$cardA, $cardB], array_merge($baseSettings, ['template' => 'showcase', 'theme' => 'dark']), 'smart_inline', 'Featured');
$check(substr_count($multiShort, '<aside class="oyiso-pc-group"') === 1, 'Smart inline groups multiple cards into one showcase in short posts.');
$check(str_contains($multiShort, 'data-template="showcase"') && str_contains($multiShort, 'data-theme="dark"') && str_contains($multiShort, 'data-layout="grid"'), 'Showcase dark multi-card outputs dark grid attributes.');
$check(str_contains($multiShort, '-20%') && str_contains($multiShort, 'Featured'), 'Outputs sale discount percentage and section title.');

// 4d. Manual shortcode presence skips auto-injection to prevent duplicates
$withShortcode = '<p>Para 1</p>[oyiso_product_cards]<p>Para 2</p><p>Para 3</p>';
$noDup = Oyiso_WC_Post_Product_Cards::injectIntoContent($withShortcode, [$cardA], $baseSettings, 'smart_inline');
$check($noDup === $withShortcode, 'Skips auto-injection when post already contains [oyiso_product_cards] shortcode.');

// 5. Real WooCommerce variable product + specific variation resolution on local site
$wcProds = wc_get_products(['status' => 'publish', 'limit' => 1, 'type' => 'variable']);
if (!empty($wcProds) && $wcProds[0] instanceof WC_Product) {
    $varProd = $wcProds[0];
    $children = $varProd->get_visible_children();
    if (!empty($children)) {
        $resolvedVar = Oyiso_WC_Post_Product_Cards::resolveCardData([
            'product_id' => (int) $varProd->get_id(),
            'variation_id' => (int) $children[0],
            'badge' => 'Best Seller',
        ]);
        $check(
            is_array($resolvedVar)
            && $resolvedVar['variation_id'] === (int) $children[0]
            && str_contains($resolvedVar['url'], 'attribute_')
            && !empty($resolvedVar['attributes']),
            'Resolves real WooCommerce variable product specific variation with pre-selected permalink and readable attributes.'
        );
    }
}

// 6. All 6 templates render cleanly in both light & dark modes
foreach (Oyiso_WC_Post_Product_Cards::TEMPLATES as $tpl) {
    foreach (['light', 'dark'] as $theme) {
        $out = Oyiso_WC_Post_Product_Cards::renderCardsHtml([$cardA], array_merge($baseSettings, [
            'template' => $tpl,
            'theme' => $theme,
            'nofollow' => true,
        ]));
        $check(
            str_contains($out, 'data-template="' . $tpl . '"')
            && str_contains($out, 'data-theme="' . $theme . '"')
            && str_contains($out, 'rel="noopener nofollow sponsored"'),
            "Template {$tpl} ({$theme}) renders valid scoped HTML."
        );
    }
}

// 7. Settings schema registered cleanly
if (!class_exists('Oyiso_Admin_Settings')) {
    require_once dirname(__DIR__, 2) . '/src/admin/settings.php';
}
if (!function_exists('oyiso_wc_post_product_cards_get_fields')) {
    require dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-post-product-cards/settings.php';
}
$fields = oyiso_wc_post_product_cards_get_fields();
$check(
    count($fields) === 2
    && $fields[0]['id'] === Oyiso_WC_Post_Product_Cards::OPTION_ENABLED
    && $fields[1]['id'] === Oyiso_WC_Post_Product_Cards::OPTION_SETTINGS
    && count($fields[1]['tabs']) === 2,
    'Settings fields register switcher + 2-tab configuration panel.'
);

echo "Post Product Cards PHP checks passed ({$checks} assertions).\n";
