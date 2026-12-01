<?php

defined('ABSPATH') || exit;

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'id'       => 'oyiso-update-backup',
        'title'    => '备份与更新',
        'icon'     => 'fas fa-hdd',
        'priority' => 50,
    ]);
}

require_once __DIR__ . '/update/index.php';
require_once __DIR__ . '/backup/index.php';
