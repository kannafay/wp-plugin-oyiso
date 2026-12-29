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
$check($fallback['accent'] === Oyiso_WC_Post_Product_Cards::getDefaults()['accent'], 'Invalid accent falls back safely.');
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

// 3. Safe insertion detection (anti-interruption: skips containers, lead-ins, pairs before list/table/img, marks H2/H3 section breaks)
$articleHtml = '<p>Lead-in sentence before table:</p>'
    . '<table><tbody><tr><td><p>Inside table cell</p></td></tr></tbody></table>'
    . '<div class="wp-block-columns"><p>Inside Gutenberg columns</p></div>'
    . '<details><summary>FAQ</summary><p>Inside details</p></details>'
    . '<p>Lead-in without colon right before list</p>'
    . '<ul><li><p>Inside list</p></li></ul>'
    . '<blockquote><p>Inside quote</p></blockquote>'
    . '<p>&nbsp;</p>'
    . '<p>First safe paragraph.</p>'
    . '<p>Second safe paragraph.</p>'
    . '<p>Third safe paragraph.</p>'
    . '<p>Fourth safe paragraph.</p>'
    . '<p>Fifth safe paragraph.</p>'
    . '<p>Sixth closing paragraph.</p>';

$offsets = Oyiso_WC_Post_Product_Cards::findSafeParagraphEndOffsets($articleHtml);
$check(count($offsets) === 6, 'Finds exactly 6 safe standalone paragraphs (ignoring table/div/details/list/quote/spacer and lead-ins before table/list).');

// 3b. Lead-in with Chinese colon + Gutenberg paragraph comment + image-only paragraph
$gutenbergHtml = "<!-- wp:paragraph -->\n<p>主要特点如下：</p>\n<!-- /wp:paragraph -->\n"
    . "<!-- wp:paragraph -->\n<p>第一段完整介绍。</p>\n<!-- /wp:paragraph -->\n"
    . "<!-- wp:heading -->\n<h2>核心性能</h2>\n<!-- /wp:heading -->\n"
    . "<!-- wp:paragraph -->\n<p><img src=\"https://example.com/a.jpg\" alt=\"\" /></p>\n<!-- /wp:paragraph -->\n"
    . "<!-- wp:list -->\n<ul><li>特性一</li><li>特性二</li></ul>\n<!-- /wp:list -->\n"
    . "<!-- wp:heading -->\n<h2>续航体验</h2>\n<!-- /wp:heading -->\n"
    . "<!-- wp:paragraph -->\n<p>续航实测表现稳定。</p>\n<!-- /wp:paragraph -->\n"
    . "<!-- wp:heading -->\n<h2>购买建议</h2>\n<!-- /wp:heading -->\n"
    . "<!-- wp:paragraph -->\n<p>总结推荐理由。</p>\n<!-- /wp:paragraph -->";

$gPoints = Oyiso_WC_Post_Product_Cards::findSafeInsertionPoints($gutenbergHtml);
$gSectionPoints = array_values(array_filter($gPoints, static fn(array $pt): bool => $pt['before_heading']));
$check(count($gSectionPoints) === 3, 'Detects all 3 natural H2 section breaks (including after completed top-level <ul> before <h2>) while skipping lead-in colon and image-only <p>.');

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

// 4a. Single card in 6-paragraph unstructured post -> inserted inline around middle (never inside containers or before first safe p)
$singleInjected = Oyiso_WC_Post_Product_Cards::injectIntoContent($articleHtml, [$cardA], $baseSettings, 'smart_inline');
$posCard = strpos($singleInjected, 'oyiso-pc-group');
$posP1 = strpos($singleInjected, 'First safe paragraph.');
$posP6 = strpos($singleInjected, 'Sixth closing paragraph.');
$check($posCard !== false && $posCard > $posP1 && $posCard < $posP6, 'Smart inline places single card safely inside long unstructured article.');
$check(str_contains($singleInjected, 'Flavor:</span> Mint') && str_contains($singleInjected, 'Top Pick'), 'Rendered HTML includes readable variation attribute and custom badge.');

// 4b. Multi-card (2 cards) in long 6-paragraph unstructured post (>= 2*3=6) -> 2 inline cards with >= 2 paragraphs between them
$multiLong = Oyiso_WC_Post_Product_Cards::injectIntoContent($articleHtml, [$cardA, $cardB], $baseSettings, 'smart_inline');
$check(substr_count($multiLong, '<aside class="oyiso-pc-group"') === 2, 'Smart inline distributes 2 cards in 6-paragraph unstructured article.');
$posAlpha = strpos($multiLong, 'Alpha Pod');
$posBeta = strpos($multiLong, 'Beta Kit');
$betweenCards = substr($multiLong, (int) $posAlpha, max(0, (int) $posBeta - (int) $posAlpha));
$check($posAlpha !== false && $posBeta !== false && $posAlpha < $posBeta && substr_count($betweenCards, '</p>') >= 2, 'Enforces at least 2 safe paragraphs between adjacent inline cards.');

