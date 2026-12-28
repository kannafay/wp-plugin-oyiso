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

    // 5b. H1/H2/H3 regressions: client redaction preserves group secret metadata, exposes scalar secret meta, and ID-based rows never cross-leak secrets by index
    $redactedClient = Oyiso_Secrets::redactOptionsForClient($resolved);
    $check(($redactedClient['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? null) === '', 'redactOptionsForClient strips turnstile_secret_key.');
    $check(
        !empty($redactedClient['woo_new_order_email_forward_options']['wecom_webhooks'][0]['__has_secret_wecom_webhook_key'])
        && !empty($redactedClient['woo_new_order_email_forward_options']['wecom_webhooks'][0]['__secret_ref_wecom_webhook_key'])
        && ($redactedClient['woo_new_order_email_forward_options']['wecom_webhooks'][0]['wecom_webhook_key'] ?? null) === '',
        'redactOptionsForClient preserves __has_secret_* and __secret_ref_* on group rows.'
    );
    $secretMeta = Oyiso_Secrets::clientSecretMeta($resolved);
    $check(
        ($secretMeta['oyiso_registration_captcha_options.turnstile_secret_key']['has_secret'] ?? false) === true
        && ($secretMeta['woo_new_order_email_render_api_key']['has_secret'] ?? false) === true,
        'clientSecretMeta reports accurate has_secret status for scalar secrets.'
    );
    $existingIdChannels = [
        'oyiso_notify_channels' => [
            'wecom_webhooks' => [
                ['id' => 'wc_finance', 'name' => '财务群', 'enabled' => true, 'wecom_webhook_key' => 'FINANCE_SECRET_KEY_1111'],
                ['id' => 'wc_ops', 'name' => '运营群', 'enabled' => true, 'wecom_webhook_key' => ''],
            ],
            'telegram_channels' => [
                ['id' => 'tg_a', 'name' => 'TG A', 'enabled' => true, 'bot_token' => '111111:TOKEN_A_SECRET'],
                ['id' => 'tg_b', 'name' => 'TG B', 'enabled' => true, 'bot_token' => ''],
            ],
        ],
    ];
    $reorderedAndReplaced = Oyiso_Secrets::mergeSubmittedSecrets([
        'oyiso_notify_channels' => [
            'wecom_webhooks' => [
                ['id' => 'wc_new_draft', 'name' => '新群', 'enabled' => true, 'wecom_webhook_key' => ''],
            ],
            'telegram_channels' => [
                ['id' => 'tg_b', 'name' => 'TG B moved first', 'enabled' => true, 'bot_token' => ''],
                ['id' => 'tg_a', 'name' => 'TG A moved second', 'enabled' => true, 'bot_token' => ''],
            ],
        ],
    ], $existingIdChannels, true);
    $check(
        ($reorderedAndReplaced['oyiso_notify_channels']['wecom_webhooks'][0]['wecom_webhook_key'] ?? null) === '',
        'Deleting an ID-bearing channel and inserting a new blank channel at index 0 must never inherit the deleted channel secret.'
    );
    $check(
        ($reorderedAndReplaced['oyiso_notify_channels']['telegram_channels'][0]['bot_token'] ?? null) === ''
        && ($reorderedAndReplaced['oyiso_notify_channels']['telegram_channels'][1]['bot_token'] ?? null) === '111111:TOKEN_A_SECRET',
        'Reordering ID-bearing channels without secret_ref matches strictly by channel id and never steals index 0 secret.'
    );

    // 6. Backup export redacts all secrets & vault refs by default; restore preserves existing secrets & sanitizes invalid fields
    $doc = Oyiso_Plugin_Backup::document();
    $check(is_string($doc), 'Backup document encodes cleanly.');
    foreach (['AABBCCDDEEFF', 'render_secret_xyz999', '11111111-2222', 'ZZYYXXWWVVUU', '0x4AAA_TOPSECRET', 'catalog_secret_key_1234', Oyiso_Secrets::REF_PREFIX] as $leak) {
        $check(!str_contains($doc, $leak), "Redacted backup JSON must never contain {$leak}.");
    }
    $decodedDoc = json_decode($doc, true);
    $check(!empty($decodedDoc['secrets_redacted']), 'Redacted backup JSON marks secrets_redacted=true.');
    // Inject invalid captcha accent to confirm restore runs field sanitizers
    $decodedDoc['data']['oyiso_registration_captcha_options']['builtin_accent'] = 'javascript:alert(1)';
    $restoreResult = Oyiso_Plugin_Backup::restore((string) wp_json_encode($decodedDoc));
    $check($restoreResult === true, 'Redacted backup restores cleanly.');
    $afterRestore = get_option('oyiso');
    $check(($afterRestore['bot_token'] ?? '') === $sample['bot_token'], 'Restoring redacted backup preserves existing bot_token.');
    $check(($afterRestore['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? '') === '0x4AAA_TOPSECRET', 'Restoring redacted backup preserves existing turnstile_secret_key.');
    $check(($afterRestore['oyiso_registration_captcha_options']['builtin_accent'] ?? '') === '#3858e9', 'Backup restore sanitizes invalid builtin_accent through field sanitizer.');

    // 6b. Full backup export includes decrypted secrets & AI connections for cross-site migration, re-encrypting cleanly on restore
    $origConnections = get_option('oyiso_agent_connections', null);
    $origAgentSecrets = get_option('oyiso_agent_secrets', null);
    try {
        if (class_exists('Oyiso_Agent_Connections') && class_exists('Oyiso_Agent_Config')) {
            update_option('oyiso_agent_connections', [[
                'id' => 'conn-demo-1',
                'name' => 'DeepSeek Prod',
                'preset' => 'deepseek',
                'url' => 'https://api.deepseek.com/v1',
                'protocol' => 'openai_chat',
                'models' => ['deepseek-chat'],
            ]], false);
            Oyiso_Agent_Config::setSecret(Oyiso_Agent_Connections::secretName('conn-demo-1'), 'sk-agent-migration-secret-999');
        }

        $fullDoc = Oyiso_Plugin_Backup::document(true);
        $check(is_string($fullDoc), 'Full backup document encodes cleanly.');
        $decodedFull = json_decode($fullDoc, true);
        $check($decodedFull['secrets_redacted'] === false, 'Full backup JSON marks secrets_redacted=false.');
        $check(!str_contains($fullDoc, Oyiso_Secrets::REF_PREFIX), 'Full backup must never contain opaque vault pointers.');
        $check(($decodedFull['data']['bot_token'] ?? '') === $sample['bot_token'], 'Full backup includes bot_token.');
        $check(($decodedFull['data']['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? '') === '0x4AAA_TOPSECRET', 'Full backup includes turnstile_secret_key.');
        $check(($decodedFull['data']['oyiso_wc_product_table_options']['access_key'] ?? '') === 'catalog_secret_key_1234', 'Full backup includes catalog access_key.');
        if (class_exists('Oyiso_Agent_Connections')) {
            $check(count($decodedFull['agent_connections'] ?? []) === 1
                && ($decodedFull['agent_connections'][0]['key'] ?? '') === 'sk-agent-migration-secret-999', 'Full backup includes AI agent connections and API keys.');
        }

        // Simulate migrating onto a blank target site (wipe existing options, vaults & connections)
        delete_option('oyiso');
        delete_option(Oyiso_Secrets::VAULT_OPTION);
        Oyiso_Secrets::resetCache();
        if (class_exists('Oyiso_Agent_Connections')) {
            delete_option('oyiso_agent_connections');
            delete_option('oyiso_agent_secrets');
        }

        $fullRestore = Oyiso_Plugin_Backup::restore($fullDoc);
        $check($fullRestore === true, 'Full backup restores cleanly onto a blank target site.');
        $migrated = get_option('oyiso');
        $check(($migrated['bot_token'] ?? '') === $sample['bot_token'], 'Migrated bot_token decrypts cleanly.');
        $check(($migrated['woo_new_order_email_render_api_key'] ?? '') === $sample['woo_new_order_email_render_api_key'], 'Migrated render API key decrypts cleanly.');
        $check(($migrated['oyiso_registration_captcha_options']['turnstile_secret_key'] ?? '') === '0x4AAA_TOPSECRET', 'Migrated turnstile_secret_key decrypts cleanly.');
        $check(($migrated['oyiso_wc_product_table_options']['access_key'] ?? '') === 'catalog_secret_key_1234', 'Migrated catalog access_key decrypts cleanly.');
        $rawMigratedDb = (string) $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso'));
        $check(!str_contains($rawMigratedDb, 'AABBCCDDEEFF') && !str_contains($rawMigratedDb, '0x4AAA_TOPSECRET'), 'Migrated secrets are re-encrypted in vault, never plaintext in wp_options[oyiso].');
        if (class_exists('Oyiso_Agent_Connections')) {
            $restoredConns = Oyiso_Agent_Connections::all();
            $check(count($restoredConns) === 1 && ($restoredConns[0]['id'] ?? '') === 'conn-demo-1', 'Migrated AI agent connections are restored.');
            $check(Oyiso_Agent_Config::secret(Oyiso_Agent_Connections::secretName('conn-demo-1')) === 'sk-agent-migration-secret-999', 'Migrated AI agent API key is re-encrypted and readable.');

            // Invalid agent connection URL (SSRF / non-HTTPS) must be rejected atomically
            $badConnDoc = $decodedFull;
            $badConnDoc['agent_connections'][0]['url'] = 'http://127.0.0.1:8080/v1';
            $badConnRes = Oyiso_Plugin_Backup::restore((string) wp_json_encode($badConnDoc));
            $check(is_wp_error($badConnRes) && $badConnRes->get_error_code() === 'oyiso_backup_connections', 'Backup restore rejects invalid/internal AI connection URL.');
        }
    } finally {
        if ($origConnections === null || $origConnections === false) {
            delete_option('oyiso_agent_connections');
        } else {
            update_option('oyiso_agent_connections', $origConnections, false);
        }
        if ($origAgentSecrets === null || $origAgentSecrets === false) {
            delete_option('oyiso_agent_secrets');
        } else {
            update_option('oyiso_agent_secrets', $origAgentSecrets, false);
        }
    }

    // 7. Log scrubbing strips bot tokens, webhook keys, and Authorization headers
    $scrubbed = Oyiso_Secrets::redactString('cURL error 28: https://api.telegram.org/bot123456:ABCDEFGH1234567890abcd/sendMessage?key=secret_wecom_key Authorization: Bearer tok_xyz');
    $check(
        !str_contains($scrubbed, 'ABCDEFGH1234567890abcd')
        && !str_contains($scrubbed, 'secret_wecom_key')
        && !str_contains($scrubbed, 'tok_xyz'),
        'redactString strips bot tokens, webhook keys, and Bearer tokens.'
    );

    // 8. Backup export URLs and plugin upgrade URL returned to React/JSON must be raw URLs (never HTML-entity &amp; from wp_nonce_url)
    $prevUserId = get_current_user_id();
    $adminIds = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
    $adminId = !empty($adminIds) ? (int) $adminIds[0] : 1;
    wp_set_current_user($adminId);
    try {
        $backupWidget = Oyiso_Plugin_Backup::widgetData();
        foreach ([
            'exportUrl' => ['action' => 'oyiso_plugin_backup_export', 'nonceAction' => 'oyiso_plugin_backup_export', 'secrets' => null],
            'exportWithSecretsUrl' => ['action' => 'oyiso_plugin_backup_export', 'nonceAction' => 'oyiso_plugin_backup_export_secrets', 'secrets' => '1'],
        ] as $key => $expected) {
            $url = (string) ($backupWidget[$key] ?? '');
            $check($url !== '' && !str_contains($url, '&amp;') && !str_contains($url, '&#038;'), "Backup {$key} must not contain HTML-escaped ampersands.");
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            $check(($q['action'] ?? '') === $expected['action'], "Backup {$key} preserves action query param.");
            $check($expected['secrets'] === null ? !isset($q['include_secrets']) : ($q['include_secrets'] ?? '') === $expected['secrets'], "Backup {$key} preserves include_secrets query param.");
            $check(wp_verify_nonce((string) ($q['_wpnonce'] ?? ''), $expected['nonceAction']) !== false, "Backup {$key} carries a valid _wpnonce.");
        }
        if (class_exists('Oyiso_GitHub_Updater')) {
            $updater = new Oyiso_GitHub_Updater();
            $ref = new ReflectionMethod($updater, 'getUpgradeUrl');
            $upgradeUrl = (string) $ref->invoke($updater);
            $pluginFile = plugin_basename(oyiso_get_plugin_update_main_file());
            $check($upgradeUrl !== '' && !str_contains($upgradeUrl, '&amp;') && !str_contains($upgradeUrl, '&#038;'), 'Updater upgradeUrl must not contain HTML-escaped ampersands.');
            parse_str((string) parse_url($upgradeUrl, PHP_URL_QUERY), $uq);
            $check(($uq['action'] ?? '') === 'upgrade-plugin' && ($uq['plugin'] ?? '') === $pluginFile, 'Updater upgradeUrl preserves action and plugin query params.');
            $check(wp_verify_nonce((string) ($uq['_wpnonce'] ?? ''), 'upgrade-plugin_' . $pluginFile) !== false, 'Updater upgradeUrl carries a valid upgrade-plugin _wpnonce.');
        }
    } finally {
        wp_set_current_user($prevUserId);
    }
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
