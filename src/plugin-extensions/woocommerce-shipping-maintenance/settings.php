<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_wc_shipping_maintenance_get_fields')) {
    /** @return list<array<string, mixed>> */
    function oyiso_wc_shipping_maintenance_get_fields(): array
    {
        return [
            [
                'id' => 'oyiso_wc_shipping_maintenance_enabled',
                'type' => 'switcher',
                'title' => '运输方式维护',
                'label' => '对 WooCommerce 已启用的运输方式配置临时维护状态。',
                'default' => false,
            ],
            [
                'id' => 'oyiso_wc_shipping_maintenance_rules',
                'type' => 'group',
                'title' => '运输方式维护',
                'button_title' => '新增维护规则',
                'accordion_title_prefix' => '维护规则',
                'accordion_title_number' => true,
                'accordion_title_auto' => false,
                'dependency' => ['oyiso_wc_shipping_maintenance_enabled', '==', true],
                'sanitize' => [Oyiso_WC_Shipping_Maintenance::class, 'sanitizeRules'],
                'validate' => [Oyiso_WC_Shipping_Maintenance::class, 'validateRules'],
                'fields' => [
                    [
                        'id' => 'method',
                        'type' => 'cascader',
                        'title' => '运输方式',
                        'refreshable' => true,
                        'placeholder' => '选择配送区域 / 运输方式',
                        'options' => 'Oyiso_WC_Shipping_Maintenance::getMethodGroups',
                        'settings' => [
                            'no_results_text' => '暂无已启用的运输方式',
                        ],
                        'desc' => '先选择配送区域，再选择具体运输方式。',
                    ],
                    [
                        'id' => 'enabled',
                        'type' => 'switcher',
                        'title' => '进入维护',
                        'label' => '关闭后恢复该运输方式的正常使用。',
                        'default' => true,
                    ],
                    [
                        'id' => 'mode',
                        'type' => 'tabbed',
                        'title' => '前台展示方式',
                        'default' => 'hide',
                        'tabs' => [
                            [
                                'value' => 'hide',
                                'title' => '隐藏',
                                'desc' => '从结账配送列表中移除该运输方式。',
                                'fields' => [],
                            ],
                            [
                                'value' => 'disabled',
                                'title' => '置灰',
                                'desc' => '保留选项并展示维护说明，禁止勾选。',
                                'fields' => [
                                    [
                                        'id' => 'message',
                                        'type' => 'textarea',
                                        'title' => '客户提示',
                                        'default' => 'This shipping method is under maintenance. Please choose another shipping method.',
                                        'desc' => '置灰模式下必填，展示在该运输方式下方，建议使用面向访客的站点语言。',
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
