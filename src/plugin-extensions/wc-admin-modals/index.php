<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Admin_Modals')) {
    final class Oyiso_WC_Admin_Modals
    {
        public const HANDLE = 'oyiso-wc-admin-modals';

        public static function enqueue(): void
        {
            $cssPath = __DIR__ . '/assets/wc-admin-modals.css';
            $jsPath = __DIR__ . '/assets/wc-admin-modals.js';
            $assetPath = __DIR__ . '/assets/wc-admin-modals.asset.php';

            $styleDeps = ['oyiso-admin-theme'];
            $osCssPath = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.css';
            if (is_readable($osCssPath)) {
                wp_enqueue_style(
                    'oyiso-overlayscrollbars',
                    plugins_url('../../admin/assets/overlayscrollbars.min.css', __FILE__),
                    [],
                    (string) filemtime($osCssPath)
                );
                $styleDeps[] = 'oyiso-overlayscrollbars';
            }

            if (is_readable($cssPath)) {
                wp_enqueue_style(
                    self::HANDLE,
                    plugins_url('assets/wc-admin-modals.css', __FILE__),
                    $styleDeps,
                    (string) filemtime($cssPath)
                );
            }

            if (!is_readable($jsPath)) {
                return;
            }

            $asset = is_readable($assetPath) ? include $assetPath : [];
            $deps = is_array($asset['dependencies'] ?? null) ? $asset['dependencies'] : ['wp-element'];
            $version = is_string($asset['version'] ?? null) && $asset['version'] !== ''
                ? $asset['version']
                : (string) filemtime($jsPath);

            wp_enqueue_script(
                self::HANDLE,
                plugins_url('assets/wc-admin-modals.js', __FILE__),
                $deps,
                $version,
                true
            );
        }
    }
}
