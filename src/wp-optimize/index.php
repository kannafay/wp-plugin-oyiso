<?php

defined('ABSPATH') || exit;

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'id'       => 'wp-optimize',
        'title'    => 'WordPress 优化',
        'icon'     => 'fab fa-wordpress',
        'priority' => 10,
    ]);
}

require_once __DIR__ . '/gutenberg-editor/index.php';
require_once __DIR__ . '/wp-update/index.php';
require_once __DIR__ . '/email-control/index.php';
require_once __DIR__ . '/security/index.php';
