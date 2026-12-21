<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Agent_Config
{
    private const SECRETS = 'oyiso_agent_secrets';

    /** @return array<string, mixed> */
    public static function options(bool $fresh = false): array
    {
        if ($fresh) {
            global $wpdb;
            $stored = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'oyiso'));
            $options = is_string($stored)
                ? (is_serialized($stored) ? @unserialize($stored, ['allowed_classes' => false]) : $stored)
                : [];
        } else {
            $options = get_option('oyiso', []);
        }
        return is_array($options) ? $options : [];
    }

    public static function text(string $name, string $default = ''): string
    {
        $options = self::options();
        $advanced = $options['agent_advanced'] ?? [];
        $value = is_array($advanced) && in_array($name, ['max_steps', 'model'], true) && isset($advanced[$name]) ? $advanced[$name] : ($options['agent_' . $name] ?? $default);
        return is_string($value) || is_int($value) ? trim((string) $value) : $default;
    }

    public static function enabled(): bool
    {
        return !empty(self::options()['agent_enabled']);
    }

    public static function frontendEnabled(bool $fresh = false): bool
    {
        $options = self::options($fresh);
        return !empty($options['agent_enabled']) && in_array($options['agent_frontend'] ?? false, [true, 1, '1'], true);
    }

    public static function supported(): bool
    {
        return function_exists('wp_ai_client_prompt') && function_exists('wp_register_ability');
    }

    public static function maxSteps(): int
    {
        return max(2, min(25, (int) self::text('max_steps', '12')));
    }

    /** @return array<string, string> */
    public static function providers(): array
    {
        $providers = ['' => '自动选择'];
        if (!self::supported()) {
            return $providers;
        }
        try {
            Oyiso_Agent_Connectors::register();
            wp_ai_client_prompt();
            foreach (\WordPress\AiClient\AiClient::defaultRegistry()->getRegisteredProviderIds() as $id) {
                $preset = Oyiso_Agent_Connectors::preset($id);
                $providers[$id] = $preset !== '' ? Oyiso_Agent_Connectors::presets()[$preset]['name'] . '（Oyiso 预设）' : $id;
            }
        } catch (Throwable) {
            // The settings remain usable before a provider is installed.
        }
        return $providers;
    }

    public static function hasSecret(string $name): bool
    {
        return self::secret($name) !== '';
    }

    /** @return list<string> */
    public static function secretNames(): array
    {
        $stored = get_option(self::SECRETS, []);
        return array_values(array_unique(array_merge(['deepseek_key', 'gemini_key', 'agnes_key'], is_array($stored) ? array_filter(array_keys($stored), static fn(mixed $name): bool => is_string($name) && str_starts_with($name, 'connection_')) : [])));
    }

    public static function setSecret(string $name, string $value): bool
    {
        $stored = get_option(self::SECRETS, []);
        $secrets = is_array($stored) ? $stored : [];
        if ($value === '') {
            unset($secrets[$name]);
        } else {
            if (!function_exists('openssl_encrypt')) {
                return false;
            }
            $iv = random_bytes(12);
            $tag = '';
            $cipher = openssl_encrypt($value, 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, $iv, $tag, $name);
            if (!is_string($cipher)) {
                return false;
            }
            $secrets[$name] = base64_encode($iv . $tag . $cipher);
        }
        return update_option(self::SECRETS, $secrets, false) || get_option(self::SECRETS, []) === $secrets;
    }

    /** @return array<string, bool> */
    public static function secretStatus(): array
    {
        $status = [];
        foreach (self::secretNames() as $name) {
            $status[$name] = self::hasSecret($name);
        }
        return $status;
    }

    public static function credential(mixed $value): string
    {
        return is_string($value) ? $value : '';
    }

    public static function secret(string $name): string
    {
        $stored = get_option(self::SECRETS, []);
        $encoded = is_array($stored) && is_string($stored[$name] ?? null) ? $stored[$name] : '';
        $data = base64_decode($encoded, true);
        if (!is_string($data) || strlen($data) < 29 || !function_exists('openssl_decrypt')) {
            return '';
        }
        $plain = openssl_decrypt(substr($data, 28), 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, substr($data, 0, 12), substr($data, 12, 16), $name);
        return is_string($plain) ? $plain : '';
    }

    /** Keep credentials out of the plugin option, HTML and settings exports.
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function saveOptions(array $options): array
    {
        $options = Oyiso_Agent_Personalization::mergePreferences($options);
        $options[Oyiso_Agent_Permissions::OPTION] = Oyiso_Agent_Permissions::sanitize($options[Oyiso_Agent_Permissions::OPTION] ?? []);
        $previous = self::options();
        $options['agent_frontend'] = in_array($options['agent_frontend'] ?? $previous['agent_frontend'] ?? false, [true, 1, '1'], true);
        if (!in_array($options[Oyiso_Agent_MCP::SETTINGS_VERSION] ?? null, [1, '1', 2, '2'], true) && in_array($previous[Oyiso_Agent_MCP::SETTINGS_VERSION] ?? null, [1, '1', 2, '2'], true)) {
            // A settings tab opened before the upgrade must not re-enable a revoked built-in source.
            $namespaces = $options['agent_mcp_namespaces'] ?? $previous['agent_mcp_namespaces'] ?? [];
            $namespaces = is_array($namespaces) ? array_values(array_filter($namespaces, static fn(mixed $name): bool => is_string($name) && $name !== Oyiso_Agent_MCP::BUILTIN_NAMESPACE)) : [];
            if (in_array(Oyiso_Agent_MCP::BUILTIN_NAMESPACE, Oyiso_Agent_MCP::namespaces($previous), true)) $namespaces[] = Oyiso_Agent_MCP::BUILTIN_NAMESPACE;
            $options['agent_mcp_namespaces'] = $namespaces;
            $options[Oyiso_Agent_MCP::SETTINGS_VERSION] = '1';
        }
        if (!in_array($options[Oyiso_Agent_MCP::SETTINGS_VERSION] ?? null, [2, '2'], true) && in_array($previous[Oyiso_Agent_MCP::SETTINGS_VERSION] ?? null, [2, '2'], true)) {
            $sources = Oyiso_Agent_MCP::namespaces($options);
            $sources = array_values(array_diff($sources, ['oyiso-wordpress']));
            if (in_array('oyiso-wordpress', Oyiso_Agent_MCP::namespaces($previous), true)) $sources[] = 'oyiso-wordpress';
            $options['agent_mcp_namespaces'] = $sources;
            $options[Oyiso_Agent_MCP::SETTINGS_VERSION] = '2';
        }
        $options['agent_mcp_namespaces'] = Oyiso_Agent_MCP::sanitizeNamespaces(Oyiso_Agent_MCP::namespaces($options));
        $options[Oyiso_Agent_MCP::SETTINGS_VERSION] = '2';
        unset($options['agent_allow_product_trash']);
        // Keep retired credentials encrypted for rollback, and discard obsolete plaintext inputs.
        foreach (['search_key', 'keywords_password'] as $name) {
            unset($options['agent_' . $name], $options['agent_' . $name . '_clear']);
        }
        foreach (array_keys($options) as $field) {
            if (preg_match('/^agent_connection_[a-z0-9-]+_key(?:_clear)?$/', $field)) {
                unset($options[$field]);
            }
        }
        foreach (['deepseek_key', 'gemini_key', 'agnes_key'] as $name) {
            $field = 'agent_' . $name;
            $value = isset($options[$field]) && is_string($options[$field]) ? trim($options[$field]) : '';
            if (!empty($options[$field . '_clear'])) {
                self::setSecret($name, '');
            } elseif ($value !== '' && Oyiso_Agent_Connectors::validateKey($value) === null) {
                self::setSecret($name, $value);
            }
            $options[$field] = '';
            $options[$field . '_clear'] = false;
        }
        return $options;
    }

    public static function error(string $message): string
    {
        foreach (self::secretNames() as $name) {
            $secret = self::secret($name);
            if ($secret !== '') {
                $message = str_replace([$secret, rawurlencode($secret)], '[已隐藏]', $message);
            }
        }
        $message = (string) preg_replace('/(?:authorization\s*:\s*(?:(?:Bearer|Basic)\s+)?|Bearer\s+|(?:x-api-key|x-goog-api-key)\s*:\s*|(?:api[_-]?key|token|password)=)\S+/i', '[已隐藏]', $message);
        return mb_substr(wp_strip_all_tags($message), 0, 500);
    }

    private static function key(): string
    {
        return hash('sha256', wp_salt('auth') . '|oyiso-agent', true);
    }
}
