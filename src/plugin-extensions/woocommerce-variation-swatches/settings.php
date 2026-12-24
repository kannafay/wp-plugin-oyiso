<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_wc_variation_swatches_get_fields')) {
    /** @return list<array<string, mixed>> */
    function oyiso_wc_variation_swatches_get_fields(): array
    {
        $defaults = Oyiso_WC_Variation_Swatches::getDefaults();

        return [
            [
                'id' => 'oyiso_wc_variation_swatches_enabled',
                'type' => 'switcher',
                'title' => '变体色块与选规格',
                'label' => '将商品详情页下拉框替换为色块/图片/胶囊选择器，并在商品卡片提供单行预览、选规格弹窗或卡片直出加购。',
                'default' => false,
            ],
            [
                'id' => 'oyiso_wc_variation_swatches_options',
                'type' => 'tabbed',
                'title' => '变体色块设置',
                'dependency' => ['oyiso_wc_variation_swatches_enabled', '==', true],
                'sanitize' => [Oyiso_WC_Variation_Swatches::class, 'sanitizeSettings'],
                'tabs' => [
                    [
                        'title' => '展示与交互',
                        'icon' => 'fas fa-sliders-h',
                        'fields' => [
                            [
                                'id' => 'single_enabled',
                                'type' => 'switcher',
                                'title' => '替换详情页选择器',
                                'label' => '在商品详情页直接渲染色块/图块/胶囊替代原生下拉框（无弹窗），保留 WooCommerce 原生变体联动。',
                                'default' => $defaults['single_enabled'],
                            ],
                            [
                                'id' => 'single_show_selected',
                                'type' => 'switcher',
                                'title' => '显示当前已选名称',
                                'label' => '在属性名称旁实时显示当前选中的变体值名称。',
                                'default' => $defaults['single_show_selected'],
                                'dependency' => ['single_enabled', '==', true],
                            ],
                            [
                                'id' => 'card_mode',
                                'type' => 'tabbed',
                                'title' => '卡片变体列表',
                                'default' => $defaults['card_mode'],
                                'tabs' => [
                                    [
                                        'value' => 'hybrid',
                                        'title' => '显示变体列表',
                                        'desc' => '在卡片展示变体，单属性点选后直接把下方按钮切换为加购，点「+N」或多属性时弹窗选规格。',
                                        'fields' => [
                                            [
                                                'id' => 'card_limit_mode',
                                                'type' => 'tabbed',
                                                'title' => '卡片显示数量',
                                                'default' => $defaults['card_limit_mode'],
                                                'tabs' => [
                                                    [
                                                        'value' => 'auto',
                                                        'title' => '按行数自动',
                                                        'desc' => '根据商品卡片宽度自动填满指定行数，超出部分显示「+N」按钮。',
                                                        'fields' => [
                                                            [
                                                                'id' => 'card_max_rows',
                                                                'type' => 'number',
                                                                'title' => '最多显示行数',
                                                                'min' => 1,
                                                                'max' => 5,
                                                                'step' => 1,
                                                                'unit' => '行',
                                                                'default' => $defaults['card_max_rows'],
                                                            ],
                                                        ],
                                                    ],
                                                    [
                                                        'value' => 'fixed',
                                                        'title' => '固定数量',
                                                        'desc' => '设置卡片固定展示的数量，超出部分显示「+N」按钮。',
                                                        'fields' => [
                                                            [
                                                                'id' => 'card_max_swatches',
                                                                'type' => 'number',
                                                                'title' => '最多显示数量',
                                                                'min' => 1,
                                                                'max' => 99,
                                                                'step' => 1,
                                                                'unit' => '个',
                                                                'default' => $defaults['card_max_swatches'],
                                                            ],
                                                        ],
                                                    ],
                                                    [
                                                        'value' => 'all',
                                                        'title' => '全部显示',
                                                        'desc' => '在商品卡片上直接展示该属性的全部变体，不折叠也不显示「+N」按钮。',
                                                        'fields' => [],
                                                    ],
                                                ],
                                            ],
                                            [
                                                'id' => 'card_primary_attribute',
                                                'type' => 'select',
                                                'refreshable' => true,
                                                'title' => '卡片主属性',
                                                'options' => [Oyiso_WC_Variation_Swatches::class, 'getAttributeSelectOptions'],
                                                'default' => $defaults['card_primary_attribute'],
                                                'desc' => '单行预览模式优先展示该属性；选「自动」时取商品第一个可变属性。',
                                            ],
                                            [
                                                'id' => 'card_update_image',
                                                'type' => 'switcher',
                                                'title' => '点选切换卡片封面',
                                                'label' => '点击卡片上的色块/图块时，即时替换为对应变体的商品图。',
                                                'default' => $defaults['card_update_image'],
                                            ],
                                        ],
                                    ],
                                    [
                                        'value' => 'modal',
                                        'title' => '不显示（仅弹窗）',
                                        'desc' => '不在卡片展示变体，点击按钮直接打开选规格弹窗。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'off',
                                        'title' => '关闭',
                                        'desc' => '关闭商品卡片的变体展示与选规格弹窗，保留主题默认行为。',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'modal_show_sku',
                                'type' => 'switcher',
                                'title' => '弹窗显示 SKU 与库存',
                                'label' => '在选规格弹窗顶部展示当前匹配变体的 SKU 和库存状态。',
                                'default' => $defaults['modal_show_sku'],
                                'dependency' => ['card_mode', '!=', 'off'],
                            ],
                            [
                                'id' => 'modal_default_view',
                                'type' => 'tabbed',
                                'title' => '弹窗默认视图',
                                'default' => $defaults['modal_default_view'],
                                'dependency' => ['card_mode', '!=', 'off'],
                                'tabs' => [
                                    [
                                        'value' => 'small',
                                        'title' => '小图',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'large',
                                        'title' => '大图',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'list',
                                        'title' => '列表',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'after_add_to_cart',
                                'type' => 'select',
                                'title' => '加购后行为',
                                'options' => [
                                    'drawer' => '打开侧边购物车',
                                    'stay' => '仅提示',
                                    'redirect' => '跳转购物车',
                                ],
                                'default' => $defaults['after_add_to_cart'],
                                'desc' => '控制商品详情页、选规格弹窗及卡片加购成功后的行为；选「打开侧边购物车」时自动唤起主题迷你购物车边栏（兼容 WoodMart、区块迷你购物车等）。',
                            ],
                            [
                                'id' => 'show_tooltip',
                                'type' => 'switcher',
                                'title' => '悬停名称浮层',
                                'label' => '鼠标悬停在图片块上时，在页面顶层显示完整名称（自动防卡片裁切）。',
                                'default' => $defaults['show_tooltip'],
                            ],
                            [
                                'id' => 'tooltip_font_size',
                                'type' => 'number',
                                'title' => '浮层提示字号',
                                'min' => 10,
                                'max' => 20,
                                'step' => 1,
                                'unit' => 'px',
                                'default' => $defaults['tooltip_font_size'],
                                'dependency' => ['show_tooltip', '==', true],
                            ],
                        ],
                    ],
                    [
                        'title' => '外观与尺寸',
                        'icon' => 'fas fa-palette',
                        'fields' => [
                            [
                                'id' => 'default_style',
                                'type' => 'select',
                                'title' => '默认属性样式',
                                'options' => [
                                    'auto_image' => '自动变体图',
                                    'image_label' => '图 + 文字',
                                    'label' => '文字胶囊',
                                ],
                                'default' => $defaults['default_style'],
                                'desc' => '「自动变体图」直接读取各变体封面图，免手动配图。',
                            ],
                            [
                                'id' => 'swatch_image_size',
                                'type' => 'select',
                                'refreshable' => true,
                                'title' => '变体图片尺寸',
                                'options' => [Oyiso_WC_Variation_Swatches::class, 'getImageSizeOptions'],
                                'default' => $defaults['swatch_image_size'],
                                'desc' => '选择已生成的缩略图规格，避免直接输出原图拖慢加载；默认使用 150px 缩略图。',
                            ],
                            [
                                'id' => 'oos_behavior',
                                'type' => 'select',
                                'title' => '缺货 / 不可用样式',
                                'options' => [
                                    'cross' => '置灰斜线',
                                    'blur' => '仅置灰',
                                    'hide' => '隐藏',
                                ],
                                'default' => $defaults['oos_behavior'],
                            ],
                            [
                                'id' => 'border_radius',
                                'type' => 'number',
                                'title' => '色块圆角',
                                'min' => 0,
                                'max' => 999,
                                'step' => 1,
                                'unit' => 'px',
                                'default' => $defaults['border_radius'],
                                'desc' => '可填具体像素值：0 为直角方形，4–8 为精致圆角，999 为正圆/胶囊。',
                            ],
                            [
                                'id' => 'swatch_size',
                                'type' => 'number',
                                'title' => '详情页 / 弹窗图块尺寸',
                                'min' => 20,
                                'max' => 72,
                                'step' => 1,
                                'unit' => 'px',
                                'default' => $defaults['swatch_size'],
                            ],
                            [
                                'id' => 'card_swatch_size',
                                'type' => 'number',
                                'title' => '产品卡片图块尺寸',
                                'min' => 18,
                                'max' => 56,
                                'step' => 1,
                                'unit' => 'px',
                                'default' => $defaults['card_swatch_size'],
                            ],
                            [
                                'id' => 'theme_mode',
                                'type' => 'tabbed',
                                'title' => '深浅色模式',
                                'default' => $defaults['theme_mode'],
                                'tabs' => [
                                    [
                                        'value' => 'auto',
                                        'title' => '自动适配',
                                        'desc' => '自动识别商品卡片与页面背景明暗，适配浅色与深色主题。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'light',
                                        'title' => '浅色',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'dark',
                                        'title' => '深色',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'accent_color',
                                'type' => 'widget',
                                'widget' => 'color-picker',
                                'title' => '强调色',
                                'default' => $defaults['accent_color'],
                                'widget_data' => [Oyiso_WC_Variation_Swatches::class, 'accentWidgetData'],
                                'desc' => '用于选中描边、弹窗价格、主按钮背景与文字胶囊高亮，支持预设色块与自定义取色。',
                            ],
                            [
                                'id' => 'accent_text_mode',
                                'type' => 'tabbed',
                                'title' => '强调色文字颜色',
                                'default' => $defaults['accent_text_mode'],
                                'tabs' => [
                                    [
                                        'value' => 'auto',
                                        'title' => '自动',
                                        'desc' => '根据强调色明暗自动计算高对比度黑白文字。',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'custom',
                                        'title' => '自定义',
                                        'desc' => '手动指定按钮与文字胶囊的文字及图标颜色。',
                                        'fields' => [
                                            [
                                                'id' => 'accent_text_color',
                                                'type' => 'widget',
                                                'widget' => 'color-picker',
                                                'title' => '',
                                                'label' => '自定义文字颜色',
                                                'default' => $defaults['accent_text_color'],
                                                'widget_data' => [Oyiso_WC_Variation_Swatches::class, 'accentTextWidgetData'],
                                            ],
                                        ],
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