// 4c. Structured article with H2 headings -> places cards strictly at natural H2 section breaks & keeps <!-- /wp:... --> intact
$structuredMulti = Oyiso_WC_Post_Product_Cards::injectIntoContent($gutenbergHtml, [$cardA, $cardB], $baseSettings, 'smart_inline');
$check(substr_count($structuredMulti, '<aside class="oyiso-pc-group"') === 2, 'Places 2 cards cleanly at H2 section breaks.');
$check(
    strpos($structuredMulti, '<!-- /wp:list -->') < strpos($structuredMulti, 'Alpha Pod')
    && strpos($structuredMulti, 'Alpha Pod') < strpos($structuredMulti, '<h2>续航体验</h2>')
    && strpos($structuredMulti, '续航实测表现稳定。') < strpos($structuredMulti, 'Beta Kit')
    && strpos($structuredMulti, 'Beta Kit') < strpos($structuredMulti, '<h2>购买建议</h2>'),
    'Cards land strictly before H2 headings after closing block comments without splitting any section or list.'
);

// 4d. Medium plain post (5 paragraphs, no headings) with 2 cards -> groups at end instead of crowding paragraphs
$mediumHtml = '<p>Para 1.</p><p>Para 2.</p><p>Para 3.</p><p>Para 4.</p><p>Para 5.</p>';
$multiMedium = Oyiso_WC_Post_Product_Cards::injectIntoContent($mediumHtml, [$cardA, $cardB], $baseSettings, 'smart_inline');
$check(
    substr_count($multiMedium, '<aside class="oyiso-pc-group"') === 1
    && strpos($multiMedium, 'Para 5.') < strpos($multiMedium, 'oyiso-pc-group'),
    'Medium 5-paragraph post with 2 cards groups cleanly at end instead of crowding.'
);

// 4e. Short 2-paragraph post -> grouped showcase at end
$shortHtml = '<p>Short intro.</p><p>Short conclusion.</p>';
$multiShort = Oyiso_WC_Post_Product_Cards::injectIntoContent($shortHtml, [$cardA, $cardB], array_merge($baseSettings, ['template' => 'showcase', 'theme' => 'dark']), 'smart_inline', 'Featured');
$check(substr_count($multiShort, '<aside class="oyiso-pc-group"') === 1, 'Smart inline groups multiple cards into one showcase in short posts.');
$check(str_contains($multiShort, 'data-template="showcase"') && str_contains($multiShort, 'data-theme="dark"') && str_contains($multiShort, 'data-layout="grid"'), 'Showcase dark multi-card outputs dark grid attributes.');
$check(str_contains($multiShort, '-20%') && str_contains($multiShort, 'Featured'), 'Outputs sale discount percentage and section title.');

// 4f. Manual shortcode presence skips auto-injection to prevent duplicates
$withShortcode = '<p>Para 1</p>[oyiso_product_cards]<p>Para 2</p><p>Para 3</p>';
$noDup = Oyiso_WC_Post_Product_Cards::injectIntoContent($withShortcode, [$cardA], $baseSettings, 'smart_inline');
$check($noDup === $withShortcode, 'Skips auto-injection when post already contains [oyiso_product_cards] shortcode.');

// 5. Real WooCommerce variable product + specific variation resolution on local site + declarative shortcode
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

        // Declarative shortcode resolution without needing post meta (with template, theme & accent overrides)
        $declOut = Oyiso_WC_Post_Product_Cards::resolveShortcodeOutput([
            'id' => (string) $varProd->get_id(),
            'variation' => (string) $children[0],
            'badge' => 'AI Pick',
            'template' => 'glass',
            'theme' => 'dark',
            'accent' => '#059669',
        ], 0);
        $check(
            $declOut['mode'] === 'declarative'
            && $declOut['count'] === 1
            && str_contains($declOut['html'], 'data-template="glass"')
            && str_contains($declOut['html'], 'data-theme="dark"')
            && str_contains($declOut['html'], '--oyiso-pc-accent:#059669')
            && str_contains($declOut['html'], 'AI Pick')
            && str_contains($declOut['html'], 'attribute_'),
            'Declarative [oyiso_product_cards id=... variation=... badge=... template=... theme=... accent=...] renders live variation card without post meta.'
        );

        // H18 regression: product_id & variation_id aliases work through resolveShortcodeOutput() after shortcode_atts() defaults
        $aliasOut = Oyiso_WC_Post_Product_Cards::resolveShortcodeOutput([
            'product_id' => (string) $varProd->get_id(),
            'variation_id' => (string) $children[0],
        ], 0);
        $check(
            $aliasOut['mode'] === 'declarative'
            && $aliasOut['count'] === 1
            && (int) ($aliasOut['items'][0]['variation_id'] ?? 0) === (int) $children[0]
            && str_contains($aliasOut['html'], 'attribute_'),
            'Declarative shortcode aliases product_id & variation_id resolve cleanly through shortcode_atts().'
        );
    }
}

