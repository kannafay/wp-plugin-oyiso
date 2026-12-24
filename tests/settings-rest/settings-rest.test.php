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
$readRawStored = static fn (): mixed => maybe_unserialize($wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso')));
$readStored = static function () use ($readRawStored): mixed {
    $raw = $readRawStored();
    return is_array($raw) && class_exists('Oyiso_Secrets') ? Oyiso_Secrets::revealOptionTree($raw) : $raw;
};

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
    $rawAfterFixture = $readRawStored();
    $check(
        is_array($rawAfterFixture)
        && isset($rawAfterFixture['woo_new_order_email_render_api_key'])
        && Oyiso_Secrets::isReference($rawAfterFixture['woo_new_order_email_render_api_key'])
        && $readStored()['woo_new_order_email_render_api_key'] === 'fixture-key',
        'Secrets must be persisted as encrypted vault references in wp_options[oyiso] and decrypted transparently on read.'
    );
    $initial = $request('GET');
    $check($initial->get_status() === 200 && str_contains($initial->get_headers()['Cache-Control'] ?? '', 'no-store'), 'Settings responses must be readable by an administrator and uncached.');
    $settings = $initial->get_data();
    $check($settings[$variation]['oyiso_wc_quick_attributes_enabled'] === true, 'GET must normalize older switch values.');
    $check(array_keys($settings[$maintenance]) === [
        'mode', 'template', 'theme', 'accent_mode', 'accent',
        'title', 'message', 'button',
        'confirm_title', 'confirm_message', 'confirm_button', 'confirm_cancel_button',
    ], 'GET must return all non-sensitive checkout maintenance fields.');
    $check($settings[$maintenance]['theme'] === 'dark' && $settings[$maintenance]['template'] === 'default', 'GET must normalize legacy dark template into theme.');
    $check(array_key_exists('oyiso_wc_variation_swatches_enabled', $settings)
        && array_key_exists('oyiso_elementor_widgets_options', $settings)
        && $settings['oyiso_elementor_widgets_options'] === ['info_card' => true, 'coupon_display' => true, 'coupon_lottery' => true]
        && array_key_exists('opt-disable-pingback', $settings)
        && array_key_exists('opt-disable-comments', $settings)
        && array_key_exists('oyiso_content_view_metrics_options', $settings)
        && array_key_exists('agent_enabled', $settings), 'GET must expose all non-sensitive v2 modules.');
    $check(!array_key_exists('woo_new_order_email_render_api_key', $settings)
        && !array_key_exists('bot_token', $settings)
        && !array_key_exists('oyiso_custom_code_head', $settings)
        && !array_key_exists('oyiso_rest_api_enabled', $settings)
        && !array_key_exists('oyiso_mcp_enabled', $settings)
        && !array_key_exists('agent_write_tools', $settings)
        && !array_key_exists('legacy_field', $settings[$variation]), 'GET must omit credentials, code, self-lockout switches and unknown settings.');

    foreach ([
        ['oyiso_wc_product_table_enabled' => true, 'woo_new_order_email_render_api_key' => 'ignored'],
        ['oyiso_wc_product_table_enabled' => true, 'oyiso_custom_code_head' => '<script></script>'],
        ['oyiso_wc_product_table_enabled' => true, 'oyiso_mcp_enabled' => true],
        ['oyiso_wc_product_table_enabled' => true, 'oyiso_wc_checkout_maintenance_enabled' => 'false'],
        ['oyiso_wc_product_table_enabled' => true, $maintenance => ['template' => 'nonexistent']],
        ['oyiso_wc_product_table_enabled' => true, $maintenance => ['accent' => 'not-a-color']],
        ['oyiso_wc_product_table_enabled' => true, $maintenance => ['title' => false]],
        ['opt-login-max-attempts' => 99],
        ['opt-disable-comments-scope' => 'invalid'],
        ['oyiso_wc_variation_swatches_options' => ['card_mode' => 'invalid']],
        ['oyiso_wc_product_table_options' => ['access_mode' => 'invalid']],
        ['oyiso_compliance_popup_options' => ['age_minimum' => 10]],
        ['oyiso_compliance_popup_options' => ['age_deny_url' => 'javascript:alert(1)']],
        ['oyiso_compliance_popup_options' => ['excluded_pages' => ['abc']]],
        ['oyiso_elementor_widgets_options' => ['coupon_lottery' => 'no']],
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

    // Exercise v2 modules: swatches, security bounds, comments list shrinking, shipping rules, checkout template/theme
    $v2 = $patch([
        'oyiso_wc_variation_swatches_enabled' => true,
        'oyiso_wc_variation_swatches_options' => ['card_mode' => 'modal', 'card_limit_mode' => 'all', 'card_max_swatches' => 8, 'modal_default_view' => 'list', 'theme_mode' => 'dark', 'accent_color' => '#2563EB'],
        'oyiso_compliance_popup_enabled' => true,
        'oyiso_compliance_popup_options' => [
            'age_enabled' => true,
            'age_minimum' => 21,
            'age_deny_url' => 'https://example.com/exit',
            'cookie_enabled' => true,
            'cookie_layout' => 'banner',
            'template' => 'editorial',
            'theme' => 'dark',
            'accent' => '#3858E9',
            'bypass_role' => 'logged_in',
            'excluded_pages' => ['12', '45'],
            'seo_allow_bots' => true,
        ],
        'oyiso_wc_product_table_options' => ['slug' => 'catalog', 'access_mode' => 'admin'],
        'oyiso_elementor_widgets_options' => ['info_card' => true, 'coupon_display' => true, 'coupon_lottery' => false],
        'opt-disable-pingback' => true,
        'opt-editor-post' => 'oyiso',
        'opt-editor-page' => 'classic',
        'opt-limit-login' => true,
        'opt-login-max-attempts' => 7,
        'opt-registration-captcha' => true,
        'oyiso_registration_captcha_options' => [
            'provider' => 'turnstile',
            'builtin_mode' => 'math',
            'builtin_accent' => '#0f766e',
            'language' => 'pl_PL',
            'turnstile_site_key' => '0x4AAA_demo_key',
            'turnstile_theme' => 'dark',
            'turnstile_size' => 'flexible',
            'turnstile_fail_open' => true,
            'wp_login' => true,
            'min_submit_seconds' => 4,
            'rate_limit_max' => 8,
        ],
        'opt-disable-comments' => true,
        'opt-disable-comments-scope' => 'selected',
        'opt-disable-comments-post-types' => ['post', 'page'],
        'oyiso_wc_shipping_maintenance_enabled' => true,
        'oyiso_wc_shipping_maintenance_rules' => [
            ['method' => 'flat_rate:4', 'enabled' => true, 'mode' => 'disabled', 'message' => 'Temporarily paused'],
        ],
        $maintenance => ['template' => 'minimal', 'theme' => 'light', 'accent' => '#112233'],
    ]);
    $check($v2->get_status() === 200, 'v2 non-sensitive module settings must save cleanly.');
    $v2Data = $v2->get_data();
    $check($v2Data['oyiso_wc_variation_swatches_enabled'] === true
        && $v2Data['oyiso_wc_variation_swatches_options']['card_mode'] === 'modal'
        && $v2Data['oyiso_wc_variation_swatches_options']['card_limit_mode'] === 'all'
        && $v2Data['oyiso_wc_variation_swatches_options']['card_max_swatches'] === 8
        && $v2Data['oyiso_wc_variation_swatches_options']['modal_default_view'] === 'list'
        && $v2Data['oyiso_wc_variation_swatches_options']['theme_mode'] === 'dark'
        && $v2Data['oyiso_wc_variation_swatches_options']['accent_color'] === '#2563eb', 'Swatches settings must round-trip cleanly.');
    $check($v2Data['oyiso_wc_product_table_options']['access_mode'] === 'admin'
        && !array_key_exists('access_key', $v2Data['oyiso_wc_product_table_options']), 'Product table access_mode must round-trip without exposing access_key.');
    $check($v2Data['oyiso_compliance_popup_enabled'] === true
        && $v2Data['oyiso_compliance_popup_options']['age_minimum'] === 21
        && $v2Data['oyiso_compliance_popup_options']['cookie_layout'] === 'banner'
        && $v2Data['oyiso_compliance_popup_options']['template'] === 'editorial'
        && $v2Data['oyiso_compliance_popup_options']['theme'] === 'dark'
        && $v2Data['oyiso_compliance_popup_options']['accent'] === '#3858e9'
        && $v2Data['oyiso_compliance_popup_options']['excluded_pages'] === ['12', '45']
        && Oyiso_Compliance_Popup::isCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')
        && !Oyiso_Compliance_Popup::isCrawlerUserAgent('Mozilla/5.0 Chrome/130.0')
        && Oyiso_Compliance_Popup::getDefaults()['bypass_role'] === 'off'
        && Oyiso_Compliance_Popup::sanitizeUrl('javascript:alert(1)') === '', 'Compliance popup settings, crawler detection, and URL sanitization must work cleanly.');
    $check($v2Data['oyiso_elementor_widgets_options'] === ['info_card' => true, 'coupon_display' => true, 'coupon_lottery' => false]
        && oyiso_get_enabled_elementor_widgets() === ['info_card', 'coupon_display']
        && !oyiso_is_elementor_widget_enabled('coupon_lottery'), 'Elementor widget sub-switches must round-trip and filter enabled widgets.');
    $check($v2Data['opt-login-max-attempts'] === 7 && $v2Data['opt-disable-comments-post-types'] === ['post', 'page'], 'Security and comments settings must round-trip.');
    $check($v2Data['opt-editor-post'] === 'oyiso' && $v2Data['opt-editor-page'] === 'classic', 'Post and page editor modes must round-trip via REST.');
    $check($v2Data['opt-registration-captcha'] === true
        && $v2Data['oyiso_registration_captcha_options']['provider'] === 'turnstile'
        && $v2Data['oyiso_registration_captcha_options']['builtin_accent'] === '#0f766e'
        && $v2Data['oyiso_registration_captcha_options']['language'] === 'pl_PL'
        && $v2Data['oyiso_registration_captcha_options']['turnstile_site_key'] === '0x4AAA_demo_key'
        && $v2Data['oyiso_registration_captcha_options']['min_submit_seconds'] === 4
        && $v2Data['oyiso_registration_captcha_options']['rate_limit_max'] === 8
        && !array_key_exists('turnstile_secret_key', $v2Data['oyiso_registration_captcha_options']), 'Registration CAPTCHA settings must round-trip without exposing turnstile_secret_key.');
    $check($v2Data[$maintenance]['template'] === 'minimal' && $v2Data[$maintenance]['theme'] === 'light' && $v2Data[$maintenance]['accent'] === '#112233', 'Checkout maintenance style fields must round-trip.');
    $check(count($v2Data['oyiso_wc_shipping_maintenance_rules']) === 1 && $v2Data['oyiso_wc_shipping_maintenance_rules'][0]['method'] === 'flat_rate:4', 'Shipping rules must round-trip.');

    // Verify list replacement shrinks arrays instead of array_replace_recursive keeping old tail items
    $shrunk = $patch(['opt-disable-comments-post-types' => ['post'], 'oyiso_wc_shipping_maintenance_rules' => []]);
    $check($shrunk->get_status() === 200
        && $shrunk->get_data()['opt-disable-comments-post-types'] === ['post']
        && $shrunk->get_data()['oyiso_wc_shipping_maintenance_rules'] === [], 'List fields must replace cleanly when shrunk or emptied.');

    if (class_exists('Oyiso_WC_Post_Product_Cards')) {
        $cardsRes = $patch([
            'oyiso_wc_post_product_cards_enabled' => true,
            'oyiso_wc_post_product_cards_options' => [
                'template' => 'showcase',
                'theme' => 'dark',
                'accent' => '#ef4444',
                'placement' => 'after_first_p',
                'section_title' => 'Editor Picks',
                'cta_text' => 'Buy Now',
                'show_excerpt' => false,
                'nofollow' => true,
            ],
        ]);
        $cardsData = $cardsRes->get_data();
        $check($cardsRes->get_status() === 200
            && $cardsData['oyiso_wc_post_product_cards_enabled'] === true
            && $cardsData['oyiso_wc_post_product_cards_options']['template'] === 'showcase'
            && $cardsData['oyiso_wc_post_product_cards_options']['theme'] === 'dark'
            && $cardsData['oyiso_wc_post_product_cards_options']['accent_mode'] === 'custom'
            && $cardsData['oyiso_wc_post_product_cards_options']['accent'] === '#ef4444'
            && $cardsData['oyiso_wc_post_product_cards_options']['placement'] === 'after_first_p'
            && $cardsData['oyiso_wc_post_product_cards_options']['section_title'] === 'Editor Picks'
            && $cardsData['oyiso_wc_post_product_cards_options']['cta_text'] === 'Buy Now'
            && $cardsData['oyiso_wc_post_product_cards_options']['show_excerpt'] === false
            && $cardsData['oyiso_wc_post_product_cards_options']['nofollow'] === true, 'Post product cards settings must round-trip cleanly via REST.');

        $badCards = $patch(['oyiso_wc_post_product_cards_options' => ['template' => 'nonexistent']]);
        $check($badCards->get_status() === 400, 'Invalid post product cards template must return 400.');
    }

    // Verify 1.x legacy options (opt-gutenberg-post, oyiso_wc_poland_checkout_enabled) read accurately via REST
    update_option('oyiso', [
        'oyiso_rest_api_enabled' => true,
        'opt-gutenberg-post' => '1',
        'oyiso_wc_poland_checkout_enabled' => '1',
    ]);
    $legacyRest = $request('GET');
    $legacyData = $legacyRest->get_data();
    $check($legacyRest->get_status() === 200
        && $legacyData['opt-editor-post'] === 'classic'
        && $legacyData['opt-editor-page'] === 'block'
        && $legacyData['oyiso_wc_checkout_form_enabled'] === true
        && ($legacyData['oyiso_wc_checkout_form_core_fields']['address_1']['split_house_number'] ?? false) === true
        && ($legacyData['oyiso_wc_checkout_form_core_fields']['address_1']['split_countries'] ?? []) === ['PL']
        && ($legacyData['oyiso_wc_checkout_form_core_fields']['postcode']['validate_format'] ?? false) === true
        && ($legacyData['oyiso_wc_checkout_form_core_fields']['phone']['mode'] ?? '') === 'required'
        && ($legacyData['oyiso_wc_checkout_form_core_fields']['phone']['validate_format'] ?? false) === true, 'REST GET must resolve legacy 1.x Gutenberg and Poland checkout options cleanly.');

    remove_filter('map_meta_cap', $denyUnfilteredHtml, 10);
} finally {
    $wpdb->options = $originalTable;
    wp_cache_flush();
    wp_set_current_user(0);
}

echo "Settings REST checks passed ({$checks} assertions).\n";
