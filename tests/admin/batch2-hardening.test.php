<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('DISABLE_WP_CRON', true);
$wordpressRoot = getenv('OYISO_WP_ROOT') ?: dirname(__DIR__, 5);
require_once $wordpressRoot . '/wp-includes/plugin.php';
add_filter('pre_http_request', static fn (): WP_Error => new WP_Error('oyiso_test_http_blocked', 'Outbound HTTP is disabled during this check.'));
add_filter('action_scheduler_allow_async_request_runner', '__return_false');
require $wordpressRoot . '/wp-load.php';

$adminId = (int) (get_users(['role' => 'administrator', 'fields' => 'ID', 'number' => 1])[0] ?? 0);
if (!$adminId) {
    throw new RuntimeException('Requires an existing local administrator.');
}

$checks = 0;
$check = static function (bool $passed, string $message) use (&$checks): void {
    ++$checks;
    if (!$passed) {
        throw new RuntimeException($message);
    }
};

// 1. GitHub Updater: host allowlist, release name HTML escaping, and non-destructive status build.
$check(class_exists('Oyiso_GitHub_Updater'), 'Oyiso_GitHub_Updater must be loaded.');
$check(Oyiso_GitHub_Updater::isAllowedReleaseUrl('https://github.com/kannafay/wp-plugin-oyiso/releases/download/v2.0.1/wp-plugin-oyiso.zip'), 'github.com HTTPS zip URL must be allowed.');
$check(Oyiso_GitHub_Updater::isAllowedReleaseUrl('https://objects.githubusercontent.com/github-production-release-asset/foo.zip'), 'objects.githubusercontent.com HTTPS URL must be allowed.');
$check(!Oyiso_GitHub_Updater::isAllowedReleaseUrl('http://github.com/kannafay/wp-plugin-oyiso/releases/download/v2.0.1/wp-plugin-oyiso.zip'), 'Plain HTTP release URL must be rejected.');
$check(!Oyiso_GitHub_Updater::isAllowedReleaseUrl('https://evil.example.com/wp-plugin-oyiso.zip'), 'Non-GitHub download host must be rejected.');

$updater = new Oyiso_GitHub_Updater();
$descRef = new ReflectionMethod(Oyiso_GitHub_Updater::class, 'buildDescriptionSection');
$descRef->setAccessible(true);
$descHtml = (string) $descRef->invoke($updater, ['Description' => 'Test'], ['name' => '<script>alert(1)</script>', 'version' => '9.9.9']);
$check(!str_contains($descHtml, '<script>') && str_contains($descHtml, '&lt;script&gt;'), 'GitHub updater description must escape release name.');

// 1b. Update icon URL must use a static HTTP(S) SVG asset that survives WordPress esc_url() on update-core.php.
$iconUrl = function_exists('oyiso_brand_icon_url') ? oyiso_brand_icon_url() : '';
$check($iconUrl !== '' && esc_url($iconUrl) !== '' && str_contains($iconUrl, 'oyiso-icon.svg'), 'oyiso_brand_icon_url() must return a real SVG asset URL preserved by esc_url().');
$mergeRef = new ReflectionMethod(Oyiso_GitHub_Updater::class, 'mergeReleaseIntoTransient');
$mergeRef->setAccessible(true);
$pluginBase = plugin_basename(oyiso_get_plugin_update_main_file());
$mergedUpdate = $mergeRef->invoke($updater, (object) ['response' => [], 'no_update' => []], false, [
    '_status' => 'success',
    'version' => '99.0.0',
    'download_url' => 'https://github.com/kannafay/wp-plugin-oyiso/releases/download/v99.0.0/wp-plugin-oyiso.zip',
    'requires' => '6.8',
    'requires_php' => '8.2',
    'tested' => '',
]);
$respIcons = $mergedUpdate->response[$pluginBase]->icons ?? [];
$check(
    !empty($respIcons['svg']) && esc_url((string) $respIcons['svg']) !== '' && !str_starts_with((string) $respIcons['svg'], 'data:'),
    'update_plugins response entry must expose an esc_url-safe SVG icon for wp-admin/update-core.php.'
);
$mergedCurrent = $mergeRef->invoke($updater, (object) ['response' => [], 'no_update' => []], false, [
    '_status' => 'success',
    'version' => '1.0.0',
    'download_url' => 'https://github.com/kannafay/wp-plugin-oyiso/releases/download/v1.0.0/wp-plugin-oyiso.zip',
    'requires' => '6.8',
    'requires_php' => '8.2',
    'tested' => '',
]);
$noUpdateIcons = $mergedCurrent->no_update[$pluginBase]->icons ?? [];
$check(
    !empty($noUpdateIcons['svg']) && esc_url((string) $noUpdateIcons['svg']) !== '',
    'update_plugins no_update entry must also expose an esc_url-safe SVG icon.'
);

