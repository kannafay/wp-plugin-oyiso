<?php

defined('ABSPATH') || exit;

if (!function_exists('oyiso_get_site_locale')) {
    function oyiso_get_site_locale(): string
    {
        $site_locale = function_exists('get_locale') ? (string) get_locale() : '';

        if (!$site_locale && function_exists('get_bloginfo')) {
            $site_language = (string) get_bloginfo('language');

            if ($site_language !== '') {
                $site_locale = str_replace('-', '_', $site_language);
            }
        }

        return $site_locale ?: 'en_US';
    }
}

if (!function_exists('oyiso_translate_for_locale')) {
    function oyiso_translate_for_locale(string $text, string $locale): string
    {
        static $catalogs = [];
        $mofile = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'languages' . DIRECTORY_SEPARATOR . 'oyiso-' . $locale . '.mo';

        if (!is_readable($mofile)) {
            return $text;
        }

        if (!array_key_exists($locale, $catalogs)) {
            if (!class_exists('\MO')) {
                require_once ABSPATH . WPINC . '/pomo/mo.php';
            }

            $mo = new \MO();
            $catalogs[$locale] = $mo->import_from_file($mofile) ? $mo : false;
        }

        if (!$catalogs[$locale]) {
            return $text;
        }

        $translated = $catalogs[$locale]->translate($text);

        return is_string($translated) && $translated !== '' ? $translated : $text;
    }
}

if (!function_exists('oyiso_translate_for_site_locale')) {
    function oyiso_translate_for_site_locale(string $text): string
    {
        return oyiso_translate_for_locale($text, oyiso_get_site_locale());
    }
}

if (!function_exists('oyiso_t')) {
    function oyiso_t(string $text): string
    {
        return oyiso_translate_for_site_locale($text);
    }
}

if (!function_exists('oyiso_t_sprintf')) {
    function oyiso_t_sprintf(string $text, ...$args): string
    {
        return sprintf(oyiso_t($text), ...$args);
    }
}

if (!function_exists('oyiso_get_editor_locale')) {
    function oyiso_get_editor_locale(): string
    {
        return 'en_US';
    }
}

if (!function_exists('oyiso_editor_t')) {
    function oyiso_editor_t(string $english): string
    {
        return oyiso_translate_for_locale($english, oyiso_get_editor_locale());
    }
}