// 5b. Declarative shortcode builders, parsers, and WP REST API meta registration
$check(
    Oyiso_WC_Post_Product_Cards::buildItemShortcode(123, 456, 'Top "Pick" [1]') === '[oyiso_product_cards id="123" variation="456" badge="Top Pick 1"]',
    'buildItemShortcode formats clean AI-friendly declarative shortcode and strips unsafe brackets/quotes.'
);
$parsedSingle = Oyiso_WC_Post_Product_Cards::parseDeclarativeShortcodeItems([
    'product_id' => '123',
    'variation_id' => '456',
    'badge' => 'Editor Pick',
]);
$check(
    count($parsedSingle) === 1
    && $parsedSingle[0]['product_id'] === 123
    && $parsedSingle[0]['variation_id'] === 456
    && $parsedSingle[0]['badge'] === 'Editor Pick',
    'parseDeclarativeShortcodeItems accepts product_id & variation_id aliases.'
);
$parsedMulti = Oyiso_WC_Post_Product_Cards::parseDeclarativeShortcodeItems([
    'ids' => '100:101, 200, 100:101, 100:102',
]);
$check(
    count($parsedMulti) === 3
    && $parsedMulti[0]['variation_id'] === 101
    && $parsedMulti[1]['product_id'] === 200
    && $parsedMulti[2]['variation_id'] === 102,
    'parseDeclarativeShortcodeItems parses multi-item ids="pid:vid,pid" and deduplicates.'
);

Oyiso_WC_Post_Product_Cards::registerPostMeta();
$registeredPostMeta = get_registered_meta_keys('post', 'post');
$check(
    isset($registeredPostMeta[Oyiso_WC_Post_Product_Cards::META_KEY])
    && !empty($registeredPostMeta[Oyiso_WC_Post_Product_Cards::META_KEY]['show_in_rest']),
    'Registers _oyiso_post_product_cards post meta with show_in_rest schema for WP REST API / AI integration.'
);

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

// 8. Security: private & password-protected products never leak publicly; invalid declarative shortcode never falls back to post meta
$tmpPrivateId = 0;
$tmpProtectedId = 0;
try {
    wp_set_current_user(0);
    $tmpPrivateId = (int) wp_insert_post([
        'post_type' => 'product',
        'post_title' => 'Oyiso Audit Private Product',
        'post_status' => 'private',
    ]);
    $tmpProtectedId = (int) wp_insert_post([
        'post_type' => 'product',
        'post_title' => 'Oyiso Audit Protected Product',
        'post_status' => 'publish',
        'post_password' => 'secret123',
    ]);

    if ($tmpPrivateId > 0) {
        $check(
            Oyiso_WC_Post_Product_Cards::resolveCardData(['product_id' => $tmpPrivateId, 'variation_id' => 0, 'badge' => '']) === null,
            'Public resolveCardData rejects private products.'
        );
        $check(
            Oyiso_WC_Post_Product_Cards::resolveCardData(['product_id' => $tmpPrivateId, 'variation_id' => 0, 'badge' => ''], true) === null,
            'Editor-mode resolveCardData rejects private products for unauthenticated users.'
        );
    }
    if ($tmpProtectedId > 0) {
        $check(
            Oyiso_WC_Post_Product_Cards::resolveCardData(['product_id' => $tmpProtectedId, 'variation_id' => 0, 'badge' => '']) === null,
            'Public resolveCardData rejects password-protected products.'
        );
    }

    $invalidDecl = Oyiso_WC_Post_Product_Cards::resolveShortcodeOutput(
        ['id' => 'invalid'],
        0,
        ['placement' => 'default', 'section_title' => '', 'items' => [['product_id' => !empty($wcProds) ? (int) $wcProds[0]->get_id() : 1, 'variation_id' => 0, 'badge' => '']]]
    );
    $check(
        $invalidDecl['mode'] === 'declarative' && $invalidDecl['count'] === 0 && $invalidDecl['html'] === '',
        'Invalid declarative shortcode id renders empty instead of falling back to post-meta items.'
    );
} finally {
    if ($tmpPrivateId > 0) {
        wp_delete_post($tmpPrivateId, true);
    }
    if ($tmpProtectedId > 0) {
        wp_delete_post($tmpProtectedId, true);
    }
}

