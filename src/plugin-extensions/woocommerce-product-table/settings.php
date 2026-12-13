<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

$wc_section_fields = [
    [
        'type' => 'heading',
        'content' => '后台工具',
    ],
    [
        'id' => 'oyiso_wc_product_table_enabled',
        'type' => 'switcher',
        'title' => '商品信息表',
        'label' => '生成可直接访问的商品信息表页面，用于统一查看、复制或导出当前站点商品数据。',
        'default' => false,
    ],
    [
        'id' => 'oyiso_wc_product_table_options',
        'type' => 'tabbed',
        'title' => '信息表配置',
        'dependency' => ['oyiso_wc_product_table_enabled', '==', true],
        'tabs' => [
            [
                'title' => '访问设置',
                'icon' => 'fas fa-link',
                'fields' => [
                    [
                        'id' => 'slug',
                        'type' => 'widget',
                        'widget' => 'product-table-routes',
                        'title' => '访问路径',
                        'default' => 'catalog',
                        'sanitize' => 'oyiso_wc_product_table_sanitize_slug',
                        'widget_data' => static function (): array {
                            $settings = Oyiso_WC_Product_Table::getSettings();

                            return [
                                'homeUrl' => home_url('/'),
                                'savedSlug' => $settings['slug'],
                                'prettyUrl' => Oyiso_WC_Product_Table::getRouteUrl(true),
                                'fallbackUrl' => Oyiso_WC_Product_Table::getFallbackUrl(true),
                                'accessMode' => $settings['access_mode'],
                                'accessKey' => $settings['access_key'],
                            ];
                        },
                    ],
                    [
                        'id' => 'access_mode',
                        'type' => 'tabbed',
                        'title' => '访问权限',
                        'default' => 'public',
                        'sanitize' => 'oyiso_wc_product_table_sanitize_access_mode',
                        'tabs' => [
                            [
                                'value' => 'public',
                                'title' => '公开访问',
                                'fields' => [],
                            ],
                            [
                                'value' => 'admin',
                                'title' => '仅管理员',
                                'fields' => [],
                            ],
                            [
                                'value' => 'token',
                                'title' => '密钥访问',
                                'fields' => [
                                    [
                                        'id' => 'access_key',
                                        'type' => 'widget',
                                        'widget' => 'product-table-access-key',
                                        'title' => '访问密钥',
                                        'default' => '',
                                        'sanitize' => 'oyiso_wc_product_table_sanitize_access_key',
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
            [
                'title' => '额外字段',
                'icon' => 'fas fa-columns',
                'fields' => [
                    [
                        'id' => 'extra_fields',
                        'type' => 'select',
                        'multiple' => true,
                        'title' => '显示字段',
                        'placeholder' => '搜索并选择需要展示的数据列…',
                        'desc' => '选择需展示的扩展数据列；商品名称列默认固定显示。',
                        'options' => Oyiso_WC_Product_Table::getGroupedOptionalFieldOptions(),
                        'default' => [
                            'cover',
                            'link',
                            'brand',
                            'type',
                            'regular_price',
                            'sale_price',
                            'specs',
                            'stock_status',
                        ],
                        'sanitize' => 'oyiso_wc_product_table_sanitize_extra_fields',
                    ],
                ],
            ],
        ],
    ],
];

if (function_exists('oyiso_wc_variation_split_get_fields')) {
    $wc_section_fields = array_merge($wc_section_fields, oyiso_wc_variation_split_get_fields());
}

if (function_exists('oyiso_wc_quick_attributes_get_fields')) {
    $wc_section_fields = array_merge($wc_section_fields, oyiso_wc_quick_attributes_get_fields());
}

if (function_exists('oyiso_wc_variation_inline_get_fields')) {
    $wc_section_fields = array_merge($wc_section_fields, oyiso_wc_variation_inline_get_fields());
}

Oyiso_Admin_Settings::register([
    'parent' => 'plugin-extensions',
    'id' => 'woocommerce-product-table',
    'title' => '后台工具',
    'icon' => 'fas fa-table',
    'priority' => 10,
    'fields' => $wc_section_fields,
]);

if (function_exists('oyiso_wc_variation_swatches_get_fields')) {
    Oyiso_Admin_Settings::register([
        'parent' => 'plugin-extensions',
        'id' => 'wc-storefront-display',
        'tab_id' => 'shop/storefront-display',
        'title' => '前台展示',
        'icon' => 'fas fa-store',
        'priority' => 9,
        'fields' => array_merge(
            [
                [
                    'type' => 'heading',
                    'content' => '前台展示',
                ],
            ],
            oyiso_wc_variation_swatches_get_fields()
        ),
    ]);
}

$checkout_fields = [];
if (function_exists('oyiso_wc_checkout_form_get_fields')) {
    $checkout_fields = array_merge($checkout_fields, oyiso_wc_checkout_form_get_fields());
}

if (function_exists('oyiso_wc_shipping_maintenance_get_fields')) {
    $checkout_fields = array_merge($checkout_fields, oyiso_wc_shipping_maintenance_get_fields());
}

if (function_exists('oyiso_wc_checkout_maintenance_get_fields')) {
    $checkout_fields = array_merge($checkout_fields, oyiso_wc_checkout_maintenance_get_fields());
}

Oyiso_Admin_Settings::register([
    'parent' => 'plugin-extensions',
    'id' => 'wc-checkout-shipping',
    'tab_id' => 'shop/checkout-shipping',
    'title' => '结账与配送',
    'priority' => 11,
    'fields' => $checkout_fields,
]);
