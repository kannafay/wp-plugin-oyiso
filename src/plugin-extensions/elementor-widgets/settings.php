<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

/** @return list<array<string, mixed>> */
function oyiso_elementor_widgets_get_fields(): array
{
    return [
        [
            'id' => 'opt-elementor-widgets',
            'type' => 'switcher',
            'title' => 'Elementor 小部件',
            'label' => '开启后将在 Elementor 编辑器中启用橘子猫头小部件分类及相关组件。',
            'default' => false,
        ],
    ];
}
