<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

function oyiso_wc_checkout_form_migrate_settings(): void
{
    $options = get_option('oyiso', []);
    if (!is_array($options)) {
        return;
    }

    $enabledKey = Oyiso_WC_Checkout_Form::OPTION_ENABLED;
    $coreKey = Oyiso_WC_Checkout_Form::OPTION_CORE_FIELDS;
    $countriesKey = Oyiso_WC_Checkout_Form::OPTION_COUNTRIES;
    $dirty = false;

    $hadLegacyPoland = Oyiso_WC_Checkout_Form::hasLegacyPolandEnabled($options);
    if ($hadLegacyPoland && !array_key_exists($coreKey, $options)) {
        $options[$coreKey] = Oyiso_WC_Checkout_Form::legacyPolandCoreFieldDefaults();
        $dirty = true;
    }

    if (array_key_exists($countriesKey, $options)) {
        unset($options[$countriesKey]);
        $dirty = true;
    }

    if (!array_key_exists($enabledKey, $options)) {
        $hasCore = Oyiso_WC_Checkout_Form::sanitizeCoreFields($options[$coreKey] ?? []) !== [];
        $hasCustom = Oyiso_WC_Checkout_Form::sanitizeCustomFields($options[Oyiso_WC_Checkout_Form::OPTION_CUSTOM_FIELDS] ?? []) !== [];
        if ($hasCore || $hasCustom) {
            $options[$enabledKey] = true;
            $dirty = true;
        }
    }

    if ($dirty) {
        update_option('oyiso', $options);
    }
}

/** @return list<array<string, mixed>> */
function oyiso_wc_checkout_form_get_fields(): array
{
    return [
        [
            'id' => Oyiso_WC_Checkout_Form::OPTION_ENABLED,
            'type' => 'switcher',
            'title' => '结账表单定制',
            'label' => '自定义核心结账字段（显隐、文案、门牌号拆分、手机号与邮编格式校验）或追加额外自定义字段（兼容经典与区块结账）。',
            'default' => false,
        ],
        [
            'type' => 'tabbed',
            'title' => '结账表单设置',
            'dependency' => [Oyiso_WC_Checkout_Form::OPTION_ENABLED, '==', true],
            'tabs' => [
                [
                    'title' => '核心字段',
                    'icon' => 'fas fa-sliders-h',
                    'fields' => [
                        [
                            'id' => Oyiso_WC_Checkout_Form::OPTION_CORE_FIELDS,
                            'type' => 'widget',
                            'widget' => 'checkout-form-core-fields',
                            'title' => '',
                            'default' => Oyiso_WC_Checkout_Form::defaultCoreFields(),
                            'sanitize' => [Oyiso_WC_Checkout_Form::class, 'sanitizeCoreFields'],
                            'widget_data' => [Oyiso_WC_Checkout_Form::class, 'coreFieldsWidgetData'],
                        ],
                    ],
                ],
                [
                    'title' => '额外字段',
                    'icon' => 'fas fa-list-ul',
                    'fields' => [
                        [
                            'id' => Oyiso_WC_Checkout_Form::OPTION_CUSTOM_FIELDS,
                            'type' => 'widget',
                            'widget' => 'checkout-form-custom-fields',
                            'title' => '',
                            'default' => [],
                            'sanitize' => [Oyiso_WC_Checkout_Form::class, 'sanitizeCustomFields'],
                            'validate' => [Oyiso_WC_Checkout_Form::class, 'validateCustomFields'],
                            'widget_data' => [Oyiso_WC_Checkout_Form::class, 'customFieldsWidgetData'],
                        ],
                    ],
                ],
            ],
        ],
    ];
}

if (function_exists('did_action') && did_action('admin_init') > 0) {
    oyiso_wc_checkout_form_migrate_settings();
} elseif (function_exists('add_action')) {
    add_action('admin_init', 'oyiso_wc_checkout_form_migrate_settings', 5);
}
