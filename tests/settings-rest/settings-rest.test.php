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

if (!class_exists(Oyiso_WC_Checkout_Maintenance::class) || wp_using_ext_object_cache()) {
    throw new RuntimeException('Run this check on local WordPress with WooCommerce and the default object cache.');
}

$adminId = (int) (get_users(['role' => 'administrator', 'fields' => 'ID', 'number' => 1])[0] ?? 0);
if (!$adminId) {
    throw new RuntimeException('The check requires an existing local administrator.');
}

$checks = 0;
$check = static function (bool $passed, string $message) use (&$checks): void {
    ++$checks;
    if (!$passed) {
        throw new RuntimeException($message);
    }
};

$route = '/oyiso/v1/settings';
$request = static function (string $method, ?string $body = null) use ($route): WP_REST_Response {
    $request = new WP_REST_Request($method, $route);
    if ($body !== null) {
        $request->set_header('Content-Type', 'application/json');
        $request->set_body($body);
    }
    return rest_do_request($request);
};
$patch = static fn (array $settings): WP_REST_Response => $request('PATCH', json_encode($settings, JSON_THROW_ON_ERROR));
$readStored = static fn (): mixed => maybe_unserialize($wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso')));

// Exercise WordPress's real option writer on a connection-local table.
$originalTable = $wpdb->options;
$testTable = 'oyiso_settings_test_' . bin2hex(random_bytes(8));
$check($wpdb->query($wpdb->prepare('CREATE TEMPORARY TABLE %i LIKE %i', $testTable, $originalTable)) !== false, 'Could not create a temporary options table.');
$wpdb->options = $testTable;
wp_cache_flush();

$variation = 'oyiso_wc_variation_quick_ops';
$maintenance = 'oyiso_wc_checkout_maintenance_options';
$fixture = [
    'oyiso_rest_api_enabled' => '1',
    'opt-elementor-widgets' => '0',
    'oyiso_wc_product_table_enabled' => '0',
    'oyiso_wc_checkout_maintenance_enabled' => '0',
    $variation => ['oyiso_wc_quick_attributes_enabled' => '1', 'legacy_field' => 'keep'],
    $maintenance => ['title' => 'Old title', 'template' => 'dark', 'accent' => '#334155'],
    'agent_custom_instructions' => 'Legacy preferences',
    'oyiso_custom_code_head' => '<style>.fixture { color: red }</style>',
    'woo_new_order_email_render_api_key' => 'fixture-key',
];

try {
    wp_set_current_user(0);
    $check($request('GET')->get_status() === 401, 'Anonymous GET must be denied.');
    $check($patch(['opt-elementor-widgets' => true])->get_status() === 401, 'Anonymous PATCH must be denied.');

    wp_set_current_user($adminId);
    $denySettings = static fn (array $caps, string $cap): array => $cap === 'manage_options' ? ['do_not_allow'] : $caps;
    add_filter('map_meta_cap', $denySettings, 10, 2);
    $check($request('GET')->get_status() === 403, 'GET requires manage_options.');
    $check($patch(['opt-elementor-widgets' => true])->get_status() === 403, 'PATCH requires manage_options.');
    remove_filter('map_meta_cap', $denySettings, 10);

    $check($request('GET')->get_status() === 403, 'REST API must be disabled by default.');
    $check($patch(['opt-elementor-widgets' => true])->get_status() === 403, 'PATCH must be blocked when REST API is disabled.');

    update_option('oyiso', ['oyiso_rest_api_enabled' => '1']);
    $defaults = $request('GET')->get_data();
    $check($defaults['oyiso_wc_product_table_enabled'] === false, 'Missing switches must be off.');
    $check($defaults[$maintenance]['message'] === Oyiso_WC_Checkout_Maintenance::getDefaults()['message'], 'GET must use the existing notice defaults.');
    $check($patch(['opt-elementor-widgets' => true])->get_status() === 200, 'PATCH must update settings when REST API is enabled.');
    $check($readStored() === ['oyiso_rest_api_enabled' => '1', 'opt-elementor-widgets' => true], 'PATCH must preserve existing options while storing submitted fields.');

    update_option('oyiso', $fixture);
    $initial = $request('GET');
    $check($initial->get_status() === 200 && str_contains($initial->get_headers()['Cache-Control'] ?? '', 'no-store'), 'Settings responses must be readable by an administrator and uncached.');
    $settings = $initial->get_data();
    $check($settings[$variation]['oyiso_wc_quick_attributes_enabled'] === true, 'GET must normalize older switch values.');
    $check(array_keys($settings[$maintenance]) === ['title', 'message', 'button'], 'GET must return only the allowed copy fields.');
    $check(!array_key_exists('woo_new_order_email_render_api_key', $settings)
        && !array_key_exists('oyiso_custom_code_head', $settings)
        && !array_key_exists('legacy_field', $settings[$variation]), 'GET must omit credentials, code and unknown settings.');

    foreach ([
        ['oyiso_wc_product_table_enabled' => true, 'woo_new_order_email_render_api_key' => 'ignored'],
        ['oyiso_wc_product_table_enabled' => true, 'oyiso_wc_checkout_maintenance_enabled' => 'false'],
        ['oyiso_wc_product_table_enabled' => true, $maintenance => ['template' => 'minimal']],
        ['oyiso_wc_product_table_enabled' => true, $maintenance => ['title' => false]],
        [$variation => []],
    ] as $invalid) {
        $check($patch($invalid)->get_status() === 400, 'An unsupported field or incorrect JSON type must be rejected.');
        $check($readStored() === $fixture, 'A rejected patch must make no changes.');
    }
    $check($request('PATCH', '{}')->get_status() === 400, 'Empty patches must be rejected.');
    $check($request('PATCH', '{')->get_status() === 400, 'Malformed JSON must be rejected.');

    $otherConnection = new wpdb(DB_USER, DB_PASSWORD, DB_NAME, DB_HOST);
    $lock = 'oyiso_settings_' . md5(DB_NAME . '/' . $testTable);
    try {
        $check((string) $otherConnection->get_var($otherConnection->prepare('SELECT GET_LOCK(%s, 0)', $lock)) === '1', 'Could not hold the settings lock for the contention check.');
        $check($patch(['oyiso_wc_product_table_enabled' => true])->get_status() === 409 && $readStored() === $fixture, 'A contending patch must fail without changing storage.');
    } finally {
        $otherConnection->get_var($otherConnection->prepare('SELECT RELEASE_LOCK(%s)', $lock));
        $otherConnection->close();
    }

    // Simulate a write that completed after this process cached its bootstrap options.
    $fixture['independent_setting'] = 'newer value';
    $wpdb->update($testTable, ['option_value' => maybe_serialize($fixture)], ['option_name' => 'oyiso']);

    $denyUnfilteredHtml = static fn (array $caps, string $cap): array => $cap === 'unfiltered_html' ? ['do_not_allow'] : $caps;
    add_filter('map_meta_cap', $denyUnfilteredHtml, 10, 2);
    $changes = [
        'oyiso_wc_product_table_enabled' => true,
        'oyiso_wc_checkout_maintenance_enabled' => true,
        $variation => ['oyiso_wc_variation_inline_enabled' => true],
        $maintenance => ['message' => '<p><strong>Back soon</strong><iframe></iframe></p>'],
    ];
    $saved = $patch($changes);
    $check($saved->get_status() === 200, 'An administrator must be able to save a valid patch.');
    $changes[$maintenance]['message'] = '<p><strong>Back soon</strong></p>';
    $expected = array_replace_recursive($fixture, $changes);
    $check($readStored() === $expected, 'Saving must preserve omitted values and use the existing HTML sanitizer.');
    $check($saved->get_data() === $request('GET')->get_data(), 'PATCH must return the saved settings.');
    $check($patch($changes)->get_status() === 200 && $readStored() === $expected, 'Retrying the same patch must succeed without changing storage.');

    $status = rest_do_request(new WP_REST_Request('GET', '/oyiso/v1/checkout-maintenance'))->get_data();
    $check($status['enabled'] && $status['settings']['message'] === $changes[$maintenance]['message'], 'Checkout must use the saved switch and notice.');
    $check(Oyiso_WC_Product_Table::getSettings()['enabled'] && Oyiso_WC_Variation_Inline::isEnabled(), 'Feature consumers must use the saved switches.');

    $disabled = $patch(['oyiso_wc_checkout_maintenance_enabled' => false, $maintenance => ['button' => '  ']]);
    $check($disabled->get_status() === 200 && !Oyiso_WC_Checkout_Maintenance::isEnabled(), 'A JSON false must disable the feature.');
    $check($disabled->get_data()[$maintenance]['button'] === Oyiso_WC_Checkout_Maintenance::getDefaults()['button'], 'Empty copy must use the existing default.');
    remove_filter('map_meta_cap', $denyUnfilteredHtml, 10);
} finally {
    $wpdb->options = $originalTable;
    wp_cache_flush();
    wp_set_current_user(0);
}

echo "Settings REST checks passed ({$checks} assertions).\n";
