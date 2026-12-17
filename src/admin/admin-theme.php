<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

function oyiso_enqueue_admin_theme_assets(): void
{
    wp_enqueue_style(
        'oyiso-admin-theme',
        plugins_url('assets/admin-theme.css', __FILE__),
        [],
        (string) filemtime(__DIR__ . '/assets/admin-theme.css')
    );
    if (class_exists('Oyiso_General_Settings')) {
        $accentCss = Oyiso_General_Settings::buildAdminAccentCss();
        if ($accentCss !== '') {
            wp_add_inline_style('oyiso-admin-theme', $accentCss);
        }
    }
    wp_enqueue_style('oyiso-modals', plugins_url('assets/modals.css', __FILE__), ['oyiso-admin-theme'], (string) filemtime(__DIR__ . '/assets/modals.css'));
    // The admin-bar update dialog runs inline before footer scripts.
    wp_enqueue_script('oyiso-modal-motion', plugins_url('assets/modal-motion.js', __FILE__), [], (string) filemtime(__DIR__ . '/assets/modal-motion.js'), false);
}

add_action('admin_enqueue_scripts', 'oyiso_enqueue_admin_theme_assets');
