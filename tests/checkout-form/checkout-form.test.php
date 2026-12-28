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

if (!class_exists(Oyiso_WC_Checkout_Form::class) || !class_exists('WooCommerce') || wp_using_ext_object_cache()) {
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

$originalTable = $wpdb->options;
$testTable = 'oyiso_cf_test_' . bin2hex(random_bytes(8));
$check($wpdb->query($wpdb->prepare('CREATE TEMPORARY TABLE %i LIKE %i', $testTable, $originalTable)) !== false, 'Could not create temporary options table.');
$wpdb->options = $testTable;
wp_cache_flush();

try {
    // 1. Migration from legacy v1 poland checkbox & early-2.0 countries list into universal core-field rules
    update_option('oyiso', ['oyiso_wc_poland_checkout_enabled' => true]);
    oyiso_wc_checkout_form_migrate_settings();
    $migratedV1 = get_option('oyiso', []);
    $check(!array_key_exists('oyiso_wc_checkout_form_countries', $migratedV1), 'v1 migration must not store deprecated countries option.');
    $check(($migratedV1['oyiso_wc_checkout_form_enabled'] ?? null) === true, 'v1 migration must auto-enable checkout form master switch.');
    $check(
        ($migratedV1['oyiso_wc_checkout_form_core_fields']['address_1']['split_house_number'] ?? false) === true
        && ($migratedV1['oyiso_wc_checkout_form_core_fields']['address_1']['split_countries'] ?? []) === ['PL']
        && ($migratedV1['oyiso_wc_checkout_form_core_fields']['postcode']['validate_format'] ?? false) === true
        && ($migratedV1['oyiso_wc_checkout_form_core_fields']['phone']['mode'] ?? '') === 'required'
        && ($migratedV1['oyiso_wc_checkout_form_core_fields']['phone']['validate_format'] ?? false) === true,
        'v1 migration must migrate Poland rules into address_1 split (PL), postcode validation, and phone required + validation.'
    );

    update_option('oyiso', ['oyiso_wc_checkout_form_countries' => ['PL']]);
    oyiso_wc_checkout_form_migrate_settings();
    $migratedV2 = get_option('oyiso', []);
    $check(($migratedV2['oyiso_wc_checkout_form_enabled'] ?? null) === true, 'v2 migration must auto-enable master switch when legacy countries had PL.');
    $check(!array_key_exists('oyiso_wc_checkout_form_countries', $migratedV2), 'v2 migration must remove deprecated countries option.');
    $check(
        ($migratedV2['oyiso_wc_checkout_form_core_fields']['address_1']['split_house_number'] ?? false) === true
        && ($migratedV2['oyiso_wc_checkout_form_core_fields']['address_1']['split_countries'] ?? []) === ['PL']
        && ($migratedV2['oyiso_wc_checkout_form_core_fields']['postcode']['validate_format'] ?? false) === true,
        'v2 migration must enable PL-scoped split_house_number and postcode validation from legacy PL country preset.'
    );

    update_option('oyiso', ['oyiso_wc_checkout_form_countries' => []]);
    oyiso_wc_checkout_form_migrate_settings();
    $migratedEmpty = get_option('oyiso', []);
    $check(!array_key_exists('oyiso_wc_checkout_form_enabled', $migratedEmpty), 'Empty config must stay disabled after migration.');
    $check(!array_key_exists('oyiso_wc_checkout_form_countries', $migratedEmpty), 'Empty legacy countries key must be cleaned up.');

    // 2. Master switch gating
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => false,
        'oyiso_wc_checkout_form_core_fields' => [
            'address_1' => ['mode' => 'default', 'label' => '', 'placeholder' => '', 'split_house_number' => true],
            'postcode' => ['mode' => 'default', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'company' => ['mode' => 'hidden', 'label' => '', 'placeholder' => ''],
        ],
    ]);
    $check(!Oyiso_WC_Checkout_Form::isEnabled(), 'Master switch false must disable module.');
    $check(!Oyiso_WC_Checkout_Form::isAddressSplitEnabled(), 'Master switch false must disable address split.');
    $check(!Oyiso_WC_Checkout_Form::isPostcodeValidationEnabled(), 'Master switch false must disable postcode validation.');
    $check(!Oyiso_WC_Checkout_Form::isPhoneValidationEnabled(), 'Master switch false must disable phone validation.');
    $check(!Oyiso_WC_Poland_Checkout::enabled(), 'Master switch false must disable legacy Poland facade.');
    $check(!Oyiso_WC_Checkout_Form::hasActiveCustomization(), 'Master switch false must report no active customization.');

    // 3. Core fields Classic + Blocks hooks & universal split-address / postcode rules
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'company' => ['mode' => 'hidden', 'label' => '', 'placeholder' => ''],
            'phone' => ['mode' => 'required', 'label' => 'Mobile', 'placeholder' => '+1 555 0100', 'validate_format' => true],
            'address_1' => ['mode' => 'default', 'label' => '', 'placeholder' => '', 'split_house_number' => true],
            'address_2' => ['mode' => 'optional', 'label' => 'Apt / Suite', 'placeholder' => 'Unit 4B'],
            'postcode' => ['mode' => 'default', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'order_comments' => ['mode' => 'hidden', 'label' => '', 'placeholder' => ''],
        ],
    ]);
    $check(Oyiso_WC_Checkout_Form::isAddressSplitEnabled(), 'Address split must be active when address_1.split_house_number=true.');
    $check(Oyiso_WC_Checkout_Form::isPostcodeValidationEnabled(), 'Postcode validation must be active when postcode.validate_format=true.');
    $check(Oyiso_WC_Poland_Checkout::enabled(), 'Legacy Poland facade must reflect active address split / postcode validation.');
    $check(Oyiso_WC_Checkout_Form::hasActiveCustomization(), 'Enabled module with rules must report active customization.');

    $check(get_option('woocommerce_checkout_company_field') === 'hidden', 'Company option filter must return hidden.');
    $check(get_option('woocommerce_checkout_phone_field') === 'required', 'Phone option filter must return required.');
    $check(get_option('woocommerce_checkout_address_2_field') === 'optional', 'Address 2 option filter must return optional.');

    $defaultAddr = Oyiso_WC_Checkout_Form::defaultAddressFields([
        'company' => ['label' => 'Company', 'required' => false],
        'address_2' => ['label' => 'Address 2', 'label_class' => ['screen-reader-text'], 'required' => false],
    ]);
    $check(($defaultAddr['company']['hidden'] ?? false) === true && ($defaultAddr['company']['required'] ?? true) === false, 'defaultAddressFields must hide company.');
    $check(($defaultAddr['address_2']['label'] ?? '') === 'Apt / Suite' && ($defaultAddr['address_2']['label_class'] ?? null) === [], 'defaultAddressFields must apply custom label and strip screen-reader-text.');

    // Country locales inherit universal core rules & split-address ordering/label across all countries
    $locales = apply_filters('woocommerce_get_country_locale', ['US' => [], 'PL' => [], 'AU' => []]);
    $check(($locales['US']['company']['hidden'] ?? false) === true, 'US locale must inherit hidden company.');
    $check(($locales['US']['phone']['label'] ?? '') === 'Mobile' && ($locales['US']['phone']['required'] ?? false) === true, 'US locale must inherit custom phone label & required.');
    $check(($locales['PL']['company']['hidden'] ?? false) === true, 'PL locale must inherit hidden company.');
    $check(($locales['PL']['phone']['label'] ?? '') === 'Mobile', 'PL locale must preserve general phone label.');
    $check(($locales['AU'][Oyiso_WC_Checkout_Form::STREET_FIELD]['priority'] ?? 0) === 40 && ($locales['AU'][Oyiso_WC_Checkout_Form::HOUSE_FIELD]['priority'] ?? 0) === 45, 'All country locales must receive split street/house field priorities when split_countries is empty.');
    $check(($locales['PL']['address_1']['label'] ?? '') === 'Street' && ($locales['PL']['address_1']['placeholder'] ?? '') === 'Street name', 'Split locale must patch address_1 label and placeholder to Street / Street name.');

    // Order notes hidden in Classic + Blocks
    $check(apply_filters('woocommerce_enable_order_notes_field', true) === false, 'Order notes filter must disable Classic notes when hidden.');
    $check(Oyiso_WC_Checkout_Form::filterOrderNoteBlock('<div>notes</div>') === '', 'Order note block filter must suppress block content when hidden.');
    $strippedBlock = Oyiso_WC_Checkout_Form::filterCheckoutBlock('<div class="a"><div data-block-name="woocommerce/checkout-order-note-block" class="wp-block-woocommerce-checkout-order-note-block"></div></div>');
    $check(!str_contains($strippedBlock, 'checkout-order-note-block'), 'Checkout block filter must strip order note placeholder when hidden.');

    // Order notes custom label & placeholder when shown
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'order_comments' => ['mode' => 'optional', 'label' => 'Delivery instructions', 'placeholder' => 'Gate code'],
        ],
    ]);
    $check(apply_filters('woocommerce_enable_order_notes_field', false) === true, 'Order notes optional mode must force notes enabled.');
    $classicNotes = Oyiso_WC_Checkout_Form::checkoutFields([
        'billing' => [],
        'shipping' => [],
        'order' => ['order_comments' => ['label' => 'Order notes', 'placeholder' => '']],
    ]);
    $check(($classicNotes['order']['order_comments']['label'] ?? '') === 'Delivery instructions', 'Classic order_comments must use custom label.');
    $check(($classicNotes['order']['order_comments']['placeholder'] ?? '') === 'Gate code', 'Classic order_comments must use custom placeholder.');

    // 3b. Universal international phone normalization & validation (all countries)
    $check(Oyiso_WC_Checkout_Form::normalizePhone('512 345 678', 'PL') === '+48512345678', 'PL local 9-digit phone must normalize to +48.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('481 234 567', 'PL') === '+48481234567', 'PL local 9-digit number starting with 48 must still prepend +48.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('48 512 345 678', 'PL') === '+48512345678', 'PL 11-digit phone with 48 prefix must normalize to +48.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('0412 345 678', 'AU') === '+61412345678', 'AU local 04xx phone must strip trunk 0 and prepend +61.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+61 (0)412 345 678', 'AU') === '+61412345678', 'AU +61 (0) phone must strip redundant trunk 0.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('601 123 456', 'CZ') === '+420601123456', 'CZ local phone must normalize to +420.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('06 20 123 4567', 'HU') === '+36201234567', 'HU local 06 phone must strip trunk 06 and prepend +36.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('0712 345 678', 'RO') === '+40712345678', 'RO local 07xx phone must strip trunk 0 and prepend +40.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('(555) 234-5678', 'US') === '+15552345678', 'US 10-digit phone must normalize to +1.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('1-555-234-5678', 'US') === '+15552345678', 'US 11-digit phone with leading 1 must normalize to +1.');
    $check(Oyiso_WC_Checkout_Form::isValidPhone('0412 345 678', 'AU'), 'Valid AU mobile must pass.');
    $check(!Oyiso_WC_Checkout_Form::isValidPhone('0412 345 67', 'AU'), 'Too-short AU mobile must fail.');
    $check(Oyiso_WC_Checkout_Form::isValidPhone('+49 170 1234567', 'PL'), 'Cross-border E.164 phone must pass when shipping to PL.');
    $check(!Oyiso_WC_Checkout_Form::isValidPhone('51234', 'PL'), 'Too-short PL number must fail.');
    $check(!Oyiso_WC_Checkout_Form::isValidPhone('abc123456', 'PL'), 'Alphabetic phone must fail.');
    $check(Oyiso_WC_Checkout_Form::isValidPhone('+679 9123456', 'FJ') && Oyiso_WC_Checkout_Form::isValidPhone('9123456', 'FJ') && !Oyiso_WC_Checkout_Form::isValidPhone('123', 'FJ'), 'Unlisted country must validate via E.164 or 7-15 digits.');

    // Local phone format normalization, examples, and validation
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+48 512 345 678', 'PL', 'local') === '512345678', 'PL local format must strip +48.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('481 234 567', 'PL', 'local') === '481234567', 'PL 9-digit number starting with 48 must stay 9 digits in local format.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+61 412 345 678', 'AU', 'local') === '0412345678', 'AU local format must convert +61 to 04xx.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+36 20 123 4567', 'HU', 'local') === '06201234567', 'HU local format must convert +36 to 06xx.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+40 712 345 678', 'RO', 'local') === '0712345678', 'RO local format must convert +40 to 07xx.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+420 601 123 456', 'CZ', 'local') === '601123456', 'CZ local format must strip +420.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+1 (555) 234-5678', 'US', 'local') === '5552345678', 'US local format must output 10 digits without leading 1.');
    $check(Oyiso_WC_Checkout_Form::normalizePhone('+86 138 0013 8000', 'CN', 'local') === '13800138000', 'CN local format must output 11 digits without leading 0.');
    $check(Oyiso_WC_Checkout_Form::isValidPhone('+48 512 345 678', 'PL', 'local') && Oyiso_WC_Checkout_Form::isValidPhone('512 345 678', 'PL', 'local'), 'PL local validation must accept both local and +48 input.');
    $check(!Oyiso_WC_Checkout_Form::isValidPhone('+49 170 1234567', 'PL', 'local'), 'PL local validation must reject foreign country code.');
    $check(Oyiso_WC_Checkout_Form::isValidPhone('+61 412 345 678', 'AU', 'local') && !Oyiso_WC_Checkout_Form::isValidPhone('0412 345 67', 'AU', 'local'), 'AU local validation must enforce 9 national digits.');
    $check(Oyiso_WC_Checkout_Form::phoneExampleForCountry('PL', 'local') === '512 345 678', 'PL local example must be 512 345 678.');
    $check(Oyiso_WC_Checkout_Form::phoneExampleForCountry('AU', 'local') === '0412 345 678', 'AU local example must be 0412 345 678.');
    $check(Oyiso_WC_Checkout_Form::phoneExampleForCountry('HU', 'local') === '06 20 123 4567', 'HU local example must be 06 20 123 4567.');

    // Classic checkout local phone mode
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true, 'phone_format' => 'local'],
        ],
    ]);
    $check(Oyiso_WC_Checkout_Form::getPhoneFormat() === 'local', 'getPhoneFormat must return local when configured.');
    $_POST['billing_country'] = 'PL';
    $classicLocalPhone = Oyiso_WC_Checkout_Form::checkoutFields([
        'billing' => ['billing_phone' => ['label' => 'Phone', 'placeholder' => '']],
        'shipping' => [],
        'order' => [],
    ]);
    unset($_POST['billing_country']);
    $check(($classicLocalPhone['billing']['billing_phone']['placeholder'] ?? '') === '512 345 678', 'Phone validation must auto-fill local country placeholder when custom placeholder is empty.');

    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => 'Custom phone hint', 'validate_format' => true, 'phone_format' => 'local'],
        ],
    ]);
    $_POST['billing_country'] = 'PL';
    $classicCustomPhone = Oyiso_WC_Checkout_Form::checkoutFields([
        'billing' => ['billing_phone' => ['label' => 'Phone', 'placeholder' => '']],
        'shipping' => [],
        'order' => [],
    ]);
    unset($_POST['billing_country']);
    $check(($classicCustomPhone['billing']['billing_phone']['placeholder'] ?? '') === 'Custom phone hint', 'Custom phone placeholder must override auto-placeholder.');

    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true, 'phone_format' => 'local'],
        ],
    ]);
    $postedLocal = Oyiso_WC_Checkout_Form::normalizeClassicPostedData(['billing_country' => 'PL', 'billing_phone' => '+48 512 345 678']);
    $check($postedLocal['billing_phone'] === '512345678', 'Classic checkout local mode must normalize +48 phone to 9 local digits.');
    $localForeignErr = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicRules(['billing_country' => 'PL', 'billing_phone' => '+49 170 1234567'], $localForeignErr);
    $check(in_array('billing_phone_validation', $localForeignErr->get_error_codes(), true), 'Classic checkout local mode must reject foreign phone.');

    // Classic phone normalization & validation gated by phone.validate_format
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true],
        ],
    ]);
    $check(Oyiso_WC_Checkout_Form::isPhoneValidationEnabled(), 'Phone format validation must be active when phone.validate_format=true.');
    $postedPhone = Oyiso_WC_Checkout_Form::normalizeClassicPostedPhone([
        'billing_country' => 'AU',
        'billing_phone' => '0412 345 678',
    ]);
    $check($postedPhone['billing_phone'] === '+61412345678', 'Classic posted phone must normalize for AU.');
    $phoneErr = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicPhone(['billing_country' => 'CZ', 'billing_phone' => '12345'], $phoneErr);
    $check(in_array('billing_phone_validation', $phoneErr->get_error_codes(), true), 'Classic phone validation must reject invalid CZ phone.');
    $phoneOk = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicPhone(['billing_country' => 'CZ', 'billing_phone' => '601 123 456'], $phoneOk);
    $check(!$phoneOk->has_errors(), 'Classic phone validation must accept valid CZ phone.');

    // Hidden phone/postcode must suppress format validation
    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'phone' => ['mode' => 'hidden', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'postcode' => ['mode' => 'hidden', 'label' => '', 'placeholder' => '', 'validate_format' => true],
        ],
    ]);
    $check(!Oyiso_WC_Checkout_Form::isPhoneValidationEnabled(), 'Hidden phone must disable phone format validation.');
    $check(!Oyiso_WC_Checkout_Form::isPostcodeValidationEnabled(), 'Hidden postcode must disable postcode format validation.');

    // 3c. Universal international postcode normalization & validation + split address Classic & Blocks
    $check(Oyiso_WC_Checkout_Form::normalizePostcode('00001', 'PL') === '00-001', 'PL 5-digit postcode must format to XX-XXX.');
    $check(Oyiso_WC_Checkout_Form::normalizePostcode('11000', 'CZ') === '110 00', 'CZ 5-digit postcode must format to XXX XX.');
    $check(Oyiso_WC_Checkout_Form::normalizePostcode('1012ab', 'NL') === '1012 AB', 'NL postcode must format to 1234 AB.');
    $check(Oyiso_WC_Checkout_Form::normalizePostcode('sw1a1aa', 'GB') === 'SW1A 1AA', 'GB postcode must format to SW1A 1AA.');
    $check(Oyiso_WC_Checkout_Form::isValidPostcode('2000', 'AU') && !Oyiso_WC_Checkout_Form::isValidPostcode('200', 'AU'), 'AU 4-digit postcode must be validated (补齐 WC 缺失校验).');
    $check(Oyiso_WC_Checkout_Form::isValidPostcode('010011', 'RO') && !Oyiso_WC_Checkout_Form::isValidPostcode('1234', 'RO'), 'RO 6-digit postcode must be validated (补齐 WC 缺失校验).');
    $check(Oyiso_WC_Checkout_Form::isValidPostcode('00001', 'PL') && !Oyiso_WC_Checkout_Form::isValidPostcode('1234', 'PL'), 'PL postcode validation must accept 00001 and reject 1234.');
    $check(Oyiso_WC_Checkout_Form::isValidPostcode('90210', 'US') && Oyiso_WC_Checkout_Form::isValidPostcode('90210-1234', 'US'), 'US 5-digit and ZIP+4 must pass.');

    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'address_1' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'split_house_number' => true, 'split_countries' => ['PL', 'DE']],
            'postcode' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'phone' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true],
        ],
    ]);
    $check(Oyiso_WC_Checkout_Form::isAddressSplitForCountry('PL') && Oyiso_WC_Checkout_Form::isAddressSplitForCountry('DE'), 'Country-scoped split must match PL and DE.');
    $check(!Oyiso_WC_Checkout_Form::isAddressSplitForCountry('AU') && !Oyiso_WC_Checkout_Form::isAddressSplitForCountry('US'), 'Country-scoped split must not match AU or US.');

    // Turning split_house_number off must disable runtime splitting & active customization while retaining split_countries
    $retainedSplit = Oyiso_WC_Checkout_Form::sanitizeCoreFields([
        'address_1' => ['mode' => 'default', 'label' => '', 'placeholder' => '', 'split_house_number' => false, 'split_countries' => ['PL', 'DE']],
    ]);
    $check(($retainedSplit['address_1']['split_countries'] ?? []) === ['PL', 'DE'] && empty($retainedSplit['address_1']['split_house_number']), 'Disabling split_house_number must retain saved split_countries.');
    $inactiveOpts = ['oyiso_wc_checkout_form_enabled' => true, 'oyiso_wc_checkout_form_core_fields' => $retainedSplit];
    $check(!Oyiso_WC_Checkout_Form::isAddressSplitEnabled($inactiveOpts) && !Oyiso_WC_Checkout_Form::hasActiveCustomization($inactiveOpts), 'Retained split_countries alone must stay inactive when split_house_number is off.');

    $scopedLocales = apply_filters('woocommerce_get_country_locale', ['US' => [], 'PL' => []]);
    $check(($scopedLocales['PL']['address_1']['label'] ?? '') === 'Street', 'PL must receive Street label when in split_countries.');
    $check(!isset($scopedLocales['US']['address_1']['label']), 'US must keep default WC Street address label when outside split_countries.');

    $_POST['billing_country'] = 'PL';
    $_POST['shipping_country'] = 'AU';
    $classicSplit = Oyiso_WC_Checkout_Form::checkoutFields([
        'billing' => [
            'billing_address_1' => ['label' => 'Street address', 'class' => ['form-row-wide', 'address-field'], 'required' => true],
            'billing_address_2' => ['label' => 'Apt', 'class' => ['form-row-wide', 'address-field'], 'required' => false],
        ],
        'shipping' => [
            'shipping_address_1' => ['label' => 'Street address', 'class' => ['form-row-wide', 'address-field'], 'required' => true],
            'shipping_address_2' => ['label' => 'Apt', 'class' => ['form-row-wide', 'address-field'], 'required' => false],
        ],
        'order' => [],
    ]);
    unset($_POST['billing_country'], $_POST['shipping_country']);
    $check(in_array('form-row-first', $classicSplit['billing']['billing_address_1']['class'], true), 'PL billing_address_1 must use form-row-first.');
    $check(in_array('form-row-last', $classicSplit['billing']['billing_oyiso_house_number']['class'], true) && !in_array('oyiso-cf-hidden', $classicSplit['billing']['billing_oyiso_house_number']['class'], true), 'PL house number must pair on right (form-row-last) and be visible.');
    $check(in_array('form-row-wide', $classicSplit['billing']['billing_address_2']['class'], true), 'billing_address_2 must stay form-row-wide untouched.');
    $check(in_array('form-row-wide', $classicSplit['shipping']['shipping_address_1']['class'], true) && in_array('oyiso-cf-hidden', $classicSplit['shipping']['shipping_oyiso_house_number']['class'], true) && $classicSplit['shipping']['shipping_oyiso_house_number']['required'] === false, 'Non-split AU shipping must keep wide address_1 and hide/unrequire house number.');

    $postedSplit = Oyiso_WC_Checkout_Form::normalizeClassicPostedData([
        'billing_country' => 'PL',
        'billing_address_1' => 'Marszałkowska',
        'billing_oyiso_house_number' => '11A',
        'billing_postcode' => '00001',
        'billing_phone' => '512 345 678',
        'shipping_country' => 'AU',
        'shipping_address_1' => '12A George St',
        'shipping_oyiso_house_number' => '99',
    ]);
    $check($postedSplit['billing_address_1'] === 'Marszałkowska 11A', 'Classic split address must merge street and house number into address_1 for PL.');
    $check($postedSplit['shipping_address_1'] === '12A George St', 'Non-split AU address_1 must not be merged with house number.');
    $check($postedSplit['billing_postcode'] === '00-001', 'Classic posted data must normalize PL postcode.');
    $check($postedSplit['billing_phone'] === '+48512345678', 'Classic posted data must normalize PL phone.');

    $splitErr = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicRules([
        'billing_country' => 'PL',
        'billing_oyiso_street' => '',
        'billing_oyiso_house_number' => 'ABC',
        'billing_postcode' => '123',
        'billing_phone' => '123',
    ], $splitErr);
    $check(in_array('billing_address_1_required', $splitErr->get_error_codes(), true), 'Missing street name must fail Classic split validation for PL.');
    $check(in_array('billing_oyiso_house_number_validation', $splitErr->get_error_codes(), true), 'Invalid house number must fail Classic split validation for PL.');
    $check(in_array('billing_postcode_validation', $splitErr->get_error_codes(), true), 'Invalid PL postcode must fail Classic postcode validation.');
    $check(in_array('billing_phone_validation', $splitErr->get_error_codes(), true), 'Invalid PL phone must fail Classic phone validation.');

    // AU outside split_countries should still validate AU postcode & phone, but NOT require house number
    $auErr = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicRules([
        'billing_country' => 'AU',
        'billing_address_1' => '12A George St',
        'billing_oyiso_house_number' => '',
        'billing_postcode' => '200',
        'billing_phone' => '0412 345 678',
    ], $auErr);
    $check(!in_array('billing_oyiso_house_number_required', $auErr->get_error_codes(), true), 'AU outside split_countries must not require house number.');
    $check(in_array('billing_postcode_validation', $auErr->get_error_codes(), true), 'AU must still validate AU postcode format.');

    $splitOrder = new WC_Order();
    $splitOrder->set_billing_address_1($postedSplit['billing_address_1']);
    Oyiso_WC_Checkout_Form::saveClassicFields($splitOrder, $postedSplit);
    $check(
        $splitOrder->get_meta('_wc_billing/oyiso-checkout/street', true) === 'Marszałkowska'
        && $splitOrder->get_meta('_wc_billing/oyiso-checkout/house-number', true) === '11A',
        'saveClassicFields must persist split street and house number meta.'
    );
    $check(Oyiso_WC_Checkout_Form::addressParts($splitOrder, 'billing') === ['street' => 'Marszałkowska', 'house' => '11A'], 'addressParts must read saved street and house meta.');

    $regexOrder = new WC_Order();
    $regexOrder->set_billing_address_1('George Street 42B');
    $check(Oyiso_WC_Checkout_Form::addressParts($regexOrder, 'billing') === ['street' => 'George Street', 'house' => '42B'], 'addressParts must split existing address_1 when meta is absent.');

    Oyiso_WC_Checkout_Form::registerBlockAddressSplitFields();
    if (class_exists('Automattic\\WooCommerce\\Blocks\\Package') && class_exists('Automattic\\WooCommerce\\Blocks\\Domain\\Services\\CheckoutFields')) {
        $wcFieldsSplit = Automattic\WooCommerce\Blocks\Package::container()->get(Automattic\WooCommerce\Blocks\Domain\Services\CheckoutFields::class);
        $regSplit = $wcFieldsSplit->get_additional_fields();
        $check(isset($regSplit[Oyiso_WC_Checkout_Form::STREET_FIELD]) && isset($regSplit[Oyiso_WC_Checkout_Form::HOUSE_FIELD]), 'Blocks API must register universal street and house-number fields when split is enabled.');
    }

    // 4. Custom fields validation, sanitization, Classic Checkout & Blocks API
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([['label' => '', 'key' => 'x', 'type' => 'text']]) !== '', 'Empty label must fail validation.');
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([['label' => 'Street', 'key' => 'street', 'type' => 'text']]) !== '', 'Reserved key street must fail validation.');
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([['label' => 'House', 'key' => 'house-number', 'type' => 'text']]) !== '', 'Reserved key house-number must fail validation.');
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([
        ['label' => 'One', 'key' => 'dup', 'type' => 'text'],
        ['label' => 'Two', 'key' => 'dup', 'type' => 'text'],
    ]) !== '', 'Duplicate custom keys must fail validation.');
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([
        ['label' => 'Wrap', 'key' => 'wrap', 'type' => 'select', 'options' => ''],
    ]) !== '', 'Select field without options must fail validation.');
    $check(Oyiso_WC_Checkout_Form::validateCustomFields([
        ['label' => 'Wrap', 'key' => 'wrap', 'type' => 'select', 'options' => "std|Standard\ngift|Gift"],
    ]) === '', 'Valid select custom field must pass validation.');

    $sanitizedCustom = Oyiso_WC_Checkout_Form::sanitizeCustomFields([
        [
            'key' => 'vat_id',
            'label' => 'VAT ID',
            'type' => 'text',
            'location' => 'contact',
            'required' => true,
            'enabled' => true,
            'placeholder' => 'PL1234567890',
        ],
        [
            'key' => 'delivery_slot',
            'label' => 'Delivery Slot',
            'type' => 'select',
            'location' => 'order',
            'required' => true,
            'enabled' => true,
            'placeholder' => 'Choose a slot',
            'options' => "am|Morning\npm|Afternoon",
        ],
        [
            'key' => 'door_code',
            'label' => 'Door Code',
            'type' => 'text',
            'location' => 'address',
            'required' => false,
            'enabled' => true,
        ],
        [
            'key' => 'age_ok',
            'label' => 'Confirm 18+',
            'type' => 'checkbox',
            'location' => 'order',
            'required' => true,
            'enabled' => true,
        ],
        [
            'key' => 'disabled_field',
            'label' => 'Disabled',
            'type' => 'text',
            'location' => 'order',
            'enabled' => false,
        ],
    ]);
    $check(count($sanitizedCustom) === 5, 'Sanitizer must preserve valid custom fields.');
    $check($sanitizedCustom[1]['options'] === [
        ['value' => 'am', 'label' => 'Morning'],
        ['value' => 'pm', 'label' => 'Afternoon'],
    ], 'Sanitizer must parse pipe-delimited select options.');

    update_option('oyiso', [
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_custom_fields' => $sanitizedCustom,
    ]);
    $check(count(Oyiso_WC_Checkout_Form::getActiveCustomFields()) === 4, 'Disabled custom field must be excluded from active fields.');

    $classicWithCustom = Oyiso_WC_Checkout_Form::checkoutFields([
        'billing' => ['billing_email' => ['type' => 'email']],
        'shipping' => ['shipping_city' => ['type' => 'text']],
        'order' => [],
    ]);
    $check(isset($classicWithCustom['billing']['oyiso_cf_vat_id']), 'Contact custom field must attach to billing.');
    $check(isset($classicWithCustom['order']['oyiso_cf_delivery_slot']), 'Order custom field must attach to order.');
    $check(isset($classicWithCustom['order']['oyiso_cf_age_ok']), 'Checkbox custom field must attach to order.');
    $check(isset($classicWithCustom['billing']['billing_oyiso_cf_door_code']) && isset($classicWithCustom['shipping']['shipping_oyiso_cf_door_code']), 'Address custom field must attach to both billing and shipping.');
    $check(!isset($classicWithCustom['order']['oyiso_cf_disabled_field']), 'Disabled custom field must not render in Classic checkout.');

    // Classic validation
    $errInvalid = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicCustomFields([
        'oyiso_cf_vat_id' => '',
        'oyiso_cf_delivery_slot' => 'spoofed',
        'oyiso_cf_age_ok' => '0',
    ], $errInvalid);
    $check(in_array('oyiso_cf_vat_id_required', $errInvalid->get_error_codes(), true), 'Required text custom field must error when empty.');
    $check(in_array('oyiso_cf_delivery_slot_validation', $errInvalid->get_error_codes(), true), 'Select custom field must reject invalid option.');
    $check(in_array('oyiso_cf_age_ok_required', $errInvalid->get_error_codes(), true), 'Required checkbox custom field must error when unchecked.');

    $errValid = new WP_Error();
    Oyiso_WC_Checkout_Form::validateClassicCustomFields([
        'oyiso_cf_vat_id' => 'PL1234567890',
        'oyiso_cf_delivery_slot' => 'am',
        'oyiso_cf_age_ok' => '1',
        'billing_oyiso_cf_door_code' => '1234',
    ], $errValid);
    $check(!$errValid->has_errors(), 'Valid Classic custom field submission must pass validation.');

    // Classic persistence using unified Blocks meta keys
    $order = new WC_Order();
    Oyiso_WC_Checkout_Form::saveClassicCustomFields($order, [
        'oyiso_cf_vat_id' => 'PL1234567890',
        'oyiso_cf_delivery_slot' => 'am',
        'oyiso_cf_age_ok' => '1',
        'billing_oyiso_cf_door_code' => '1234',
        'shipping_oyiso_cf_door_code' => '9999',
        'ship_to_different_address' => 1,
    ]);
    $check($order->get_meta('_wc_other/oyiso-checkout/vat_id', true) === 'PL1234567890', 'Contact custom field must persist to _wc_other/oyiso-checkout/{key}.');
    $check($order->get_meta('_wc_other/oyiso-checkout/delivery_slot', true) === 'am', 'Order custom field must persist to _wc_other/oyiso-checkout/{key}.');
    $check($order->get_meta('_wc_other/oyiso-checkout/age_ok', true) === '1', 'Checkbox custom field must persist as "1".');
    $check($order->get_meta('_wc_billing/oyiso-checkout/door_code', true) === '1234', 'Billing address custom field must persist to _wc_billing/oyiso-checkout/{key}.');
    $check($order->get_meta('_wc_shipping/oyiso-checkout/door_code', true) === '9999', 'Shipping address custom field must persist to _wc_shipping/oyiso-checkout/{key}.');

    // WooCommerce Blocks Additional Fields live registration
    Oyiso_WC_Checkout_Form::registerBlockCustomFields();
    if (class_exists('Automattic\\WooCommerce\\Blocks\\Package') && class_exists('Automattic\\WooCommerce\\Blocks\\Domain\\Services\\CheckoutFields')) {
        $wcFields = Automattic\WooCommerce\Blocks\Package::container()->get(Automattic\WooCommerce\Blocks\Domain\Services\CheckoutFields::class);
        $registered = $wcFields->get_additional_fields();
        $check(isset($registered['oyiso-checkout/vat_id']) && $registered['oyiso-checkout/vat_id']['location'] === 'contact', 'Blocks API must register contact custom field.');
        $check(isset($registered['oyiso-checkout/delivery_slot']) && $registered['oyiso-checkout/delivery_slot']['type'] === 'select', 'Blocks API must register select custom field.');
        $check(isset($registered['oyiso-checkout/door_code']) && $registered['oyiso-checkout/door_code']['location'] === 'address', 'Blocks API must register address custom field.');
        $check(isset($registered['oyiso-checkout/age_ok']) && $registered['oyiso-checkout/age_ok']['type'] === 'checkbox', 'Blocks API must register checkbox custom field.');
        $check(!isset($registered['oyiso-checkout/disabled_field']), 'Blocks API must not register disabled custom field.');
    }

    // 5. Checkout input protection covers custom fields in both Classic & Store API
    $protErrors = new WP_Error();
    Oyiso_WC_Checkout_Protection::validateClassic(['oyiso_cf_vat_id' => '<script>alert(1)</script>'], $protErrors);
    $check($protErrors->has_errors(), 'Checkout protection must reject script injection in Classic custom field.');

    $storeReq = new WP_REST_Request('POST', '/wc/store/v1/checkout');
    $storeReq->set_param('additional_fields', ['oyiso-checkout/vat_id' => '<img src=x onerror=alert(1)>']);
    $storeResult = Oyiso_WC_Checkout_Protection::validateStoreApi(null, rest_get_server(), $storeReq);
    $check(is_wp_error($storeResult), 'Checkout protection must reject markup injection in Store API custom additional_fields.');

    $storeNoteReq = new WP_REST_Request('POST', '/wc/store/v1/checkout');
    $storeNoteReq->set_param('customer_note', '<script>alert(1)</script>');
    $storeNoteResult = Oyiso_WC_Checkout_Protection::validateStoreApi(null, rest_get_server(), $storeNoteReq);
    $check(is_wp_error($storeNoteResult), 'Checkout protection must reject markup injection in Store API customer_note.');

    // 6. Settings REST API GET & PATCH validation
    wp_set_current_user($adminId);
    update_option('oyiso', ['oyiso_rest_api_enabled' => '1']);
    $patch = static function (array $payload): WP_REST_Response {
        $req = new WP_REST_Request('PATCH', '/oyiso/v1/settings');
        $req->set_header('Content-Type', 'application/json');
        $req->set_body(json_encode($payload, JSON_THROW_ON_ERROR));
        return rest_do_request($req);
    };

    $badCore = $patch(['oyiso_wc_checkout_form_core_fields' => ['nonexistent' => ['mode' => 'hidden']]]);
    $check($badCore->get_status() === 400, 'REST PATCH must reject unknown core checkout field.');

    $badMode = $patch(['oyiso_wc_checkout_form_core_fields' => ['first_name' => ['mode' => 'hidden']]]);
    $check($badMode->get_status() === 400, 'REST PATCH must reject hiding non-hideable first_name.');

    $badValidateField = $patch(['oyiso_wc_checkout_form_core_fields' => ['company' => ['mode' => 'optional', 'validate_format' => true]]]);
    $check($badValidateField->get_status() === 400, 'REST PATCH must reject validate_format on unsupported core fields.');

    $badValidateType = $patch(['oyiso_wc_checkout_form_core_fields' => ['phone' => ['mode' => 'required', 'validate_format' => 'yes']]]);
    $check($badValidateType->get_status() === 400, 'REST PATCH must reject non-boolean validate_format on phone.');

    $badPhoneFormatField = $patch(['oyiso_wc_checkout_form_core_fields' => ['postcode' => ['mode' => 'required', 'phone_format' => 'local']]]);
    $check($badPhoneFormatField->get_status() === 400, 'REST PATCH must reject phone_format on non-phone core fields.');

    $badPhoneFormatVal = $patch(['oyiso_wc_checkout_form_core_fields' => ['phone' => ['mode' => 'required', 'phone_format' => 'e164']]]);
    $check($badPhoneFormatVal->get_status() === 400, 'REST PATCH must reject invalid phone_format value.');

    $badSplitField = $patch(['oyiso_wc_checkout_form_core_fields' => ['company' => ['mode' => 'optional', 'split_house_number' => true]]]);
    $check($badSplitField->get_status() === 400, 'REST PATCH must reject split_house_number on non-address_1 core fields.');

    $badSplitType = $patch(['oyiso_wc_checkout_form_core_fields' => ['address_1' => ['mode' => 'required', 'split_house_number' => 'yes']]]);
    $check($badSplitType->get_status() === 400, 'REST PATCH must reject non-boolean split_house_number on address_1.');

    $badSplitCountriesField = $patch(['oyiso_wc_checkout_form_core_fields' => ['company' => ['mode' => 'optional', 'split_countries' => ['PL']]]]);
    $check($badSplitCountriesField->get_status() === 400, 'REST PATCH must reject split_countries on non-address_1 core fields.');

    $badSplitCountriesVal = $patch(['oyiso_wc_checkout_form_core_fields' => ['address_1' => ['mode' => 'required', 'split_house_number' => true, 'split_countries' => ['POL']]]]);
    $check($badSplitCountriesVal->get_status() === 400, 'REST PATCH must reject invalid ISO-2 code in split_countries.');

    $badLegacyCountries = $patch(['oyiso_wc_checkout_form_countries' => ['PL']]);
    $check($badLegacyCountries->get_status() === 400, 'REST PATCH must reject removed oyiso_wc_checkout_form_countries field.');

    $badCustom = $patch(['oyiso_wc_checkout_form_custom_fields' => [['label' => 'Bad', 'key' => 'street', 'type' => 'text']]]);
    $check($badCustom->get_status() === 400, 'REST PATCH must reject reserved custom field key.');

    $badSelect = $patch(['oyiso_wc_checkout_form_custom_fields' => [['label' => 'Empty', 'key' => 'empty_sel', 'type' => 'select', 'options' => []]]]);
    $check($badSelect->get_status() === 400, 'REST PATCH must reject select custom field without options.');

    $goodPatch = $patch([
        'oyiso_wc_checkout_form_enabled' => true,
        'oyiso_wc_checkout_form_core_fields' => [
            'company' => ['mode' => 'hidden', 'label' => '', 'placeholder' => ''],
            'address_1' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'split_house_number' => true, 'split_countries' => ['pl', 'de']],
            'postcode' => ['mode' => 'required', 'label' => '', 'placeholder' => '', 'validate_format' => true],
            'phone' => ['mode' => 'required', 'label' => 'Phone Number', 'placeholder' => '+48...', 'validate_format' => true, 'phone_format' => 'local'],
        ],
        'oyiso_wc_checkout_form_custom_fields' => [
            [
                'key' => 'vat_no',
                'label' => 'VAT Number',
                'type' => 'text',
                'location' => 'order',
                'required' => false,
                'enabled' => true,
                'placeholder' => 'EU VAT',
                'show_in_order_confirmation' => true,
            ],
        ],
    ]);
    $check($goodPatch->get_status() === 200, 'REST PATCH must accept valid checkout form customization payload.');
    $savedData = $goodPatch->get_data();
    $check($savedData['oyiso_wc_checkout_form_enabled'] === true, 'REST response must return enabled=true.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['company']['mode'] ?? '') === 'hidden', 'REST response must return saved core field rule.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['address_1']['split_house_number'] ?? false) === true, 'REST response must return saved address_1.split_house_number.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['address_1']['split_countries'] ?? []) === ['PL', 'DE'], 'REST response must normalize and return address_1.split_countries.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['postcode']['validate_format'] ?? false) === true, 'REST response must return saved postcode.validate_format.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['phone']['validate_format'] ?? false) === true, 'REST response must return saved phone.validate_format.');
    $check(($savedData['oyiso_wc_checkout_form_core_fields']['phone']['phone_format'] ?? '') === 'local', 'REST response must return saved phone.phone_format.');
    $check(($savedData['oyiso_wc_checkout_form_custom_fields'][0]['key'] ?? '') === 'vat_no', 'REST response must return saved custom field.');
    $check(!array_key_exists('oyiso_wc_checkout_form_countries', $savedData), 'REST response must not expose removed countries field.');

    echo "OK ({$checks} checks passed)\n";
} finally {
    $wpdb->options = $originalTable;
    $wpdb->query($wpdb->prepare('DROP TEMPORARY TABLE IF EXISTS %i', $testTable));
    wp_cache_flush();
}