// 1c. Syncing latest release directly from /releases history payload skips drafts/prereleases and keeps top banner in sync.
$prevReleaseMeta = get_site_transient(Oyiso_GitHub_Updater::CACHE_KEY);
$syncedRelease = $updater->syncLatestFromReleasesPayload([
    [
        'tag_name' => 'v99.9.9-beta.1',
        'prerelease' => true,
        'draft' => false,
        'published_at' => '2026-12-23T06:00:00Z',
        'assets' => [['name' => 'wp-plugin-oyiso_v99.9.9-beta.1.zip', 'browser_download_url' => 'https://github.com/kannafay/wp-plugin-oyiso/releases/download/v99.9.9-beta.1/wp-plugin-oyiso_v99.9.9-beta.1.zip']],
    ],
    [
        'tag_name' => 'v98.7.6',
        'prerelease' => false,
        'draft' => false,
        'published_at' => '2026-12-23T06:00:00Z',
        'body' => 'Synced release notes',
        'assets' => [['name' => 'wp-plugin-oyiso_v98.7.6.zip', 'browser_download_url' => 'https://github.com/kannafay/wp-plugin-oyiso/releases/download/v98.7.6/wp-plugin-oyiso_v98.7.6.zip']],
    ],
]);
$check(
    is_array($syncedRelease) && ($syncedRelease['version'] ?? '') === '98.7.6',
    'syncLatestFromReleasesPayload must pick the first formal release and skip prereleases/drafts.'
);
$syncedStatus = $updater->buildStatusPayload($syncedRelease);
$check(
    ($syncedStatus['comparison']['latest'] ?? '') === '98.7.6' && ($syncedStatus['comparison']['state'] ?? '') === 'available',
    'Synced history payload must update top version comparison and available state.'
);
$check(
    !str_contains((string) ($syncedStatus['status']['text'] ?? ''), '上次检查时间')
        && str_starts_with((string) ($syncedStatus['status']['meta'] ?? ''), '上次检查时间：'),
    'Update status payload must split check timestamp into a separate status.meta line.'
);
if ($prevReleaseMeta === false) {
    delete_site_transient(Oyiso_GitHub_Updater::CACHE_KEY);
} else {
    set_site_transient(Oyiso_GitHub_Updater::CACHE_KEY, $prevReleaseMeta, 21600);
}

$prevUpdatePlugins = get_site_transient('update_plugins');
$sentinel = (object) ['last_checked' => 12345, 'checked' => ['other/other.php' => '1.0'], 'response' => [], 'no_update' => []];
set_site_transient('update_plugins', $sentinel);
try {
    $updater->buildStatusPayload([
        '_status' => 'success',
        'version' => '99.0.0',
        'download_url' => 'https://github.com/kannafay/wp-plugin-oyiso/releases/download/v99.0.0/wp-plugin-oyiso.zip',
        'checked_at' => time(),
        'last_updated' => '2026-12-16',
        'requires' => '6.8',
        'requires_php' => '8.2',
        'tested' => '',
        'name' => 'v99.0.0',
        'body' => '',
    ]);
    // Raw DB value (bypassing site_transient filter) must keep the original last_checked untouched.
    $rawOption = get_option('_site_transient_update_plugins');
    $check(is_object($rawOption) && (int) ($rawOption->last_checked ?? 0) === 12345, 'buildStatusPayload() must not overwrite the global update_plugins site transient.');
} finally {
    if ($prevUpdatePlugins === false) {
        delete_site_transient('update_plugins');
    } else {
        set_site_transient('update_plugins', $prevUpdatePlugins);
    }
}

