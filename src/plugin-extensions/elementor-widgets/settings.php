<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

/** @return list<array<string, mixed>> */
function oyiso_elementor_widgets_get_fields(): array
{
    $widget_fields = [];
    $registry = function_exists('oyiso_get_elementor_widget_registry')
        ? oyiso_get_elementor_widget_registry()
        : [];

    foreach ($registry as $key => $meta) {
        $widget_fields[] = [
            'id'      => $key,
            'type'    => 'switcher',
            'title'   => (string) ($meta['title'] ?? $key),
            'label'   => (string) ($meta['label'] ?? ''),
            'default' => (bool) ($meta['default'] ?? true),
        ];
    }

    return [
        [
            'id'      => 'opt-elementor-widgets',
            'type'    => 'switcher',
            'title'   => 'Elementor 小部件',
            'label'   => '开启后在 Elementor 中注册橘子猫头分类及已启用的小部件。',
            'default' => false,
        ],
        [
            'id'         => 'oyiso_elementor_widgets_options',
            'type'       => 'fieldset',
            'class'      => 'oyiso-switcher-grid',
            'title'      => 'Elementor 小部件配置',
            'dependency' => ['opt-elementor-widgets', '==', true],
            'fields'     => $widget_fields,
        ],
    ];
}
