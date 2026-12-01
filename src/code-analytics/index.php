<?php

defined('ABSPATH') || exit;

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'id'       => 'code-analytics',
        'title'    => '代码与统计',
        'icon'     => 'fas fa-chart-bar',
        'priority' => 45,
    ]);
}

require_once __DIR__ . '/custom-code/index.php';
require_once __DIR__ . '/content-view-metrics/index.php';
