<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('WP_ADMIN', true);
define('DISABLE_WP_CRON', true);
$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
};

$createdIds = [];
$origAction = $_REQUEST['action'] ?? null;
$failed = null;

try {
    $check(class_exists('Oyiso_Content_View_Metrics'), 'Oyiso_Content_View_Metrics class must be loaded.');

    // 1. Duplicate exclusion filter appends all 4 view meta keys without duplicates
    $excluded = Oyiso_Content_View_Metrics::excludeDuplicateMeta(['_existing_meta', '_oyiso_view_count']);
    foreach (['_existing_meta', '_oyiso_view_count', '_oyiso_daily_view_counts', '_oyiso_hourly_view_counts', '_oyiso_click_count'] as $metaKey) {
        $check(in_array($metaKey, $excluded, true), "Expected {$metaKey} in duplicate exclude list.");
    }
    $check(count($excluded) === count(array_unique($excluded)), 'Duplicate exclude list must not contain duplicate keys.');

    // 2. clearPostViews clears only targeted post and leaves other posts intact
    $postA = wp_insert_post([
        'post_type' => 'post',
        'post_status' => 'draft',
        'post_title' => 'Oyiso View Clear Test A',
    ]);
    $postB = wp_insert_post([
        'post_type' => 'post',
        'post_status' => 'draft',
        'post_title' => 'Oyiso View Clear Test B',
    ]);
    $check(is_int($postA) && $postA > 0 && is_int($postB) && $postB > 0, 'Temporary test posts must be created.');
    $createdIds[] = $postA;
    $createdIds[] = $postB;

    foreach ([$postA, $postB] as $pid) {
        update_post_meta($pid, '_oyiso_view_count', 42);
        update_post_meta($pid, '_oyiso_daily_view_counts', ['2026-12-17' => 42]);
        update_post_meta($pid, '_oyiso_hourly_view_counts', ['2026-12-17 10' => 42]);
        update_post_meta($pid, '_oyiso_click_count', 5);
        update_post_meta($pid, '_oyiso_unrelated_meta', 'keep-me');
    }

    $beforePostCount = Oyiso_Content_View_Metrics::countPostsWithViews('post');
    $cleared = Oyiso_Content_View_Metrics::clearPostViews($postA);
    $check($cleared === true, 'clearPostViews must return true when view meta existed.');
    $check(get_post_meta($postA, '_oyiso_view_count', true) === '', 'Total views meta cleared on post A.');
    $check(get_post_meta($postA, '_oyiso_daily_view_counts', true) === '', 'Daily views meta cleared on post A.');
    $check(get_post_meta($postA, '_oyiso_hourly_view_counts', true) === '', 'Hourly views meta cleared on post A.');
    $check(get_post_meta($postA, '_oyiso_click_count', true) === '', 'Legacy click meta cleared on post A.');
    $check(get_post_meta($postA, '_oyiso_unrelated_meta', true) === 'keep-me', 'Unrelated meta must stay intact.');
    $check((int) get_post_meta($postB, '_oyiso_view_count', true) === 42, 'Post B view meta must stay intact.');
    $check(Oyiso_Content_View_Metrics::countPostsWithViews('post') === max(0, $beforePostCount - 1), 'countPostsWithViews decreases by 1 after clearing post A.');

    // 3. stripDuplicatedPostViews & stripDuplicatedPostViewsById strip all view meta
    Oyiso_Content_View_Metrics::stripDuplicatedPostViews($postB);
    $check(get_post_meta($postB, '_oyiso_view_count', true) === '', 'stripDuplicatedPostViews clears total views.');
    $check(get_post_meta($postB, '_oyiso_daily_view_counts', true) === '', 'stripDuplicatedPostViews clears daily views.');

    update_post_meta($postB, '_oyiso_view_count', 18);
    Oyiso_Content_View_Metrics::stripDuplicatedPostViewsById($postA, $postB);
    $check(get_post_meta($postB, '_oyiso_view_count', true) === '', 'stripDuplicatedPostViewsById clears duplicate ID views.');

    // 4. Universal added_post_meta guard strips copied view meta during duplicate admin actions only
    $_REQUEST['action'] = 'duplicate_post_clone';
    add_post_meta($postA, '_oyiso_view_count', 99);
    add_post_meta($postA, '_oyiso_daily_view_counts', ['2026-12-17' => 99]);
    add_post_meta($postA, '_oyiso_normal_field', 'preserved');
    $check(get_post_meta($postA, '_oyiso_view_count', true) === '', 'Duplicate action guard strips _oyiso_view_count on add_post_meta.');
    $check(get_post_meta($postA, '_oyiso_daily_view_counts', true) === '', 'Duplicate action guard strips _oyiso_daily_view_counts on add_post_meta.');
    $check(get_post_meta($postA, '_oyiso_normal_field', true) === 'preserved', 'Duplicate action guard preserves unrelated meta.');

    unset($_REQUEST['action']);
    add_post_meta($postA, '_oyiso_view_count', 7);
    $check((int) get_post_meta($postA, '_oyiso_view_count', true) === 7, 'Normal add_post_meta without duplicate action persists view count.');

    // 5. WooCommerce real product duplication excludes view meta end-to-end
    if (class_exists('WC_Product_Simple') && class_exists('WC_Admin_Duplicate_Product')) {
        $srcProduct = new WC_Product_Simple();
        $srcProduct->set_name('Oyiso Duplicate View Guard Test');
        $srcProduct->set_status('draft');
        $srcProduct->set_regular_price('19.99');
        $srcId = (int) $srcProduct->save();
        $check($srcId > 0, 'Temporary WC product must be created.');
        $createdIds[] = $srcId;

        update_post_meta($srcId, '_oyiso_view_count', 16700);
        update_post_meta($srcId, '_oyiso_daily_view_counts', ['2026-12-17' => 300]);
        update_post_meta($srcId, '_oyiso_hourly_view_counts', ['2026-12-17 12' => 50]);
        update_post_meta($srcId, '_oyiso_click_count', 120);

        $duplicator = new WC_Admin_Duplicate_Product();
        $dupProduct = $duplicator->product_duplicate(wc_get_product($srcId));
        $dupId = $dupProduct ? (int) $dupProduct->get_id() : 0;
        $check($dupId > 0 && $dupId !== $srcId, 'WC duplicate product must be created with distinct ID.');
        $createdIds[] = $dupId;

        $check(get_post_meta($dupId, '_oyiso_view_count', true) === '', 'Duplicated WC product must not inherit _oyiso_view_count.');
        $check(get_post_meta($dupId, '_oyiso_daily_view_counts', true) === '', 'Duplicated WC product must not inherit _oyiso_daily_view_counts.');
        $check(get_post_meta($dupId, '_oyiso_hourly_view_counts', true) === '', 'Duplicated WC product must not inherit _oyiso_hourly_view_counts.');
        $check(get_post_meta($dupId, '_oyiso_click_count', true) === '', 'Duplicated WC product must not inherit _oyiso_click_count.');
        $check((int) get_post_meta($srcId, '_oyiso_view_count', true) === 16700, 'Source WC product view count must remain untouched.');
    }

    // 6. clearWidgetData structure & invalid clearPostTypeViews guard
    $widget = Oyiso_Content_View_Metrics::clearWidgetData('product');
    $check($widget['postType'] === 'product' && $widget['label'] === '商品', 'clearWidgetData exposes product type and Chinese label.');
    $check($widget['action'] === 'oyiso_content_view_metrics_clear_type' && is_string($widget['nonce']) && $widget['nonce'] !== '', 'clearWidgetData exposes AJAX action and nonce.');
    $check(Oyiso_Content_View_Metrics::clearPostTypeViews('unsupported_type') === 0, 'Invalid post type returns 0 cleared records.');
} catch (Throwable $e) {
    $failed = $e;
} finally {
    if ($origAction === null) {
        unset($_REQUEST['action']);
    } else {
        $_REQUEST['action'] = $origAction;
    }
    foreach (array_unique($createdIds) as $id) {
        if ($id > 0) {
            wp_delete_post($id, true);
        }
    }
    Oyiso_Admin_Settings::flushOverviewCache();
}

if ($failed !== null) {
    fwrite(STDERR, 'FAIL: ' . $failed->getMessage() . "\n");
    exit(1);
}

echo "OK: {$checks} content-view-metrics checks passed.\n";
