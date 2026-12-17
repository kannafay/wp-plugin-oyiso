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
    foreach (['oyiso_show_admin_bar_menu', 'oyiso_trust_proxy_headers', 'oyiso_proxy_options', 'oyiso_debug_logging', 'plugin-cache-clear', 'oyiso_delete_data_on_uninstall'] as $expectedId) {
        $check(in_array($expectedId, $fieldIds, true), "Expected general setting control {$expectedId}.");
    }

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

    // 3. Admin bar toggle defaults to true and respects false
    $check(Oyiso_General_Settings::showAdminBarMenu([]) === true, 'Admin bar menu defaults to visible.');
    $check(Oyiso_General_Settings::showAdminBarMenu(['oyiso_show_admin_bar_menu' => false]) === false, 'Admin bar menu respects false.');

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

    // 6. REST schema exposes general group & keys
    $groups = Oyiso_Settings_REST::groups();
    $schema = Oyiso_Settings_REST::schema();
    $check(($groups['general'] ?? '') === '常规设置', 'REST schema exposes general group.');
    $check(isset($schema['oyiso_show_admin_bar_menu'], $schema['oyiso_trust_proxy_headers'], $schema['oyiso_debug_logging'], $schema['oyiso_delete_data_on_uninstall']), 'REST schema exposes all 4 general toggles.');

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
