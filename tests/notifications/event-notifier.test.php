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
$origOnboarding = get_option(Oyiso_Admin_Settings::ONBOARDING_OPTION, null);
$origConnections = get_option('oyiso_agent_connections', null);
$failed = null;

try {
    // 1. Menu & settings page structure: renamed to 消息通知 / 事件通知 with 企业微信 + Telegram channels
    [$menu, $pages] = Oyiso_Admin_Settings::layout();
    $shopMenu = null;
    foreach ($menu as $group) {
        if (($group['id'] ?? '') === 'shop') {
            $shopMenu = $group;
            break;
        }
    }
    $check(is_array($shopMenu), 'Shop menu group must exist.');
    $notifyMenuItem = null;
    foreach ($shopMenu['pages'] ?? [] as $item) {
        if (($item['id'] ?? '') === 'shop/order-notifications') {
            $notifyMenuItem = $item;
            break;
        }
    }
    $check(($notifyMenuItem['title'] ?? '') === '消息通知', 'Sidebar menu label must be 消息通知.');
    $check(isset($pages['shop/order-notifications']), 'Notification settings page must be registered.');
    $pageFields = $pages['shop/order-notifications']['fields'] ?? [];
    $channelsField = $pageFields[0] ?? [];
    $check(($channelsField['id'] ?? '') === 'oyiso_notify_channels' && ($channelsField['title'] ?? '') === '通知渠道', 'Top-level unified 通知渠道 tabbed config must come first.');
    $channelTabTitles = array_map(static fn(array $tab): string => (string) ($tab['title'] ?? ''), $channelsField['tabs'] ?? []);
    $check($channelTabTitles === ['企业微信', 'Telegram'], 'Unified notification channels must include 企业微信 and Telegram tabs.');
    $check(($pageFields[1]['id'] ?? '') === 'woo_notify' && ($pageFields[1]['title'] ?? '') === '事件通知', 'Event notify switcher must be titled 事件通知.');
    $eventPickerField = $pageFields[2]['fields'][0] ?? [];
    $check(
        ($eventPickerField['id'] ?? '') === 'woo_notify_selected_channels'
        && ($eventPickerField['widget'] ?? '') === 'notify-channel-picker',
        'Event notify fieldset must use notify-channel-picker widget.'
    );

    // 2. HTML -> WeCom Markdown formatting
    $sampleHtml = "<b>🎉您有一个新订单【Test &amp; Shop】：</b>\n<b>站点：</b>https://vape.local\n<b>邮箱：</b>u&#8203;s&#8203;e&#8203;r&#8203;@&#8203;example.com";
    $md = oyiso_format_event_message_for_wecom($sampleHtml);
    $check(str_contains($md, '**🎉您有一个新订单【Test & Shop】：**'), 'WeCom markdown decodes entities and bolds title.');
    $check(str_contains($md, '**站点：** https://vape.local'), 'WeCom markdown puts space after closing ** for CommonMark compatibility.');
    $check(str_contains($md, '**邮箱：** user@example.com') && !str_contains($md, '&#8203;'), 'WeCom markdown strips zero-width email spaces.');

    $longHtml = '<b>长消息：</b>' . str_repeat('中文测试', 1500);
    $longMd = oyiso_format_event_message_for_wecom($longHtml);
    $check(strlen($longMd) <= 4096, 'WeCom markdown must stay within 4096 UTF-8 bytes.');

    // 3. Legacy single-bot migration: pre-populates default row, works before save, and preserves secret on save
    $legacyToken = '123456789:AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPP';
    update_option('oyiso', [
        'woo_notify' => true,
        'bot_token'  => $legacyToken,
        'tg_chatids' => "7997698960\n-1001234567890",
    ]);
    $defaultRows = oyiso_get_event_notify_telegram_group_default();
    $check(count($defaultRows) === 1 && $defaultRows[0]['enabled'] === true && $defaultRows[0]['bot_token'] === $legacyToken, 'Legacy bot_token + tg_chatids pre-populate default Telegram channel row.');
    $legacyActiveTg = oyiso_get_enabled_event_telegram_channels();
    $check(count($legacyActiveTg) === 1 && $legacyActiveTg[0]['chat_ids'] === ['7997698960', '-1001234567890'], 'Runtime event channels fall back to legacy multiline Telegram settings before re-save.');
    $check(oyiso_get_default_event_telegram_bot_token() === $legacyToken, 'Screenshot fallback resolves legacy token before re-save.');

    $migratedRef = Oyiso_Secrets::slotIdFor('woo_notify_channels.telegram_channels.bot_token', $legacyToken);
    $savedState = get_option('oyiso', []);
    $merged = Oyiso_Secrets::mergeSubmittedSecrets([
        'woo_notify_channels' => [
            'wecom_webhooks' => [
                ['name' => '运维群', 'enabled' => true, 'wecom_webhook_key' => 'wecom_event_key_alpha_01'],
            ],
            'telegram_channels' => [
                ['name' => '默认 Telegram', 'enabled' => true, 'bot_token' => '', '__secret_ref_bot_token' => $migratedRef, 'chat_ids' => "7997698960\n-1001234567890"],
            ],
        ],
    ], $savedState, true);
    $check(
        ($merged['woo_notify_channels']['telegram_channels'][0]['bot_token'] ?? '') === $legacyToken,
        'First save after upgrade preserves legacy bot_token into migrated telegram_channels row via secret_ref.'
    );

    // Persist migrated multi-channel config and verify encryption at rest + redaction
    update_option('oyiso', [
        'woo_notify' => true,
        'woo_notify_channels' => [
            'wecom_webhooks' => [
                ['name' => '主群', 'enabled' => true, 'wecom_webhook_key' => 'wecom_event_key_alpha_01'],
                ['name' => '禁用群', 'enabled' => false, 'wecom_webhook_key' => 'wecom_event_key_disabled_02'],
            ],
            'telegram_channels' => [
                ['name' => '主 TG', 'enabled' => true, 'bot_token' => $legacyToken, 'chat_ids' => "7997698960\n-1001234567890"],
                ['name' => '禁用 TG', 'enabled' => false, 'bot_token' => '987654321:ZZYYXXWWVVUUTTSSRRQQPPOONNMMLLKK', 'chat_ids' => '-100999999'],
            ],
        ],
    ]);

    global $wpdb;
    $rawDb = (string) $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso'));
    $check(!str_contains($rawDb, 'wecom_event_key_alpha_01') && !str_contains($rawDb, 'AABBCCDDEEFF'), 'Event channel secrets must be encrypted at rest in oyiso_secrets.');
    $check(oyiso_get_default_event_telegram_bot_token() === $legacyToken, 'Order screenshot fallback token resolves from migrated woo_notify_channels.');

    // 4. Multi-channel delivery: delivers to enabled WeCom + Telegram channels, skips disabled ones
    $requests = [];
    $httpStub = static function ($preempt, array $args, string $url) use (&$requests) {
        $requests[] = ['url' => $url, 'args' => $args];
        if (str_contains($url, 'qyapi.weixin.qq.com')) {
            return ['response' => ['code' => 200, 'message' => 'OK'], 'body' => '{"errcode":0,"errmsg":"ok"}'];
        }
        return ['response' => ['code' => 200, 'message' => 'OK'], 'body' => '{"ok":true}'];
    };
    add_filter('pre_http_request', $httpStub, 10, 3);
    try {
        $delivered = Oyiso_Event_Notifier::deliverPayload(['html' => $sampleHtml, 'context' => []]);
        $check($delivered === true, 'Unified multi-channel delivery succeeds when enabled WeCom and Telegram succeed.');
        $wecomReqs = array_values(array_filter($requests, static fn(array $r): bool => str_contains($r['url'], 'qyapi.weixin.qq.com')));
        $tgReqs = array_values(array_filter($requests, static fn(array $r): bool => str_contains($r['url'], 'api.telegram.org')));
        $check(count($wecomReqs) === 1 && str_contains($wecomReqs[0]['url'], 'key=wecom_event_key_alpha_01'), 'Exactly one enabled WeCom webhook receives the event.');
        $wecomBody = json_decode((string) ($wecomReqs[0]['args']['body'] ?? ''), true);
        $check(($wecomBody['msgtype'] ?? '') === 'markdown' && str_contains((string) ($wecomBody['markdown']['content'] ?? ''), '**站点：** https://vape.local'), 'WeCom receives formatted markdown message.');
        $check(count($tgReqs) === 2, 'Enabled Telegram channel delivers to both configured chat IDs and skips disabled channel.');

        // 5. WeCom-only mode works without any Telegram channel configured
        $requests = [];
        update_option('oyiso', [
            'woo_notify' => true,
            'woo_notify_channels' => [
                'wecom_webhooks' => [
                    ['name' => '仅微信群', 'enabled' => true, 'wecom_webhook_key' => 'wecom_only_key_999'],
                ],
                'telegram_channels' => [],
            ],
        ]);
        $check(oyiso_has_enabled_event_notify_channel(), 'WeCom-only configuration enables event notifications.');
        $wecomOnlyOk = Oyiso_Event_Notifier::deliverPayload(['html' => '<b>测试事件：</b>仅企业微信', 'context' => []]);
        $check($wecomOnlyOk === true && count($requests) === 1 && str_contains($requests[0]['url'], 'key=wecom_only_key_999'), 'WeCom-only delivery sends exclusively to WeCom.');
    } finally {
        remove_filter('pre_http_request', $httpStub, 10);
    }

    // 6. Resetting shop/order-notifications clears unified channels, selections, and legacy fields
    wp_set_current_user(1);
    update_option('oyiso', [
        'woo_notify' => true,
        'bot_token' => $legacyToken,
        'tg_chatids' => '7997698960',
    ]);
    $resetRes = Oyiso_Admin_Settings::save('reset_page', 'shop/order-notifications', []);
    $check(!is_wp_error($resetRes) && $resetRes['errors'] === [], 'Resetting notification page succeeds.');
    $afterReset = get_option('oyiso', []);
    $check(($afterReset['bot_token'] ?? '') === '' && ($afterReset['tg_chatids'] ?? '') === '', 'Resetting notification page clears legacy Telegram fields.');
    $check(($afterReset['oyiso_notify_channels'] ?? null) === ['wecom_webhooks' => [], 'telegram_channels' => []], 'Resetting notification page clears unified channel library.');
    $check(($afterReset['woo_notify_selected_channels'] ?? null) === [] && ($afterReset['woo_new_order_email_selected_channels'] ?? null) === [], 'Resetting notification page clears selected channel bindings.');

    // 7. Legacy single WeCom key migrates seamlessly on save, backup sanitize, and never resurrects once wecom_webhooks exists
    $legacyWecomKey = 'legacy_single_wecom_key_180';
    update_option('oyiso', [
        'woo_new_order_email_html_archive' => '1',
        'woo_new_order_email_forward_options' => [
            'wecom_order_image_forward' => '1',
            'wecom_webhook_key' => $legacyWecomKey,
        ],
    ]);
    $sanitizedLegacy = oyiso_sanitize_order_image_forward_options([
        'wecom_order_image_forward' => '1',
        'wecom_webhook_key' => $legacyWecomKey,
    ]);
    $check(
        count($sanitizedLegacy['wecom_webhooks'] ?? []) === 1
        && ($sanitizedLegacy['wecom_webhooks'][0]['wecom_webhook_key'] ?? '') === $legacyWecomKey
        && !empty($sanitizedLegacy['wecom_webhooks'][0]['enabled']),
        'Sanitizing legacy single-key WeCom forward options migrates into wecom_webhooks.'
    );
    $legacyResolved = oyiso_resolve_unified_notify_config();
    $legacyWecomId = $legacyResolved['channels']['wecom_webhooks'][0]['id'] ?? '';
    $check($legacyWecomId !== '' && $legacyResolved['screenshot_selected'] === [$legacyWecomId], 'Legacy single WeCom key pre-populates unified channel and screenshot selection.');
    $legacyWecomRef = Oyiso_Secrets::slotIdFor('oyiso_notify_channels.wecom_webhooks.wecom_webhook_key', $legacyWecomKey);
    $wecomSaveRes = Oyiso_Admin_Settings::save('save', 'shop/order-notifications', [
        'woo_new_order_email_html_archive' => '1',
        'oyiso_notify_channels' => [
            'wecom_webhooks' => [[
                'id' => $legacyWecomId,
                'enabled' => '1',
                'name' => '企业微信群',
                'wecom_webhook_key' => '',
                '__secret_ref_wecom_webhook_key' => $legacyWecomRef,
            ]],
            'telegram_channels' => [],
        ],
    ]);
    $check(!is_wp_error($wecomSaveRes) && $wecomSaveRes['errors'] === [], 'Saving unified settings preserves legacy single WeCom key via secret_ref.');
    $check(oyiso_get_enabled_wecom_webhook_keys() === [$legacyWecomKey], 'Legacy single WeCom key remains active after unified settings save.');
    $check(oyiso_get_unified_wecom_group_default() === [], 'Unified WeCom group default stays empty once oyiso_notify_channels exists.');

    // 8. Upgrading from 1.x triggers 2.x Welcome Onboarding while flagging hasExistingConfig to echo existing settings
    delete_option(Oyiso_Admin_Settings::ONBOARDING_OPTION);
    delete_option('oyiso_agent_connections');
    update_option('oyiso', []);
    $freshState = Oyiso_Admin_Settings::onboardingState(Oyiso_Admin_Settings::options());
    $check(
        $freshState['shouldShow'] === true && $freshState['completed'] === false && $freshState['hasExistingConfig'] === false,
        'Fresh install must show onboarding with hasExistingConfig=false.'
    );
    foreach ([
        ['opt-gutenberg-post' => '1'],
        ['oyiso_wc_poland_checkout_enabled' => '1'],
        ['oyiso_content_view_metrics_enabled' => false],
    ] as $legacyOptions) {
        update_option('oyiso', $legacyOptions);
        $state = Oyiso_Admin_Settings::onboardingState(Oyiso_Admin_Settings::options());
        $check(
            $state['shouldShow'] === true && $state['completed'] === false && $state['hasExistingConfig'] === true,
            'Upgraded 1.x site must trigger 2.x onboarding with hasExistingConfig=true.'
        );
    }
    update_option('oyiso', ['oyiso_content_view_metrics_show_column' => '1']);
    $legacyColState = Oyiso_Admin_Settings::onboardingState(Oyiso_Admin_Settings::options());
    $check(
        $legacyColState['hasExistingConfig'] === true
        && ($legacyColState['current']['oyiso_content_view_metrics_options']['oyiso_content_view_metrics_post_show_column'] ?? false) === true
        && ($legacyColState['current']['oyiso_content_view_metrics_options']['oyiso_content_view_metrics_product_show_column'] ?? false) === true
        && ($legacyColState['current']['oyiso_content_view_metrics_options']['oyiso_content_view_metrics_page_show_column'] ?? false) === true,
        'Legacy view metrics show_column flag must echo into onboarding current state.'
    );

    // 9. Dynamic dropdown fields register refreshable=true with callable options for AJAX refresh
    foreach (['method', 'excluded_pages', 'card_primary_attribute', 'swatch_image_size', 'woo_order_shipped_status', 'opt-disable-comments-post-types'] as $refreshId) {
        $foundField = Oyiso_Admin_Settings::findFieldById($refreshId);
        $check(
            is_array($foundField) && !empty($foundField['refreshable']) && is_callable($foundField['options'] ?? null),
            "Dynamic dropdown '{$refreshId}' must be findable, refreshable, and expose callable options."
        );
    }

    // 10. Pre-pluggable key parity, v2.0.0 early-sealed secret recovery, & on-demand reveal allowlist
    $saltMethod = new ReflectionMethod(Oyiso_Secrets::class, 'resolveAuthSalt');
    $saltMethod->setAccessible(true);
    $check($saltMethod->invoke(null) === wp_salt('auth'), 'Oyiso_Secrets::resolveAuthSalt() must match wp_salt("auth") exactly.');

    $legacyEarlyKeyMethod = new ReflectionMethod(Oyiso_Secrets::class, 'legacyEarlyKey');
    $legacyEarlyKeyMethod->setAccessible(true);
    $earlyKey = $legacyEarlyKeyMethod->invoke(null);
    if (is_string($earlyKey)) {
        // Simulate a v2.0.0 vault entry accidentally encrypted before pluggable.php (AUTH_KEY only)
        $recoveredSecret = '799999999:AA_RECOVERED_V200_EARLY_TOKEN_1234';
        $earlySlot = substr(hash_hmac('sha256', 'bot_token|' . $recoveredSecret, $earlyKey), 0, 24);
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($recoveredSecret, 'aes-256-gcm', $earlyKey, OPENSSL_RAW_DATA, $iv, $tag, $earlySlot);
        $check(is_string($cipher) && strlen($tag) === 16, 'Simulated early-sealed cipher must encrypt.');
        update_option(Oyiso_Secrets::VAULT_OPTION, [$earlySlot => base64_encode($iv . $tag . $cipher)], false);
        remove_filter('pre_update_option_oyiso', [Oyiso_Secrets::class, 'filterOptionWrite'], 90);
        update_option('oyiso', [
            'woo_notify' => '1',
            'bot_token' => Oyiso_Secrets::REF_PREFIX . $earlySlot,
            'tg_chatids' => '7997698960',
        ]);
        add_filter('pre_update_option_oyiso', [Oyiso_Secrets::class, 'filterOptionWrite'], 90, 2);
        Oyiso_Secrets::resetCache();

        $recoveredOpts = get_option('oyiso', []);
        $check(
            ($recoveredOpts['bot_token'] ?? '') === $recoveredSecret,
            'Oyiso_Secrets must transparently recover v2.0.0 secrets encrypted before pluggable.php loaded.'
        );
        // Next option write re-seals recovered secret onto the canonical wp_salt("auth") key cleanly
        $recoveredOpts['tg_chatids'] = "7997698960\n-100123";
        update_option('oyiso', $recoveredOpts);
        Oyiso_Secrets::resetCache();
        $reSealedVault = get_option(Oyiso_Secrets::VAULT_OPTION, []);
        $canonicalSlot = Oyiso_Secrets::slotIdFor('bot_token', $recoveredSecret);
        $check(isset($reSealedVault[$canonicalSlot]) && !isset($reSealedVault[$earlySlot]), 'Next write must re-seal recovered secret under canonical key.');
        $check((get_option('oyiso', [])['bot_token'] ?? '') === $recoveredSecret, 'Re-sealed secret decrypts cleanly.');
    }

    // 11. Lazy callable defaults never leak plaintext into schema descriptor and preserve 1.x bot_token even without __secret_ref
    $legacyToken2 = '811111111:BB_LEGACY_MIGRATE_TOKEN_9876543210';
    update_option('oyiso', [
        'woo_notify' => '1',
        'bot_token' => $legacyToken2,
        'tg_chatids' => '7997698960',
        'woo_new_order_email_render_api_key' => 'render_key_reveal_2oA6',
        'oyiso_registration_captcha_options' => ['turnstile_secret_key' => '0x4_turnstile_secret'],
        'oyiso_custom_code_head' => '<script>not-a-secret</script>',
    ]);
    $renderer = new Oyiso_Admin_Settings_Fields();
    ob_start();
    $renderer->renderPage($pages['shop/order-notifications']['fields'], Oyiso_Admin_Settings::options(), 'oyiso');
    ob_end_clean();
    $renderedJson = (string) wp_json_encode($renderer->controls());
    $check(!str_contains($renderedJson, 'BB_LEGACY_MIGRATE_TOKEN'), 'Rendered notification schema must never expose plaintext bot_token in default or value.');
    $check(str_contains($renderedJson, '"__has_secret_bot_token":true'), 'Rendered legacy Telegram default row must mark __has_secret_bot_token=true.');

    $noRefMerged = Oyiso_Secrets::mergeSubmittedSecrets([
        'oyiso_notify_channels' => [
            'wecom_webhooks' => [],
            'telegram_channels' => [
                ['id' => 'tg_legacy_single', 'name' => '默认 Telegram', 'enabled' => true, 'bot_token' => '', 'chat_id' => '7997698960'],
            ],
        ],
    ], get_option('oyiso', []), true);
    $check(
        ($noRefMerged['oyiso_notify_channels']['telegram_channels'][0]['bot_token'] ?? '') === $legacyToken2,
        'First single-row unified migration save preserves legacy 1.x bot_token even if __secret_ref_bot_token is absent.'
    );

    // 12. Authenticated secret reveal allowlist
    $currentOpts = get_option('oyiso', []);
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'woo_new_order_email_render_api_key') === 'render_key_reveal_2oA6',
        'resolveSecretByPath reveals allowlisted top-level render API key.'
    );
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'oyiso_registration_captcha_options.turnstile_secret_key') === '0x4_turnstile_secret',
        'resolveSecretByPath reveals allowlisted nested turnstile secret.'
    );
    $legacyRef2 = Oyiso_Secrets::slotIdFor('oyiso_notify_channels.telegram_channels.bot_token', $legacyToken2);
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'oyiso_notify_channels.telegram_channels.bot_token', $legacyRef2) === $legacyToken2,
        'resolveSecretByPath reveals migrated unified group bot_token by opaque secret_ref.'
    );
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'oyiso_notify_channels.telegram_channels.bot_token', '000000000000000000000000') === '',
        'resolveSecretByPath rejects wrong secret_ref.'
    );
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'oyiso_custom_code_head') === '',
        'resolveSecretByPath rejects non-allowlisted option paths.'
    );

    // 13. Fast loopback dispatch hooks, HMAC signature, and atomic single-delivery claim
    $check(
        (bool) has_action('wp_ajax_' . Oyiso_Event_Notifier::AJAX_DISPATCH_ACTION)
        && (bool) has_action('wp_ajax_nopriv_' . Oyiso_Event_Notifier::AJAX_DISPATCH_ACTION),
        'Event notifier must register authenticated loopback AJAX dispatch hooks.'
    );
    $testJobId = bin2hex(random_bytes(12));
    $sigA = Oyiso_Event_Notifier::signJobId($testJobId);
    $sigB = Oyiso_Event_Notifier::signJobId(bin2hex(random_bytes(12)));
    $check(strlen($sigA) === 64 && hash_equals($sigA, Oyiso_Event_Notifier::signJobId($testJobId)) && !hash_equals($sigA, $sigB), 'Loopback HMAC job signature must be deterministic and job-bound.');

    $claimHits = 0;
    $claimStub = static function ($preempt, array $args, string $url) use (&$claimHits) {
        if (str_contains($url, 'qyapi.weixin.qq.com')) {
            $claimHits++;
            return ['response' => ['code' => 200, 'message' => 'OK'], 'body' => '{"errcode":0,"errmsg":"ok"}'];
        }
        return ['response' => ['code' => 200, 'message' => 'OK'], 'body' => '{"ok":true}'];
    };
    update_option('oyiso', [
        'woo_notify' => true,
        'woo_notify_channels' => [
            'wecom_webhooks' => [['name' => 'Fast群', 'enabled' => true, 'wecom_webhook_key' => 'wecom_fast_key_001']],
            'telegram_channels' => [],
        ],
    ]);
    set_transient('oyiso_evn_job_' . $testJobId, [
        'html' => '<b>极速测试：</b>单次投递校验',
        'markdown' => '**极速测试：** 单次投递校验',
        'context' => [],
    ], 300);
    add_filter('pre_http_request', $claimStub, 10, 3);
    try {
        Oyiso_Event_Notifier::handleAsyncAction($testJobId);
        Oyiso_Event_Notifier::handleAsyncAction($testJobId);
        $check($claimHits === 1, 'Repeated handleAsyncAction calls for the same jobId must deliver strictly once.');
    } finally {
        remove_filter('pre_http_request', $claimStub, 10);
        delete_transient('oyiso_evn_job_' . $testJobId);
    }

    // 14. Concurrent event response evaluation (WeCom + Telegram) & secret isolation
    [$evOk, $evFail] = Oyiso_Event_Notifier::evaluateConcurrentResponses(
        [
            ['channel' => 'wecom', 'secret' => 'wk_concurrent_secret_1'],
            ['channel' => 'wecom', 'secret' => 'wk_concurrent_secret_2'],
            ['channel' => 'telegram', 'secret' => '111111:TG_CONCURRENT_SECRET', 'chat_id' => '7997698960'],
            ['channel' => 'telegram', 'secret' => '111111:TG_CONCURRENT_SECRET', 'chat_id' => '-100999'],
        ],
        [
            (object) ['status_code' => 200, 'body' => '{"errcode":0,"errmsg":"ok"}'],
            (object) ['status_code' => 200, 'body' => '{"errcode":93000,"errmsg":"invalid webhook"}'],
            (object) ['status_code' => 200, 'body' => '{"ok":true}'],
            new RuntimeException('cURL error 28: https://api.telegram.org/bot111111:TG_CONCURRENT_SECRET/sendMessage'),
        ]
    );
    $check($evOk === 2 && $evFail === 2, 'Concurrent event response evaluator must tally WeCom & Telegram successes/failures independently.');

    // 15. Concurrent order screenshot forwarding (WeCom + Telegram) & renderer loopback registration
    $check(class_exists('Oyiso_Order_Image_Multi_Forwarder'), 'Oyiso_Order_Image_Multi_Forwarder must be loaded.');
    $imgOutcomes = Oyiso_Order_Image_Multi_Forwarder::evaluateResponses(
        [
            ['provider' => 'wecom', 'secret' => 'wk_img_secret_1'],
            ['provider' => 'wecom', 'secret' => 'wk_img_secret_2'],
            ['provider' => 'telegram', 'secret' => '222222:TG_IMG_SECRET', 'mode' => 'photo'],
            ['provider' => 'telegram', 'secret' => '222222:TG_IMG_SECRET', 'mode' => 'document'],
        ],
        [
            (object) ['status_code' => 200, 'body' => '{"errcode":0,"errmsg":"ok"}'],
            (object) ['status_code' => 200, 'body' => '{"errcode":45009,"errmsg":"freq limit"}'],
            (object) ['status_code' => 400, 'body' => '{"ok":false,"error_code":400,"description":"Bad Request: PHOTO_INVALID_DIMENSIONS"}'],
            new RuntimeException('cURL error 28: https://api.telegram.org/bot222222:TG_IMG_SECRET/sendDocument'),
        ]
    );
    $check($imgOutcomes[0]['ok'] === true && $imgOutcomes[0]['retryable'] === false, 'WeCom screenshot 200/errcode=0 succeeds.');
    $check($imgOutcomes[1]['ok'] === false && $imgOutcomes[1]['retryable'] === true, 'WeCom screenshot errcode 45009 is marked retryable.');
    $check(
        $imgOutcomes[2]['ok'] === false
        && $imgOutcomes[2]['retryable'] === false
        && Oyiso_Order_Image_Multi_Forwarder::isTelegramPhotoDimensionError($imgOutcomes[2]['error']),
        'Telegram PHOTO_INVALID_DIMENSIONS is non-retryable and triggers document fallback.'
    );
    $check(
        $imgOutcomes[3]['ok'] === false
        && $imgOutcomes[3]['retryable'] === true
        && !str_contains($imgOutcomes[3]['error'], 'TG_IMG_SECRET'),
        'Telegram transport failure is retryable and redacts bot token.'
    );
    $check(
        (bool) has_action('wp_ajax_' . Oyiso_New_Order_Email_Image_Renderer::AJAX_DISPATCH_ACTION)
        && (bool) has_action('wp_ajax_nopriv_' . Oyiso_New_Order_Email_Image_Renderer::AJAX_DISPATCH_ACTION),
        'Order screenshot renderer must register authenticated loopback AJAX dispatch hooks.'
    );
    $renderJobId = bin2hex(random_bytes(12));
    $check(
        strlen(Oyiso_New_Order_Email_Image_Renderer::signJobId($renderJobId)) === 64
        && Oyiso_New_Order_Email_Image_Renderer::signJobId($renderJobId) !== Oyiso_Event_Notifier::signJobId($renderJobId),
        'Renderer loopback signature must be domain-separated from event notifier signature.'
    );

    // 16. Unified WeCom & Telegram channels both support single or multiline targets (1 per line)
    $unifiedFields = oyiso_notify_channels_get_fields();
    $wcUnifiedKeyField = $unifiedFields[0]['tabs'][0]['fields'][0]['fields'][3] ?? [];
    $tgUnifiedChatField = $unifiedFields[0]['tabs'][1]['fields'][0]['fields'][4] ?? [];
    $check(
        ($wcUnifiedKeyField['id'] ?? '') === 'wecom_webhook_key'
        && ($wcUnifiedKeyField['type'] ?? '') === 'textarea'
        && str_contains((string) ($wcUnifiedKeyField['class'] ?? ''), 'oyiso-secret-field'),
        'Unified WeCom Webhook Key field must be a secret multiline textarea.'
    );
    $check(
        ($tgUnifiedChatField['id'] ?? '') === 'chat_ids'
        && ($tgUnifiedChatField['type'] ?? '') === 'textarea'
        && ($tgUnifiedChatField['title'] ?? '') === 'Chat ID',
        'Unified Telegram Chat ID field must be a multiline textarea titled Chat ID.'
    );
    $check(
        oyiso_sanitize_wecom_webhook_keys_multiline("wk_alpha_001\r\nhttps://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wk_beta_002\nwk_alpha_001")
        === "wk_alpha_001\nwk_beta_002",
        'Multiline WeCom sanitizer supports raw keys, full webhook URLs, and deduplication.'
    );
    $check(
        Oyiso_Secrets::mask("wk_alpha_001\nwk_beta_002") === '2 条'
        && Oyiso_Secrets::mask('wk_alpha_001') === '••••_001',
        'Oyiso_Secrets::mask shows count for multiline secrets and last-4 hint for single secrets.'
    );
    $imgFields = oyiso_order_email_html_get_fields();
    $imgPickerField = $imgFields[1]['fields'][2] ?? [];
    $imgSendModeField = $imgFields[1]['fields'][3] ?? [];
    $check(
        ($imgPickerField['id'] ?? '') === 'woo_new_order_email_selected_channels'
        && ($imgPickerField['widget'] ?? '') === 'notify-channel-picker'
        && ($imgSendModeField['id'] ?? '') === 'woo_new_order_email_tg_send_mode',
        'Order screenshot module must reuse notify-channel-picker and expose Telegram send mode select.'
    );
    $sanitizedMulti = oyiso_sanitize_order_image_forward_options([
        'telegram_channels' => [[
            'name' => '运营群',
            'enabled' => true,
            'bot_token' => '333333:AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPP',
            'chat_id' => "7997698960\r\n-1001234567890\n7997698960\n@my_channel",
            'send_mode' => 'photo',
        ]],
    ]);
    $check(
        ($sanitizedMulti['telegram_channels'][0]['chat_id'] ?? '') === "7997698960\n-1001234567890\n@my_channel",
        'Sanitizing legacy order screenshot Telegram channel preserves and deduplicates multiline Chat IDs.'
    );
    update_option('oyiso', [
        'woo_new_order_email_html_archive' => '1',
        'woo_new_order_email_forward_options' => $sanitizedMulti,
    ]);
    $expandedTgImg = oyiso_get_enabled_telegram_screenshot_channels();
    $check(
        count($expandedTgImg) === 3
        && array_column($expandedTgImg, 'chat_id') === ['7997698960', '-1001234567890', '@my_channel']
        && count(array_unique(array_column($expandedTgImg, 'channel_id'))) === 3,
        'Multiline screenshot Telegram Chat IDs expand into 3 concurrent delivery targets.'
    );

    // 17. Plan A unified channel library: multiline WeCom + TG, deduplicating 2.0.0 migration, Bot Token fallback, module isolation, delta save & reset
    $sharedWcKey = 'wk_shared_both_modules_001';
    $eventOnlyWcKey = 'wk_event_only_002';
    $imgOnlyWcKey = 'wk_screenshot_only_003';
    $imgExtraWcKey = 'wk_screenshot_only_004';
    $sharedTgToken = '444444:TG_SHARED_MIGRATE_TOKEN_001';
    update_option('oyiso', [
        'woo_notify' => '1',
        'woo_notify_channels' => [
            'wecom_webhooks' => [
                ['name' => '公共群', 'enabled' => true, 'wecom_webhook_key' => $sharedWcKey],
                ['name' => '仅事件群', 'enabled' => true, 'wecom_webhook_key' => $eventOnlyWcKey],
            ],
            'telegram_channels' => [
                ['name' => '公共TG', 'enabled' => true, 'bot_token' => $sharedTgToken, 'chat_ids' => "7997698960\n-100555"],
            ],
        ],
        'woo_new_order_email_html_archive' => '1',
        'woo_new_order_email_forward_options' => [
            'wecom_webhooks' => [
                ['name' => '公共群(截图)', 'enabled' => true, 'wecom_webhook_key' => $sharedWcKey],
                ['name' => '仅截图群组', 'enabled' => true, 'wecom_webhook_key' => $imgOnlyWcKey . "\n" . $imgExtraWcKey],
            ],
            'telegram_channels' => [
                ['name' => '公共TG(截图)', 'enabled' => true, 'bot_token' => '', 'chat_id' => "-100555\n7997698960", 'send_mode' => 'document'],
            ],
        ],
    ]);
    $resolved = oyiso_resolve_unified_notify_config();
    $check($resolved['is_migrated'] === false, 'Unmigrated 2.0.0 options must flag is_migrated=false.');
    $check(count($resolved['channels']['wecom_webhooks']) === 3, 'Identical WeCom webhook key across event & screenshot must deduplicate into 3 total rows.');
    $check(count($resolved['channels']['telegram_channels']) === 1, 'Identical Telegram token (including fallback) + identical Chat ID set deduplicates into 1 row.');
    $check($resolved['tg_send_mode'] === 'document', 'Screenshot Telegram send_mode migrates to top-level tg_send_mode.');
    $sharedWcId = $resolved['channels']['wecom_webhooks'][0]['id'];
    $eventOnlyWcId = $resolved['channels']['wecom_webhooks'][1]['id'];
    $imgOnlyWcId = $resolved['channels']['wecom_webhooks'][2]['id'];
    $sharedTgId = $resolved['channels']['telegram_channels'][0]['id'];
    $check(
        $resolved['event_selected'] === [$sharedWcId, $eventOnlyWcId, $sharedTgId]
        && $resolved['screenshot_selected'] === [$sharedWcId, $imgOnlyWcId, $sharedTgId],
        'Deduplicated migration binds shared channels to both modules and exclusive channels strictly to their source module.'
    );
    $check(
        oyiso_get_enabled_event_wecom_webhook_keys() === [$sharedWcKey, $eventOnlyWcKey]
        && oyiso_get_enabled_wecom_webhook_keys() === [$sharedWcKey, $imgOnlyWcKey, $imgExtraWcKey],
        'Runtime WeCom getters expand multiline keys and isolate event/screenshot scopes accurately.'
    );

    // Delta-only save of ONLY woo_notify_selected_channels on an unmigrated 2.0.0 site must materialize oyiso_notify_channels & preserve screenshot bindings + secrets!
    $deltaRes = Oyiso_Admin_Settings::save('save', 'shop/order-notifications', [
        'woo_notify_selected_channels' => [$eventOnlyWcId],
    ]);
    $check(!is_wp_error($deltaRes) && $deltaRes['errors'] === [], 'Delta save of event selected channels on unmigrated 2.0.0 site succeeds.');
    $afterDelta = get_option('oyiso', []);
    $check(
        isset($afterDelta['oyiso_notify_channels'])
        && !isset($afterDelta['woo_notify_channels'])
        && !isset($afterDelta['woo_new_order_email_forward_options']),
        'First unified delta save materializes oyiso_notify_channels and cleans up legacy duplicate channel options.'
    );
    $check(
        oyiso_get_enabled_event_wecom_webhook_keys() === [$eventOnlyWcKey]
        && oyiso_get_enabled_event_telegram_channels() === []
        && oyiso_get_enabled_wecom_webhook_keys() === [$sharedWcKey, $imgOnlyWcKey, $imgExtraWcKey]
        && count(oyiso_get_enabled_telegram_screenshot_channels()) === 2,
        'After delta save, event selection changes cleanly while screenshot channels and secrets remain intact.'
    );

    // Blank Bot Token on a second Telegram channel automatically reuses the first configured Bot Token
    $afterDelta['oyiso_notify_channels']['telegram_channels'][] = [
        'id' => 'tg_secondfallback01',
        'name' => '副群',
        'enabled' => true,
        'bot_token' => '',
        'chat_ids' => '-100888',
    ];
    $afterDelta['woo_new_order_email_selected_channels'] = ['tg_secondfallback01'];
    update_option('oyiso', $afterDelta);
    $fallbackScreenshotTg = oyiso_get_enabled_telegram_screenshot_channels();
    $check(
        count($fallbackScreenshotTg) === 1
        && $fallbackScreenshotTg[0]['token'] === $sharedTgToken
        && $fallbackScreenshotTg[0]['chat_id'] === '-100888',
        'Telegram channel with blank Bot Token reuses first configured Telegram Bot Token seamlessly.'
    );

    // Disabling a channel globally in oyiso_notify_channels suppresses delivery for BOTH modules even if selected
    $afterDelta['woo_new_order_email_selected_channels'] = [$sharedWcId, $imgOnlyWcId, $sharedTgId];
    $afterDelta['oyiso_notify_channels']['wecom_webhooks'][0]['enabled'] = false;
    update_option('oyiso', $afterDelta);
    $check(
        oyiso_get_enabled_wecom_webhook_keys() === [$imgOnlyWcKey, $imgExtraWcKey],
        'Globally disabling a channel in oyiso_notify_channels suppresses it in screenshot forwarding even while selected.'
    );

    // Single-module reset_fields on woo_notify preserves shared oyiso_notify_channels & screenshot bindings
    $modReset = Oyiso_Admin_Settings::save('reset_fields', 'shop/order-notifications', [
        'woo_notify',
        'woo_notify_selected_channels',
        'woo_notify_options',
    ]);
    $check(!is_wp_error($modReset) && $modReset['errors'] === [], 'Module-scoped reset_fields for 事件通知 succeeds.');
    $afterModReset = get_option('oyiso', []);
    $check(
        ($afterModReset['woo_notify_selected_channels'] ?? null) === []
        && count($afterModReset['oyiso_notify_channels']['wecom_webhooks'] ?? []) === 3
        && ($afterModReset['woo_new_order_email_selected_channels'] ?? []) === [$sharedWcId, $imgOnlyWcId, $sharedTgId],
        'Resetting 事件通知 clears only event bindings and never wipes shared channels or screenshot bindings.'
    );

    echo "OK ({$checks} checks passed)\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
    if ($origConnections === null || $origConnections === false) {
        delete_option('oyiso_agent_connections');
    } else {
        update_option('oyiso_agent_connections', $origConnections, false);
    }
    if ($origOnboarding === null || $origOnboarding === false) {
        delete_option(Oyiso_Admin_Settings::ONBOARDING_OPTION);
    } else {
        update_option(Oyiso_Admin_Settings::ONBOARDING_OPTION, $origOnboarding, false);
    }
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