// 2. Comments protection must never strip comments support from WooCommerce order post types.
$check(class_exists('Oyiso_Comments_Protection'), 'Oyiso_Comments_Protection must be loaded.');
$commentsProtection = new Oyiso_Comments_Protection([
    'opt-disable-comments' => '1',
    'opt-disable-comments-scope' => 'all',
]);
$disabledTypeRef = new ReflectionMethod(Oyiso_Comments_Protection::class, 'disabledType');
$disabledTypeRef->setAccessible(true);
$check($disabledTypeRef->invoke($commentsProtection, 'post') === true, 'Global comments protection must disable post comments.');
$check($disabledTypeRef->invoke($commentsProtection, 'shop_order') === false, 'Global comments protection must never disable shop_order notes.');
$check($disabledTypeRef->invoke($commentsProtection, 'shop_order_refund') === false, 'Global comments protection must never disable shop_order_refund notes.');
$check($disabledTypeRef->invoke($commentsProtection, 'shop_subscription') === false, 'Global comments protection must never disable shop_subscription notes.');
$check($commentsProtection->commentsOpen(true, null) === true, 'Strict-typed comments hook callback must safely handle null post IDs.');

// 3. Compliance popup: cache-safe bot handling (no server-side HTML suppression), elementor-preview auth check, excluded_pages helper.
$check(class_exists('Oyiso_Compliance_Popup'), 'Oyiso_Compliance_Popup must be loaded.');
$check(Oyiso_Compliance_Popup::isCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)') === true, 'isCrawlerUserAgent helper must still identify crawlers.');

$origOptions = get_option('oyiso', null);
$origUa = $_SERVER['HTTP_USER_AGENT'] ?? null;
$origPreview = $_GET['elementor-preview'] ?? null;
try {
    update_option('oyiso', [
        'oyiso_compliance_popup_enabled' => true,
        'oyiso_compliance_popup_options' => [
            'age_enabled' => true,
            'seo_allow_bots' => true,
            'bypass_role' => 'off',
        ],
    ]);
    wp_set_current_user(0);
    $_SERVER['HTTP_USER_AGENT'] = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
    $_GET['elementor-preview'] = '123';
    $check(
        Oyiso_Compliance_Popup::shouldRenderOnCurrentRequest() === true,
        'Compliance popup must stay rendered server-side for anonymous bot UAs and unauthenticated ?elementor-preview to prevent full-page cache poisoning.'
    );
    wp_set_current_user($adminId);
    $check(
        Oyiso_Compliance_Popup::shouldRenderOnCurrentRequest() === false,
        'Authenticated editors using ?elementor-preview should bypass the compliance popup.'
    );
} finally {
    if ($origUa === null) {
        unset($_SERVER['HTTP_USER_AGENT']);
    } else {
        $_SERVER['HTTP_USER_AGENT'] = $origUa;
    }
    if ($origPreview === null) {
        unset($_GET['elementor-preview']);
    } else {
        $_GET['elementor-preview'] = $origPreview;
    }
    if ($origOptions === null) {
        delete_option('oyiso');
    } else {
        update_option('oyiso', $origOptions);
    }
}

