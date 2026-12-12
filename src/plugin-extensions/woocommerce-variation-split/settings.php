<?php

defined('ABSPATH') || exit;

if (!function_exists('oyiso_wc_variation_split_get_fields')) {
    function oyiso_wc_variation_split_get_fields(): array
    {
        return [
            [
                'id' => 'oyiso_wc_variation_split_enabled',
                'type' => 'switcher',
                'title' => '变体拆分',
                'label' => '在商品列表页批量选择可变商品，将其各变体拆分为独立的简单商品。',
                'default' => false,
            ],
            [
                'id' => 'oyiso_wc_variation_split_options',
                'type' => 'tabbed',
                'title' => '拆分配置',
                'dependency' => ['oyiso_wc_variation_split_enabled', '==', true],
                'tabs' => [
                    [
                        'title' => '基本设置',
                        'icon' => 'fas fa-cog',
                        'fields' => [
                            [
                                'id' => 'naming_rule',
                                'type' => 'text',
                                'title' => '命名规则',
                                'variables' => [
                                    '{parent}' => '父商品名称',
                                    '{attr}' => '属性值',
                                    '{sku}' => '变体 SKU',
                                    '{id}' => '变体 ID',
                                ],
                                'preview' => [
                                    'samples' => [
                                        '{parent}' => '示例商品',
                                        '{attr}' => '红色 / XL',
                                        '{sku}' => 'DEMO-RED-XL',
                                        '{id}' => '1024',
                                    ],
                                    'fallback' => '示例商品',
                                    'clean_dashes' => true,
                                ],
                                'default' => '{parent} {attr}',
                                'placeholder' => '{parent} {attr}',
                            ],
                            [
                                'id' => 'new_product_status',
                                'type' => 'select',
                                'title' => '生成商品状态',
                                'desc' => '拆分生成的新简单商品的默认发布状态。',
                                'options' => [
                                    'publish' => '发布',
                                    'draft' => '草稿',
                                    'pending' => '待审核',
                                ],
                                'default' => 'draft',
                            ],
                            [
                                'id' => 'original_product_action',
                                'type' => 'select',
                                'title' => '原商品处理方式',
                                'desc' => '拆分完成后对原可变商品的处理策略。',
                                'options' => [
                                    'keep' => '保留不变',
                                    'draft' => '转为草稿',
                                    'trash' => '移入回收站',
                                ],
                                'default' => 'keep',
                            ],
                        ],
                    ],
                    [
                        'title' => '数据复制',
                        'icon' => 'fas fa-copy',
                        'fields' => [
                            [
                                'id' => 'copy_fields',
                                'type' => 'select',
                                'multiple' => true,
                                'title' => '同步字段',
                                'placeholder' => '搜索并选择需要同步的数据字段…',
                                'desc' => '选择拆分时需从变体同步至新简单商品的数据字段。',
                                'options' => [
                                    '媒体与外观' => [
                                        'image' => '封面图片',
                                        'gallery' => '父商品图库',
                                    ],
                                    '价格与库存' => [
                                        'price' => '价格（常规价 + 促销价）',
                                        'sku' => 'SKU',
                                        'gtin' => 'GTIN',
                                        'stock' => '库存数据',
                                    ],
                                    '物流与描述' => [
                                        'weight_dimensions' => '重量与尺寸',
                                        'shipping_class' => '运费分类',
                                        'long_description' => '父商品详情描述',
                                        'short_description' => '父商品简短描述',
                                    ],
                                    '分类与属性' => [
                                        'categories' => '商品分类',
                                        'brand' => '商品品牌',
                                        'tags' => '商品标签',
                                        'attributes' => '属性（变体属性取当前值，其余属性保留）',
                                    ],
                                    '主题与 SEO 适配' => [
                                        'woodmart' => '适配 Woodmart 主题（扩展字段）',
                                        'seopress' => '适配 SEOPress（SEO 标题与描述）',
                                    ],
                                ],
                                'default' => [
                                    'image',
                                    'price',
                                    'sku',
                                    'gtin',
                                    'stock',
                                    'weight_dimensions',
                                    'shipping_class',
                                    'long_description',
                                    'short_description',
                                    'categories',
                                    'tags',
                                    'attributes',
                                    'brand',
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
