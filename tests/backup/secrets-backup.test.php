<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;
require_once dirname(__DIR__, 2) . '/src/admin/settings-fields.php';
require_once dirname(__DIR__, 2) . '/src/admin/settings.php';
if (class_exists('Oyiso_Registration_Captcha')) {
    Oyiso_Admin_Settings::register([
        'id' => 'test-captcha',
        'fields' => Oyiso_Registration_Captcha::getSettingsFields(),
    ]);
}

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
    $sample = [
        'bot_token' => '123456789:AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPP',
        'woo_new_order_email_render_api_key' => 'render_secret_xyz999',
        'woo_new_order_email_forward_options' => [
            'wecom_webhooks' => [
                ['name' => 'G1', 'enabled' => true, 'wecom_webhook_key' => '11111111-2222-3333-4444-555555555555'],
                ['name' => 'G2', 'enabled' => true, 'wecom_webhook_key' => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'],
            ],
            'telegram_channels' => [
                ['name' => 'T1', 'enabled' => true, 'bot_token' => '987654321:ZZYYXXWWVVUUTTSSRRQQPPOONNMMLLKK', 'chat_id' => '-1001', 'send_mode' => 'photo'],
            ],
        ],
        'oyiso_registration_captcha_options' => [
            'provider' => 'turnstile',
            'builtin_accent' => '#0f766e',
            'turnstile_secret_key' => '0x4AAA_TOPSECRET',
        ],
        'oyiso_wc_product_table_options' => [
            'slug' => 'catalog',
            'access_mode' => 'token',
            'access_key' => 'catalog_secret_key_1234',
        ],
    ];
    update_option('oyiso', $sample);

    // 1. Zero plaintext secrets in wp_options['oyiso']
    global $wpdb;
    $rawDb = (string) $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso'));
    foreach (['AABBCCDDEEFF', 'render_secret_xyz999', '11111111-2222', 'aaaaaaaa-bbbb', 'ZZYYXXWWVVUU', '0x4AAA_TOPSECRET', 'catalog_secret_key_1234'] as $plain) {
        $check(!str_contains($rawDb, $plain), "Plaintext secret {$plain} must never appear in raw wp_options[oyiso].");
    }

    // 2. Vault option is non-autoloaded and decrypts transparently via get_option('oyiso')
    $vaultAutoload = (string) $wpdb->get_var($wpdb->prepare("SELECT autoload FROM {$wpdb->options} WHERE option_name = %s", Oyiso_Secrets::VAULT_OPTION));
    $check(in_array($vaultAutoload, ['no', 'off'], true), 'Vault option oyiso_secrets must not autoload.');
    $resolved = get_option('oyiso');
    $check(($resolved['bot_token'] ?? '') === $sample['bot_token'], 'bot_token decrypts transparently.');
    $check(($resolved['woo_new_order_email_render_api_key'] ?? '') === $sample['woo_new_order_email_render_api_key'], 'render API key decrypts transparently.');
    $check(($resolved['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? '') === '0x4AAA_TOPSECRET', 'turnstile_secret_key decrypts transparently.');
    $check(($resolved['oyiso_wc_product_table_options']['access_key'] ?? '') === 'catalog_secret_key_1234', 'access_key decrypts transparently.');

    // 3. Settings DOM control serialization redacts all oyiso-secret-field controls & group secrets
    $renderer = new Oyiso_Admin_Settings_Fields();
    ob_start();
    $renderer->renderList([
        ['id' => 'bot_token', 'type' => 'text', 'class' => 'oyiso-secret-field', 'title' => 'Bot Token'],
        [
            'id' => 'woo_new_order_email_forward_options',
            'type' => 'fieldset',
            'fields' => [[
                'id' => 'wecom_webhooks',
                'type' => 'group',
                'fields' => [
                    ['id' => 'name', 'type' => 'text', 'title' => 'Name'],
                    ['id' => 'wecom_webhook_key', 'type' => 'text', 'class' => 'oyiso-secret-field', 'title' => 'Key'],
                ],
            ]],
        ],
    ], $resolved, 'oyiso');
    ob_end_clean();
    $controlsJson = (string) wp_json_encode($renderer->controls());
    $check(!str_contains($controlsJson, 'AABBCCDDEEFF') && !str_contains($controlsJson, '11111111-2222'), 'Settings schema JSON must never expose plaintext secrets.');
    $check(str_contains($controlsJson, '"has_secret":true') && str_contains($controlsJson, '__secret_ref_wecom_webhook_key'), 'Settings schema emits has_secret flag and opaque group secret_ref.');

    // 4. Reordering group rows with secret_ref preserves exact per-row secret association
    $refG2 = Oyiso_Secrets::slotIdFor('woo_new_order_email_forward_options.wecom_webhooks.wecom_webhook_key', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    $reorderedIncoming = [
        'bot_token' => '',
        'woo_new_order_email_forward_options' => [
            'wecom_webhooks' => [
                ['name' => 'G2-first', 'enabled' => true, 'wecom_webhook_key' => '', '__secret_ref_wecom_webhook_key' => $refG2],
            ],
        ],
    ];
    $merged = Oyiso_Secrets::mergeSubmittedSecrets($reorderedIncoming, $resolved, true);
    $check($merged['bot_token'] === $sample['bot_token'], 'Blank untouched bot_token preserves stored secret.');
    $check($merged['woo_new_order_email_forward_options']['wecom_webhooks'][0]['wecom_webhook_key'] === 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'Reordered/deleted group row preserves its own secret via opaque secret_ref.');
    $check(!isset($merged['woo_new_order_email_forward_options']['wecom_webhooks'][0]['__secret_ref_wecom_webhook_key']), 'Temporary __secret_ref_* key is stripped on merge.');

    // 5. Explicit clear sentinel wipes secret
    $cleared = Oyiso_Secrets::mergeSubmittedSecrets(['bot_token' => Oyiso_Secrets::CLEAR_SENTINEL], $resolved, true);
    $check($cleared['bot_token'] === '', 'Explicit clear sentinel wipes secret.');

    // 6. Backup export redacts all secrets & vault refs; restore preserves existing secrets & sanitizes invalid fields
    $doc = Oyiso_Plugin_Backup::document();
    $check(is_string($doc), 'Backup document encodes cleanly.');
    foreach (['AABBCCDDEEFF', 'render_secret_xyz999', '11111111-2222', 'ZZYYXXWWVVUU', '0x4AAA_TOPSECRET', 'catalog_secret_key_1234', Oyiso_Secrets::REF_PREFIX] as $leak) {
        $check(!str_contains($doc, $leak), "Backup JSON must never contain {$leak}.");
    }
    $decodedDoc = json_decode($doc, true);
    $check(!empty($decodedDoc['secrets_redacted']), 'Backup JSON marks secrets_redacted=true.');
    // Inject invalid captcha accent to confirm restore runs field sanitizers
    $decodedDoc['data']['oyiso_registration_captcha_options']['builtin_accent'] = 'javascript:alert(1)';
    $restoreResult = Oyiso_Plugin_Backup::restore((string) wp_json_encode($decodedDoc));
    $check($restoreResult === true, 'Redacted backup restores cleanly.');
    $afterRestore = get_option('oyiso');
    $check(($afterRestore['bot_token'] ?? '') === $sample['bot_token'], 'Restoring redacted backup preserves existing bot_token.');
    $check(($afterRestore['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? '') === '0x4AAA_TOPSECRET', 'Restoring redacted backup preserves existing turnstile_secret_key.');
    $check(($afterRestore['oyiso_registration_captcha_options']['builtin_accent'] ?? '') === '#3858e9', 'Backup restore sanitizes invalid builtin_accent through field sanitizer.');

    // 7. Log scrubbing strips bot tokens, webhook keys, and Authorization headers
    $scrubbed = Oyiso_Secrets::redactString('cURL error 28: https://api.telegram.org/bot123456:ABCDEFGH1234567890abcd/sendMessage?key=secret_wecom_key Authorization: Bearer tok_xyz');
    $check(
        !str_contains($scrubbed, 'ABCDEFGH1234567890abcd')
        && !str_contains($scrubbed, 'secret_wecom_key')
        && !str_contains($scrubbed, 'tok_xyz'),
        'redactString strips bot tokens, webhook keys, and Bearer tokens.'
    );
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

echo "Secrets & Backup security PHP checks passed ({$checks} assertions).\n";
