<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('DISABLE_WP_CRON', true);
$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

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
$failed = null;
$createdPostIds = [];

try {
    wp_set_current_user($adminId);

    // H4: Customer profile effective statuses never strip 'c' from 'completed'
    if (function_exists('oyiso_get_customer_profile_effective_statuses')) {
        $statuses = oyiso_get_customer_profile_effective_statuses();
        $wcStatuses = array_map(static fn(string $s): string => str_starts_with($s, 'wc-') ? $s : 'wc-' . $s, $statuses);
        $check(in_array('wc-completed', $wcStatuses, true), 'H4: effective WC statuses must contain wc-completed.');
        $src = (string) file_get_contents(dirname(__DIR__, 2) . '/src/notifications/telegram/tg-woo-notify.php');
        $check(!str_contains($src, "ltrim(\$s, 'wc-')"), 'H4: tg-woo-notify.php must not use ltrim($s, "wc-").');
    }

    // H6: Variation Swatches AJAX add-to-cart preserves %xx in non-ASCII taxonomy slugs & custom attributes
    if (class_exists('Oyiso_WC_Variation_Swatches')) {
        $swatchesSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-variation-swatches/index.php');
        $check(
            !str_contains($swatchesSrc, '$variation[$cleanKey] = wc_clean(')
            && str_contains($swatchesSrc, 'sanitize_title($rawVal)'),
            'H6: handleAjaxAddToCart preserves percent-encoded taxonomy variation slugs via sanitize_title().'
        );
    }

    // H9: Image Match preserves non-ASCII custom attribute IDs (%xx)
    if (class_exists('Oyiso_WC_Variation_Image_Match') && class_exists('WC_Product_Variable')) {
        $vp = new WC_Product_Variable();
        $vp->set_name('Non-ASCII Attr Test');
        $vp->set_status('draft');
        $attr1 = new WC_Product_Attribute();
        $attr1->set_name('Size');
        $attr1->set_options(['S', 'M']);
        $attr1->set_variation(true);
        $attr2 = new WC_Product_Attribute();
        $attr2->set_name('vape 口味');
        $attr2->set_options(['薄荷', '草莓']);
        $attr2->set_variation(true);
        $vp->set_attributes([$attr1, $attr2]);
        $vpId = $vp->save();
        $createdPostIds[] = $vpId;

        $loadedVp = wc_get_product($vpId);
        $reqAttrRef = new ReflectionMethod(Oyiso_WC_Variation_Image_Match::class, 'requestAttribute');
        $reqAttrRef->setAccessible(true);
        $expectedKey = sanitize_title('vape 口味');
        $_POST['attribute'] = $expectedKey;
        $resolvedAttr = $reqAttrRef->invoke(null, $loadedVp);
        unset($_POST['attribute']);
        $check($resolvedAttr === $expectedKey, "H9: requestAttribute preserves non-ASCII custom attribute key ({$expectedKey}).");
    }

    // H10 & H11: Variation split GTIN/parent-stock & Product Table non-sale variable sale price
    if (class_exists('WC_Product_Variable') && class_exists('WC_Product_Variation')) {
        $parent = new WC_Product_Variable();
        $parent->set_name('Split & Table Audit Product');
        $parent->set_status('publish');
        $parent->set_manage_stock(true);
        $parent->set_stock_quantity(42);
        $pAttr = new WC_Product_Attribute();
        $pAttr->set_name('Flavor');
        $pAttr->set_options(['Mint', 'Berry']);
        $pAttr->set_variation(true);
        $parent->set_attributes([$pAttr]);
        $parentId = $parent->save();
        $createdPostIds[] = $parentId;

        $v1 = new WC_Product_Variation();
        $v1->set_parent_id($parentId);
        $v1->set_attributes(['flavor' => 'Mint']);
        $v1->set_regular_price('99');
        $v1->set_manage_stock('parent');
        $testGtin = '99000' . random_int(10000000, 99999999);
        if (method_exists($v1, 'set_global_unique_id')) {
            $v1->set_global_unique_id($testGtin);
        }
        $v1Id = $v1->save();
        $createdPostIds[] = $v1Id;

        $v2 = new WC_Product_Variation();
        $v2->set_parent_id($parentId);
        $v2->set_attributes(['flavor' => 'Berry']);
        $v2->set_regular_price('109');
        $v2Id = $v2->save();
        $createdPostIds[] = $v2Id;

        WC_Product_Variable::sync($parentId);
        $syncedParent = wc_get_product($parentId);

        // H11: Non-sale variable product must have empty sale price text & null numeric sale price
        if (class_exists('Oyiso_WC_Product_Table')) {
            $priceTextRef = new ReflectionMethod(Oyiso_WC_Product_Table::class, 'getProductPriceText');
            $priceTextRef->setAccessible(true);
            $numPriceRef = new ReflectionMethod(Oyiso_WC_Product_Table::class, 'getProductNumericPrice');
            $numPriceRef->setAccessible(true);
            $check($priceTextRef->invoke(null, $syncedParent, 'sale') === '', 'H11: non-sale variable product sale price text must be empty.');
            $check($numPriceRef->invoke(null, $syncedParent, 'sale') === null, 'H11: non-sale variable product numeric sale price must be null.');
            $check($numPriceRef->invoke(null, $syncedParent, 'regular') === 99.0, 'H11: variable product regular price remains intact.');

            // Discounting one variation exposes only the discounted sale price
            $v1Reloaded = wc_get_product($v1Id);
            $v1Reloaded->set_sale_price('79');
            $v1Reloaded->save();
            WC_Product_Variable::sync($parentId);
            $syncedParent2 = wc_get_product($parentId);
            $check($numPriceRef->invoke(null, $syncedParent2, 'sale') === 79.0, 'H11: discounted variable product reports actual sale price.');
            $saleText2 = (string) $priceTextRef->invoke(null, $syncedParent2, 'sale');
            $check(str_contains($saleText2, '79') && !str_contains($saleText2, '109'), 'H11: partially discounted variable product must not include non-sale variation regular price in sale range.');
        }

        // H10: Variation split with GTIN + parent-managed stock succeeds without WC_Data_Exception and preserves stock
        if (class_exists('Oyiso_WC_Variation_Split')) {
            $createRef = new ReflectionMethod(Oyiso_WC_Variation_Split::class, 'createSimpleFromVariation');
            $createRef->setAccessible(true);
            $splitResult = $createRef->invoke(null, wc_get_product($parentId), wc_get_product($v1Id), [
                'copy_fields' => ['price', 'sku', 'gtin', 'stock'],
                'naming_rule' => 'parent_variation',
                'new_product_status' => 'draft',
            ]);
            $check(is_int($splitResult) && $splitResult > 0, 'H10: splitting a variation with GTIN succeeds without throwing WC_Data_Exception.');
            $createdPostIds[] = $splitResult;
            $splitProduct = wc_get_product($splitResult);
            $check($splitProduct instanceof WC_Product_Simple, 'H10: split result is a valid simple product.');
            $check($splitProduct->get_manage_stock() === true && (int) $splitProduct->get_stock_quantity() === 42, 'H10: parent-managed stock (manage_stock="parent") is preserved on split simple product.');
            $check((string) get_post_meta($splitResult, '_global_unique_id', true) === $testGtin, 'H10: GTIN is persisted via post meta cleanly.');
        }

        // H12: Product Table importer preserves stored prices when price keys are omitted on update
        if (class_exists('Oyiso_WC_Product_Table_Importer')) {
            $simple = new WC_Product_Simple();
            $simple->set_name('Importer Price Keep');
            $simple->set_sku('OYISO-H12-' . random_int(10000, 99999));
            $simple->set_regular_price('88');
            $simple->set_sale_price('66');
            $simple->set_status('draft');
            $simpleId = $simple->save();
            $createdPostIds[] = $simpleId;

            $importRes = Oyiso_WC_Product_Table_Importer::importSingle([
                'name' => 'Importer Price Keep Updated',
                'sku' => $simple->get_sku(),
                'type' => 'simple',
                'stock_status' => 'instock',
            ], ['conflict_mode' => 'update', 'import_images' => false]);
            $check(!is_wp_error($importRes) && ($importRes['status'] ?? '') === 'updated', 'H12: update import without price columns succeeds.');
            $reloadedSimple = wc_get_product($simpleId);
            $check(
                (string) $reloadedSimple->get_regular_price('edit') === '88'
                && (string) $reloadedSimple->get_sale_price('edit') === '66',
                'H12: update import omitting regular_price/sale_price preserves stored prices.'
            );
        }
    }

    // H13: Post Editor one-shot the_editor_content filter escapes HTML entities when TinyMCE is disabled
    if (class_exists('Oyiso_Post_Editor')) {
        $editorSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/wp-optimize/gutenberg-editor/post-editor.php');
        $check(
            str_contains($editorSrc, "add_filter('the_editor_content'") && str_contains($editorSrc, "format_for_editor("),
            'H13: Oyiso_Post_Editor re-attaches one-shot format_for_editor escaping on #content.'
        );
    }

    // H15: lost_password CAPTCHA exempts WP Admin password reset calls
    if (class_exists('Oyiso_Registration_Captcha')) {
        $capSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/wp-optimize/security/registration-captcha.php');
        $check(
            str_contains($capSrc, "if (is_admin() && (!wp_doing_ajax() || current_user_can('edit_users')))"),
            'H15: lostpassword_post CAPTCHA skips authenticated WP Admin password reset actions.'
        );
    }

    // H20: AI Agent cross-protocol thoughtSignature isolation
    if (class_exists('Oyiso_Agent_Native_Model') && class_exists('WordPress\\AiClient\\Messages\\DTO\\MessagePart')) {
        $inputPartRef = new ReflectionMethod(Oyiso_Agent_Native_Model::class, 'inputPart');
        $inputPartRef->setAccessible(true);
        $meta = new WordPress\AiClient\Providers\Models\DTO\ModelMetadata('m', 'm', [], []);
        $prov = new WordPress\AiClient\Providers\DTO\ProviderMetadata('p', 'p', WordPress\AiClient\Providers\Enums\ProviderTypeEnum::cloud());
        $nativeModel = new Oyiso_Agent_Native_Model($meta, $prov, 'conn-1');

        $openaiReasoning = new WordPress\AiClient\Messages\DTO\MessagePart('', WordPress\AiClient\Messages\Enums\MessagePartChannelEnum::thought(), 'oyiso-openai-item:{"type":"reasoning","id":"r1"}');
        $check($inputPartRef->invoke($nativeModel, $openaiReasoning, false) === null, 'H20: Gemini drops foreign oyiso-openai-item reasoning part.');
        $check($inputPartRef->invoke($nativeModel, $openaiReasoning, true) === null, 'H20: Anthropic drops foreign oyiso-openai-item reasoning part.');

        $anthropicThought = new WordPress\AiClient\Messages\DTO\MessagePart('plan', WordPress\AiClient\Messages\Enums\MessagePartChannelEnum::thought(), Oyiso_Agent_Native_Model::ANTHROPIC_SIG . 'sig-ant');
        $check($inputPartRef->invoke($nativeModel, $anthropicThought, false) === null, 'H20: Gemini drops foreign Anthropic thinking signature part.');
        $antOut = $inputPartRef->invoke($nativeModel, $anthropicThought, true);
        $check(is_array($antOut) && ($antOut['signature'] ?? '') === 'sig-ant', 'H20: Anthropic unwraps its own prefixed signature cleanly.');

        $geminiCall = new WordPress\AiClient\Messages\DTO\MessagePart(new WordPress\AiClient\Tools\DTO\FunctionCall('c1', 'tool_a', ['x' => 1]), null, Oyiso_Agent_Native_Model::GEMINI_SIG . 'sig-gem');
        $gemOut = $inputPartRef->invoke($nativeModel, $geminiCall, false);
        $check(is_array($gemOut) && ($gemOut['thoughtSignature'] ?? '') === 'sig-gem', 'H20: Gemini unwraps its own prefixed tool thoughtSignature.');

        $openaiCallOnGemini = new WordPress\AiClient\Messages\DTO\MessagePart(new WordPress\AiClient\Tools\DTO\FunctionCall('c2', 'tool_b', ['y' => 2]), null, 'oyiso-openai-item:{"type":"function_call"}');
        $gemOutForeign = $inputPartRef->invoke($nativeModel, $openaiCallOnGemini, false);
        $check(is_array($gemOutForeign) && !isset($gemOutForeign['thoughtSignature']), 'H20: Gemini strips foreign oyiso-openai-item thoughtSignature from tool calls.');
    }

    // H19 & H21: AI Agent runner cancel response pairing & workflow awaiting_save confirm transition
    if (class_exists('Oyiso_Agent_Proposal_Workflow')) {
        $transRef = new ReflectionMethod(Oyiso_Agent_Proposal_Workflow::class, 'transition');
        $transRef->setAccessible(true);
        $state = ['phase' => 'awaiting_save', 'turn' => 1];
        $transRef->invokeArgs(null, [&$state, 'confirm']);
        $check($state['phase'] === 'confirmed', 'H21: workflow allows transitioning pending awaiting_save card to confirmed.');
    }
    $runnerSrc = (string) file_get_contents(dirname(__DIR__, 2) . '/src/ai-agent/runner.php');
    $check(
        str_contains($runnerSrc, '$cancelledInLoop') && str_contains($runnerSrc, "'agent_cancelled'"),
        'H19: AI runner emits paired FunctionResponse for unexecuted tool calls on mid-loop cancel.'
    );

    echo "High-priority audit regressions passed ({$checks} assertions).\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
    foreach ($createdPostIds as $pid) {
        if ($pid > 0) {
            wp_delete_post($pid, true);
        }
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
