<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Checkout_Form')) {
    final class Oyiso_WC_Checkout_Form
    {
        public const OPTION_ENABLED = 'oyiso_wc_checkout_form_enabled';
        public const OPTION_CORE_FIELDS = 'oyiso_wc_checkout_form_core_fields';
        public const OPTION_CUSTOM_FIELDS = 'oyiso_wc_checkout_form_custom_fields';
        public const OPTION_COUNTRIES = 'oyiso_wc_checkout_form_countries';

        public const FIELD_NAMESPACE = 'oyiso-checkout';
        public const MAX_CUSTOM_FIELDS = 20;
        public const MAX_SELECT_OPTIONS = 50;
        public const MAX_TEXT_VALUE_LENGTH = 500;

        /** Reserved keys under oyiso-checkout/* used by country presets. */
        private const RESERVED_KEYS = ['street', 'house-number'];

        /** @var list<string> */
        private const ALLOWED_CUSTOM_TYPES = ['text', 'select', 'checkbox'];

        /** @var list<string> */
        private const ALLOWED_CUSTOM_LOCATIONS = ['order', 'contact', 'address'];

        /** @var array<string, bool> Guard against re-entrant pre_option calls. */
        private static array $readingPreOption = [];

        public static function init(): void
        {
            if (!class_exists('WooCommerce')) {
                return;
            }
            add_filter('pre_option_woocommerce_checkout_company_field', [__CLASS__, 'filterCompanyOption']);
            add_filter('pre_option_woocommerce_checkout_address_2_field', [__CLASS__, 'filterAddress2Option']);
            add_filter('pre_option_woocommerce_checkout_phone_field', [__CLASS__, 'filterPhoneOption']);

            add_filter('woocommerce_default_address_fields', [__CLASS__, 'defaultAddressFields'], 20);
            add_filter('woocommerce_get_country_locale_default', [__CLASS__, 'defaultCountryLocale'], 20);
            add_filter('woocommerce_get_country_locale', [__CLASS__, 'countryLocale'], 20);
            add_filter('woocommerce_checkout_fields', [__CLASS__, 'checkoutFields'], 20);
            add_filter('woocommerce_enable_order_notes_field', [__CLASS__, 'enableOrderNotes'], 20);

            add_filter('render_block_woocommerce/checkout-order-note-block', [__CLASS__, 'filterOrderNoteBlock'], 20);
            add_filter('render_block_woocommerce/checkout', [__CLASS__, 'filterCheckoutBlock'], 20);

            add_action('woocommerce_init', [__CLASS__, 'registerBlockCustomFields'], 20);
            add_filter('woocommerce_checkout_get_value', [__CLASS__, 'checkoutValue'], 25, 2);
            add_filter('woocommerce_checkout_posted_data', [__CLASS__, 'normalizeClassicPostedPhone'], 20);
            add_action('woocommerce_after_checkout_validation', [__CLASS__, 'validateClassicPhone'], 20, 2);
            add_action('woocommerce_after_checkout_validation', [__CLASS__, 'validateClassicCustomFields'], 25, 2);
            add_action('woocommerce_checkout_create_order', [__CLASS__, 'saveClassicCustomFields'], 10, 2);
            add_action('woocommerce_checkout_update_customer', [__CLASS__, 'saveClassicCustomFields'], 10, 2);
            add_action('woocommerce_store_api_cart_update_customer_from_request', [__CLASS__, 'handleStoreCustomerPhone'], 10, 2);
            add_action('woocommerce_store_api_checkout_update_customer_from_request', [__CLASS__, 'handleStoreCustomerPhone'], 10, 2);
            add_action('woocommerce_store_api_checkout_update_order_from_request', [__CLASS__, 'handleStoreOrderPhone'], 10, 2);
            add_action('wp_enqueue_scripts', [__CLASS__, 'enqueueFrontendAssets'], 30);
        }

        /**
         * Core checkout field catalog (Classic + Blocks compatible).
         *
         * @return array<string, array{
         *     key: string,
         *     label: string,
         *     group: string,
         *     modes: list<string>,
         *     supportsPlaceholder: bool
         * }>
         */
        public static function coreFieldDefinitions(): array
        {
            return [
                'first_name' => [
                    'key' => 'first_name',
                    'label' => '名字',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required'],
                    'supportsPlaceholder' => true,
                ],
                'last_name' => [
                    'key' => 'last_name',
                    'label' => '姓氏',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'company' => [
                    'key' => 'company',
                    'label' => '公司名称',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'phone' => [
                    'key' => 'phone',
                    'label' => '联系电话',
                    'group' => 'contact',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                    'supportsFormatValidation' => true,
                ],
                'address_1' => [
                    'key' => 'address_1',
                    'label' => '街道地址',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required'],
                    'supportsPlaceholder' => true,
                ],
                'address_2' => [
                    'key' => 'address_2',
                    'label' => '详细地址 2',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'city' => [
                    'key' => 'city',
                    'label' => '城市',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'state' => [
                    'key' => 'state',
                    'label' => '省 / 州',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'postcode' => [
                    'key' => 'postcode',
                    'label' => '邮政编码',
                    'group' => 'address',
                    'modes' => ['default', 'optional', 'required', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
                'order_comments' => [
                    'key' => 'order_comments',
                    'label' => '订单备注',
                    'group' => 'order',
                    'modes' => ['default', 'optional', 'hidden'],
                    'supportsPlaceholder' => true,
                ],
            ];
        }

        /**
         * Country localization preset definitions.
         *
         * @return array<string, array{code: string, name: string, summary: string, tags: list<string>}>
         */
        public static function countryPresets(): array
        {
            return [
                'PL' => [
                    'code' => 'PL',
                    'name' => '波兰（PL）',
                    'summary' => '拆分街道与门牌号，并自动格式化及校验波兰 XX-XXX 邮政编码。',
                    'tags' => ['街道/门牌号拆分', 'XX-XXX 邮编'],
                ],
            ];
        }

        /** @return array<string, string> */
        public static function countryOptions(): array
        {
            $out = [];
            foreach (self::countryPresets() as $code => $preset) {
                $out[$code] = $preset['name'];
            }
            return $out;
        }

        /** @return array<string, array{mode: string, label: string, placeholder: string}> */
        public static function defaultCoreFields(): array
        {
            return [];
        }

        /** @return array<string, mixed> */
        public static function coreFieldsWidgetData(): array
        {
            return [
                'fields' => array_values(self::coreFieldDefinitions()),
            ];
        }

        /** @return array<string, mixed> */
        public static function customFieldsWidgetData(): array
        {
            return [
                'namespace' => self::FIELD_NAMESPACE,
                'maxFields' => self::MAX_CUSTOM_FIELDS,
                'reservedKeys' => self::RESERVED_KEYS,
            ];
        }

        /** @return array<string, mixed> */
        public static function countriesWidgetData(): array
        {
            return [
                'presets' => array_values(self::countryPresets()),
            ];
        }

        /**
         * Read options safely.
         *
         * @param array<string, mixed>|null $options
         * @return array<string, mixed>
         */
        private static function readOptions(?array $options = null): array
        {
            if ($options !== null) {
                return $options;
            }
            $saved = get_option('oyiso', []);
            return is_array($saved) ? $saved : [];
        }

        /** @param array<string, mixed>|null $options */
        public static function isEnabled(?array $options = null): bool
        {
            $opts = self::readOptions($options);
            if (array_key_exists(self::OPTION_ENABLED, $opts)) {
                return self::isTruthy($opts[self::OPTION_ENABLED]);
            }

            // Backward compatibility before migration runs.
            if (array_key_exists(self::OPTION_COUNTRIES, $opts)) {
                return self::sanitizeCountries($opts[self::OPTION_COUNTRIES]) !== [];
            }

            $legacyGroup = $opts['oyiso_wc_checkout_form_options'] ?? [];
            if (is_array($legacyGroup) && array_key_exists('oyiso_wc_poland_checkout_enabled', $legacyGroup)) {
                return self::isTruthy($legacyGroup['oyiso_wc_poland_checkout_enabled']);
            }

            return !empty($opts['oyiso_wc_poland_checkout_enabled']);
        }

        /**
         * @param array<string, mixed>|null $options
         * @return list<string>
         */
        public static function getEnabledCountries(?array $options = null): array
        {
            $opts = self::readOptions($options);
            if (array_key_exists(self::OPTION_COUNTRIES, $opts)) {
                return self::sanitizeCountries($opts[self::OPTION_COUNTRIES]);
            }

            $legacyGroup = $opts['oyiso_wc_checkout_form_options'] ?? [];
            if (is_array($legacyGroup) && array_key_exists('oyiso_wc_poland_checkout_enabled', $legacyGroup)) {
                return self::isTruthy($legacyGroup['oyiso_wc_poland_checkout_enabled']) ? ['PL'] : [];
            }

            return !empty($opts['oyiso_wc_poland_checkout_enabled']) ? ['PL'] : [];
        }

        /** @param array<string, mixed>|null $options */
        public static function isCountryPresetEnabled(string $countryCode, ?array $options = null): bool
        {
            $code = strtoupper(trim($countryCode));
            if ($code === '' || !self::isEnabled($options)) {
                return false;
            }
            return in_array($code, self::getEnabledCountries($options), true);
        }

        /**
         * @param array<string, mixed>|null $options
         * @return array<string, array{mode: string, label: string, placeholder: string, validate_format?: bool}>
         */
        public static function getCoreFieldRules(?array $options = null): array
        {
            $opts = self::readOptions($options);
            if (array_key_exists(self::OPTION_CORE_FIELDS, $opts)) {
                return self::sanitizeCoreFields($opts[self::OPTION_CORE_FIELDS]);
            }

            // Backward compatibility before migration runs for 1.x Poland checkout installs.
            if (!array_key_exists(self::OPTION_COUNTRIES, $opts) && self::hasLegacyPolandEnabled($opts)) {
                return [
                    'phone' => [
                        'mode' => 'required',
                        'label' => '',
                        'placeholder' => '',
                        'validate_format' => true,
                    ],
                ];
            }

            return [];
        }

        /** @param array<string, mixed> $opts */
        private static function hasLegacyPolandEnabled(array $opts): bool
        {
            $legacyGroup = $opts['oyiso_wc_checkout_form_options'] ?? [];
            if (is_array($legacyGroup) && array_key_exists('oyiso_wc_poland_checkout_enabled', $legacyGroup)) {
                return self::isTruthy($legacyGroup['oyiso_wc_poland_checkout_enabled']);
            }
            return !empty($opts['oyiso_wc_poland_checkout_enabled']);
        }

        /** @param array<string, mixed>|null $options */
        public static function isPhoneValidationEnabled(?array $options = null): bool
        {
            if (!self::isEnabled($options)) {
                return false;
            }
            $rules = self::getCoreFieldRules($options);
            $phone = $rules['phone'] ?? null;
            return is_array($phone)
                && ($phone['mode'] ?? 'default') !== 'hidden'
                && !empty($phone['validate_format']);
        }

        /**
         * @param array<string, mixed>|null $options
         * @return list<array{
         *     key: string,
         *     label: string,
         *     type: string,
         *     location: string,
         *     required: bool,
         *     enabled: bool,
         *     placeholder: string,
         *     options: list<array{value: string, label: string}>,
         *     show_in_order_confirmation: bool
         * }>
         */
        public static function getCustomFields(?array $options = null): array
        {
            $opts = self::readOptions($options);
            return self::sanitizeCustomFields($opts[self::OPTION_CUSTOM_FIELDS] ?? []);
        }

        /**
         * @param array<string, mixed>|null $options
         * @return list<array{
         *     key: string,
         *     label: string,
         *     type: string,
         *     location: string,
         *     required: bool,
         *     enabled: bool,
         *     placeholder: string,
         *     options: list<array{value: string, label: string}>,
         *     show_in_order_confirmation: bool
         * }>
         */
        public static function getActiveCustomFields(?array $options = null): array
        {
            if (!self::isEnabled($options)) {
                return [];
            }
            $active = [];
            foreach (self::getCustomFields($options) as $field) {
                if (!$field['enabled'] || $field['key'] === '' || $field['label'] === '') {
                    continue;
                }
                if ($field['type'] === 'select' && $field['options'] === []) {
                    continue;
                }
                $active[] = $field;
            }
            return $active;
        }

        /** @param array<string, mixed>|null $options */
        public static function hasActiveCustomization(?array $options = null): bool
        {
            if (!self::isEnabled($options)) {
                return false;
            }
            return self::getCoreFieldRules($options) !== []
                || self::getActiveCustomFields($options) !== []
                || self::getEnabledCountries($options) !== [];
        }

        /**
         * @param mixed $value
         * @return list<string>
         */
        public static function sanitizeCountries(mixed $value): array
        {
            if (is_string($value)) {
                $decoded = json_decode($value, true);
                if (is_array($decoded)) {
                    $value = $decoded;
                } else {
                    return [];
                }
            }
            if (!is_array($value)) {
                return [];
            }

            $supported = self::countryOptions();
            $countries = [];
            foreach ($value as $country) {
                if (is_string($country)) {
                    $code = strtoupper(trim($country));
                    if (isset($supported[$code]) && !in_array($code, $countries, true)) {
                        $countries[] = $code;
                    }
                }
            }
            return $countries;
        }

        /**
         * @param mixed $value
         * @return array<string, array{mode: string, label: string, placeholder: string, validate_format?: bool}>
         */
        public static function sanitizeCoreFields(mixed $value): array
        {
            if (is_string($value)) {
                $decoded = json_decode($value, true);
                $value = is_array($decoded) ? $decoded : [];
            }
            if (!is_array($value)) {
                return [];
            }

            $defs = self::coreFieldDefinitions();
            $result = [];
            foreach ($defs as $key => $def) {
                $raw = $value[$key] ?? null;
                if (!is_array($raw)) {
                    continue;
                }
                $mode = is_string($raw['mode'] ?? null) ? trim($raw['mode']) : 'default';
                if (!in_array($mode, $def['modes'], true)) {
                    $mode = 'default';
                }
                $label = self::cleanShortText($raw['label'] ?? '', 120);
                $placeholder = $def['supportsPlaceholder']
                    ? self::cleanShortText($raw['placeholder'] ?? '', 160)
                    : '';
                $supportsValidation = !empty($def['supportsFormatValidation']);
                $validateFormat = $supportsValidation
                    && $mode !== 'hidden'
                    && self::isTruthy($raw['validate_format'] ?? false);

                if ($mode === 'default' && $label === '' && $placeholder === '' && !$validateFormat) {
                    continue;
                }
                $entry = [
                    'mode' => $mode,
                    'label' => $label,
                    'placeholder' => $placeholder,
                ];
                if ($supportsValidation && $validateFormat) {
                    $entry['validate_format'] = true;
                }
                $result[$key] = $entry;
            }

            return $result;
        }

        /**
         * @param mixed $value
         * @return list<array{
         *     key: string,
         *     label: string,
         *     type: string,
         *     location: string,
         *     required: bool,
         *     enabled: bool,
         *     placeholder: string,
         *     options: list<array{value: string, label: string}>,
         *     show_in_order_confirmation: bool
         * }>
         */
        public static function sanitizeCustomFields(mixed $value): array
        {
            if (is_string($value)) {
                $decoded = json_decode($value, true);
                $value = is_array($decoded) ? $decoded : [];
            }
            if (!is_array($value)) {
                return [];
            }

            $usedKeys = [];
            $fields = [];
            foreach ($value as $index => $item) {
                if (count($fields) >= self::MAX_CUSTOM_FIELDS) {
                    break;
                }
                if (!is_array($item)) {
                    continue;
                }

                $label = self::cleanShortText($item['label'] ?? '', 120);
                $rawKey = is_scalar($item['key'] ?? null) ? (string) $item['key'] : '';
                $key = self::sanitizeFieldKey($rawKey, $label, (int) $index);
                if ($label === '' && $key === '') {
                    continue;
                }
                if ($key === '') {
                    $key = 'field_' . (count($fields) + 1);
                }

                $baseKey = $key;
                $suffix = 2;
                while (isset($usedKeys[$key]) || in_array($key, self::RESERVED_KEYS, true)) {
                    $tail = '_' . $suffix;
                    $key = substr($baseKey, 0, max(1, 32 - strlen($tail))) . $tail;
                    $suffix++;
                }
                $usedKeys[$key] = true;

                $type = is_string($item['type'] ?? null) ? trim($item['type']) : 'text';
                if (!in_array($type, self::ALLOWED_CUSTOM_TYPES, true)) {
                    $type = 'text';
                }

                $location = is_string($item['location'] ?? null) ? trim($item['location']) : 'order';
                if (!in_array($location, self::ALLOWED_CUSTOM_LOCATIONS, true)) {
                    $location = 'order';
                }

                $required = self::isTruthy($item['required'] ?? false);
                $enabled = array_key_exists('enabled', $item) ? self::isTruthy($item['enabled']) : true;
                $showInConfirmation = array_key_exists('show_in_order_confirmation', $item)
                    ? self::isTruthy($item['show_in_order_confirmation'])
                    : true;
                $placeholder = $type === 'checkbox'
                    ? ''
                    : self::cleanShortText($item['placeholder'] ?? '', 160);
                $options = $type === 'select'
                    ? self::sanitizeSelectOptions($item['options'] ?? [])
                    : [];

                $fields[] = [
                    'key' => $key,
                    'label' => $label,
                    'type' => $type,
                    'location' => $location,
                    'required' => $required,
                    'enabled' => $enabled,
                    'placeholder' => $placeholder,
                    'options' => $options,
                    'show_in_order_confirmation' => $showInConfirmation,
                ];
            }

            return $fields;
        }

        /** @param mixed $raw */
        public static function validateCustomFields(mixed $raw): string
        {
            if (is_string($raw)) {
                $decoded = json_decode($raw, true);
                if ($raw !== '' && !is_array($decoded)) {
                    return '额外字段配置格式无效。';
                }
                $raw = is_array($decoded) ? $decoded : [];
            }
            if (!is_array($raw)) {
                return '';
            }
            if (count($raw) > self::MAX_CUSTOM_FIELDS) {
                return sprintf('额外字段最多支持 %d 个。', self::MAX_CUSTOM_FIELDS);
            }

            $seenKeys = [];
            foreach ($raw as $idx => $item) {
                if (!is_array($item)) {
                    continue;
                }
                $rowNum = (int) $idx + 1;
                $label = self::cleanShortText($item['label'] ?? '', 120);
                if ($label === '') {
                    return sprintf('第 %d 个额外字段缺少显示标签。', $rowNum);
                }

                $rawKey = is_scalar($item['key'] ?? null) ? strtolower(trim((string) $item['key'])) : '';
                if ($rawKey !== '') {
                    if (!preg_match('/^[a-z0-9][a-z0-9_-]{0,31}$/', $rawKey)) {
                        return sprintf('额外字段「%s」的标识仅支持小写字母、数字、下划线和短横线（1-32 位）。', $label);
                    }
                    if (in_array($rawKey, self::RESERVED_KEYS, true)) {
                        return sprintf('额外字段标识 "%s" 为国家预设保留字，请换一个标识。', $rawKey);
                    }
                    if (isset($seenKeys[$rawKey])) {
                        return sprintf('额外字段标识 "%s" 重复，请保证每个字段标识唯一。', $rawKey);
                    }
                    $seenKeys[$rawKey] = true;
                }

                $type = is_string($item['type'] ?? null) ? trim($item['type']) : 'text';
                if ($type === 'select') {
                    $options = self::sanitizeSelectOptions($item['options'] ?? []);
                    if ($options === []) {
                        return sprintf('下拉字段「%s」至少需要填写 1 个选项。', $label);
                    }
                }
            }

            return '';
        }

        /**
         * Parse select options from either structured list or newline text (`value|Label` or `Label`).
         *
         * @param mixed $raw
         * @return list<array{value: string, label: string}>
         */
        public static function sanitizeSelectOptions(mixed $raw): array
        {
            $entries = [];
            if (is_string($raw)) {
                $lines = preg_split('/\r\n|\r|\n/', $raw) ?: [];
                foreach ($lines as $line) {
                    $trimmed = trim($line);
                    if ($trimmed === '') {
                        continue;
                    }
                    if (str_contains($trimmed, '|')) {
                        [$valPart, $lblPart] = explode('|', $trimmed, 2);
                        $entries[] = ['value' => $valPart, 'label' => $lblPart];
                    } else {
                        $entries[] = ['value' => $trimmed, 'label' => $trimmed];
                    }
                }
            } elseif (is_array($raw)) {
                foreach ($raw as $entry) {
                    if (is_array($entry)) {
                        $entries[] = [
                            'value' => is_scalar($entry['value'] ?? null) ? (string) $entry['value'] : '',
                            'label' => is_scalar($entry['label'] ?? null) ? (string) $entry['label'] : '',
                        ];
                    } elseif (is_scalar($entry)) {
                        $text = trim((string) $entry);
                        if ($text !== '') {
                            $entries[] = ['value' => $text, 'label' => $text];
                        }
                    }
                }
            }

            $seen = [];
            $clean = [];
            foreach ($entries as $entry) {
                if (count($clean) >= self::MAX_SELECT_OPTIONS) {
                    break;
                }
                $label = self::cleanShortText($entry['label'] ?? '', 120);
                $value = self::cleanShortText($entry['value'] ?? '', 120);
                if ($value === '' && $label === '') {
                    continue;
                }
                if ($value === '') {
                    $value = $label;
                }
                if ($label === '') {
                    $label = $value;
                }
                if (isset($seen[$value])) {
                    continue;
                }
                $seen[$value] = true;
                $clean[] = ['value' => $value, 'label' => $label];
            }

            return $clean;
        }

        private static function sanitizeFieldKey(string $rawKey, string $label, int $index): string
        {
            $candidate = strtolower(trim($rawKey));
            if ($candidate === '' && $label !== '') {
                $candidate = strtolower(trim($label));
            }
            $candidate = preg_replace('/[^a-z0-9_-]+/', '_', $candidate) ?? '';
            $candidate = trim($candidate, '_-');
            if ($candidate === '' || !preg_match('/^[a-z0-9]/', $candidate)) {
                return $label !== '' ? 'field_' . ($index + 1) : '';
            }
            return substr($candidate, 0, 32);
        }

        private static function cleanShortText(mixed $value, int $maxLength): string
        {
            if (!is_scalar($value)) {
                return '';
            }
            $clean = trim(sanitize_text_field((string) $value));
            if ($clean === '') {
                return '';
            }
            if (function_exists('mb_substr')) {
                return mb_substr($clean, 0, $maxLength, 'UTF-8');
            }
            return substr($clean, 0, $maxLength);
        }

        private static function isTruthy(mixed $value): bool
        {
            if (is_bool($value)) {
                return $value;
            }
            if (is_int($value) || is_float($value)) {
                return $value !== 0 && $value !== 0.0;
            }
            if (is_string($value)) {
                $normalized = strtolower(trim($value));
                return $normalized !== '' && !in_array($normalized, ['0', 'false', 'off', 'no'], true);
            }
            return !empty($value);
        }

        // ------------------------------------------------------------------
        // Frontend WooCommerce Core Field Hooks (Classic + Blocks)
        // ------------------------------------------------------------------

        private static function shouldOverrideCheckoutVisibilityOption(): bool
        {
            if (!self::isEnabled()) {
                return false;
            }
            // Do not hijack WooCommerce Admin Settings / Customizer reads.
            if (is_admin() && !wp_doing_ajax() && !(defined('REST_REQUEST') && REST_REQUEST)) {
                return false;
            }
            return true;
        }

        private static function filterVisibilityOption(mixed $pre, string $fieldKey): mixed
        {
            if (!empty(self::$readingPreOption[$fieldKey]) || !self::shouldOverrideCheckoutVisibilityOption()) {
                return $pre;
            }
            self::$readingPreOption[$fieldKey] = true;
            try {
                $rules = self::getCoreFieldRules();
                $mode = $rules[$fieldKey]['mode'] ?? 'default';
                if (in_array($mode, ['optional', 'required', 'hidden'], true)) {
                    return $mode;
                }
                return $pre;
            } finally {
                self::$readingPreOption[$fieldKey] = false;
            }
        }

        public static function filterCompanyOption(mixed $pre): mixed
        {
            return self::filterVisibilityOption($pre, 'company');
        }

        public static function filterAddress2Option(mixed $pre): mixed
        {
            return self::filterVisibilityOption($pre, 'address_2');
        }

        public static function filterPhoneOption(mixed $pre): mixed
        {
            return self::filterVisibilityOption($pre, 'phone');
        }

        /**
         * @param array<string, mixed> $rule
         * @return array<string, mixed>
         */
        private static function buildLocalePatch(array $rule): array
        {
            $patch = [];
            $mode = $rule['mode'] ?? 'default';
            if ($mode === 'hidden') {
                $patch['hidden'] = true;
                $patch['required'] = false;
            } elseif ($mode === 'required') {
                $patch['hidden'] = false;
                $patch['required'] = true;
            } elseif ($mode === 'optional') {
                $patch['hidden'] = false;
                $patch['required'] = false;
            }

            $label = $rule['label'] ?? '';
            if ($label !== '') {
                $patch['label'] = $label;
                /* translators: %s: checkout field label */
                $patch['optionalLabel'] = sprintf(__('%s (optional)', 'woocommerce'), $label);
            }

            $placeholder = $rule['placeholder'] ?? '';
            if ($placeholder !== '') {
                $patch['placeholder'] = $placeholder;
            }

            return $patch;
        }

        /**
         * @param array<string, array<string, mixed>> $fields
         * @return array<string, array<string, mixed>>
         */
        public static function defaultAddressFields(array $fields): array
        {
            if (!self::isEnabled()) {
                return $fields;
            }
            $rules = self::getCoreFieldRules();
            foreach ($rules as $key => $rule) {
                if (!isset($fields[$key]) || !is_array($fields[$key])) {
                    continue;
                }
                $patch = self::buildLocalePatch($rule);
                unset($patch['optionalLabel']);
                if ($patch !== []) {
                    $fields[$key] = array_replace($fields[$key], $patch);
                    if (!empty($patch['label']) && isset($fields[$key]['label_class']) && is_array($fields[$key]['label_class'])) {
                        $fields[$key]['label_class'] = array_values(array_diff($fields[$key]['label_class'], ['screen-reader-text']));
                    }
                }
            }
            return $fields;
        }

        /**
         * @param array<string, mixed> $locale
         * @return array<string, mixed>
         */
        public static function defaultCountryLocale(array $locale): array
        {
            if (!self::isEnabled()) {
                return $locale;
            }
            $rules = self::getCoreFieldRules();
            foreach ($rules as $key => $rule) {
                if ($key === 'order_comments') {
                    continue;
                }
                $patch = self::buildLocalePatch($rule);
                if ($patch === []) {
                    continue;
                }
                $existing = is_array($locale[$key] ?? null) ? $locale[$key] : [];
                $locale[$key] = array_replace($existing, $patch);
            }
            return $locale;
        }

        /**
         * Applies core field overrides to country locales (priority 20, before country presets at priority 30).
         *
         * @param array<string, mixed> $locales
         * @return array<string, mixed>
         */
        public static function countryLocale(array $locales): array
        {
            if (!self::isEnabled()) {
                return $locales;
            }
            $rules = self::getCoreFieldRules();
            $patches = [];
            foreach ($rules as $key => $rule) {
                if ($key === 'order_comments') {
                    continue;
                }
                $patch = self::buildLocalePatch($rule);
                if ($patch !== []) {
                    $patches[$key] = $patch;
                }
            }
            if ($patches === []) {
                return $locales;
            }

            $countryCodes = array_keys($locales);
            if (function_exists('WC') && WC() && WC()->countries) {
                $countryCodes = array_values(array_unique(array_merge(
                    $countryCodes,
                    array_keys(WC()->countries->get_allowed_countries()),
                    array_keys(WC()->countries->get_shipping_countries())
                )));
            }

            foreach ($countryCodes as $code) {
                if (!is_string($code) || $code === '') {
                    continue;
                }
                $entry = is_array($locales[$code] ?? null) ? $locales[$code] : [];
                foreach ($patches as $fieldKey => $patch) {
                    $existing = is_array($entry[$fieldKey] ?? null) ? $entry[$fieldKey] : [];
                    $entry[$fieldKey] = array_replace($existing, $patch);
                }
                $locales[$code] = $entry;
            }

            return $locales;
        }

        public static function enableOrderNotes(bool $enabled): bool
        {
            if (!self::isEnabled()) {
                return $enabled;
            }
            $rules = self::getCoreFieldRules();
            $mode = $rules['order_comments']['mode'] ?? 'default';
            if ($mode === 'hidden') {
                return false;
            }
            if ($mode === 'optional') {
                return true;
            }
            return $enabled;
        }

        public static function filterOrderNoteBlock(string $content): string
        {
            if (!self::isEnabled()) {
                return $content;
            }
            $rules = self::getCoreFieldRules();
            if (($rules['order_comments']['mode'] ?? 'default') === 'hidden') {
                return '';
            }
            return $content;
        }

        public static function filterCheckoutBlock(string $content): string
        {
            if (!self::isEnabled()) {
                return $content;
            }
            $rules = self::getCoreFieldRules();
            if (($rules['order_comments']['mode'] ?? 'default') !== 'hidden') {
                return $content;
            }
            return (string) preg_replace(
                '/<div\b[^>]*data-block-name="woocommerce\/checkout-order-note-block"[^>]*>.*?<\/div>/is',
                '',
                $content
            );
        }

        /**
         * Applies core field overrides & registers Classic Checkout custom fields.
         *
         * @param array<string, array<string, array<string, mixed>>> $fields
         * @return array<string, array<string, array<string, mixed>>>
         */
        public static function checkoutFields(array $fields): array
        {
            if (!self::isEnabled()) {
                return $fields;
            }

            $rules = self::getCoreFieldRules();
            foreach (['billing', 'shipping'] as $group) {
                if (!isset($fields[$group]) || !is_array($fields[$group])) {
                    continue;
                }
                foreach ($rules as $key => $rule) {
                    if ($key === 'order_comments') {
                        continue;
                    }
                    $fullKey = $group . '_' . $key;
                    if (!isset($fields[$group][$fullKey]) || !is_array($fields[$group][$fullKey])) {
                        continue;
                    }
                    if (($rule['mode'] ?? 'default') === 'hidden') {
                        unset($fields[$group][$fullKey]);
                        continue;
                    }
                    $patch = self::buildLocalePatch($rule);
                    unset($patch['optionalLabel'], $patch['hidden']);
                    if ($patch !== []) {
                        $fields[$group][$fullKey] = array_replace($fields[$group][$fullKey], $patch);
                        if (!empty($patch['label']) && isset($fields[$group][$fullKey]['label_class']) && is_array($fields[$group][$fullKey]['label_class'])) {
                            $fields[$group][$fullKey]['label_class'] = array_values(array_diff($fields[$group][$fullKey]['label_class'], ['screen-reader-text']));
                        }
                    }
                }
            }

            if (isset($rules['order_comments']) && isset($fields['order']) && is_array($fields['order'])) {
                $noteRule = $rules['order_comments'];
                if (($noteRule['mode'] ?? 'default') === 'hidden') {
                    unset($fields['order']['order_comments']);
                } elseif (isset($fields['order']['order_comments']) && is_array($fields['order']['order_comments'])) {
                    if ($noteRule['label'] !== '') {
                        $fields['order']['order_comments']['label'] = $noteRule['label'];
                    }
                    if ($noteRule['placeholder'] !== '') {
                        $fields['order']['order_comments']['placeholder'] = $noteRule['placeholder'];
                    }
                }
            }

            return self::appendClassicCustomFields($fields);
        }

        // ------------------------------------------------------------------
        // Additional Custom Fields (Blocks API + Classic Parity)
        // ------------------------------------------------------------------

        public static function registerBlockCustomFields(): void
        {
            if (!self::isEnabled() || !function_exists('woocommerce_register_additional_checkout_field')) {
                return;
            }

            foreach (self::getActiveCustomFields() as $index => $field) {
                $id = self::FIELD_NAMESPACE . '/' . $field['key'];
                $args = [
                    'id' => $id,
                    'label' => $field['label'],
                    'location' => $field['location'],
                    'type' => $field['type'],
                    'required' => $field['required'],
                    'index' => 110 + ($index * 5),
                    'show_in_order_confirmation' => $field['show_in_order_confirmation'],
                    'attributes' => [
                        'data-oyiso-custom-field' => $field['key'],
                    ],
                ];

                if ($field['type'] === 'text') {
                    $args['attributes']['maxLength'] = (string) self::MAX_TEXT_VALUE_LENGTH;
                    $args['sanitize_callback'] = [__CLASS__, 'sanitizeSubmittedText'];
                } elseif ($field['type'] === 'select') {
                    $args['options'] = $field['options'];
                    if ($field['placeholder'] !== '') {
                        $args['placeholder'] = $field['placeholder'];
                    }
                }

                try {
                    woocommerce_register_additional_checkout_field($args);
                } catch (Throwable) {
                    // Skip gracefully if already registered or rejected by WooCommerce.
                }
            }
        }

        /** @param mixed $value */
        public static function sanitizeSubmittedText(mixed $value): string
        {
            return self::cleanShortText($value, self::MAX_TEXT_VALUE_LENGTH);
        }

        /**
         * @param array<string, array<string, array<string, mixed>>> $fields
         * @return array<string, array<string, array<string, mixed>>>
         */
        private static function appendClassicCustomFields(array $fields): array
        {
            foreach (self::getActiveCustomFields() as $index => $field) {
                $def = [
                    'type' => $field['type'],
                    'label' => $field['label'],
                    'required' => $field['required'],
                    'class' => ['form-row-wide', 'oyiso-cf-field', 'oyiso-cf-type-' . $field['type']],
                    'custom_attributes' => [
                        'data-oyiso-custom-field' => $field['key'],
                    ],
                ];

                if ($field['type'] === 'text') {
                    if ($field['placeholder'] !== '') {
                        $def['placeholder'] = $field['placeholder'];
                    }
                    $def['custom_attributes']['maxlength'] = (string) self::MAX_TEXT_VALUE_LENGTH;
                } elseif ($field['type'] === 'select') {
                    $optionsMap = [];
                    $placeholder = $field['placeholder'] !== '' ? $field['placeholder'] : __('Select an option…', 'woocommerce');
                    $optionsMap[''] = $placeholder;
                    foreach ($field['options'] as $opt) {
                        $optionsMap[$opt['value']] = $opt['label'];
                    }
                    $def['options'] = $optionsMap;
                } elseif ($field['type'] === 'checkbox') {
                    $def['checked_value'] = '1';
                    $def['unchecked_value'] = '0';
                }

                if ($field['location'] === 'contact') {
                    if (isset($fields['billing']) && is_array($fields['billing'])) {
                        $fields['billing']['oyiso_cf_' . $field['key']] = array_merge($def, [
                            'priority' => 115 + $index,
                        ]);
                    }
                } elseif ($field['location'] === 'order') {
                    if (!isset($fields['order']) || !is_array($fields['order'])) {
                        $fields['order'] = [];
                    }
                    $fields['order']['oyiso_cf_' . $field['key']] = array_merge($def, [
                        'priority' => 20 + $index,
                    ]);
                } elseif ($field['location'] === 'address') {
                    foreach (['billing', 'shipping'] as $group) {
                        if (isset($fields[$group]) && is_array($fields[$group])) {
                            $fields[$group][$group . '_oyiso_cf_' . $field['key']] = array_merge($def, [
                                'priority' => 95 + $index,
                            ]);
                        }
                    }
                }
            }

            return $fields;
        }

        /** @param scalar|null $value */
        public static function checkoutValue($value, string $input): string|int|float|bool|null
        {
            if (!self::isEnabled() || $value !== null || !function_exists('WC') || !WC() || !WC()->customer) {
                return $value;
            }

            foreach (self::getActiveCustomFields() as $field) {
                $fieldId = self::FIELD_NAMESPACE . '/' . $field['key'];
                if ($field['location'] === 'address') {
                    foreach (['billing', 'shipping'] as $group) {
                        if ($input === $group . '_oyiso_cf_' . $field['key']) {
                            $stored = WC()->customer->get_meta('_wc_' . $group . '/' . $fieldId, true);
                            return is_scalar($stored) ? (string) $stored : '';
                        }
                    }
                } elseif ($input === 'oyiso_cf_' . $field['key']) {
                    $stored = WC()->customer->get_meta('_wc_other/' . $fieldId, true);
                    return is_scalar($stored) ? (string) $stored : '';
                }
            }

            return $value;
        }

        /** @param array<string, mixed> $data */
        public static function validateClassicCustomFields(array $data, WP_Error $errors): void
        {
            if (!self::isEnabled()) {
                return;
            }

            $needsShipping = !empty($data['ship_to_different_address'])
                && (!function_exists('WC') || !WC() || !WC()->cart || WC()->cart->needs_shipping_address());

            foreach (self::getActiveCustomFields() as $field) {
                $targets = $field['location'] === 'address'
                    ? ($needsShipping ? ['billing_oyiso_cf_' . $field['key'], 'shipping_oyiso_cf_' . $field['key']] : ['billing_oyiso_cf_' . $field['key']])
                    : ['oyiso_cf_' . $field['key']];

                foreach ($targets as $postKey) {
                    $raw = $data[$postKey] ?? '';
                    self::validateSingleCustomValue($field, $postKey, $raw, $errors);
                }
            }
        }

        /**
         * @param array<string, mixed> $field
         */
        private static function validateSingleCustomValue(array $field, string $postKey, mixed $raw, WP_Error $errors): void
        {
            $type = (string) $field['type'];
            $label = (string) $field['label'];
            $required = !empty($field['required']);

            if ($type === 'checkbox') {
                $checked = self::isTruthy($raw);
                if ($required && !$checked && $errors->get_error_messages($postKey . '_required') === []) {
                    $errors->add($postKey . '_required', sprintf(__('%s is a required field.', 'woocommerce'), '<strong>' . esc_html($label) . '</strong>'), ['id' => $postKey]);
                }
                return;
            }

            $value = self::cleanShortText($raw, self::MAX_TEXT_VALUE_LENGTH);
            if ($required && $value === '') {
                if ($errors->get_error_messages($postKey . '_required') === []) {
                    $errors->add($postKey . '_required', sprintf(__('%s is a required field.', 'woocommerce'), '<strong>' . esc_html($label) . '</strong>'), ['id' => $postKey]);
                }
                return;
            }

            if ($type === 'select' && $value !== '') {
                $allowed = array_column($field['options'], 'value');
                if (!in_array($value, $allowed, true)) {
                    $errors->add($postKey . '_validation', sprintf(__('Please provide a valid %s', 'woocommerce'), esc_html($label)), ['id' => $postKey]);
                }
            }
        }

        /** @param array<string, mixed> $data */
        public static function saveClassicCustomFields(WC_Order|WC_Customer $object, array $data): void
        {
            if (!self::isEnabled()) {
                return;
            }

            $hasSeparateShipping = !empty($data['ship_to_different_address']);

            foreach (self::getActiveCustomFields() as $field) {
                $fieldId = self::FIELD_NAMESPACE . '/' . $field['key'];
                if ($field['location'] === 'address') {
                    $groups = $hasSeparateShipping ? ['billing', 'shipping'] : ['billing'];
                    foreach ($groups as $group) {
                        $postKey = $group . '_oyiso_cf_' . $field['key'];
                        if (!array_key_exists($postKey, $data) && $field['type'] !== 'checkbox') {
                            continue;
                        }
                        $normalized = self::normalizeSubmittedValue($field, $data[$postKey] ?? '');
                        $object->update_meta_data('_wc_' . $group . '/' . $fieldId, $normalized);
                    }
                } else {
                    $postKey = 'oyiso_cf_' . $field['key'];
                    if (!array_key_exists($postKey, $data) && $field['type'] !== 'checkbox') {
                        continue;
                    }
                    $normalized = self::normalizeSubmittedValue($field, $data[$postKey] ?? '');
                    $object->update_meta_data('_wc_other/' . $fieldId, $normalized);
                }
            }
        }

        /** @param array<string, mixed> $field */
        private static function normalizeSubmittedValue(array $field, mixed $raw): string
        {
            if ($field['type'] === 'checkbox') {
                return self::isTruthy($raw) ? '1' : '0';
            }
            $value = self::cleanShortText($raw, self::MAX_TEXT_VALUE_LENGTH);
            if ($field['type'] === 'select' && $value !== '') {
                $allowed = array_column($field['options'], 'value');
                if (!in_array($value, $allowed, true)) {
                    return '';
                }
            }
            return $value;
        }

        // ------------------------------------------------------------------
        // Universal International Phone Normalization & Validation
        // ------------------------------------------------------------------

        /**
         * Calling code & national length rules for major e-commerce countries.
         * Unlisted countries still validate cleanly via ITU-T E.164 or 7-15 local digits.
         *
         * @return array<string, array{dial: string, trunk: string, min: int, max: int, example: string}>
         */
        public static function phoneCountryRules(): array
        {
            return [
                'PL' => ['dial' => '48', 'trunk' => '', 'min' => 9, 'max' => 9, 'example' => '+48 512 345 678'],
                'AU' => ['dial' => '61', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+61 412 345 678'],
                'CZ' => ['dial' => '420', 'trunk' => '', 'min' => 9, 'max' => 9, 'example' => '+420 601 123 456'],
                'HU' => ['dial' => '36', 'trunk' => '06', 'min' => 8, 'max' => 9, 'example' => '+36 20 123 4567'],
                'RO' => ['dial' => '40', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+40 712 345 678'],
                'SK' => ['dial' => '421', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+421 912 345 678'],
                'DE' => ['dial' => '49', 'trunk' => '0', 'min' => 7, 'max' => 12, 'example' => '+49 170 1234567'],
                'AT' => ['dial' => '43', 'trunk' => '0', 'min' => 7, 'max' => 13, 'example' => '+43 660 1234567'],
                'CH' => ['dial' => '41', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+41 79 123 45 67'],
                'FR' => ['dial' => '33', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+33 6 12 34 56 78'],
                'GB' => ['dial' => '44', 'trunk' => '0', 'min' => 9, 'max' => 10, 'example' => '+44 7700 900077'],
                'IE' => ['dial' => '353', 'trunk' => '0', 'min' => 7, 'max' => 9, 'example' => '+353 85 123 4567'],
                'IT' => ['dial' => '39', 'trunk' => '', 'min' => 8, 'max' => 11, 'example' => '+39 312 345 6789'],
                'ES' => ['dial' => '34', 'trunk' => '', 'min' => 9, 'max' => 9, 'example' => '+34 612 345 678'],
                'PT' => ['dial' => '351', 'trunk' => '', 'min' => 9, 'max' => 9, 'example' => '+351 912 345 678'],
                'NL' => ['dial' => '31', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+31 6 12345678'],
                'BE' => ['dial' => '32', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+32 470 12 34 56'],
                'LU' => ['dial' => '352', 'trunk' => '', 'min' => 6, 'max' => 11, 'example' => '+352 621 123 456'],
                'SE' => ['dial' => '46', 'trunk' => '0', 'min' => 7, 'max' => 10, 'example' => '+46 70 123 45 67'],
                'NO' => ['dial' => '47', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+47 412 34 567'],
                'DK' => ['dial' => '45', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+45 20 12 34 56'],
                'FI' => ['dial' => '358', 'trunk' => '0', 'min' => 6, 'max' => 11, 'example' => '+358 40 1234567'],
                'GR' => ['dial' => '30', 'trunk' => '', 'min' => 10, 'max' => 10, 'example' => '+30 691 234 5678'],
                'BG' => ['dial' => '359', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+359 88 123 4567'],
                'HR' => ['dial' => '385', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+385 91 234 5678'],
                'SI' => ['dial' => '386', 'trunk' => '0', 'min' => 8, 'max' => 8, 'example' => '+386 31 234 567'],
                'LT' => ['dial' => '370', 'trunk' => '0', 'min' => 8, 'max' => 8, 'example' => '+370 612 34567'],
                'LV' => ['dial' => '371', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+371 21 234 567'],
                'EE' => ['dial' => '372', 'trunk' => '', 'min' => 7, 'max' => 8, 'example' => '+372 5123 4567'],
                'UA' => ['dial' => '380', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+380 50 123 4567'],
                'CY' => ['dial' => '357', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+357 96 123456'],
                'MT' => ['dial' => '356', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+356 7912 3456'],
                'IS' => ['dial' => '354', 'trunk' => '', 'min' => 7, 'max' => 7, 'example' => '+354 612 3456'],
                'US' => ['dial' => '1', 'trunk' => '1', 'min' => 10, 'max' => 10, 'example' => '+1 555 234 5678'],
                'CA' => ['dial' => '1', 'trunk' => '1', 'min' => 10, 'max' => 10, 'example' => '+1 416 555 0123'],
                'NZ' => ['dial' => '64', 'trunk' => '0', 'min' => 8, 'max' => 10, 'example' => '+64 21 123 4567'],
                'SG' => ['dial' => '65', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+65 8123 4567'],
                'MY' => ['dial' => '60', 'trunk' => '0', 'min' => 8, 'max' => 10, 'example' => '+60 12 345 6789'],
                'JP' => ['dial' => '81', 'trunk' => '0', 'min' => 9, 'max' => 10, 'example' => '+81 90 1234 5678'],
                'KR' => ['dial' => '82', 'trunk' => '0', 'min' => 8, 'max' => 10, 'example' => '+82 10 1234 5678'],
                'CN' => ['dial' => '86', 'trunk' => '0', 'min' => 10, 'max' => 11, 'example' => '+86 138 0013 8000'],
                'HK' => ['dial' => '852', 'trunk' => '', 'min' => 8, 'max' => 8, 'example' => '+852 5123 4567'],
                'TW' => ['dial' => '886', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+886 912 345 678'],
                'AE' => ['dial' => '971', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+971 50 123 4567'],
                'SA' => ['dial' => '966', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+966 50 123 4567'],
                'IL' => ['dial' => '972', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+972 50 123 4567'],
                'TR' => ['dial' => '90', 'trunk' => '0', 'min' => 10, 'max' => 10, 'example' => '+90 532 123 4567'],
                'ZA' => ['dial' => '27', 'trunk' => '0', 'min' => 9, 'max' => 9, 'example' => '+27 82 123 4567'],
                'BR' => ['dial' => '55', 'trunk' => '0', 'min' => 10, 'max' => 11, 'example' => '+55 11 91234 5678'],
                'MX' => ['dial' => '52', 'trunk' => '', 'min' => 10, 'max' => 10, 'example' => '+52 55 1234 5678'],
                'IN' => ['dial' => '91', 'trunk' => '0', 'min' => 10, 'max' => 10, 'example' => '+91 98765 43210'],
                'TH' => ['dial' => '66', 'trunk' => '0', 'min' => 8, 'max' => 9, 'example' => '+66 81 234 5678'],
                'VN' => ['dial' => '84', 'trunk' => '0', 'min' => 9, 'max' => 10, 'example' => '+84 91 234 5678'],
                'PH' => ['dial' => '63', 'trunk' => '0', 'min' => 9, 'max' => 10, 'example' => '+63 917 123 4567'],
                'ID' => ['dial' => '62', 'trunk' => '0', 'min' => 8, 'max' => 12, 'example' => '+62 812 3456 7890'],
            ];
        }

        public static function normalizePhone(string $value, string $country = ''): string
        {
            $compact = preg_replace('/[\s().\/-]+/u', '', trim($value)) ?? trim($value);
            if ($compact === '') {
                return '';
            }
            if (str_starts_with($compact, '00')) {
                $compact = '+' . substr($compact, 2);
            }

            $code = strtoupper(trim($country));
            $rules = self::phoneCountryRules();
            $rule = $code !== '' && isset($rules[$code]) ? $rules[$code] : null;

            if (str_starts_with($compact, '+')) {
                if ($rule !== null && $rule['trunk'] !== '' && str_starts_with($compact, '+' . $rule['dial'])) {
                    $rest = substr($compact, 1 + strlen($rule['dial']));
                    if (str_starts_with($rest, $rule['trunk'])) {
                        $stripped = substr($rest, strlen($rule['trunk']));
                        if (preg_match('/^\d+$/D', $stripped) && strlen($stripped) >= $rule['min'] && strlen($stripped) <= $rule['max']) {
                            return '+' . $rule['dial'] . $stripped;
                        }
                    }
                }
                return $compact;
            }

            if ($rule === null || !preg_match('/^\d+$/D', $compact)) {
                return $compact;
            }

            $dial = $rule['dial'];
            $trunk = $rule['trunk'];
            $min = $rule['min'];
            $max = $rule['max'];

            if (str_starts_with($compact, $dial)) {
                $afterDial = substr($compact, strlen($dial));
                if ($trunk !== '' && str_starts_with($afterDial, $trunk)) {
                    $stripped = substr($afterDial, strlen($trunk));
                    if (strlen($stripped) >= $min && strlen($stripped) <= $max) {
                        return '+' . $dial . $stripped;
                    }
                }
                if (
                    strlen($afterDial) >= $min
                    && strlen($afterDial) <= $max
                    && ($trunk === '' || !str_starts_with($afterDial, $trunk))
                ) {
                    return '+' . $dial . $afterDial;
                }
            }

            if ($trunk !== '' && str_starts_with($compact, $trunk)) {
                $stripped = substr($compact, strlen($trunk));
                if (strlen($stripped) >= $min && strlen($stripped) <= $max) {
                    return '+' . $dial . $stripped;
                }
                return $compact;
            }

            if (strlen($compact) >= $min && strlen($compact) <= $max) {
                return '+' . $dial . $compact;
            }

            return $compact;
        }

        public static function isValidPhone(string $value, string $country = ''): bool
        {
            $normalized = self::normalizePhone($value, $country);
            if ($normalized === '') {
                return false;
            }

            $code = strtoupper(trim($country));
            $rules = self::phoneCountryRules();
            $rule = $code !== '' && isset($rules[$code]) ? $rules[$code] : null;

            if (str_starts_with($normalized, '+')) {
                if (!preg_match('/^\+[1-9]\d{6,14}$/D', $normalized)) {
                    return false;
                }
                if ($rule !== null && str_starts_with($normalized, '+' . $rule['dial'])) {
                    $nsnLen = strlen($normalized) - 1 - strlen($rule['dial']);
                    return $nsnLen >= $rule['min'] && $nsnLen <= $rule['max'];
                }
                return true;
            }

            if ($rule !== null) {
                return false;
            }

            return (bool) preg_match('/^\d{7,15}$/D', $normalized);
        }

        public static function phoneExampleForCountry(string $country = ''): string
        {
            $code = strtoupper(trim($country));
            $rules = self::phoneCountryRules();
            if ($code !== '' && isset($rules[$code])) {
                return $rules[$code]['example'];
            }
            return '+1 555 234 5678';
        }

        public static function phoneErrorMessage(string $country = ''): string
        {
            $example = self::phoneExampleForCountry($country);
            if (function_exists('oyiso_t_sprintf')) {
                return oyiso_t_sprintf('Please enter a valid phone number with country code, e.g. %s.', $example);
            }
            return sprintf('Please enter a valid phone number with country code, e.g. %s.', $example);
        }

        /**
         * @param array<string, mixed> $data
         * @return array<string, mixed>
         */
        public static function normalizeClassicPostedPhone(array $data): array
        {
            if (!self::isPhoneValidationEnabled()) {
                return $data;
            }
            foreach (['billing', 'shipping'] as $group) {
                $raw = $data[$group . '_phone'] ?? '';
                if (!is_scalar($raw)) {
                    continue;
                }
                $trimmed = trim(sanitize_text_field((string) $raw));
                if ($trimmed === '') {
                    continue;
                }
                $country = is_scalar($data[$group . '_country'] ?? null) ? trim((string) $data[$group . '_country']) : '';
                $data[$group . '_phone'] = self::normalizePhone($trimmed, $country);
            }
            return $data;
        }

        /** @param array<string, mixed> $data */
        public static function validateClassicPhone(array $data, WP_Error $errors): void
        {
            if (!self::isPhoneValidationEnabled()) {
                return;
            }
            $needsShipping = !empty($data['ship_to_different_address'])
                && (!function_exists('WC') || !WC() || !WC()->cart || WC()->cart->needs_shipping_address());

            foreach (['billing', 'shipping'] as $group) {
                if ($group === 'shipping' && !$needsShipping) {
                    continue;
                }
                $raw = $data[$group . '_phone'] ?? '';
                $phone = is_scalar($raw) ? trim(sanitize_text_field((string) $raw)) : '';
                if ($phone === '') {
                    continue;
                }
                $country = is_scalar($data[$group . '_country'] ?? null) ? trim((string) $data[$group . '_country']) : '';
                if (!self::isValidPhone($phone, $country)) {
                    $field = $group . '_phone';
                    $code = $field . '_validation';
                    $errors->remove($code);
                    $errors->add($code, self::phoneErrorMessage($country), ['id' => $field]);
                }
            }
        }

        /** @param WP_REST_Request<array<string, mixed>> $request */
        public static function handleStoreCustomerPhone(WC_Customer $customer, WP_REST_Request $request): void
        {
            self::handleStorePhone($customer, $request, false);
        }

        /** @param WP_REST_Request<array<string, mixed>> $request */
        public static function handleStoreOrderPhone(WC_Order $order, WP_REST_Request $request): void
        {
            self::handleStorePhone($order, $request, true);
        }

        /** @param WP_REST_Request<array<string, mixed>> $request */
        private static function handleStorePhone(WC_Order|WC_Customer $object, WP_REST_Request $request, bool $validateOnCheckout): void
        {
            if (!self::isPhoneValidationEnabled()) {
                return;
            }
            $groups = ['billing', 'shipping'];
            $isCheckoutPost = $request->get_method() === 'POST' && str_ends_with($request->get_route(), '/checkout');
            if ($isCheckoutPost && function_exists('WC') && WC() && WC()->cart && !WC()->cart->needs_shipping()) {
                $groups = ['billing'];
            }

            if ($validateOnCheckout && $isCheckoutPost) {
                $messages = [];
                foreach ($groups as $group) {
                    $address = $request->get_param($group . '_address');
                    if (!is_array($address)) {
                        continue;
                    }
                    $phone = is_scalar($address['phone'] ?? null) ? trim(sanitize_text_field((string) $address['phone'])) : '';
                    if ($phone === '') {
                        continue;
                    }
                    $country = is_scalar($address['country'] ?? null) ? trim((string) $address['country']) : '';
                    if (!self::isValidPhone($phone, $country)) {
                        $messages[] = self::phoneErrorMessage($country);
                    }
                }
                if ($messages !== []) {
                    throw new Automattic\WooCommerce\StoreApi\Exceptions\RouteException(
                        'oyiso_invalid_phone',
                        implode(' ', array_unique($messages)),
                        400
                    );
                }
            }

            foreach ($groups as $group) {
                $address = $request->get_param($group . '_address');
                if (!is_array($address) || !isset($address['phone']) || !is_scalar($address['phone'])) {
                    continue;
                }
                $phone = trim(sanitize_text_field((string) $address['phone']));
                if ($phone === '') {
                    continue;
                }
                $country = is_scalar($address['country'] ?? null) ? trim((string) $address['country']) : '';
                $setter = 'set_' . $group . '_phone';
                if (method_exists($object, $setter)) {
                    $object->$setter(self::normalizePhone($phone, $country));
                }
            }
        }

        public static function enqueueFrontendAssets(): void
        {
            if (!self::isEnabled() || !function_exists('is_checkout') || !is_checkout() || is_order_received_page() || is_wc_endpoint_url('order-pay')) {
                return;
            }

            $isBlocks = function_exists('has_block') && has_block('woocommerce/checkout');
            $phoneValidation = self::isPhoneValidationEnabled();
            $rules = self::getCoreFieldRules();
            $noteRule = $rules['order_comments'] ?? null;
            $noteLabel = ($isBlocks && is_array($noteRule) && ($noteRule['mode'] ?? 'default') !== 'hidden')
                ? (string) ($noteRule['label'] ?? '')
                : '';
            $notePlaceholder = ($isBlocks && is_array($noteRule) && ($noteRule['mode'] ?? 'default') !== 'hidden')
                ? (string) ($noteRule['placeholder'] ?? '')
                : '';

            if (!$phoneValidation && $noteLabel === '' && $notePlaceholder === '') {
                return;
            }

            $scriptPath = __DIR__ . '/assets/checkout-form.js';
            if (!is_readable($scriptPath)) {
                return;
            }

            $deps = ['jquery'];
            if ($isBlocks) {
                $deps = array_merge($deps, ['wp-data', 'wc-blocks-data-store', 'wc-blocks-checkout-events']);
            }

            $handle = 'oyiso-checkout-form';
            wp_enqueue_script(
                $handle,
                plugins_url('assets/checkout-form.js', __FILE__),
                $deps,
                (string) filemtime($scriptPath),
                true
            );

            $compactRules = [];
            if ($phoneValidation) {
                foreach (self::phoneCountryRules() as $code => $entry) {
                    $compactRules[$code] = [
                        'd' => $entry['dial'],
                        't' => $entry['trunk'],
                        'min' => $entry['min'],
                        'max' => $entry['max'],
                        'ex' => $entry['example'],
                    ];
                }
            }

            wp_localize_script($handle, 'oyisoCheckoutForm', [
                'phoneValidation' => $phoneValidation,
                'phoneRules' => $compactRules,
                'phoneErrorTemplate' => function_exists('oyiso_t')
                    ? oyiso_t('Please enter a valid phone number with country code, e.g. %s.')
                    : 'Please enter a valid phone number with country code, e.g. %s.',
                'defaultPhoneExample' => '+1 555 234 5678',
                'orderNoteLabel' => $noteLabel,
                'orderNotePlaceholder' => $notePlaceholder,
            ]);
        }
    }

    Oyiso_WC_Checkout_Form::init();
}
