<?php

defined('ABSPATH') || exit;

/**
 * WordPress设置
 */
if (class_exists(Oyiso_Admin_Settings::class)) {
Oyiso_Admin_Settings::register([
    'parent'   => 'wp-optimize',
    'id'       => 'wp-update',
    'title'    => '后台自动更新屏蔽',
    'icon'     => 'fas fa-sync-alt',
    'priority' => 1,
    'fields' => [
        [
            'type' => 'heading',
            'content' => '自动更新控制',
        ],
        [
            'id' => 'opt-ban-wp-core-auto-update',
            'type' => 'switcher',
            'title' => '禁用 WordPress 核心自动更新',
            'label' => '禁用 WordPress 核心自动更新并隐藏后台更新提示。',
            'default' => false
        ],
        [
            'id' => 'opt-ban-wp-plugin-auto-update',
            'type' => 'switcher',
            'title' => '禁用插件自动更新',
            'label' => '禁用第三方插件自动更新并隐藏更新提示（不影响橘子猫头自身更新检查）。',
            'default' => false
        ],
        [
            'id' => 'opt-ban-wp-theme-auto-update',
            'type' => 'switcher',
            'title' => '禁用主题自动更新',
            'label' => '禁用主题自动更新并隐藏更新提示。',
            'default' => false
        ],
    ]
]);
}

// 屏蔽WordPress核心自动更新及相关更新通知
if (!empty($options['opt-ban-wp-core-auto-update'])) {
    add_filter('auto_update_core', '__return_false');
    add_filter('pre_site_transient_update_core', 'oyiso_clear_core_update_data');
}

// 屏蔽WordPress插件自动更新及相关更新通知
if (!empty($options['opt-ban-wp-plugin-auto-update'])) {
    add_filter('auto_update_plugin', '__return_false');
    add_filter('pre_site_transient_update_plugins', 'oyiso_clear_plugin_update_data');
}

// 屏蔽WordPress主题自动更新及相关更新通知
if (!empty($options['opt-ban-wp-theme-auto-update'])) {
    add_filter('auto_update_theme', '__return_false');
    add_filter('pre_site_transient_update_themes', 'oyiso_clear_theme_update_data');
}

if (!function_exists('oyiso_clear_core_update_data')) {
    function oyiso_clear_core_update_data() {
        static $cache = null;
        if ($cache === null) {
            global $wp_version;
            $cache = (object) [
                'last_checked'    => time(),
                'version_checked' => $wp_version,
                'updates'         => [],
            ];
        }
        return $cache;
    }
}

if (!function_exists('oyiso_clear_plugin_update_data')) {
    function oyiso_clear_plugin_update_data() {
        $transient = (object) [
            'last_checked'    => time(),
            'checked'         => [],
            'response'        => [],
            'translations'    => [],
            'no_update'       => [],
        ];
        // 保留本插件自身已缓存的 GitHub 更新条目，避免屏蔽 WP 更新导致自更新失效
        if (class_exists('Oyiso_GitHub_Updater')) {
            $transient = (new Oyiso_GitHub_Updater())->injectStoredUpdate($transient);
        }
        return $transient;
    }
}

if (!function_exists('oyiso_clear_theme_update_data')) {
    function oyiso_clear_theme_update_data() {
        static $cache = null;
        if ($cache === null) {
            $cache = (object) [
                'last_checked'    => time(),
                'checked'         => [],
                'response'        => [],
                'translations'    => [],
                'no_update'       => [],
            ];
        }
        return $cache;
    }
}
