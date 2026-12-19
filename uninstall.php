<?php

declare(strict_types=1);

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

require_once __DIR__ . '/src/secrets.php';
require_once __DIR__ . '/src/general-settings.php';

if (is_multisite() && function_exists('get_sites') && function_exists('switch_to_blog')) {
    $siteIds = get_sites(['fields' => 'ids', 'number' => 0]);
    if (is_array($siteIds)) {
        foreach ($siteIds as $siteId) {
            switch_to_blog((int) $siteId);
            try {
                Oyiso_General_Settings::purgeCurrentSiteData();
            } finally {
                restore_current_blog();
            }
        }
    }
} else {
    Oyiso_General_Settings::purgeCurrentSiteData();
}
