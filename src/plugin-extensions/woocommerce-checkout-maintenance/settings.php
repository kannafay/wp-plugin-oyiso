<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

/** @return list<array<string, mixed>> */
function oyiso_wc_checkout_maintenance_get_fields(): array
{
    $defaults = Oyiso_WC_Checkout_Maintenance::getDefaults();

    return [
        [
            'id' => 'oyiso_wc_checkout_maintenance_enabled',
            'type' => 'switcher',
            'title' => '结账弹窗',
            'label' => '在客户提交订单时触发维护拦截或下单前二次确认弹窗（二选一，兼容经典与区块结账）。',
            'default' => false,
        ],
        [
            'id' => 'oyiso_wc_checkout_maintenance_options',
            'type' => 'fieldset',
            'title' => '结账弹窗设置',
            'dependency' => ['oyiso_wc_checkout_maintenance_enabled', '==', true],
            'sanitize' => [Oyiso_WC_Checkout_Maintenance::class, 'sanitizeSettings'],
            'fields' => [
                [
                    'id' => 'mode',
                    'type' => 'tabbed',
                    'title' => '触发模式',
                    'default' => $defaults['mode'],
                    'tabs' => [
                        [
                            'value' => 'block',
                            'title' => '下单维护拦截',
                            'desc' => '暂停接收新订单，访客提交订单时拦截并展示维护提示弹窗。',
                            'fields' => [
                                [
                                    'id' => 'title',
                                    'type' => 'text',
                                    'title' => '弹窗标题',
                                    'default' => $defaults['title'],
                                ],
                                [
                                    'id' => 'message',
                                    'type' => 'wp_editor',
                                    'class' => 'oyiso-maintenance-message-field',
                                    'title' => '维护提示',
                                    'default' => $defaults['message'],
                                    'height' => '110px',
                                    'desc' => '支持可视化编辑与 HTML 源码模式；留空时自动使用站点语言默认文案。',
                                ],
                                [
                                    'id' => 'button',
                                    'type' => 'text',
                                    'title' => '关闭按钮文案',
                                    'default' => $defaults['button'],
                                ],
                            ],
                        ],
                        [
                            'value' => 'confirm',
                            'title' => '下单前二次确认',
                            'desc' => '不拦截正常下单，客户点击提交后先弹出确认框，确认后继续提交，避免误操作。',
                            'fields' => [
                                [
                                    'id' => 'confirm_title',
                                    'type' => 'text',
                                    'title' => '确认框标题',
                                    'default' => $defaults['confirm_title'],
                                ],
                                [
                                    'id' => 'confirm_message',
                                    'type' => 'wp_editor',
                                    'class' => 'oyiso-maintenance-message-field',
                                    'title' => '确认提示',
                                    'default' => $defaults['confirm_message'],
                                    'height' => '110px',
                                    'desc' => '用于提醒客户核对收货地址、商品规格或注意事项；支持可视化编辑与 HTML 源码。',
                                ],
                                [
                                    'id' => 'confirm_button',
                                    'type' => 'text',
                                    'title' => '确认提交文案',
                                    'default' => $defaults['confirm_button'],
                                ],
                                [
                                    'id' => 'confirm_cancel_button',
                                    'type' => 'text',
                                    'title' => '取消按钮文案',
                                    'default' => $defaults['confirm_cancel_button'],
                                ],
                            ],
                        ],
                    ],
                ],
                [
                    'id' => 'template',
                    'type' => 'widget',
                    'widget' => 'checkout-maintenance-template',
                    'title' => '弹窗模板',
                    'default' => $defaults['template'],
                    'widget_data' => [Oyiso_WC_Checkout_Maintenance::class, 'templateWidgetData'],
                ],
                [
                    'id' => 'accent',
                    'type' => 'widget',
                    'widget' => 'checkout-maintenance-accent',
                    'title' => '强调色',
                    'default' => $defaults['accent'],
                    'widget_data' => [Oyiso_WC_Checkout_Maintenance::class, 'accentWidgetData'],
                ],
                [
                    'type' => 'widget',
                    'widget' => 'checkout-maintenance-preview',
                    'title' => '实时预览',
                    'widget_data' => [Oyiso_WC_Checkout_Maintenance::class, 'previewWidgetData'],
                ],
            ],
        ],
    ];
}
