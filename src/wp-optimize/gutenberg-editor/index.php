<?php

defined('ABSPATH') || exit;

require_once __DIR__ . '/post-editor.php';

/**
 * 编辑器与评论
 */
if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'parent'   => 'wp-optimize',
        'id'       => 'gutenberg-editor',
        'title'    => '编辑器与评论',
        'icon'     => 'fas fa-edit',
        'priority' => 10,
        'fields'   => array_merge(
            [
                [
                    'type'    => 'heading',
                    'content' => '编辑器与评论',
                ],
            ],
            Oyiso_Post_Editor::getSettingsFields($options),
            [
                [
                    'id'      => 'opt-disable-comments',
                    'type'    => 'switcher',
                    'title'   => '禁用评论',
                    'label'   => '关闭全站或指定内容类型的评论入口与提交表单。',
                    'default' => false,
                ],
                [
                    'type'       => 'fieldset',
                    'title'      => '评论控制配置',
                    'dependency' => ['opt-disable-comments', '==', true],
                    'fields'     => [
                        [
                            'id'      => 'opt-disable-comments-scope',
                            'type'    => 'tabbed',
                            'title'   => '禁用范围',
                            'default' => 'selected',
                            'tabs'    => [
                                [
                                    'value'  => 'selected',
                                    'title'  => '指定内容类型',
                                    'desc'   => '仅列出支持评论的内容类型；如需保留商品评价，请勿选择商品（product）。',
                                    'fields' => [
                                        [
                                            'id'          => 'opt-disable-comments-post-types',
                                            'type'        => 'select',
                                            'multiple'    => true,
                                            'refreshable' => true,
                                            'title'       => '',
                                            'label'       => '禁用的内容类型',
                                            'placeholder' => '选择要禁用的内容类型',
                                            'options'     => 'Oyiso_Comments_Protection::postTypeOptions',
                                            'settings'    => [
                                                'no_results_text' => '没有匹配的内容类型',
                                            ],
                                            'sanitize'    => [Oyiso_Comments_Protection::class, 'sanitizePostTypes'],
                                            'default'     => [],
                                        ],
                                    ],
                                ],
                                [
                                    'value'  => 'all',
                                    'title'  => '全站禁用',
                                    'desc'   => '对站点全部内容类型关闭评论入口与提交表单。',
                                    'fields' => [],
                                ],
                            ],
                        ],
                        [
                            'id'      => 'opt-disable-comments-show-existing',
                            'type'    => 'switcher',
                            'title'   => '保留历史评论展示',
                            'label'   => '前台继续展示已禁用类型的历史评论。',
                            'desc'    => '关闭后隐藏前台已有评论及计数；评论数据仍保留在后台可管理。',
                            'default' => true,
                        ],
                        [
                            'id'      => 'opt-disable-comments-xmlrpc',
                            'type'    => 'switcher',
                            'title'   => '拦截 XML-RPC 评论提交',
                            'label'   => '仅拦截通过 XML-RPC 提交的评论，不影响其他 XML-RPC 接口。',
                            'desc'    => '若已在「安全防护」启用全站 XML-RPC 防护，无需重复开启。',
                            'default' => false,
                        ],
                        [
                            'id'      => 'opt-disable-comments-rest',
                            'type'    => 'switcher',
                            'title'   => '拦截 REST API 评论提交',
                            'label'   => '拦截通过 WordPress 与 WooCommerce REST API 提交的评论及商品评价。',
                            'desc'    => '对全部内容类型生效（含未勾选禁用的类型）；后台评论管理不受影响。',
                            'default' => false,
                        ],
                    ],
                ],
            ]
        ),
    ]);
}

Oyiso_Post_Editor::register($options);