// 9. Paginated product search (in-stock first + A-Z sorting, non-overlapping pagination, partial SKU search)
wp_set_current_user(1);
$page1 = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 10);
$check(
    is_array($page1['products']) && isset($page1['total'], $page1['hasMore'], $page1['page']),
    'searchProducts returns structured pagination metadata.'
);
if ($page1['total'] > 10) {
    $page2 = Oyiso_WC_Post_Product_Cards::searchProducts('', 2, 10);
    $ids1 = array_column($page1['products'], 'id');
    $ids2 = array_column($page2['products'], 'id');
    $check(
        $page1['hasMore'] === true && count($ids2) > 0 && array_intersect($ids1, $ids2) === [],
        'Pagination across pages returns distinct non-overlapping products.'
    );
}
$allRes = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50);
$seenOos = false;
$prevInStockTitle = '';
$prevOosTitle = '';
$orderOk = true;
foreach ($allRes['products'] as $row) {
    $inStock = !empty($row['inStock']);
    $titleLower = strtolower((string) ($row['title'] ?? ''));
    if ($inStock) {
        if ($seenOos || ($prevInStockTitle !== '' && strcmp($prevInStockTitle, $titleLower) > 0)) {
            $orderOk = false;
            break;
        }
        $prevInStockTitle = $titleLower;
    } else {
        $seenOos = true;
        if ($prevOosTitle !== '' && strcmp($prevOosTitle, $titleLower) > 0) {
            $orderOk = false;
            break;
        }
        $prevOosTitle = $titleLower;
    }
}
$check($orderOk, 'searchProducts sorts in-stock products A-Z first and out-of-stock products A-Z last.');

if (!empty($page1['products'][0]['sku'])) {
    $sampleSku = (string) $page1['products'][0]['sku'];
    $partialSku = substr($sampleSku, 0, max(2, min(4, strlen($sampleSku) - 1)));
    $skuRes = Oyiso_WC_Post_Product_Cards::searchProducts($partialSku, 1, 15);
    $check(
        $skuRes['total'] >= 1 && in_array($page1['products'][0]['id'], array_column($skuRes['products'], 'id'), true),
        'Partial SKU search matches products by SKU substring.'
    );
} else {
    $skuRes = Oyiso_WC_Post_Product_Cards::searchProducts('GUM-', 1, 15);
    if ($skuRes['total'] > 0) {
        $check(count($skuRes['products']) > 0, 'Partial SKU search matches products by SKU substring.');
    }
}

// 10. Picker modal filters (stock, type, category, sort) & taxonomy filter lists
$inStockOnly = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50, ['stock' => 'instock']);
$outOfStockOnly = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50, ['stock' => 'outofstock']);
$check(
    array_reduce($inStockOnly['products'], static fn(bool $ok, array $p): bool => $ok && !empty($p['inStock']), true),
    'stock=instock filter returns only in-stock products.'
);
$check(
    array_reduce($outOfStockOnly['products'], static fn(bool $ok, array $p): bool => $ok && empty($p['inStock']), true),
    'stock=outofstock filter returns only out-of-stock products.'
);
$variableOnly = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50, ['type' => 'variable']);
$check(
    array_reduce($variableOnly['products'], static fn(bool $ok, array $p): bool => $ok && ($p['type'] ?? '') === 'variable', true),
    'type=variable filter returns only variable products.'
);
$taxonomies = Oyiso_WC_Post_Product_Cards::getFilterTaxonomiesForAdmin();
$check(
    isset($taxonomies['categories'], $taxonomies['brands']) && is_array($taxonomies['categories']),
    'getFilterTaxonomiesForAdmin returns categories and brands arrays.'
);
if (!empty($taxonomies['categories'][0]['id'])) {
    $catId = (int) $taxonomies['categories'][0]['id'];
    $catRes = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50, ['category' => $catId]);
    $check($catRes['total'] >= 1, 'category filter matches products in selected category.');
}
$priceDesc = Oyiso_WC_Post_Product_Cards::searchProducts('', 1, 50, ['sort' => 'price_desc']);
$check($priceDesc['total'] === $allRes['total'], 'sort=price_desc preserves full product count.');

echo "Post Product Cards PHP checks passed ({$checks} assertions).\n";
