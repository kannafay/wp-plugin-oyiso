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
    $check(($pageFields[0]['id'] ?? '') === 'woo_notify' && ($pageFields[0]['title'] ?? '') === '事件通知', 'Primary switcher must be titled 事件通知.');
    $channelsField = $pageFields[1]['fields'][0] ?? [];
    $check(($channelsField['id'] ?? '') === 'woo_notify_channels' && ($channelsField['title'] ?? '') === '通知渠道', 'Event notify fieldset must expose 通知渠道 tabbed config.');
    $channelTabTitles = array_map(static fn(array $tab): string => (string) ($tab['title'] ?? ''), $channelsField['tabs'] ?? []);
    $check($channelTabTitles === ['企业微信', 'Telegram'], 'Event notification channels must include 企业微信 and Telegram tabs.');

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
    $check(count($legacyActiveTg) === 1 && $legacyActiveTg[0]['chat_ids'] === ['7997698960', '-1001234567890'], 'Runtime event channels fall back to legacy Telegram settings before re-save.');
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

    // 6. Resetting shop/order-notifications clears woo_notify_channels and legacy bot_token/tg_chatids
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
    $check(($afterReset['woo_notify_channels'] ?? null) === ['wecom_webhooks' => [], 'telegram_channels' => []], 'Resetting notification page clears multi-channel groups.');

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
    $legacyWecomRef = Oyiso_Secrets::slotIdFor('woo_new_order_email_forward_options.wecom_webhooks.wecom_webhook_key', $legacyWecomKey);
    $wecomSaveRes = Oyiso_Admin_Settings::save('save', 'shop/order-notifications', [
        'woo_new_order_email_html_archive' => '1',
        'woo_new_order_email_forward_options' => [
            'wecom_webhooks' => [[
                'enabled' => '1',
                'name' => '企业微信群',
                'wecom_webhook_key' => '',
                '__secret_ref_wecom_webhook_key' => $legacyWecomRef,
            ]],
        ],
    ]);
    $check(!is_wp_error($wecomSaveRes) && $wecomSaveRes['errors'] === [], 'Saving settings preserves legacy single WeCom key via secret_ref.');
    $check(oyiso_get_enabled_wecom_webhook_keys() === [$legacyWecomKey], 'Legacy single WeCom key remains active after settings save.');
    $check(oyiso_get_wecom_webhook_group_default() === [], 'WeCom group default stays empty once wecom_webhooks key exists.');

    // 8. Upgrading from 1.x triggers 2.x Welcome Onboarding while flagging hasExistingConfig to echo existing settings
    delete_option(Oyiso_Admin_Settings::ONBOARDING_OPTION);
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
    $renderer->renderPage(oyiso_telegram_notify_get_fields(), Oyiso_Admin_Settings::options(), 'oyiso');
    ob_end_clean();
    $renderedJson = (string) wp_json_encode($renderer->controls());
    $check(!str_contains($renderedJson, 'BB_LEGACY_MIGRATE_TOKEN'), 'Rendered notification schema must never expose plaintext bot_token in default or value.');
    $check(str_contains($renderedJson, '"__has_secret_bot_token":true'), 'Rendered legacy Telegram default row must mark __has_secret_bot_token=true.');

    $noRefMerged = Oyiso_Secrets::mergeSubmittedSecrets([
        'woo_notify_channels' => [
            'wecom_webhooks' => [],
            'telegram_channels' => [
                ['name' => '默认 Telegram', 'enabled' => true, 'bot_token' => '', 'chat_ids' => '7997698960'],
            ],
        ],
    ], get_option('oyiso', []), true);
    $check(
        ($noRefMerged['woo_notify_channels']['telegram_channels'][0]['bot_token'] ?? '') === $legacyToken2,
        'First single-row migration save preserves legacy 1.x bot_token even if __secret_ref_bot_token is absent.'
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
    $legacyRef2 = Oyiso_Secrets::slotIdFor('woo_notify_channels.telegram_channels.bot_token', $legacyToken2);
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'woo_notify_channels.telegram_channels.bot_token', $legacyRef2) === $legacyToken2,
        'resolveSecretByPath reveals migrated group bot_token by opaque secret_ref.'
    );
    $check(
        Oyiso_Secrets::resolveSecretByPath($currentOpts, 'woo_notify_channels.telegram_channels.bot_token', '000000000000000000000000') === '',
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

    // 16. Order screenshot Telegram channel supports multiline Chat IDs consistent with event notifications
    $imgFields = oyiso_order_email_html_get_fields();
    $tgImgChatField = $imgFields[1]['fields'][2]['tabs'][1]['fields'][0]['fields'][3] ?? [];
    $check(
        ($tgImgChatField['id'] ?? '') === 'chat_id'
        && ($tgImgChatField['type'] ?? '') === 'textarea'
        && ($tgImgChatField['title'] ?? '') === '接收者 Chat ID',
        'Order screenshot Telegram Chat ID field must be a multiline textarea titled 接收者 Chat ID.'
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
        'Sanitizing order screenshot Telegram channel preserves and deduplicates multiline Chat IDs.'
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
        'Multiline screenshot Telegram Chat IDs expand into distinct concurrent delivery targets.'
    );

    echo "OK ({$checks} checks passed)\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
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
