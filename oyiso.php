<?php
/*
Plugin Name: 橘子猫头
Description: 橘子猫头的多功能实用插件
Version:     2.0.0
Requires at least: 6.8
Requires PHP: 8.2
Author:      橘子猫头
Update URI:  https://github.com/kannafay/wp-plugin-oyiso
Text Domain: oyiso
Domain Path: /languages
*/

defined('ABSPATH') || exit;

add_action('init', function () {
    load_plugin_textdomain('oyiso', false, dirname(plugin_basename(__FILE__)) . '/languages');

    $locale = determine_locale();
    $mofile = plugin_dir_path(__FILE__) . 'languages/oyiso-' . $locale . '.mo';

    if (is_readable($mofile)) {
        unload_textdomain('oyiso');
        load_textdomain('oyiso', $mofile);
    }
});

add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
    $label = __('Settings');
    $settings_link = '<a href="plugins.php?page=oyiso">' . $label . '</a>';
    array_unshift($links, $settings_link);
    return $links;
});

require_once plugin_dir_path(__FILE__) . 'src/_init.php';

register_activation_hook(__FILE__, static function (): void {
    if (!class_exists('Oyiso_Admin_Settings')) {
        require_once plugin_dir_path(__FILE__) . 'src/admin/settings.php';
    }
    if (class_exists('Oyiso_Admin_Settings')) {
        Oyiso_Admin_Settings::onActivate();
    }
});
