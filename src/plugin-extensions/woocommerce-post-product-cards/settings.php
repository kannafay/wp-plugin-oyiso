<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_wc_post_product_cards_get_fields')) {
    /** @return list<array<string, mixed>> */
    function oyiso_wc_post_product_cards_get_fields(): array
    {
        $defaults = Oyiso_WC_Post_Product_Cards::getDefaults();

        return [
            [
                'id' => Oyiso_WC_Post_Product_Cards::OPTION_ENABLED,
                'type' => 'switcher',
                'title' => '文章产品卡片',
                'label' => '在文章编辑页提供产品卡片 Meta Box，支持多商品与可变商品指定变体插入，内置多套明暗风格模板。',
                'default' => false,
            ],
            [
                'id' => Oyiso_WC_Post_Product_Cards::OPTION_SETTINGS,
                'type' => 'tabbed',
                'title' => '文章产品卡片设置',
                'dependency' => [Oyiso_WC_Post_Product_Cards::OPTION_ENABLED, '==', true],
                'sanitize' => [Oyiso_WC_Post_Product_Cards::class, 'sanitizeSettings'],
                'tabs' => [
                    [
                        'title' => '外观模板',
                        'icon' => 'fas fa-palette',
                        'fields' => [
                            [
                                'id' => 'template',
                                'type' => 'widget',
                                'widget' => 'post-product-cards-template',
                                'title' => '产品卡模板',
                                'default' => $defaults['template'],
                                'widget_data' => [Oyiso_WC_Post_Product_Cards::class, 'templateWidgetData'],
                            ],
                            [
                                'id' => 'accent',
                                'type' => 'widget',
                                'widget' => 'post-product-cards-accent',
                                'title' => '强调色',
                                'default' => $defaults['accent'],
                                'widget_data' => [Oyiso_WC_Post_Product_Cards::class, 'accentWidgetData'],
                            ],
                            [
                                'type' => 'widget',
                                'widget' => 'post-product-cards-preview',
                                'title' => '实时预览',
                                'widget_data' => [Oyiso_WC_Post_Product_Cards::class, 'previewWidgetData'],
                            ],
                        ],
                    ],
                    [
                        'title' => '插入规则与内容',
                        'icon' => 'fas fa-sliders-h',
                        'fields' => [
                            [
                                'id' => 'placement',
                                'type' => 'tabbed',
                                'title' => '默认插入规则',
                                'default' => $defaults['placement'],
                                'tabs' => [
                                    [
                                        'value' => 'smart_inline',
                                        'title' => '智能穿插',
                                        'desc' => '优先插在 H2/H3 自然分节处，自动避开容器、导语与紧随列表/表格/图片；长文保持至少 2 段间距，短中篇自动归组至文末；若含短代码则按短代码渲染。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'after_content',
                                        'title' => '文章末尾',
                                        'desc' => '将本篇关联的全部产品卡片统一展示在文章正文结束处。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'before_content',
                                        'title' => '文章开头',
                                        'desc' => '在文章正文顶部展示全部关联产品卡片，适合导购与优惠快讯。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'after_first_p',
                                        'title' => '首段之后',
                                        'desc' => '在正文第一段结束后立即插入产品卡片，提升首屏曝光与点击率。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'manual_only',
                                        'title' => '仅短代码',
                                        'desc' => '不自动插入，仅在短代码位置渲染：支持 <code class="oyiso-copy-code">[oyiso_product_cards]</code>、单品/变体声明式 <code class="oyiso-copy-code">[oyiso_product_cards id="123" variation="456"]</code> 及多品 <code class="oyiso-copy-code">[oyiso_product_cards ids="123:456,789"]</code>。',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'section_title',
                                'type' => 'text',
                                'title' => '组合区标题',
                                'placeholder' => '留空不显示（如 Featured Products / 文内推荐）',
                                'default' => $defaults['section_title'],
                            ],
                            [
                                'id' => 'cta_text',
                                'type' => 'text',
                                'title' => '按钮文案',
                                'default' => $defaults['cta_text'],
                                'desc' => '留空时自动按站点语言使用默认文案。',
                            ],
                            [
                                'id' => 'show_price',
                                'type' => 'switcher',
                                'title' => '显示商品价格',
                                'label' => '展示实时价格及促销折扣标签。',
                                'default' => $defaults['show_price'],
                            ],
                            [
                                'id' => 'show_attributes',
                                'type' => 'switcher',
                                'title' => '显示规格与变体',
                                'label' => '展示所选变体的具体属性标签或可变商品规格数量。',
                                'default' => $defaults['show_attributes'],
                            ],
                            [
                                'id' => 'show_excerpt',
                                'type' => 'switcher',
                                'title' => '显示商品简介',
                                'label' => '展示两行以内商品简述，紧凑横条模板自动隐藏以保持轻盈。',
                                'default' => $defaults['show_excerpt'],
                            ],
                            [
                                'id' => 'open_new_tab',
                                'type' => 'switcher',
                                'title' => '新标签页打开',
                                'label' => '点击卡片图片、标题或按钮时在新窗口打开商品页，避免打断阅读。',
                                'default' => $defaults['open_new_tab'],
                            ],
                            [
                                'id' => 'nofollow',
                                'type' => 'switcher',
                                'title' => '添加 nofollow',
                                'label' => '为卡片外链附加 rel="nofollow sponsored" 属性。',
                                'default' => $defaults['nofollow'],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