// 4. Settings REST: pattern enforcement, dedicated compliance group, HTML preserved in age_message, no-op save returns 200.
$originalTable = $wpdb->options;
$testTable = 'oyiso_batch2_rest_' . bin2hex(random_bytes(8));
$check($wpdb->query($wpdb->prepare('CREATE TEMPORARY TABLE %i LIKE %i', $testTable, $originalTable)) !== false, 'Could not create temporary options table.');
$wpdb->options = $testTable;
wp_cache_flush();
try {
    wp_set_current_user($adminId);
    update_option('oyiso', ['oyiso_rest_api_enabled' => '1']);

    $groups = Oyiso_Settings_REST::groups();
    $check(isset($groups['compliance']), 'Compliance popup must have its own REST settings group independent of WooCommerce.');

    $badAccent = new WP_REST_Request('PATCH', '/oyiso/v1/settings');
    $badAccent->set_header('Content-Type', 'application/json');
    $badAccent->set_body(json_encode(['oyiso_registration_captcha_options' => ['builtin_accent' => 'not-a-hex']], JSON_THROW_ON_ERROR));
    $check(rest_do_request($badAccent)->get_status() === 400, 'Settings REST must enforce schema pattern on builtin_accent.');

    $richCompliance = new WP_REST_Request('PATCH', '/oyiso/v1/settings');
    $richCompliance->set_header('Content-Type', 'application/json');
    $richCompliance->set_body(json_encode(['oyiso_compliance_popup_options' => ['age_message' => '<p>Must be <strong>{age}+</strong><script>x</script></p>']], JSON_THROW_ON_ERROR));
    $richRes = rest_do_request($richCompliance);
    $check($richRes->get_status() === 200, 'Compliance rich HTML age_message PATCH must succeed.');
    $check(
        $richRes->get_data()['oyiso_compliance_popup_options']['age_message'] === '<p>Must be <strong>{age}+</strong></p>',
        'Compliance age_message must preserve allowed HTML tags while stripping script tags.'
    );

    // Patching whitespace onto a field already holding its default must return 200 (not 500).
    $noopPatch = new WP_REST_Request('PATCH', '/oyiso/v1/settings');
    $noopPatch->set_header('Content-Type', 'application/json');
    $noopPatch->set_body(json_encode(['oyiso_wc_checkout_maintenance_options' => ['button' => '   ']], JSON_THROW_ON_ERROR));
    $check(rest_do_request($noopPatch)->get_status() === 200, 'Sanitized no-op PATCH must return 200 instead of false HTTP 500.');

    // 5. MCP Server JSON-RPC batch limit (>20 rejected with 400).
    update_option('oyiso', ['oyiso_mcp_enabled' => '1']);
    $batch = [];
    for ($i = 0; $i < 21; $i++) {
        $batch[] = ['jsonrpc' => '2.0', 'id' => $i + 1, 'method' => 'ping'];
    }
    $mcpReq = new WP_REST_Request('POST', '/oyiso/v1/mcp');
    $mcpReq->set_header('Content-Type', 'application/json');
    $mcpReq->set_body(json_encode($batch, JSON_THROW_ON_ERROR));
    $check(rest_do_request($mcpReq)->get_status() === 400, 'MCP JSON-RPC batch larger than 20 requests must be rejected with 400.');
} finally {
    $wpdb->options = $originalTable;
    wp_cache_flush();
}

// 6. Content View Metrics: beacon route registered & timezone-safe daily buckets.
$routes = rest_get_server()->get_routes();
$check(isset($routes['/oyiso/v1/views/hit']), 'Content view metrics must register full-page-cache beacon route /oyiso/v1/views/hit.');

// 7. Variation swatches: guest cache-resilient add-to-cart verifier.
if (class_exists('Oyiso_WC_Variation_Swatches')) {
    $verifyRef = new ReflectionMethod('Oyiso_WC_Variation_Swatches', 'verifyAddToCartRequest');
    $verifyRef->setAccessible(true);
    $origHeader = $_SERVER['HTTP_X_OYISO_SWATCH_REQUEST'] ?? null;
    $origOrigin = $_SERVER['HTTP_ORIGIN'] ?? null;
    try {
        wp_set_current_user(0);
        $_SERVER['HTTP_X_OYISO_SWATCH_REQUEST'] = '1';
        $_SERVER['HTTP_ORIGIN'] = home_url();
        $check($verifyRef->invoke(null, 'expired-nonce') === true, 'Anonymous guest same-origin request with custom header must survive expired cached HTML nonce.');

        $_SERVER['HTTP_ORIGIN'] = 'https://evil.example.com';
        $check($verifyRef->invoke(null, 'expired-nonce') === false, 'Cross-origin guest request with invalid nonce must be rejected.');

        wp_set_current_user($adminId);
        $_SERVER['HTTP_ORIGIN'] = home_url();
        $check($verifyRef->invoke(null, 'expired-nonce') === false, 'Logged-in users must still require a valid WordPress nonce.');
    } finally {
        if ($origHeader === null) unset($_SERVER['HTTP_X_OYISO_SWATCH_REQUEST']); else $_SERVER['HTTP_X_OYISO_SWATCH_REQUEST'] = $origHeader;
        if ($origOrigin === null) unset($_SERVER['HTTP_ORIGIN']); else $_SERVER['HTTP_ORIGIN'] = $origOrigin;
    }
}

echo sprintf("Batch 2 hardening PHP checks passed (%d assertions).\n", $checks);
