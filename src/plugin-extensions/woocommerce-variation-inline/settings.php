<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_wc_variation_inline_get_fields')) {
    function oyiso_wc_variation_inline_get_fields(): array
    {
        return [
            [
                'id' => 'oyiso_wc_variation_quick_ops',
                'type' => 'tabbed',
                'title' => '快捷操作',
                'tabs' => [
                    [
                        'title' => '属性',
                        'icon' => 'fas fa-tags',
                        'fields' => [
                            [
                                'id' => 'oyiso_wc_quick_attributes_enabled',
                                'type' => 'switcher',
                                'title' => '启用快速属性',
                                'label' => '在产品编辑页属性面板中增加「快速添加」按钮，粘贴属性值列表即可批量创建并分配。',
                                'default' => false,
                            ],
                        ],
                    ],
                    [
                        'title' => '变量',
                        'icon' => 'fas fa-cubes',
                        'fields' => [
                            [
                                'id' => 'oyiso_wc_variation_inline_enabled',
                                'type' => 'switcher',
                                'title' => '启用变体快速编辑',
                                'label' => '在变体列表每行直接编辑常规价、销售价、库存状态、封面与启用开关，无需展开。',
                                'default' => false,
                            ],
                            [
                                'id' => 'oyiso_wc_variation_image_match_enabled',
                                'type' => 'switcher',
                                'title' => '启用变体封面匹配',
                                'label' => '使用产品画廊或从媒体库手动多选的图片，按文件名匹配属性值，预览并批量保存变体封面。',
                                'default' => false,
                            ],
                            [
                                'id' => 'oyiso_wc_variation_sku_batch_enabled',
                                'type' => 'switcher',
                                'title' => '启用多功能批量操作',
                                'label' => '在变体批量操作下拉框的「橘子猫头」分组中提供 SKU 生成、补全、清除及清除全部变体封面，支持自定义 SKU 前缀。',
                                'default' => false,
                            ],
                            [
                                'id' => 'oyiso_wc_variation_inline_unlimited_pagination',
                                'type' => 'switcher',
                                'title' => '解除变体分页',
                                'label' => 'WooCommerce 默认每页显示 15 个变体，开启后一次性加载全部变体。',
                                'default' => false,
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
