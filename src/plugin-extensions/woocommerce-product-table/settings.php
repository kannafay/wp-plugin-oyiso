<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

$wc_section_fields = [
    [
        'type' => 'heading',
        'content' => '商品工具',
    ],
    [
        'id' => 'oyiso_wc_product_table_enabled',
        'type' => 'switcher',
        'title' => '启用产品信息表',
        'label' => '开启后会生成一个可直接访问的产品信息表页面，用于查看、复制或导出当前站点商品数据。',
        'default' => false,
    ],
    [
        'id' => 'oyiso_wc_product_table_options',
        'type' => 'tabbed',
        'title' => '信息表配置',
        'dependency' => ['oyiso_wc_product_table_enabled', '==', true],
        'tabs' => [
            [
                'title' => '访问预览',
                'icon' => 'fas fa-link',
                'fields' => [
                    [
                        'id' => 'slug',
                        'type' => 'text',
                        'title' => '页面 slug',
                        'desc' => '默认是 product-table。保存后会自动刷新路由。',
                        'default' => 'product-table',
                        'sanitize' => 'oyiso_wc_product_table_sanitize_slug',
                    ],
                    [
                        'type' => 'widget',
                        'widget' => 'product-table-routes',
                        'title' => '访问地址',
                        'widget_data' => static function (): array {
                            return [
                                'prettyUrl' => Oyiso_WC_Product_Table::getRouteUrl(),
                                'fallbackUrl' => Oyiso_WC_Product_Table::getFallbackUrl(),
                                'homeUrl' => home_url('/'),
                            ];
                        },
                    ],
                ],
            ],
            [
                'title' => '额外字段',
                'icon' => 'fas fa-columns',
                'fields' => [
                    [
                        'id' => 'extra_fields',
                        'type' => 'checkbox',
                        'title' => '显示字段',
                        'desc' => '以下字段可自由显示或隐藏。产品名称会固定保留。',
                        'options' => Oyiso_WC_Product_Table::getOptionalFieldOptions(),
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
    'title' => '商品工具',
    'icon' => 'fas fa-table',
    'priority' => 10,
    'fields' => $wc_section_fields,
]);

$checkout_fields = [];
if (function_exists('oyiso_wc_checkout_form_get_fields')) {
    $checkout_fields = array_merge($checkout_fields, oyiso_wc_checkout_form_get_fields());
}

$checkout_fields[] = [
    'id' => 'opt-checkout-input-protection',
    'type' => 'switcher',
    'title' => '结账恶意输入拦截',
    'label' => '拦截结账字段中的目录穿越、HTML 与脚本注入、空字符和异常超长输入',
    'desc' => '适用于 WooCommerce 传统结账及区块结账；姓名、地址和备注仅接受纯文本，不允许 HTML 标签、事件属性或脚本链接。',
    'default' => false,
];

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
