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

$adminIds = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
$adminId = !empty($adminIds) ? (int) $adminIds[0] : 1;
$prevUser = get_current_user_id();
$origOyiso = get_option('oyiso', null);
$origVault = get_option(Oyiso_Secrets::VAULT_OPTION, null);
$origConnections = get_option('oyiso_agent_connections', null);
$origCommentsNotify = get_option('comments_notify', null);
$failed = null;
$createdPostIds = [];

try {
    wp_set_current_user($adminId);

    // M1: Overview & Onboarding read oyiso_agent_connections (not dead oyiso_agent_providers)
    update_option('oyiso_agent_connections', [[
        'id' => 'conn-test-m1',
        'name' => 'Test Provider',
        'preset' => 'openai',
        'url' => 'https://api.openai.com/v1',
        'protocol' => 'openai_responses',
        'models' => ['gpt-4.1-mini'],
    ]], false);
    $overviewRef = new ReflectionMethod(Oyiso_Admin_Settings::class, 'overview');
    $overviewRef->setAccessible(true);
    $overview = $overviewRef->invoke(null, ['agent_enabled' => '1'], true);
    $check(
        str_contains((string) ($overview['badges']['ai-agent/agent-model']['label'] ?? ''), '1 模型源'),
        'M1: Overview ai-agent/agent-model badge reads oyiso_agent_connections.'
    );
    $onboarding = Oyiso_Admin_Settings::onboardingState([]);
    $check(!empty($onboarding['hasAgentProviders']), 'M1: Onboarding detects configured oyiso_agent_connections.');

    // M2: reset_all also resets native email-control switches
    update_option('comments_notify', '');
    $resetAllRes = Oyiso_Admin_Settings::save('reset_all', 'overview', []);
    $check(!is_wp_error($resetAllRes), 'M2: reset_all succeeds.');
    $check(get_option('comments_notify') === '1', 'M2: reset_all restores native comments_notify switch.');

    // M3: Deactivation & Uninstall use actual cron hooks & Action Scheduler groups
    $mainSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/oyiso.php');
    $genSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/general-settings.php');
    $check(
        str_contains($mainSrc, 'wp_unschedule_hook')
        && str_contains($mainSrc, "'oyiso-order-images'")
        && !str_contains($mainSrc, "'oyiso-notifications'"),
        'M3: oyiso.php deactivation unschedules real hooks and Action Scheduler groups.'
    );
    $check(
        str_contains($genSrc, "'oyiso_agent_files_migrated_version'")
        && str_contains($genSrc, "'oyiso_order_email_render_actions_removed'")
        && str_contains($genSrc, "'oyiso_cleanup_order_email_files'")
        && str_contains($genSrc, "'oyiso-order-images'"),
        'M3: purgeCurrentSiteData cleans actual option names, cron hooks, and AS groups.'
    );

    // M4: REST/MCP PATCH syncs opt-gutenberg-* <-> opt-editor-*, merges checkout_core_fields, and allows MCP {}
    update_option('oyiso', [
        'oyiso_rest_api_enabled' => '1',
        'opt-editor-post' => 'block',
        'oyiso_wc_checkout_form_core_fields' => [
            'company' => ['mode' => 'hidden'],
            'phone' => ['mode' => 'optional'],
        ],
    ]);
    $gRes = Oyiso_Settings_REST::applyPatch(['opt-gutenberg-post' => true]);
    $check(!is_wp_error($gRes) && ($gRes['opt-editor-post'] ?? '') === 'classic', 'M4: Patching opt-gutenberg-post=true syncs opt-editor-post=classic.');

    $mergeCore = Oyiso_Settings_REST::applyPatch([
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'required'],
        ],
    ]);
    $check(
        !is_wp_error($mergeCore)
        && ($mergeCore['oyiso_wc_checkout_form_core_fields']['phone']['mode'] ?? '') === 'required'
        && ($mergeCore['oyiso_wc_checkout_form_core_fields']['company']['mode'] ?? '') === 'hidden',
        'M4: Patching one key in oyiso_wc_checkout_form_core_fields merges without wiping sibling rules.'
    );

    $clearCoreMcp = Oyiso_Settings_REST::applyPatch(['oyiso_wc_checkout_form_core_fields' => []]);
    $check(
        !is_wp_error($clearCoreMcp) && ($clearCoreMcp['oyiso_wc_checkout_form_core_fields'] ?? null) === [],
        'M4: MCP empty array [] for oyiso_wc_checkout_form_core_fields clears rules instead of HTTP 400.'
    );

    // M5: Followable accent module defaults run through sanitizer and emit accent_mode=follow
    $compField = Oyiso_Admin_Settings::findFieldById('oyiso_compliance_popup_options');
    $defaultValRef = new ReflectionMethod(Oyiso_Admin_Settings::class, 'defaultValue');
    $defaultValRef->setAccessible(true);
    $compDef = $defaultValRef->invoke(null, $compField);
    $check(($compDef['accent_mode'] ?? '') === 'follow', 'M5: Followable fieldset default includes accent_mode=follow.');

    // M6: reset_fields on unmigrated legacy site materializes unified channel structure and clears selection
    update_option('oyiso', [
        'woo_notify' => '1',
        'bot_token' => '123456:LEGACY_TOKEN_ABCDEF1234',
        'tg_chatids' => '-10012345',
    ]);
    $resetNotify = Oyiso_Admin_Settings::save('reset_fields', 'shop/order-notifications', ['woo_notify', 'woo_notify_selected_channels']);
    $check(!is_wp_error($resetNotify), 'M6: reset_fields on legacy site succeeds.');
    $afterResetNotify = get_option('oyiso', []);
    $check(
        array_key_exists('oyiso_notify_channels', $afterResetNotify)
        && ($afterResetNotify['woo_notify_selected_channels'] ?? null) === [],
        'M6: Legacy reset_fields materializes oyiso_notify_channels and clears woo_notify_selected_channels.'
    );

    // M8: Telegram order image forwarder redacts URL-encoded Bot Token (%3A)
    if (class_exists('Oyiso_Telegram_Order_Image_Forwarder')) {
        $redRef = new ReflectionMethod(Oyiso_Telegram_Order_Image_Forwarder::class, 'redactMessage');
        $redRef->setAccessible(true);
        $tok = '123456789:SECRET_TOKEN_XYZ';
        $redacted = $redRef->invoke(null, 'cURL error on https://api.telegram.org/bot' . rawurlencode($tok) . '/sendPhoto', [$tok]);
        $check(!str_contains((string) $redacted, 'SECRET_TOKEN_XYZ'), 'M8: redactMessage scrubs rawurlencoded Bot Token.');
    }

    // M9: WP update disabler populates checked plugins/themes so WP throttle does not fire remote requests every page load
    if (function_exists('oyiso_clear_plugin_update_data') && function_exists('oyiso_clear_theme_update_data')) {
        $pTrans = oyiso_clear_plugin_update_data();
        $tTrans = oyiso_clear_theme_update_data();
        $check(is_array($pTrans->checked ?? null) && count($pTrans->checked) > 0, 'M9: oyiso_clear_plugin_update_data populates checked map.');
        $check(is_array($tTrans->checked ?? null) && count($tTrans->checked) > 0, 'M9: oyiso_clear_theme_update_data populates checked map.');
    }

    // M11: Comments protection does not produce invalid "WHERE AND ..." SQL when where clause is empty
    if (class_exists('Oyiso_Comments_Protection')) {
        $cp = new Oyiso_Comments_Protection(['opt-disable-comments' => '1', 'opt-disable-comments-scope' => 'all']);
        $clauses = $cp->commentClauses(['where' => '']);
        $check(!preg_match('/^\s*AND\b/i', (string) ($clauses['where'] ?? '')), 'M11: commentClauses omits leading AND when where is empty.');
    }

    // M17: Variation split preserves '0' attribute values and deduplicates intra-batch SKUs
    if (class_exists('Oyiso_WC_Variation_Split') && class_exists('WC_Product_Variable')) {
        $vp = new WC_Product_Variable();
        $vp->set_name('Nicotine Split Test');
        $vp->set_sku('NIC-' . random_int(1000, 9999));
        $vp->set_status('draft');
        $attr = new WC_Product_Attribute();
        $attr->set_name('Nicotine');
        $attr->set_options(['0', '20']);
        $attr->set_variation(true);
        $vp->set_attributes([$attr]);
        $vpId = $vp->save();
        $createdPostIds[] = $vpId;

        $v0 = new WC_Product_Variation();
        $v0->set_parent_id($vpId);
        $v0->set_attributes(['nicotine' => '0']);
        $v0Id = $v0->save();
        $createdPostIds[] = $v0Id;

        $vWild1 = new WC_Product_Variation();
        $vWild1->set_parent_id($vpId);
        $vWild1->set_attributes(['nicotine' => '']);
        $vWild1Id = $vWild1->save();
        $createdPostIds[] = $vWild1Id;

        $vWild2 = new WC_Product_Variation();
        $vWild2->set_parent_id($vpId);
        $vWild2->set_attributes(['nicotine' => '']);
        $vWild2Id = $vWild2->save();
        $createdPostIds[] = $vWild2Id;

        $loadedParent = wc_get_product($vpId);
        $genNameRef = new ReflectionMethod(Oyiso_WC_Variation_Split::class, 'generateName');
        $genNameRef->setAccessible(true);
        $name0 = (string) $genNameRef->invoke(null, $loadedParent, wc_get_product($v0Id), '{parent} - {attr}');
        $check(str_ends_with($name0, ' - 0'), "M17: attribute value '0' preserved in split product name ({$name0}).");

        $createRef = new ReflectionMethod(Oyiso_WC_Variation_Split::class, 'createSimpleFromVariation');
        $createRef->setAccessible(true);
        $usedSkus = [];
        $cfg = ['copy_fields' => ['sku', 'attributes'], 'naming_rule' => '{parent} - {attr}', 'new_product_status' => 'draft'];
        $id1 = $createRef->invokeArgs(null, [$loadedParent, wc_get_product($vWild1Id), $cfg, &$usedSkus]);
        $id2 = $createRef->invokeArgs(null, [$loadedParent, wc_get_product($vWild2Id), $cfg, &$usedSkus]);
        if (is_int($id1)) $createdPostIds[] = $id1;
        if (is_int($id2)) $createdPostIds[] = $id2;
        $sku1 = (string) get_post_meta((int) $id1, '_sku', true);
        $sku2 = (string) get_post_meta((int) $id2, '_sku', true);
        $check($sku1 !== '' && $sku2 !== '' && $sku1 !== $sku2, 'M17: intra-batch duplicate SKUs receive distinct collision suffixes.');
    }

    // M19 & L7: Lottery findLotteryWidgetSettings returns null when missing & formatInternalCouponAmount decodes HTML currency symbol
    if (class_exists('Oyiso_Elementor_Coupon_Lottery_Module')) {
        $findRef = new ReflectionMethod(Oyiso_Elementor_Coupon_Lottery_Module::class, 'findLotteryWidgetSettings');
        $findRef->setAccessible(true);
        $check($findRef->invoke(null, [['elType' => 'container', 'elements' => []]], 'missing-id') === null, 'M19: missing lottery widget returns null (not []).');
        $fmtRef = new ReflectionMethod(Oyiso_Elementor_Coupon_Lottery_Module::class, 'formatInternalCouponAmount');
        $fmtRef->setAccessible(true);
        $amtStr = (string) $fmtRef->invoke(null, 'amount', 10.0);
        $check(!str_contains($amtStr, '&#') && !str_contains($amtStr, '&euro;') && !str_contains($amtStr, '&pound;'), "L7: internal coupon amount decodes HTML entities ({$amtStr}).");
    }

    // M20: Checkout Form Blocks validates /checkout/{order_id}
    $cfSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-checkout-form/index.php');
    $check(str_contains($cfSrc, 'checkout(?:/\d+)?/?$~i'), 'M20: Checkout Form matches Store API /checkout/{order_id}.');

    // M21/M22/M23: AI Agent zero-schema ability, revert on cancelled run, SEO REST skip
    $mcpSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/ai-agent/mcp.php');
    $check(str_contains($mcpSrc, '$args === [] && $inputSchema === []'), 'M21: AI MCP converts {} to null for zero-schema WP Abilities.');
    $contentSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/ai-agent/content.php');
    $check(str_contains($contentSrc, '$isCancelledRun && $action !== \'revert\''), 'M22: AI content endpoint permits revert on cancelled runs.');
    if (class_exists('Oyiso_Agent_Proposal_Workflow')) {
        $seoRef = new ReflectionMethod(Oyiso_Agent_Proposal_Workflow::class, 'expectsSeoFields');
        $seoRef->setAccessible(true);
        $check($seoRef->invoke(null, ['before' => ['seo_title' => 'Old'], 'after' => ['seo_title' => 'New']]) === true, 'M23: workflow detects expected SEOPress SEO fields.');
        $check($seoRef->invoke(null, ['before' => ['title' => 'Old'], 'after' => ['title' => 'New']]) === false, 'M23: workflow does not delay non-SEO REST saves.');
    }

    echo "Medium/Low audit regressions passed ({$checks} assertions).\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
    foreach ($createdPostIds as $pid) {
        if ($pid > 0) {
            wp_delete_post($pid, true);
        }
    }
    if ($origCommentsNotify === null || $origCommentsNotify === false) {
        delete_option('comments_notify');
    } else {
        update_option('comments_notify', $origCommentsNotify);
    }
    if ($origConnections === null || $origConnections === false) {
        delete_option('oyiso_agent_connections');
    } else {
        update_option('oyiso_agent_connections', $origConnections, false);
    }
    if ($origVault === null || $origVault === false) {
        delete_option(Oyiso_Secrets::VAULT_OPTION);
    } else {
        update_option(Oyiso_Secrets::VAULT_OPTION, $origVault, false);
    }
    Oyiso_Secrets::resetCache();
    if ($origOyiso === null || $origOyiso === false) {
        delete_option('oyiso');
    } else {
        update_option('oyiso', $origOyiso);
    }
    Oyiso_Secrets::resetCache();
    wp_set_current_user($prevUser);
}

if ($failed !== null) {
    fwrite(STDERR, 'FAIL: ' . $failed->getMessage() . "\n");
    exit(1);
}
