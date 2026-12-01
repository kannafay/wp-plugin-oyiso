<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/** Serialize admin and REST writes to the same site option. */
function oyiso_with_settings_lock(callable $write): mixed
{
    global $wpdb;

    $lock = 'oyiso_settings_' . md5(DB_NAME . '/' . $wpdb->options);
    $acquired = (string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 1)', $lock));
    if ($acquired === '0') {
        return new WP_Error('oyiso_settings_busy', '设置正在保存，请重试。', ['status' => 409]);
    }
    if ($acquired !== '1') {
        return new WP_Error('oyiso_settings_save_failed', '插件设置保存失败。', ['status' => 500]);
    }
    try {
        // Bootstrap may have cached the option before this request acquired the lock.
        wp_cache_delete('oyiso', 'options');
        wp_cache_delete('alloptions', 'options');
        wp_cache_delete('notoptions', 'options');
        return $write();
    } finally {
        $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
    }
}
