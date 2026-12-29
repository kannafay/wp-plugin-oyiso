<?php
/*
Plugin Name: 橘子猫头
Description: 橘子猫头的多功能实用插件
Version:     2.1.4
Requires at least: 6.8
Requires PHP: 8.2
Author:      橘子猫头
Update URI:  https://github.com/kannafay/wp-plugin-oyiso
Text Domain: oyiso
Domain Path: /languages
*/

defined('ABSPATH') || exit;

if (PHP_VERSION_ID < 80200) {
    add_action('admin_notices', static function () {
        if (!current_user_can('activate_plugins')) {
            return;
        }
        printf(
            '<div class="notice notice-error"><p>%s</p></div>',
            esc_html(sprintf('橘子猫头插件需要 PHP 8.2 及以上版本（当前版本：%s），核心功能已暂停加载。', PHP_VERSION))
        );
    });
    return;
}

add_action('before_woocommerce_init', static function (): void {
    if (class_exists(\Automattic\WooCommerce\Utilities\FeaturesUtil::class)) {
        \Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility('custom_order_tables', __FILE__, true);
    }
});

add_action('init', static function (): void {
    $locale = determine_locale();
    $mofile = plugin_dir_path(__FILE__) . 'languages/oyiso-' . $locale . '.mo';

    if (is_readable($mofile)) {
        load_textdomain('oyiso', $mofile);
        return;
    }

    load_plugin_textdomain('oyiso', false, dirname(plugin_basename(__FILE__)) . '/languages');
});

add_filter('plugin_action_links_' . plugin_basename(__FILE__), static function ($links) {
    if (!is_array($links)) {
        return $links;
    }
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

register_deactivation_hook(__FILE__, static function (): void {
    foreach ([
        'oyiso_cleanup_login_limits',
        'oyiso_cleanup_reg_limits',
        'oyiso_agent_migrate_files',
        'oyiso_cleanup_order_email_files',
        'oyiso_agent_run_step',
        'oyiso_send_telegram_order_image',
        'oyiso_send_wecom_order_image',
    ] as $hook) {
        if (function_exists('wp_unschedule_hook')) {
            wp_unschedule_hook($hook);
        } else {
            wp_clear_scheduled_hook($hook);
        }
    }
    if (function_exists('as_unschedule_all_actions')) {
        foreach (['oyiso-agent', 'oyiso', 'oyiso-order-images'] as $group) {
            as_unschedule_all_actions('', [], $group);
        }
    }
    delete_option('oyiso_wc_product_table_rewrite_state');
    flush_rewrite_rules();
});
