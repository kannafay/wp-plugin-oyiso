<?php

defined('ABSPATH') || exit;

if (!class_exists(Oyiso_Admin_Settings::class)) {
    return;
}

if (!function_exists('oyiso_wc_quick_attributes_get_fields')) {
    function oyiso_wc_quick_attributes_get_fields(): array
    {
        return [];
    }
}
