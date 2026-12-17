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
    foreach (['oyiso_admin_accent_mode', 'oyiso_storefront_accent_mode', 'oyiso_show_admin_bar_menu', 'oyiso_trust_proxy_headers', 'oyiso_proxy_options', 'oyiso_debug_logging', 'plugin-cache-clear', 'oyiso_delete_data_on_uninstall'] as $expectedId) {
        $check(in_array($expectedId, $fieldIds, true), "Expected general setting control {$expectedId}.");
    }

    // 1b. Admin accent color CSS generation (wordpress default, custom light/vivid, dark lightening)
    $check(Oyiso_General_Settings::buildAdminAccentCss([]) === '', 'WordPress mode emits no custom admin accent CSS.');
    $check(
        Oyiso_General_Settings::buildAdminAccentCss(['oyiso_admin_accent_mode' => 'wordpress', 'oyiso_admin_accent_color' => '#e11d48']) === '',
        'WordPress mode ignores custom hex color.'
    );
    $customCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_mode'  => 'custom',
        'oyiso_admin_accent_color' => '#E11D48',
    ]);
    $check(str_contains($customCss, '--oyiso-custom-primary:#e11d48;'), 'Custom mode outputs normalized lowercase primary token.');
    $check(str_contains($customCss, '--oyiso-custom-primary-soft:rgba(225, 29, 72, 0.1);'), 'Custom mode outputs soft alpha token.');
    $check(str_contains($customCss, '--oyiso-custom-ring:rgba(225, 29, 72, 0.22);'), 'Custom mode outputs focus ring token.');
    $darkCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_mode'  => 'custom',
        'oyiso_admin_accent_color' => '#18181b',
    ]);
    $check(str_contains($darkCss, '--oyiso-custom-primary:#18181b;--oyiso-custom-primary-hover:#2e2e31;'), 'Near-black admin accent lightens on hover instead of turning pure black.');
    $invalidFallbackCss = Oyiso_General_Settings::buildAdminAccentCss([
        'oyiso_admin_accent_mode'  => 'custom',
        'oyiso_admin_accent_color' => 'javascript:alert(1)',
    ]);
    $check(str_contains($invalidFallbackCss, '--oyiso-custom-primary:#3858e9;'), 'Invalid admin accent hex falls back safely to default cobalt.');

    // 1c. Storefront brand accent inheritance across all 5 storefront modules + sync cascade
    update_option('oyiso', ['oyiso_storefront_accent_mode' => 'off']);
    $check(Oyiso_WC_Variation_Swatches::getSettings()['accent_color'] === '#111827', 'Variation swatches defaults to factory accent when brand off.');
    $check(Oyiso_WC_Post_Product_Cards::getSettings()['accent'] === '#3858e9', 'Post product cards defaults to factory accent when brand off.');
    $check(Oyiso_Compliance_Popup::getSettings()['accent'] === '#18181b', 'Compliance popup defaults to factory accent when brand off.');
    $check(Oyiso_WC_Checkout_Maintenance::getSettings()['accent'] === '#a36616', 'Checkout maintenance defaults to factory accent when brand off.');
    $check(Oyiso_Registration_Captcha::getSettings()['builtin_accent'] === '#3858e9', 'Registration captcha defaults to factory accent when brand off.');

    update_option('oyiso', [
        'oyiso_storefront_accent_mode'  => 'custom',
        'oyiso_storefront_accent_color' => '#e11d48',
    ]);
    $check(Oyiso_WC_Variation_Swatches::getSettings()['accent_color'] === '#e11d48', 'Variation swatches inherits global storefront brand color.');
    $check(Oyiso_WC_Post_Product_Cards::getSettings()['accent'] === '#e11d48', 'Post product cards inherits global storefront brand color.');
    $check(Oyiso_Compliance_Popup::getSettings()['accent'] === '#e11d48', 'Compliance popup inherits global storefront brand color.');
    $check(Oyiso_WC_Checkout_Maintenance::getSettings()['accent'] === '#e11d48', 'Checkout maintenance inherits global storefront brand color.');
    $check(Oyiso_Registration_Captcha::getSettings()['builtin_accent'] === '#e11d48', 'Registration captcha inherits global storefront brand color.');
    $check(Oyiso_WC_Variation_Swatches::accentWidgetData()['default'] === '#e11d48', 'Variation swatches widget default follows global brand color.');
    $check(Oyiso_WC_Post_Product_Cards::accentWidgetData()['default'] === '#e11d48', 'Post product cards widget default follows global brand color.');
    $check(Oyiso_Compliance_Popup::accentWidgetData()['default'] === '#e11d48', 'Compliance popup widget default follows global brand color.');
    $check(Oyiso_WC_Checkout_Maintenance::accentWidgetData()['default'] === '#e11d48', 'Checkout maintenance widget default follows global brand color.');
    $check(Oyiso_Registration_Captcha::accentWidgetData()['default'] === '#e11d48', 'Registration captcha widget default follows global brand color.');

    // Sync cascade: off -> #e11d48 updates factory defaults, preserves custom #16a34a
    $prevOpts = [
        'oyiso_storefront_accent_mode' => 'off',
        'oyiso_wc_variation_swatches_options' => ['accent_color' => '#111827'],
        'oyiso_compliance_popup_options' => ['accent' => '#16a34a'],
        'oyiso_wc_checkout_maintenance_options' => ['accent' => '#a36616'],
    ];
    $turnedOn = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($prevOpts, ['oyiso_storefront_accent_mode' => 'custom', 'oyiso_storefront_accent_color' => '#e11d48']),
        $prevOpts
    );
    $check($turnedOn['oyiso_wc_variation_swatches_options']['accent_color'] === '#e11d48', 'Sync updates untouched factory swatches accent to new brand.');
    $check($turnedOn['oyiso_wc_checkout_maintenance_options']['accent'] === '#e11d48', 'Sync updates untouched factory checkout accent to new brand.');
    $check($turnedOn['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Sync preserves independently customized compliance accent.');

    // Change brand #e11d48 -> #0f766e updates followers, preserves explicit factory override #111827 and custom #16a34a
    $withManualFactory = $turnedOn;
    $withManualFactory['oyiso_wc_variation_swatches_options']['accent_color'] = '#111827';
    $changedBrand = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($withManualFactory, ['oyiso_storefront_accent_color' => '#0f766e']),
        $withManualFactory
    );
    $check($changedBrand['oyiso_wc_checkout_maintenance_options']['accent'] === '#0f766e', 'Sync cascades brand color change to following module.');
    $check($changedBrand['oyiso_wc_variation_swatches_options']['accent_color'] === '#111827', 'Sync preserves module explicitly set back to factory color.');
    $check($changedBrand['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Sync preserves custom module across brand color updates.');

    // Turn off brand #0f766e -> off restores followers to factory defaults, preserves custom overrides
    $turnedOff = Oyiso_General_Settings::syncStorefrontBrandTargets(
        array_replace($changedBrand, ['oyiso_storefront_accent_mode' => 'off']),
        $changedBrand
    );
    $check($turnedOff['oyiso_wc_checkout_maintenance_options']['accent'] === '#a36616', 'Turning off brand restores following module to factory accent.');
    $check($turnedOff['oyiso_compliance_popup_options']['accent'] === '#16a34a', 'Turning off brand keeps independently customized accent.');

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
    $check(count($adminBarGroupsNoWc) === 4 && $adminBarGroupsNoWc[0]['id'] === 'content', 'Admin bar menu omits shop group when WooCommerce is inactive.');
    $layoutPageIds = [];
    foreach ($menu as $menuGroup) {
        foreach ($menuGroup['pages'] ?? [] as $p) {
            $layoutPageIds[] = (string) ($p['id'] ?? '');
        }
    }
    $barPageIds = [];
    foreach ($adminBarGroupsWithWc as $barGroup) {
        foreach ($barGroup['pages'] as $p) {
            $barPageIds[] = $p['id'];
        }
    }
    $check($barPageIds === $layoutPageIds, 'Admin bar menu subpages stay 1:1 synced with Oyiso_Admin_Settings layout.');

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
            $schema['oyiso_admin_accent_mode'],
            $schema['oyiso_admin_accent_color'],
            $schema['oyiso_storefront_accent_mode'],
            $schema['oyiso_storefront_accent_color'],
            $schema['oyiso_show_admin_bar_menu'],
            $schema['oyiso_trust_proxy_headers'],
            $schema['oyiso_debug_logging'],
            $schema['oyiso_delete_data_on_uninstall']
        ),
        'REST schema exposes all general theme color and system keys.'
    );
    update_option('oyiso', [
        'oyiso_storefront_accent_mode' => 'off',
        'oyiso_wc_checkout_maintenance_options' => ['accent' => '#a36616'],
        'oyiso_compliance_popup_options' => ['accent' => '#16a34a'],
    ]);
    $restUpdated = Oyiso_Settings_REST::applyPatch([
        'oyiso_admin_accent_mode' => 'custom',
        'oyiso_admin_accent_color' => '#0f766e',
        'oyiso_storefront_accent_mode' => 'custom',
        'oyiso_storefront_accent_color' => '#4f46e5',
    ]);
    $check(is_array($restUpdated) && ($restUpdated['oyiso_admin_accent_color'] ?? '') === '#0f766e', 'REST applyPatch persists custom admin accent color.');
    $check(($restUpdated['oyiso_wc_checkout_maintenance_options']['accent'] ?? '') === '#4f46e5', 'REST applyPatch cascades brand color to untouched checkout maintenance.');
    $check(($restUpdated['oyiso_compliance_popup_options']['accent'] ?? '') === '#16a34a', 'REST applyPatch preserves custom compliance popup accent.');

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
