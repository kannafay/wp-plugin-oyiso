<?php

defined('ABSPATH') || exit;

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'id'       => 'notifications',
        'title'    => '通知与集成',
        'icon'     => 'fas fa-bell',
        'priority' => 30,
    ]);
}

require_once __DIR__ . '/channels.php';
require_once __DIR__ . '/wecom/index.php';
require_once __DIR__ . '/event-notifier.php';
require_once __DIR__ . '/telegram/index.php';
require_once __DIR__ . '/order-email-html/index.php';

if (class_exists(Oyiso_Admin_Settings::class)) {
    $notification_fields = [];
    if (function_exists('oyiso_notify_channels_get_fields')) {
        $notification_fields = array_merge($notification_fields, oyiso_notify_channels_get_fields());
    }
    if (function_exists('oyiso_telegram_notify_get_fields')) {
        $notification_fields = array_merge($notification_fields, oyiso_telegram_notify_get_fields());
    }
    if (function_exists('oyiso_order_email_html_get_fields')) {
        $notification_fields = array_merge($notification_fields, oyiso_order_email_html_get_fields());
    }

    Oyiso_Admin_Settings::register([
        'parent'   => 'notifications',
        'id'       => 'order-notifications',
        'tab_id'   => 'shop/order-notifications',
        'title'    => '消息通知',
        'icon'     => 'fas fa-bell',
        'priority' => 10,
        'fields'   => $notification_fields,
    ]);
}
