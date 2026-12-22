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
require_once dirname(__DIR__, 2) . '/src/admin/settings-fields.php';
require_once dirname(__DIR__, 2) . '/src/admin/settings.php';

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
};

$orig = get_option('oyiso', null);
$origVault = get_option(Oyiso_Secrets::VAULT_OPTION, null);
$failed = null;

try {
    // 1. Menu & page registration under 插件管理
    [$menu, $pages] = Oyiso_Admin_Settings::layout();
    $pluginGroup = null;
    foreach ($menu as $group) {
        if (($group['id'] ?? '') === 'plugin') {
            $pluginGroup = $group;
            break;
        }
    }
    $check(is_array($pluginGroup), 'Plugin management menu group must exist.');
    $check(($pluginGroup['pages'][0]['id'] ?? '') === 'oyiso-general' && ($pluginGroup['pages'][0]['title'] ?? '') === '常规设置', '常规设置 must be first item under 插件管理.');
    $check(isset($pages['oyiso-general']), 'oyiso-general settings page must be registered.');
    $fieldIds = array_values(array_filter(array_map(
        static fn(array $f): string => (string) ($f['id'] ?? ($f['widget'] ?? '')),
        $pages['oyiso-general']['fields'] ?? []
    )));
    foreach (['oyiso_admin_accent_color', 'oyiso_storefront_accent_mode', 'oyiso_show_admin_bar_menu', 'oyiso_trust_proxy_headers', 'oyiso_proxy_options', 'oyiso_debug_logging', 'plugin-cache-clear', 'oyiso_delete_data_on_uninstall'] as $expectedId) {
        $check(in_array($expectedId, $fieldIds, true), "Expected general setting control {$expectedId}.");
    }

    // 1b. Admin accent color CSS generation (default cobalt emits empty, custom vivid/dark emits tokens)
    $check(Oyiso_General_Settings::buildAdminAccentCss([]) === '', 'Default admin accent emits no extra override CSS.');
    $check(
        Oyiso_General_Settings::buildAdminAccentCss(['oyiso_admin_accent_color' => '#3858E9']) === '',
        'Explicit default cobalt #3858e9 emits no extra override CSS.'
    );
    $customCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_color' => '#E11D48',
    ]);
    $check(str_contains($customCss, '--oyiso-custom-primary:#e11d48;'), 'Custom admin accent outputs normalized lowercase primary token.');
    $check(str_contains($customCss, '--oyiso-custom-primary-soft:rgba(225, 29, 72, 0.1);'), 'Custom admin accent outputs soft alpha token.');
    $check(str_contains($customCss, '--oyiso-custom-ring:rgba(225, 29, 72, 0.22);'), 'Custom admin accent outputs focus ring token.');
    $darkCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_color' => '#18181b',
    ]);
    $check(str_contains($darkCss, '--oyiso-custom-primary:#18181b;--oyiso-custom-primary-hover:#2e2e31;'), 'Near-black admin accent lightens on hover instead of turning pure black.');
    $invalidFallbackCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_color' => 'javascript:alert(1)',
    ]);
    $check($invalidFallbackCss === '', 'Invalid admin accent hex falls back safely to default cobalt (no CSS emitted).');

    // 1c. Storefront brand accent follows admin accent by default, supports custom override, and cascades cleanly
    update_option('oyiso', ['oyiso_admin_accent_color' => '#0f766e']);
    $check(Oyiso_WC_Variation_Swatches::getSettings()['accent_color'] === '#0f766e', 'Variation swatches follows admin accent by default.');
    $check(Oyiso_WC_Post_Product_Cards::getSettings()['accent'] === '#0f766e', 'Post product cards follows admin accent by default.');
    $check(Oyiso_Compliance_Popup::getSettings()['accent'] === '#0f766e', 'Compliance popup follows admin accent by default.');
    $check(Oyiso_WC_Checkout_Maintenance::getSettings()['accent'] === '#0f766e', 'Checkout maintenance follows admin accent by default.');
    $check(Oyiso_Registration_Captcha::getSettings()['builtin_accent'] === '#0f766e', 'Registration captcha follows admin accent by default.');

    update_option('oyiso', [
        'oyiso_admin_accent_color'      => '#0f766e',
        'oyiso_storefront_accent_mode'  => 'custom',
        'oyiso_storefront_accent_color' => '#e11d48',
    ]);
    $check(Oyiso_WC_Variation_Swatches::getSettings()['accent_color'] === '#e11d48', 'Variation swatches uses custom storefront brand color.');
    $check(Oyiso_WC_Post_Product_Cards::getSettings()['accent'] === '#e11d48', 'Post product cards uses custom storefront brand color.');
    $check(Oyiso_Compliance_Popup::getSettings()['accent'] === '#e11d48', 'Compliance popup uses custom storefront brand color.');
    $check(Oyiso_WC_Checkout_Maintenance::getSettings()['accent'] === '#e11d48', 'Checkout maintenance uses custom storefront brand color.');
    $check(Oyiso_Registration_Captcha::getSettings()['builtin_accent'] === '#e11d48', 'Registration captcha uses custom storefront brand color.');
    $check(Oyiso_WC_Variation_Swatches::accentWidgetData()['default'] === '#e11d48', 'Variation swatches widget default follows custom brand color.');
    $check(Oyiso_WC_Post_Product_Cards::accentWidgetData()['default'] === '#e11d48', 'Post product cards widget default follows custom brand color.');
    $check(Oyiso_Compliance_Popup::accentWidgetData()['default'] === '#e11d48', 'Compliance popup widget default follows custom brand color.');
    $check(Oyiso_WC_Checkout_Maintenance::accentWidgetData()['default'] === '#e11d48', 'Checkout maintenance widget default follows custom brand color.');
    $check(Oyiso_Registration_Captcha::accentWidgetData()['default'] === '#e11d48', 'Registration captcha widget default follows custom brand color.');
    $check(
        !empty(Oyiso_WC_Variation_Swatches::accentWidgetData()['followable'])
        && !empty(Oyiso_WC_Post_Product_Cards::accentWidgetData()['followable'])
        && !empty(Oyiso_Compliance_Popup::accentWidgetData()['followable'])
        && !empty(Oyiso_WC_Checkout_Maintenance::accentWidgetData()['followable'])
        && !empty(Oyiso_Registration_Captcha::accentWidgetData()['followable']),
        'All 5 storefront module accent widgets advertise followable mode.'
    );

    // Explicit follow mode overrides stored custom hex at runtime while preserving custom color in storage
    update_option('oyiso', [
        'oyiso_admin_accent_color' => '#0f766e',
        'oyiso_compliance_popup_options' => ['accent_mode' => 'follow', 'accent' => '#e11d48'],
        'oyiso_wc_checkout_maintenance_options' => ['accent_mode' => 'custom', 'accent' => '#a36616'],
    ]);
    $check(Oyiso_Compliance_Popup::getSettings()['accent'] === '#0f766e', 'Follow mode resolves compliance accent to live global brand color.');
    $check(Oyiso_Compliance_Popup::accentWidgetData()['mode'] === 'follow', 'Follow mode exposes mode=follow in widget data.');
    $check(Oyiso_WC_Checkout_Maintenance::getSettings()['accent'] === '#a36616', 'Explicit custom mode preserves factory amber override.');
    $check(Oyiso_WC_Checkout_Maintenance::accentWidgetData()['mode'] === 'custom', 'Explicit custom mode exposes mode=custom in widget data.');

    // Legacy saved untouched factory color without accent_mode migrates cleanly to follow
    update_option('oyiso', [
        'oyiso_admin_accent_color' => '#0f766e',
        'oyiso_compliance_popup_options' => ['accent' => '#18181b'],
        'oyiso_wc_variation_swatches_options' => ['accent_color' => '#16a34a'],
    ]);
    $check(Oyiso_Compliance_Popup::accentWidgetData()['mode'] === 'follow' && Oyiso_Compliance_Popup::getSettings()['accent'] === '#0f766e', 'Legacy untouched factory accent migrates to follow global.');
    $check(Oyiso_WC_Variation_Swatches::accentWidgetData()['mode'] === 'custom' && Oyiso_WC_Variation_Swatches::getSettings()['accent_color'] === '#16a34a', 'Legacy customized accent migrates to custom mode without data loss.');

    // Sync cascade in follow_admin mode: changing admin accent #3858e9 -> #0f766e cascades to following modules, preserves custom #16a34a
    $followPrev = [
        'oyiso_admin_accent_color' => '#3858e9',
        'oyiso_storefront_accent_mode' => 'follow_admin',
        'oyiso_wc_variation_swatches_options' => ['accent_color' => '#3858e9'],
        'oyiso_compliance_popup_options' => ['accent' => '#16a34a'],
        'oyiso_wc_checkout_maintenance_options' => ['accent' => '#3858e9'],
    ];
    $followedAdminChange = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($followPrev, ['oyiso_admin_accent_color' => '#0f766e']),
        $followPrev
    );
    $check($followedAdminChange['oyiso_wc_variation_swatches_options']['accent_color'] === '#0f766e', 'Sync cascades admin accent change to following swatches module.');
    $check($followedAdminChange['oyiso_wc_checkout_maintenance_options']['accent'] === '#0f766e', 'Sync cascades admin accent change to following checkout module.');
    $check($followedAdminChange['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Sync preserves independently customized compliance accent.');

    // Switch follow_admin (#0f766e) -> custom (#e11d48) updates followers, preserves explicit override #111827 and custom #16a34a
    $withManualOverride = $followedAdminChange;
    $withManualOverride['oyiso_wc_variation_swatches_options']['accent_color'] = '#111827';
    $switchedCustom = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($withManualOverride, ['oyiso_storefront_accent_mode' => 'custom', 'oyiso_storefront_accent_color' => '#e11d48']),
        $withManualOverride
    );
    $check($switchedCustom['oyiso_wc_checkout_maintenance_options']['accent'] === '#e11d48', 'Switching to custom cascades to following module.');
    $check($switchedCustom['oyiso_wc_variation_swatches_options']['accent_color'] === '#111827', 'Switching to custom preserves manually overridden swatches color.');
    $check($switchedCustom['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Switching to custom preserves custom compliance module.');

    // Switch custom (#e11d48) -> follow_admin (#0f766e) syncs followers back to active admin accent, preserves custom overrides
    $backToFollow = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($switchedCustom, ['oyiso_storefront_accent_mode' => 'follow_admin']),
        $switchedCustom
    );
    $check($backToFollow['oyiso_wc_checkout_maintenance_options']['accent'] === '#0f766e', 'Switching back to follow_admin restores active admin accent.');
    $check($backToFollow['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Switching back to follow_admin keeps independently customized accent.');

    // 2. Client IP resolution & CIDR proxy whitelist enforcement
    $fakeServer = [
        'REMOTE_ADDR'          => '::ffff:10.20.30.40',
        'HTTP_CF_CONNECTING_IP'=> '198.51.100.77',
        'HTTP_X_FORWARDED_FOR' => '203.0.113.9, 10.20.30.40',
    ];
    $check(
        Oyiso_General_Settings::getClientIp($fakeServer, ['oyiso_trust_proxy_headers' => false]) === '10.20.30.40',
        'Default off ignores proxy headers and normalizes IPv4-mapped IPv6 REMOTE_ADDR.'
    );
    $check(
        Oyiso_General_Settings::getClientIp($fakeServer, ['oyiso_trust_proxy_headers' => true]) === '198.51.100.77',
        'Enabled proxy trust without whitelist reads CF-Connecting-IP first.'
    );
    $check(
        Oyiso_General_Settings::getClientIp(
            $fakeServer,
            ['oyiso_trust_proxy_headers' => true, 'oyiso_proxy_options' => ['trusted_proxies' => "10.0.0.0/8\n127.0.0.1"]]
        ) === '198.51.100.77',
        'Enabled proxy trust with matching CIDR accepts proxy header.'
    );
    $untrustedServer = [
        'REMOTE_ADDR'          => '203.0.113.5',
        'HTTP_CF_CONNECTING_IP'=> '198.51.100.77',
    ];
    $check(
        Oyiso_General_Settings::getClientIp(
            $untrustedServer,
            ['oyiso_trust_proxy_headers' => true, 'oyiso_proxy_options' => ['trusted_proxies' => '10.0.0.0/8']]
        ) === '203.0.113.5',
        'Spoofed proxy header from untrusted REMOTE_ADDR must be ignored when whitelist is configured.'
    );

    $sanitizedProxy = Oyiso_General_Settings::sanitizeProxyOptions([
        'trusted_proxies' => "10.0.0.0/8\ninvalid-entry\n2001:db8::/32\n10.0.0.0/8\n999.999.0.1/99",
    ]);
    $check($sanitizedProxy['trusted_proxies'] === "10.0.0.0/8\n2001:db8::/32", 'sanitizeProxyOptions keeps valid unique IP/CIDRs only.');

    // 3. Admin bar toggle defaults to true, respects false, and exposes full navigation + quick actions
    $check(Oyiso_General_Settings::showAdminBarMenu([]) === true, 'Admin bar menu defaults to visible.');
    $check(Oyiso_General_Settings::showAdminBarMenu(['oyiso_show_admin_bar_menu' => false]) === false, 'Admin bar menu respects false.');
    $adminBarGroupsWithWc = Oyiso_General_Settings::adminBarMenuGroups(true);
    $adminBarGroupsNoWc = Oyiso_General_Settings::adminBarMenuGroups(false);
    $check(count($adminBarGroupsWithWc) === 5 && $adminBarGroupsWithWc[0]['id'] === 'shop', 'Admin bar menu includes all 5 groups when WooCommerce is active.');
    $check(count($adminBarGroupsNoWc) === 5 && $adminBarGroupsNoWc[0]['id'] === 'shop' && $adminBarGroupsNoWc === $adminBarGroupsWithWc, 'Admin bar menu always exposes all 5 groups even when WooCommerce is inactive.');
    $layoutSnapshot = [];
    foreach ($menu as $menuGroup) {
        $layoutSnapshot[] = [
            'id' => (string) ($menuGroup['id'] ?? ''),
            'title' => (string) ($menuGroup['title'] ?? ''),
            'pages' => array_map(
                static fn(array $p): array => ['id' => (string) ($p['id'] ?? ''), 'title' => (string) ($p['title'] ?? '')],
                $menuGroup['pages'] ?? []
            ),
        ];
    }
    $check($adminBarGroupsWithWc === $layoutSnapshot, 'Admin bar menu groups, titles, and subpages stay 1:1 synced with Oyiso_Admin_Settings layout.');

    require_once ABSPATH . WPINC . '/class-wp-admin-bar.php';
    wp_set_current_user(1);
    update_option('oyiso', ['oyiso_show_admin_bar_menu' => true]);
    add_filter('show_admin_bar', '__return_true', 999);
    try {
        $bar = new WP_Admin_Bar();
        oyiso_register_admin_bar_menu($bar);
        $nodes = $bar->get_nodes();
        $check(is_array($nodes) && isset($nodes['oyiso'], $nodes['oyiso-overview'], $nodes['oyiso-actions'], $nodes['oyiso-clear-cache'], $nodes['oyiso-check-update']), 'Admin bar registers root, overview, actions group, clear-cache, and check-update nodes.');
        foreach ($adminBarGroupsWithWc as $barGroup) {
            $navId = 'oyiso-nav-' . $barGroup['id'];
            $check(isset($nodes[$navId]) && $nodes[$navId]->parent === 'oyiso', "Admin bar registers group node {$navId}.");
            foreach ($barGroup['pages'] as $p) {
                $pageNodeId = 'oyiso-page-' . trim((string) preg_replace('/[^a-z0-9_-]+/i', '-', $p['id']), '-');
                $check(
                    isset($nodes[$pageNodeId]) && $nodes[$pageNodeId]->parent === $navId && str_ends_with((string) $nodes[$pageNodeId]->href, '#tab=' . $p['id']),
                    "Admin bar registers subpage node {$pageNodeId} linking to #tab={$p['id']}."
                );
            }
        }
        $check($nodes['oyiso-clear-cache']->parent === 'oyiso-actions', 'Clear-cache node belongs to secondary actions group.');
        $check($nodes['oyiso-check-update']->parent === 'oyiso-actions', 'Check-update node belongs to secondary actions group.');

        // Product table shortcut & overview maintenance alerts stay aligned with WooCommerce runtime availability
        $wcActive = class_exists('WooCommerce') && function_exists('WC');
        update_option('oyiso', [
            'oyiso_show_admin_bar_menu' => true,
            'oyiso_wc_product_table_enabled' => true,
            'oyiso_wc_checkout_maintenance_enabled' => true,
            'oyiso_wc_checkout_maintenance_options' => ['mode' => 'block'],
            'oyiso_wc_shipping_maintenance_enabled' => true,
        ]);
        $ptBar = new WP_Admin_Bar();
        oyiso_register_admin_bar_menu($ptBar);
        $ptNodes = $ptBar->get_nodes();
        $check(
            isset($ptNodes['oyiso-product-table']) === $wcActive,
            'Admin bar product-table shortcut only appears when WooCommerce is active.'
        );
        $ovMethod = new ReflectionMethod(Oyiso_Admin_Settings::class, 'overview');
        $ovMethod->setAccessible(true);
        $ovState = $ovMethod->invoke(null, get_option('oyiso', []), true);
        $check(
            ($ovState['adminBar']['productTable']['enabled'] ?? null) === $wcActive,
            'Overview adminBar productTable state matches PHP admin bar registration.'
        );
        $check(
            ($ovState['badges']['shop/checkout-shipping']['label'] ?? '') === '维护中',
            'Overview shop/checkout-shipping badge reflects saved maintenance toggle even when WooCommerce is inactive.'
        );
        $check(
            (count($ovState['alerts'] ?? []) > 0) === $wcActive,
            'Overview active maintenance warning banner only fires when WooCommerce is active.'
        );

        update_option('oyiso', ['oyiso_show_admin_bar_menu' => false]);
        $hiddenBar = new WP_Admin_Bar();
        oyiso_register_admin_bar_menu($hiddenBar);
        $check(empty($hiddenBar->get_nodes()), 'Admin bar registers no nodes when oyiso_show_admin_bar_menu is disabled.');
    } finally {
        remove_filter('show_admin_bar', '__return_true', 999);
    }

    // 4. Cache clearing removes plugin transients without touching saved options
    update_option('oyiso', ['oyiso_show_admin_bar_menu' => false, 'oyiso_debug_logging' => false]);
    set_transient('oyiso_ov_m_testcache', ['ok' => 1], 60);
    set_transient('oyiso_pt_rows_v1_testcache', ['ok' => 1], 60);
    set_site_transient('oyiso_github_release_meta', ['version' => '9.9.9'], 60);
    $cleared = Oyiso_General_Settings::clearPluginCaches();
    $check($cleared['count'] >= 3, 'clearPluginCaches reports cleared cache groups.');
    $check(get_transient('oyiso_ov_m_testcache') === false, 'Overview transient cache is cleared.');
    $check(get_transient('oyiso_pt_rows_v1_testcache') === false, 'Product table transient cache is cleared.');
    $check(get_site_transient('oyiso_github_release_meta') === false, 'GitHub updater release cache is cleared.');
    $check((get_option('oyiso')['oyiso_show_admin_bar_menu'] ?? true) === false, 'Clearing cache preserves saved plugin options.');

    // 5. Uninstall purge guard refuses to wipe when oyiso_delete_data_on_uninstall is false
    $check(Oyiso_General_Settings::purgeCurrentSiteData() === false, 'purgeCurrentSiteData is a no-op when delete-on-uninstall is disabled.');
    $check(is_array(get_option('oyiso')), 'Saved options remain intact when delete-on-uninstall is disabled.');

    // 6. REST schema exposes general group & keys, and applyPatch cascades brand color
    $groups = Oyiso_Settings_REST::groups();
    $schema = Oyiso_Settings_REST::schema();
    $check(($groups['general'] ?? '') === '常规设置', 'REST schema exposes general group.');
    $check(
        isset(
            $schema['oyiso_admin_accent_color'],
            $schema['oyiso_storefront_accent_mode'],
            $schema['oyiso_storefront_accent_color'],
            $schema['oyiso_show_admin_bar_menu'],
            $schema['oyiso_trust_proxy_headers'],
            $schema['oyiso_debug_logging'],
            $schema['oyiso_delete_data_on_uninstall']
        ) && !isset($schema['oyiso_admin_accent_mode']),
        'REST schema exposes direct admin accent color and all general keys.'
    );
    update_option('oyiso', [
        'oyiso_admin_accent_color' => '#3858e9',
        'oyiso_storefront_accent_mode' => 'follow_admin',
        'oyiso_wc_checkout_maintenance_options' => ['accent' => '#3858e9'],
        'oyiso_compliance_popup_options' => ['accent' => '#16a34a'],
    ]);
    $restFollowUpdated = Oyiso_Settings_REST::applyPatch([
        'oyiso_admin_accent_color' => '#0f766e',
    ]);
    $check(is_array($restFollowUpdated) && ($restFollowUpdated['oyiso_admin_accent_color'] ?? '') === '#0f766e', 'REST applyPatch persists custom admin accent color.');
    $check(($restFollowUpdated['oyiso_wc_checkout_maintenance_options']['accent'] ?? '') === '#0f766e', 'REST applyPatch cascades admin accent change to following storefront modules.');
    $check(($restFollowUpdated['oyiso_compliance_popup_options']['accent'] ?? '') === '#16a34a', 'REST applyPatch preserves custom compliance popup accent.');

    $restCustomUpdated = Oyiso_Settings_REST::applyPatch([
        'oyiso_storefront_accent_mode' => 'custom',
        'oyiso_storefront_accent_color' => '#4f46e5',
    ]);
    $check(($restCustomUpdated['oyiso_wc_checkout_maintenance_options']['accent'] ?? '') === '#4f46e5', 'REST applyPatch cascades custom storefront brand color to following module.');
    $check(($restCustomUpdated['oyiso_compliance_popup_options']['accent'] ?? '') === '#16a34a', 'REST applyPatch preserves custom compliance popup accent in custom mode.');

    // 7. Variation inline sub-options live inside a paired collapsible config fieldset depending on oyiso_wc_variation_inline_enabled, and support nested reset_fields
    if (function_exists('oyiso_wc_variation_inline_get_fields') && class_exists('Oyiso_WC_Variation_Inline')) {
        $varFields = oyiso_wc_variation_inline_get_fields()[0]['fields'] ?? [];
        $inlineIndex = null;
        foreach ($varFields as $idx => $vf) {
            if (($vf['id'] ?? '') === 'oyiso_wc_variation_inline_enabled') {
                $inlineIndex = $idx;
                break;
            }
        }
        $pairedConfig = $inlineIndex !== null ? ($varFields[$inlineIndex + 1] ?? null) : null;
        $check(
            is_array($pairedConfig)
            && ($pairedConfig['type'] ?? '') === 'fieldset'
            && empty($pairedConfig['id'])
            && ($pairedConfig['dependency'] ?? null) === ['oyiso_wc_variation_inline_enabled', '==', true],
            'Variation inline pairs with an anonymous collapsible config fieldset depending on oyiso_wc_variation_inline_enabled.'
        );
        $pairedChildIds = array_column($pairedConfig['fields'] ?? [], 'id');
        $check(
            $pairedChildIds === [
                'oyiso_wc_variation_image_match_enabled',
                'oyiso_wc_variation_sku_batch_enabled',
                'oyiso_wc_variation_inline_unlimited_pagination',
            ],
            'Collapsible config fieldset wraps all 3 variation inline sub-switches.'
        );

        if (class_exists('Oyiso_Admin_Settings_Fields') && class_exists('Oyiso_Admin_Settings')) {
            $renderer = new Oyiso_Admin_Settings_Fields();
            $sample = [
                'oyiso_wc_variation_quick_ops' => [
                    'oyiso_wc_quick_attributes_enabled' => '1',
                    'oyiso_wc_variation_inline_enabled' => '1',
                    'oyiso_wc_variation_image_match_enabled' => '1',
                    'oyiso_wc_variation_sku_batch_enabled' => '1',
                    'oyiso_wc_variation_inline_unlimited_pagination' => '1',
                ],
            ];
            ob_start();
            $renderer->renderPage(oyiso_wc_variation_inline_get_fields(), $sample, Oyiso_Admin_Settings::OPTION);
            $renderedVarHtml = (string) ob_get_clean();
            $check(
                str_contains($renderedVarHtml, 'data-collapsible-attached="1"')
                && str_contains($renderedVarHtml, 'data-collapsible-title="变体行内编辑"')
                && str_contains($renderedVarHtml, 'oyiso_wc_variation_quick_ops.oyiso_wc_variation_image_match_enabled'),
                'Renderer attaches a collapsible 配置 panel with nested dotted reset IDs for 变体行内编辑.'
            );
            $controlNames = array_column($renderer->controls(), 'name');
            foreach ([
                'oyiso[oyiso_wc_variation_quick_ops][oyiso_wc_quick_attributes_enabled]',
                'oyiso[oyiso_wc_variation_quick_ops][oyiso_wc_variation_inline_enabled]',
                'oyiso[oyiso_wc_variation_quick_ops][oyiso_wc_variation_image_match_enabled]',
                'oyiso[oyiso_wc_variation_quick_ops][oyiso_wc_variation_sku_batch_enabled]',
                'oyiso[oyiso_wc_variation_quick_ops][oyiso_wc_variation_inline_unlimited_pagination]',
            ] as $expectedName) {
                $check(in_array($expectedName, $controlNames, true), "Control name preserved: {$expectedName}.");
            }
            $prevUser = get_current_user_id();
            $admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
            wp_set_current_user((int) ($admins[0] ?? 1));
            try {
                update_option('oyiso', $sample);
                $resetRes = Oyiso_Admin_Settings::save('reset_fields', 'plugin-extensions/woocommerce-product-table', [
                    'oyiso_wc_variation_quick_ops.oyiso_wc_variation_image_match_enabled',
                    'oyiso_wc_variation_quick_ops.oyiso_wc_variation_sku_batch_enabled',
                    'oyiso_wc_variation_quick_ops.oyiso_wc_variation_inline_unlimited_pagination',
                ]);
                $check(!is_wp_error($resetRes), 'Nested reset_fields succeeds for variation inline sub-switches.');
                $afterReset = get_option('oyiso', [])['oyiso_wc_variation_quick_ops'] ?? [];
                $check(
                    !empty($afterReset['oyiso_wc_quick_attributes_enabled'])
                    && !empty($afterReset['oyiso_wc_variation_inline_enabled'])
                    && empty($afterReset['oyiso_wc_variation_image_match_enabled'])
                    && empty($afterReset['oyiso_wc_variation_sku_batch_enabled'])
                    && empty($afterReset['oyiso_wc_variation_inline_unlimited_pagination']),
                    'Nested reset_fields resets only the 3 sub-switches while preserving parent and sibling switches.'
                );
            } finally {
                wp_set_current_user($prevUser);
            }
        }

        update_option('oyiso', [
            'oyiso_wc_variation_quick_ops' => [
                'oyiso_wc_variation_inline_enabled' => false,
                'oyiso_wc_variation_image_match_enabled' => true,
                'oyiso_wc_variation_sku_batch_enabled' => true,
                'oyiso_wc_variation_inline_unlimited_pagination' => true,
            ],
        ]);
        $check(Oyiso_WC_Variation_Inline::isSkuBatchEnabled() === false, 'isSkuBatchEnabled gates off when variation inline is disabled.');
        $check(Oyiso_WC_Variation_Inline::isUnlimitedPagination() === false, 'isUnlimitedPagination gates off when variation inline is disabled.');
        if (class_exists('Oyiso_WC_Variation_Image_Match')) {
            $check(Oyiso_WC_Variation_Image_Match::isEnabled() === false, 'Image match gates off when variation inline is disabled.');
        }

        update_option('oyiso', [
            'oyiso_wc_variation_quick_ops' => [
                'oyiso_wc_variation_inline_enabled' => true,
                'oyiso_wc_variation_image_match_enabled' => true,
                'oyiso_wc_variation_sku_batch_enabled' => true,
                'oyiso_wc_variation_inline_unlimited_pagination' => true,
            ],
        ]);
        $check(Oyiso_WC_Variation_Inline::isSkuBatchEnabled() === true, 'isSkuBatchEnabled enables when variation inline and child switch are both on.');
        $check(Oyiso_WC_Variation_Inline::isUnlimitedPagination() === true, 'isUnlimitedPagination enables when variation inline and child switch are both on.');
        if (class_exists('Oyiso_WC_Variation_Image_Match')) {
            $check(Oyiso_WC_Variation_Image_Match::isEnabled() === true, 'Image match enables when variation inline and child switch are both on.');
        }

        $parseRef = new ReflectionMethod(Oyiso_WC_Variation_Inline::class, 'parseCustomSkuMap');
        $parseRef->setAccessible(true);
        $parsedMap = $parseRef->invoke(null, wp_json_encode(['101' => '  CUSTOM-A ', '102' => '', '999' => 'HACKED']), [101, 102]);
        $check($parsedMap === [101 => 'CUSTOM-A', 102 => ''], 'parseCustomSkuMap filters unauthorized variation IDs and trims values.');
    }

    echo "OK ({$checks} checks passed)\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
    if ($origVault === null || $origVault === false) {
        delete_option(Oyiso_Secrets::VAULT_OPTION);
    } else {
        update_option(Oyiso_Secrets::VAULT_OPTION, $origVault, false);
    }
    Oyiso_Secrets::resetCache();
    if ($orig === null || $orig === false) {
        delete_option('oyiso');
    } else {
        update_option('oyiso', $orig);
    }
    Oyiso_Secrets::resetCache();
}
if ($failed !== null) {
    fwrite(STDERR, 'FAIL: ' . $failed->getMessage() . "\n");
    exit(1);
}
