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
                'type' => 'fieldset',
                'class' => 'oyiso-product-variation-options',
                'fields' => [
                    [
                        'id' => 'oyiso_wc_quick_attributes_enabled',
                        'type' => 'switcher',
                        'title' => '快速属性',
                        'label' => '在商品编辑页「属性」面板增加「快速添加」入口，粘贴属性值列表即可批量创建并分配。',
                        'default' => false,
                    ],
                    [
                        'id' => 'oyiso_wc_variation_inline_enabled',
                        'type' => 'switcher',
                        'title' => '变体行内编辑',
                        'label' => '在变体列表行内直接编辑常规价、促销价、库存状态、封面与启用状态，无需逐条展开。',
                        'default' => false,
                    ],
                    [
                        'type' => 'fieldset',
                        'dependency' => ['oyiso_wc_variation_inline_enabled', '==', true],
                        'fields' => [
                            [
                                'id' => 'oyiso_wc_variation_image_match_enabled',
                                'type' => 'switcher',
                                'title' => '变体封面匹配',
                                'label' => '支持从商品图库或媒体库多选图片，按文件名自动匹配变体属性，预览后批量保存封面。',
                                'default' => false,
                            ],
                            [
                                'id' => 'oyiso_wc_variation_sku_batch_enabled',
                                'type' => 'switcher',
                                'title' => '变体批量工具',
                                'label' => '在变体列表工具栏提供 SKU 批量生成、补全、手动编辑、清空及清除全部封面，支持自定义前缀与实时预览。',
                                'default' => false,
                            ],
                            [
                                'id' => 'oyiso_wc_variation_inline_unlimited_pagination',
                                'type' => 'switcher',
                                'title' => '变体不分页加载',
                                'label' => 'WooCommerce 默认每页仅加载 15 个变体，开启后一次性加载全部变体。',
                                'default' => false,
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
