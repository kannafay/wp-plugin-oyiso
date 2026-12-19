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

    $legacy = 'oyiso_wc_poland_checkout_enabled';
    $root = 'oyiso_wc_checkout_form_options';
    $selection = Oyiso_WC_Checkout_Form::OPTION_COUNTRIES;
    $enabledKey = Oyiso_WC_Checkout_Form::OPTION_ENABLED;
    $dirty = false;

    if (!array_key_exists($selection, $options)) {
        $countries = is_array($options[$root] ?? null) ? $options[$root] : [];
        if (array_key_exists($legacy, $countries) || array_key_exists($legacy, $options)) {
            $polandEnabled = array_key_exists($legacy, $countries)
                ? !empty($countries[$legacy]) : !empty($options[$legacy]);
            $options[$selection] = $polandEnabled ? ['PL'] : [];
            if ($polandEnabled && !array_key_exists(Oyiso_WC_Checkout_Form::OPTION_CORE_FIELDS, $options)) {
                $options[Oyiso_WC_Checkout_Form::OPTION_CORE_FIELDS] = [
                    'phone' => [
                        'mode' => 'required',
                        'label' => '',
                        'placeholder' => '',
                        'validate_format' => true,
                    ],
                ];
            }
            $dirty = true;
        }
    }

    if (!array_key_exists($enabledKey, $options)) {
        $hasCountries = Oyiso_WC_Checkout_Form::sanitizeCountries($options[$selection] ?? []) !== [];
        $hasCore = Oyiso_WC_Checkout_Form::sanitizeCoreFields($options[Oyiso_WC_Checkout_Form::OPTION_CORE_FIELDS] ?? []) !== [];
        $hasCustom = Oyiso_WC_Checkout_Form::sanitizeCustomFields($options[Oyiso_WC_Checkout_Form::OPTION_CUSTOM_FIELDS] ?? []) !== [];
        if ($hasCountries || $hasCore || $hasCustom) {
            $options[$enabledKey] = true;
            $dirty = true;
        }
    }

    if ($dirty) {
        update_option('oyiso', $options);
    }
}

/** @return array<string, string> */
function oyiso_wc_checkout_form_get_country_options(): array
{
    return class_exists('Oyiso_WC_Checkout_Form')
        ? Oyiso_WC_Checkout_Form::countryOptions()
        : ['PL' => '波兰（PL）'];
}

/** @return list<string> */
function oyiso_wc_checkout_form_sanitize_countries(mixed $value): array
{
    return class_exists('Oyiso_WC_Checkout_Form')
        ? Oyiso_WC_Checkout_Form::sanitizeCountries($value)
        : [];
}

/** @return list<array<string, mixed>> */
function oyiso_wc_checkout_form_get_fields(): array
{
    return [
        [
            'id' => Oyiso_WC_Checkout_Form::OPTION_ENABLED,
            'type' => 'switcher',
            'title' => '结账表单定制',
            'label' => '自定义核心结账字段、追加额外字段，或按国家启用地址本地化规则（兼容经典与区块结账）。',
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
                [
                    'title' => '国家预设',
                    'icon' => 'fas fa-globe',
                    'fields' => [
                        [
                            'id' => Oyiso_WC_Checkout_Form::OPTION_COUNTRIES,
                            'type' => 'widget',
                            'widget' => 'checkout-form-countries',
                            'title' => '',
                            'default' => [],
                            'sanitize' => 'oyiso_wc_checkout_form_sanitize_countries',
                            'widget_data' => [Oyiso_WC_Checkout_Form::class, 'countriesWidgetData'],
                        ],
                    ],
                ],
            ],
        ],
    ];
}

oyiso_wc_checkout_form_migrate_settings();
