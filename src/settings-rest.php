<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Settings_REST
{
    private const OPTION = 'oyiso';
    private const VARIATION_OPTIONS = 'oyiso_wc_variation_quick_ops';
    private const CHECKOUT_OPTIONS = 'oyiso_wc_checkout_maintenance_options';
    private const CHECKOUT_COPY_FIELDS = ['title' => true, 'message' => true, 'button' => true];

    public static function registerRoutes(): void
    {
        register_rest_route('oyiso/v1', '/settings', [
            [
                'methods' => WP_REST_Server::READABLE,
                'permission_callback' => 'oyiso_can_access_settings_page',
                'callback' => [self::class, 'read'],
            ],
            [
                'methods' => 'PATCH',
                'permission_callback' => 'oyiso_can_access_settings_page',
                'callback' => [self::class, 'update'],
            ],
        ]);
    }

    public static function read(): WP_REST_Response
    {
        return new WP_REST_Response(self::settings(), 200, ['Cache-Control' => 'no-store, private']);
    }

    private static function settings(): array
    {
        $options = get_option(self::OPTION, []);
        $options = is_array($options) ? $options : [];
        $settings = ['opt-elementor-widgets' => !empty($options['opt-elementor-widgets'])];

        if (!class_exists(Oyiso_WC_Checkout_Maintenance::class)) {
            return $settings;
        }

        foreach (['oyiso_wc_product_table_enabled', 'oyiso_wc_variation_split_enabled', 'oyiso_wc_shipping_maintenance_enabled'] as $field) {
            $settings[$field] = !empty($options[$field]);
        }

        $variationOptions = $options[self::VARIATION_OPTIONS] ?? [];
        $variationOptions = is_array($variationOptions) ? $variationOptions : [];
        foreach ([
            'oyiso_wc_quick_attributes_enabled',
            'oyiso_wc_variation_inline_enabled',
            'oyiso_wc_variation_image_match_enabled',
            'oyiso_wc_variation_sku_batch_enabled',
            'oyiso_wc_variation_inline_unlimited_pagination',
        ] as $field) {
            $settings[self::VARIATION_OPTIONS][$field] = !empty($variationOptions[$field]);
        }

        $settings['oyiso_wc_checkout_maintenance_enabled'] = Oyiso_WC_Checkout_Maintenance::isEnabled();
        $settings[self::CHECKOUT_OPTIONS] = array_intersect_key(Oyiso_WC_Checkout_Maintenance::getSettings(), self::CHECKOUT_COPY_FIELDS);
        return $settings;
    }

    public static function update(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $body = $request->is_json_content_type() ? json_decode($request->get_body()) : null;
        if (!$body instanceof stdClass) {
            return new WP_Error('oyiso_settings_invalid_body', '请提交 JSON 对象。', ['status' => 400]);
        }

        $patch = self::validatePatch($body, self::settings());
        if (is_wp_error($patch)) {
            return $patch;
        }

        if (isset($patch[self::CHECKOUT_OPTIONS])) {
            $copy = $patch[self::CHECKOUT_OPTIONS];
            $patch[self::CHECKOUT_OPTIONS] = array_intersect_key(Oyiso_WC_Checkout_Maintenance::sanitizeSettings($copy), $copy);
        }

        return self::save($patch);
    }

    private static function validatePatch(stdClass $body, array $settings, string $prefix = ''): array|WP_Error
    {
        $patch = get_object_vars($body);
        if ($patch === []) {
            return new WP_Error('oyiso_settings_empty_patch', '请至少提供一项设置。', ['status' => 400]);
        }

        foreach ($patch as $field => $value) {
            $path = $prefix . $field;
            if (!array_key_exists($field, $settings)) {
                return new WP_Error('oyiso_settings_unknown_field', '此设置项未开放。', ['status' => 400, 'param' => $path]);
            }

            $current = $settings[$field];
            $valid = match (true) {
                is_array($current) => $value instanceof stdClass,
                is_bool($current) => is_bool($value),
                default => is_string($value),
            };
            if (!$valid) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确。', ['status' => 400, 'param' => $path]);
            }

            if ($value instanceof stdClass) {
                $nested = self::validatePatch($value, $current, $path . '.');
                if (is_wp_error($nested)) {
                    return $nested;
                }
                $patch[$field] = $nested;
            }
        }

        return $patch;
    }

    private static function save(array $patch): WP_REST_Response|WP_Error
    {
        global $wpdb;

        // Parallel PATCH requests must merge against the latest option value.
        $lock = 'oyiso_settings_' . md5(DB_NAME . '/' . $wpdb->options);
        $acquired = $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 1)', $lock));
        if ((string) $acquired === '0') {
            return new WP_Error('oyiso_settings_busy', '设置正在保存，请重试。', ['status' => 409]);
        }
        if ((string) $acquired !== '1') {
            return self::saveError();
        }

        try {
            return self::savePatch($patch);
        } finally {
            $wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $lock));
        }
    }

    private static function savePatch(array $patch): WP_REST_Response|WP_Error
    {
        global $wpdb;

        // Use the stored value for the merge so legacy keys survive read-time migrations.
        $raw = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", self::OPTION));
        if ($wpdb->last_error !== '') {
            return self::saveError();
        }
        $stored = maybe_unserialize($raw);
        $stored = is_array($stored) ? $stored : [];

        // Core may have cached the option during bootstrap, before this request got the lock.
        wp_cache_delete(self::OPTION, 'options');
        wp_cache_delete('alloptions', 'options');
        wp_cache_delete('notoptions', 'options');

        $next = array_replace_recursive($stored, $patch);
        if ($next === $stored) {
            return self::read();
        }

        // Keep core's option sanitizers on submitted values while preserving omitted fields.
        $preserveOmitted = static function (mixed $sanitized) use ($stored, $patch): array {
            if (!is_array($sanitized)) {
                return $stored;
            }
            $changes = array_intersect_key($sanitized, $patch);
            foreach ($changes as $field => $value) {
                if (is_array($patch[$field]) && is_array($value)) {
                    $changes[$field] = array_intersect_key($value, $patch[$field]);
                } elseif (is_array($patch[$field])) {
                    unset($changes[$field]);
                }
            }
            return array_replace_recursive($stored, $changes);
        };
        add_filter('sanitize_option_oyiso', $preserveOmitted, PHP_INT_MAX);
        $previousSuppression = $wpdb->suppress_errors(true);
        try {
            $saved = update_option(self::OPTION, $next);
        } finally {
            $wpdb->suppress_errors($previousSuppression);
            remove_filter('sanitize_option_oyiso', $preserveOmitted, PHP_INT_MAX);
        }

        return $saved ? self::read() : self::saveError();
    }

    private static function saveError(): WP_Error
    {
        return new WP_Error('oyiso_settings_save_failed', '插件设置保存失败。', ['status' => 500]);
    }
}

add_action('rest_api_init', [Oyiso_Settings_REST::class, 'registerRoutes']);
