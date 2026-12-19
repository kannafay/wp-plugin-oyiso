<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_compliance_popup_get_fields')) {
    /** @return list<array<string, mixed>> */
    function oyiso_compliance_popup_get_fields(): array
    {
        $defaults = Oyiso_Compliance_Popup::getDefaults();

        return [
            [
                'id' => Oyiso_Compliance_Popup::OPTION_ENABLED,
                'type' => 'switcher',
                'title' => '网站合规弹窗',
                'label' => '面向首次访问访客展示年龄验证或 Cookie 隐私同意弹窗，支持多套模板、明暗主题与 SEO 爬虫放行。',
                'default' => false,
            ],
            [
                'id' => Oyiso_Compliance_Popup::OPTION_SETTINGS,
                'type' => 'tabbed',
                'title' => '网站合规弹窗设置',
                'dependency' => [Oyiso_Compliance_Popup::OPTION_ENABLED, '==', true],
                'sanitize' => [Oyiso_Compliance_Popup::class, 'sanitizeSettings'],
                'tabs' => [
                    [
                        'title' => '年龄验证',
                        'icon' => 'fas fa-shield-alt',
                        'fields' => [
                            [
                                'id' => 'age_enabled',
                                'type' => 'switcher',
                                'title' => '启用年龄验证',
                                'label' => '要求访客确认已达到法定年龄后方可继续浏览网站。',
                                'default' => $defaults['age_enabled'],
                            ],
                            [
                                'id' => 'age_minimum',
                                'type' => 'number',
                                'title' => '法定最低年龄',
                                'min' => 13,
                                'max' => 25,
                                'step' => 1,
                                'unit' => '岁',
                                'default' => $defaults['age_minimum'],
                                'desc' => '文案中的 <code class="oyiso-copy-code">{age}</code> 占位符将自动替换为该数值。',
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_title',
                                'type' => 'text',
                                'title' => '弹窗标题',
                                'default' => $defaults['age_title'],
                                'tokens' => ['{age}'],
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_message',
                                'type' => 'wp_editor',
                                'class' => 'oyiso-maintenance-message-field',
                                'title' => '验证说明',
                                'default' => $defaults['age_message'],
                                'height' => '100px',
                                'tokens' => ['{age}'],
                                'desc' => '支持可视化编辑与 <code class="oyiso-copy-code">{age}</code> 占位符；留空时自动使用站点语言默认文案。',
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_confirm_button',
                                'type' => 'text',
                                'title' => '确认进入按钮',
                                'default' => $defaults['age_confirm_button'],
                                'tokens' => ['{age}'],
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_deny_button',
                                'type' => 'text',
                                'title' => '拒绝离开按钮',
                                'default' => $defaults['age_deny_button'],
                                'tokens' => ['{age}'],
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_deny_url',
                                'type' => 'text',
                                'title' => '拒绝后跳转链接',
                                'placeholder' => 'https://www.google.com',
                                'default' => $defaults['age_deny_url'],
                                'desc' => '留空时停留在弹窗内展示拒绝访问提示。',
                                'dependency' => ['age_enabled', '==', true],
                            ],
                            [
                                'id' => 'age_remember_days',
                                'type' => 'number',
                                'title' => '记住验证天数',
                                'min' => 0,
                                'max' => 365,
                                'step' => 1,
                                'unit' => '天',
                                'default' => $defaults['age_remember_days'],
                                'desc' => '填 0 表示仅在当前浏览器会话内有效。',
                                'dependency' => ['age_enabled', '==', true],
                            ],
                        ],
                    ],
                    [
                        'title' => 'Cookie 同意',
                        'icon' => 'fas fa-cookie-bite',
                        'fields' => [
                            [
                                'id' => 'cookie_enabled',
                                'type' => 'switcher',
                                'title' => '启用 Cookie 同意',
                                'label' => '遵循 GDPR 要求向访客征求 Cookie 使用同意；若同时开启年龄验证，将在年龄确认后顺接展示。',
                                'default' => $defaults['cookie_enabled'],
                            ],
                            [
                                'id' => 'cookie_layout',
                                'type' => 'tabbed',
                                'title' => '展示形态',
                                'default' => $defaults['cookie_layout'],
                                'dependency' => ['cookie_enabled', '==', true],
                                'tabs' => [
                                    [
                                        'value' => 'card',
                                        'title' => '右下浮卡',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'banner',
                                        'title' => '底部横幅',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'modal',
                                        'title' => '居中弹窗',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'cookie_title',
                                'type' => 'text',
                                'title' => '标题',
                                'default' => $defaults['cookie_title'],
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_message',
                                'type' => 'wp_editor',
                                'class' => 'oyiso-maintenance-message-field',
                                'title' => '说明内容',
                                'default' => $defaults['cookie_message'],
                                'height' => '100px',
                                'desc' => '支持可视化编辑与链接；留空时自动使用站点语言默认文案。',
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_accept_button',
                                'type' => 'text',
                                'title' => '接受按钮文案',
                                'default' => $defaults['cookie_accept_button'],
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_reject_button',
                                'type' => 'text',
                                'title' => '拒绝按钮文案',
                                'default' => $defaults['cookie_reject_button'],
                                'desc' => '留空时隐藏拒绝按钮，仅展示接受按钮。',
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_privacy_url',
                                'type' => 'text',
                                'title' => '隐私政策链接',
                                'placeholder' => '留空自动使用站点隐私政策页',
                                'default' => $defaults['cookie_privacy_url'],
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_privacy_label',
                                'type' => 'text',
                                'title' => '隐私链接文案',
                                'default' => $defaults['cookie_privacy_label'],
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                            [
                                'id' => 'cookie_remember_days',
                                'type' => 'number',
                                'title' => '记住选择天数',
                                'min' => 1,
                                'max' => 365,
                                'step' => 1,
                                'unit' => '天',
                                'default' => $defaults['cookie_remember_days'],
                                'dependency' => ['cookie_enabled', '==', true],
                            ],
                        ],
                    ],
                    [
                        'title' => '外观与预览',
                        'icon' => 'fas fa-palette',
                        'fields' => [
                            [
                                'id' => 'template',
                                'type' => 'widget',
                                'widget' => 'compliance-popup-template',
                                'title' => '弹窗模板',
                                'default' => $defaults['template'],
                                'widget_data' => [Oyiso_Compliance_Popup::class, 'templateWidgetData'],
                            ],
                            [
                                'id' => 'accent',
                                'type' => 'widget',
                                'widget' => 'compliance-popup-accent',
                                'title' => '强调色',
                                'default' => $defaults['accent'],
                                'widget_data' => [Oyiso_Compliance_Popup::class, 'accentWidgetData'],
                            ],
                            [
                                'type' => 'widget',
                                'widget' => 'compliance-popup-preview',
                                'title' => '实时预览',
                                'widget_data' => [Oyiso_Compliance_Popup::class, 'previewWidgetData'],
                            ],
                        ],
                    ],
                    [
                        'title' => '拦截与规则',
                        'icon' => 'fas fa-filter',
                        'fields' => [
                            [
                                'id' => 'bypass_role',
                                'type' => 'tabbed',
                                'title' => '登录用户免弹窗',
                                'default' => $defaults['bypass_role'],
                                'tabs' => [
                                    [
                                        'value' => 'off',
                                        'title' => '不豁免',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'admin',
                                        'title' => '仅管理员',
                                        'fields' => [],
                                    ],
                                    [
                                        'value' => 'logged_in',
                                        'title' => '所有已登录用户',
                                        'fields' => [],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'excluded_pages',
                                'type' => 'select',
                                'multiple' => true,
                                'refreshable' => true,
                                'title' => '排除页面',
                                'placeholder' => '选择不触发合规弹窗的页面（如隐私政策、服务条款）',
                                'options' => [Oyiso_Compliance_Popup::class, 'getPageOptions'],
                                'default' => $defaults['excluded_pages'],
                            ],
                            [
                                'id' => 'seo_allow_bots',
                                'type' => 'switcher',
                                'title' => 'SEO 友好（放行爬虫）',
                                'label' => '自动放行主流搜索引擎与社交预览爬虫，同时输出 data-nosnippet 避免干扰搜索摘要。',
                                'default' => $defaults['seo_allow_bots'],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
