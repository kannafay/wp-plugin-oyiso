<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * Encrypted at-rest secret vault and redaction helpers for non-agent plugin credentials.
 *
 * Plaintext secrets are encrypted with AES-256-GCM into a dedicated non-autoload option
 * (`oyiso_secrets`), while `wp_options['oyiso']` persists only opaque vault references.
 */
final class Oyiso_Secrets
{
    public const VAULT_OPTION = 'oyiso_secrets';
    public const REF_PREFIX = '__oyiso_secret_v1__:';
    public const CLEAR_SENTINEL = '__oyiso_secret_clear__';

    /** Top-level scalar option keys stored encrypted at rest. */
    private const TOP_LEVEL_KEYS = [
        'bot_token',
        'woo_new_order_email_render_api_key',
        'wecom_webhook_key',
    ];

    /** Nested scalar option keys [parentKey, childKey] stored encrypted at rest. */
    private const NESTED_KEYS = [
        ['oyiso_registration_captcha_options', 'turnstile_secret_key'],
        ['oyiso_wc_product_table_options', 'access_key'],
        ['woo_new_order_email_forward_options', 'wecom_webhook_key'],
    ];

    /** Repeater group rows [parentKey, groupKey, itemSecretKey] stored encrypted at rest. */
    private const GROUP_KEYS = [
        ['oyiso_notify_channels', 'wecom_webhooks', 'wecom_webhook_key'],
        ['oyiso_notify_channels', 'telegram_channels', 'bot_token'],
        ['woo_new_order_email_forward_options', 'wecom_webhooks', 'wecom_webhook_key'],
        ['woo_new_order_email_forward_options', 'telegram_channels', 'bot_token'],
        ['woo_notify_channels', 'wecom_webhooks', 'wecom_webhook_key'],
        ['woo_notify_channels', 'telegram_channels', 'bot_token'],
    ];

    /**
     * Secret paths that are masked out of the admin Settings DOM & AJAX responses.
     * Note: product table `access_key` is intentionally omitted here because admins copy/share it
     * from the settings widget, while it is still encrypted at rest and redacted from backups.
     */
    private const CLIENT_REDACTED_TOP_KEYS = [
        'bot_token',
        'woo_new_order_email_render_api_key',
        'wecom_webhook_key',
    ];

    private const CLIENT_REDACTED_NESTED_KEYS = [
        ['oyiso_registration_captcha_options', 'turnstile_secret_key'],
        ['woo_new_order_email_forward_options', 'wecom_webhook_key'],
    ];

    private static bool $hooksRegistered = false;
    private static bool $sealing = false;

    /** @var array<string, string>|null In-memory cache of encrypted vault map for this request. */
    private static ?array $vaultCache = null;

    /** @var string Tracks active wpdb->options table so multisite/test table switches invalidate cache. */
    private static string $vaultTable = '';

    /** @var array<string, string> Per-request decrypted plaintext cache keyed by slot ID. */
    private static array $plainCache = [];

    public static function registerHooks(): void
    {
        if (self::$hooksRegistered || !function_exists('add_filter')) {
            return;
        }
        self::$hooksRegistered = true;

        // Resolve vault pointers transparently for runtime option consumers.
        add_filter('option_oyiso', [self::class, 'filterOptionRead'], 5);

        // Encrypt secrets into the dedicated non-autoload vault before saving `oyiso`.
        add_filter('pre_update_option_oyiso', [self::class, 'filterOptionWrite'], 90, 2);
        add_action('update_option_' . self::VAULT_OPTION, [self::class, 'resetCache'], 10, 0);
        add_action('delete_option_' . self::VAULT_OPTION, [self::class, 'resetCache'], 10, 0);
        // Clear any early pre-pluggable cache once WordPress finishes loading pluggable.php.
        add_action('plugins_loaded', [self::class, 'resetCache'], 1, 0);
    }

    public static function resetCache(): void
    {
        self::$vaultCache = null;
        self::$vaultTable = '';
        self::$plainCache = [];
    }

    private static function currentOptionsTable(): string
    {
        global $wpdb;
        return (isset($wpdb) && is_object($wpdb) && !empty($wpdb->options)) ? (string) $wpdb->options : '';
    }

    private static function ensureTableCacheCurrent(): void
    {
        $table = self::currentOptionsTable();
        if (self::$vaultTable !== $table) {
            self::$vaultCache = null;
            self::$plainCache = [];
            self::$vaultTable = $table;
        }
    }

    public static function isReference(mixed $value): bool
    {
        return is_string($value) && str_starts_with($value, self::REF_PREFIX) && strlen($value) === strlen(self::REF_PREFIX) + 24;
    }

    public static function isClearSentinel(mixed $value): bool
    {
        return is_string($value) && trim($value) === self::CLEAR_SENTINEL;
    }

    public static function mask(string $plain): string
    {
        $trimmed = trim($plain);
        if ($trimmed === '') {
            return '';
        }
        if (str_contains($trimmed, "\n") || str_contains($trimmed, "\r")) {
            $lines = array_values(array_filter(
                array_map('trim', preg_split('/\r\n|\r|\n/', $trimmed) ?: []),
                static fn(string $line): bool => $line !== ''
            ));
            if (count($lines) > 1) {
                return sprintf('%d 条', count($lines));
            }
            $trimmed = $lines[0] ?? $trimmed;
        }
        if (strlen($trimmed) >= 10) {
            return '••••' . substr($trimmed, -4);
        }
        return '••••••••';
    }

    public static function slotIdFor(string $path, string $plain): string
    {
        return substr(hash_hmac('sha256', $path . '|' . $plain, self::key()), 0, 24);
    }

    /**
     * Filter callback for `option_oyiso`: decrypts opaque vault pointers into plaintext in memory.
     */
    public static function filterOptionRead(mixed $value): mixed
    {
        if (!is_array($value)) {
            return $value;
        }
        return self::revealOptionTree($value);
    }

    /**
     * Filter callback for `pre_update_option_oyiso`: moves secrets into encrypted `oyiso_secrets`.
     */
    public static function filterOptionWrite(mixed $value, mixed $oldValue): mixed
    {
        if (self::$sealing || !is_array($value)) {
            return $value;
        }
        // Preserve test/filter no-op semantics when an earlier filter cancelled the write.
        if ($value === $oldValue) {
            return $value;
        }
        self::$sealing = true;
        try {
            return self::sealOptionTree($value);
        } finally {
            self::$sealing = false;
        }
    }

    /**
     * Encrypts all known secret paths in `$options` into `oyiso_secrets` and returns a copy
     * containing only opaque vault pointers for persistence in `wp_options['oyiso']`.
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function sealOptionTree(array $options): array
    {
        if (!function_exists('openssl_encrypt')) {
            return $options;
        }

        $vault = self::readVault();
        $nextVault = $vault;
        $referencedSlots = [];
        $vaultDirty = false;

        $sealValue = static function (string $path, mixed $raw) use (&$nextVault, &$referencedSlots, &$vaultDirty): mixed {
            if (!is_string($raw)) {
                return $raw;
            }
            if (self::isClearSentinel($raw)) {
                return '';
            }
            if (self::isReference($raw)) {
                $slot = substr($raw, strlen(self::REF_PREFIX));
                if (isset($nextVault[$slot])) {
                    $referencedSlots[$slot] = true;
                    return $raw;
                }
                return '';
            }
            $trimmed = trim($raw);
            if ($trimmed === '') {
                return '';
            }
            $slot = self::slotIdFor($path, $trimmed);
            $referencedSlots[$slot] = true;
            if (!isset($nextVault[$slot])) {
                $cipher = self::encrypt($trimmed, $slot);
                if ($cipher === null) {
                    return $raw;
                }
                $nextVault[$slot] = $cipher;
                self::$plainCache[$slot] = $trimmed;
                $vaultDirty = true;
            }
            return self::REF_PREFIX . $slot;
        };

        foreach (self::TOP_LEVEL_KEYS as $key) {
            if (array_key_exists($key, $options)) {
                $options[$key] = $sealValue($key, $options[$key]);
            }
        }

        foreach (self::NESTED_KEYS as [$parent, $child]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && array_key_exists($child, $options[$parent])) {
                $options[$parent][$child] = $sealValue($parent . '.' . $child, $options[$parent][$child]);
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$group]) && is_array($options[$parent][$group])) {
                foreach ($options[$parent][$group] as $idx => $row) {
                    if (is_array($row) && array_key_exists($field, $row)) {
                        $options[$parent][$group][$idx][$field] = $sealValue(
                            $parent . '.' . $group . '.' . $field,
                            $row[$field]
                        );
                    }
                }
            }
        }

        // Prune orphaned vault entries when the option array contains any known plugin config.
        foreach (array_keys($nextVault) as $slot) {
            if (!isset($referencedSlots[$slot])) {
                unset($nextVault[$slot], self::$plainCache[$slot]);
                $vaultDirty = true;
            }
        }

        if ($vaultDirty && function_exists('update_option')) {
            if ($nextVault === []) {
                if (function_exists('delete_option')) {
                    delete_option(self::VAULT_OPTION);
                } else {
                    update_option(self::VAULT_OPTION, [], false);
                }
            } else {
                update_option(self::VAULT_OPTION, $nextVault, false);
            }
            self::$vaultCache = $nextVault;
        }

        return $options;
    }

    /**
     * Resolves all opaque vault references in `$options` back to plaintext in memory.
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function revealOptionTree(array $options): array
    {
        $reveal = static function (mixed $raw): mixed {
            if (!self::isReference($raw)) {
                return $raw;
            }
            $slot = substr($raw, strlen(self::REF_PREFIX));
            return self::decryptSlot($slot);
        };

        foreach (self::TOP_LEVEL_KEYS as $key) {
            if (isset($options[$key]) && is_string($options[$key])) {
                $options[$key] = $reveal($options[$key]);
            }
        }

        foreach (self::NESTED_KEYS as [$parent, $child]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$child]) && is_string($options[$parent][$child])) {
                $options[$parent][$child] = $reveal($options[$parent][$child]);
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$group]) && is_array($options[$parent][$group])) {
                foreach ($options[$parent][$group] as $idx => $row) {
                    if (is_array($row) && isset($row[$field]) && is_string($row[$field])) {
                        $options[$parent][$group][$idx][$field] = $reveal($row[$field]);
                    }
                }
            }
        }

        return $options;
    }

    /**
     * Strips all secrets (including catalog access_key) before writing a backup JSON file.
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function redactOptionsForBackup(array $options): array
    {
        foreach (self::TOP_LEVEL_KEYS as $key) {
            if (array_key_exists($key, $options) && is_string($options[$key])) {
                $options[$key] = '';
            }
        }

        foreach (self::NESTED_KEYS as [$parent, $child]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && array_key_exists($child, $options[$parent]) && is_string($options[$parent][$child])) {
                $options[$parent][$child] = '';
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$group]) && is_array($options[$parent][$group])) {
                foreach ($options[$parent][$group] as $idx => $row) {
                    if (is_array($row) && array_key_exists($field, $row) && is_string($row[$field])) {
                        $options[$parent][$group][$idx][$field] = '';
                    }
                }
            }
        }

        return $options;
    }

    /**
     * Keeps decrypted plaintext secrets for full local backup export while removing any broken
     * opaque vault pointers that could never decrypt on another site.
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function stripUnresolvedReferences(array $options): array
    {
        foreach (self::TOP_LEVEL_KEYS as $key) {
            if (array_key_exists($key, $options) && self::isReference($options[$key])) {
                $options[$key] = '';
            }
        }

        foreach (self::NESTED_KEYS as [$parent, $child]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && array_key_exists($child, $options[$parent]) && self::isReference($options[$parent][$child])) {
                $options[$parent][$child] = '';
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$group]) && is_array($options[$parent][$group])) {
                foreach ($options[$parent][$group] as $idx => $row) {
                    if (is_array($row) && array_key_exists($field, $row) && self::isReference($row[$field])) {
                        $options[$parent][$group][$idx][$field] = '';
                    }
                }
            }
        }

        return $options;
    }

    /**
     * Strips `oyiso-secret-field` secrets from admin AJAX payloads returned to the browser,
     * preserving opaque group secret metadata so client rows keep saved hints, refs, and test actions intact.
     *
     * @param array<string, mixed> $options
     * @return array<string, mixed>
     */
    public static function redactOptionsForClient(array $options): array
    {
        foreach (self::CLIENT_REDACTED_TOP_KEYS as $key) {
            if (array_key_exists($key, $options) && is_string($options[$key])) {
                $options[$key] = '';
            }
        }

        foreach (self::CLIENT_REDACTED_NESTED_KEYS as [$parent, $child]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && array_key_exists($child, $options[$parent]) && is_string($options[$parent][$child])) {
                $options[$parent][$child] = '';
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$group]) && is_array($options[$parent][$group])) {
                $groupPath = $parent . '.' . $group . '.' . $field;
                foreach ($options[$parent][$group] as $idx => $row) {
                    if (!is_array($row)) {
                        continue;
                    }
                    $raw = isset($row[$field]) && is_scalar($row[$field]) ? trim((string) $row[$field]) : '';
                    if (array_key_exists($field, $row) && is_string($row[$field])) {
                        $options[$parent][$group][$idx][$field] = '';
                    }
                    unset(
                        $options[$parent][$group][$idx]['__has_secret_' . $field],
                        $options[$parent][$group][$idx]['__masked_' . $field],
                        $options[$parent][$group][$idx]['__secret_ref_' . $field]
                    );
                    if ($raw !== '' && !self::isReference($raw)) {
                        $options[$parent][$group][$idx]['__has_secret_' . $field] = true;
                        $options[$parent][$group][$idx]['__masked_' . $field] = self::mask($raw);
                        $options[$parent][$group][$idx]['__secret_ref_' . $field] = self::slotIdFor($groupPath, $raw);
                    }
                }
            }
        }

        return $options;
    }

    /**
     * Returns per-field scalar secret status (`has_secret` / `masked_hint`) for admin Settings UI sync.
     *
     * @param array<string, mixed> $options
     * @return array<string, array{has_secret: bool, masked_hint: string}>
     */
    public static function clientSecretMeta(array $options): array
    {
        $meta = [];
        foreach (self::CLIENT_REDACTED_TOP_KEYS as $key) {
            $raw = isset($options[$key]) && is_scalar($options[$key]) ? trim((string) $options[$key]) : '';
            $has = $raw !== '' && !self::isReference($raw);
            $meta[$key] = [
                'has_secret'  => $has,
                'masked_hint' => $has ? self::mask($raw) : '',
            ];
        }
        foreach (self::CLIENT_REDACTED_NESTED_KEYS as [$parent, $child]) {
            $raw = (isset($options[$parent]) && is_array($options[$parent]) && isset($options[$parent][$child]) && is_scalar($options[$parent][$child]))
                ? trim((string) $options[$parent][$child])
                : '';
            $has = $raw !== '' && !self::isReference($raw);
            $meta[$parent . '.' . $child] = [
                'has_secret'  => $has,
                'masked_hint' => $has ? self::mask($raw) : '',
            ];
        }
        return $meta;
    }

    /**
     * Returns redacted repeater group rows with fresh `__has_secret_*`, `__masked_*`, and `__secret_ref_*` metadata.
     *
     * @param array<string, mixed> $options
     * @return array<string, list<array<string, mixed>>>
     */
    public static function clientGroupSecretMeta(array $options): array
    {
        $redacted = self::redactOptionsForClient($options);
        $groups = [];
        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            unset($field);
            if (isset($redacted[$parent]) && is_array($redacted[$parent]) && isset($redacted[$parent][$group]) && is_array($redacted[$parent][$group])) {
                $rows = [];
                foreach ($redacted[$parent][$group] as $row) {
                    if (is_array($row)) {
                        $rows[] = $row;
                    }
                }
                $groups[$parent . '.' . $group] = $rows;
            }
        }
        return $groups;
    }

    /**
     * Resolves an opaque `secret_ref` submitted by an admin settings test button or form row
     * against only the secrets that already exist in `$existing` for the given group path.
     *
     * @param array<string, mixed> $existing
     */
    public static function resolveGroupSecretRef(array $existing, string $parent, string $group, string $field, string $ref): string
    {
        if (!preg_match('/^[a-f0-9]{24}$/', $ref)) {
            return '';
        }
        $path = $parent . '.' . $group . '.' . $field;
        $rows = $existing[$parent][$group] ?? null;
        if (is_array($rows)) {
            foreach ($rows as $row) {
                if (!is_array($row) || !is_string($row[$field] ?? null)) {
                    continue;
                }
                $plain = trim($row[$field]);
                if ($plain !== '' && hash_equals(self::slotIdFor($path, $plain), $ref)) {
                    return $plain;
                }
            }
        }
        // Seamless unified channel library migration: resolve secrets from legacy 1.x & 2.0.0 paths.
        if ($parent === 'oyiso_notify_channels' && $group === 'wecom_webhooks' && $field === 'wecom_webhook_key') {
            $candidates = [];
            foreach (['woo_notify_channels', 'woo_new_order_email_forward_options'] as $legacyParent) {
                $legacyRows = $existing[$legacyParent]['wecom_webhooks'] ?? null;
                if (is_array($legacyRows)) {
                    foreach ($legacyRows as $row) {
                        if (is_array($row) && is_string($row['wecom_webhook_key'] ?? null)) {
                            $candidates[] = trim($row['wecom_webhook_key']);
                        }
                    }
                }
            }
            if (is_array($existing['woo_new_order_email_forward_options'] ?? null) && is_string($existing['woo_new_order_email_forward_options']['wecom_webhook_key'] ?? null)) {
                $candidates[] = trim($existing['woo_new_order_email_forward_options']['wecom_webhook_key']);
            }
            foreach ($candidates as $candidate) {
                if ($candidate !== '' && !self::isReference($candidate) && hash_equals(self::slotIdFor($path, $candidate), $ref)) {
                    return $candidate;
                }
            }
        }
        if ($parent === 'oyiso_notify_channels' && $group === 'telegram_channels' && $field === 'bot_token') {
            $candidates = [];
            foreach (['woo_notify_channels', 'woo_new_order_email_forward_options'] as $legacyParent) {
                $legacyRows = $existing[$legacyParent]['telegram_channels'] ?? null;
                if (is_array($legacyRows)) {
                    foreach ($legacyRows as $row) {
                        if (is_array($row) && is_string($row['bot_token'] ?? null)) {
                            $candidates[] = trim($row['bot_token']);
                        }
                    }
                }
            }
            if (is_string($existing['bot_token'] ?? null)) {
                $candidates[] = trim($existing['bot_token']);
            }
            foreach ($candidates as $candidate) {
                if ($candidate !== '' && !self::isReference($candidate) && hash_equals(self::slotIdFor($path, $candidate), $ref)) {
                    return $candidate;
                }
            }
        }
        // Seamless legacy migration: allow pre-populated Telegram event channel row to preserve legacy `bot_token`.
        if ($parent === 'woo_notify_channels' && $group === 'telegram_channels' && $field === 'bot_token') {
            $legacyToken = is_string($existing['bot_token'] ?? null) ? trim($existing['bot_token']) : '';
            if ($legacyToken !== '' && !self::isReference($legacyToken) && hash_equals(self::slotIdFor($path, $legacyToken), $ref)) {
                return $legacyToken;
            }
        }
        // Seamless legacy migration: allow pre-populated WeCom screenshot row to preserve legacy single `wecom_webhook_key`.
        if ($parent === 'woo_new_order_email_forward_options' && $group === 'wecom_webhooks' && $field === 'wecom_webhook_key') {
            $legacyWecomKey = is_array($existing[$parent] ?? null) && is_string($existing[$parent]['wecom_webhook_key'] ?? null)
                ? trim($existing[$parent]['wecom_webhook_key'])
                : '';
            if ($legacyWecomKey !== '' && !self::isReference($legacyWecomKey) && hash_equals(self::slotIdFor($path, $legacyWecomKey), $ref)) {
                return $legacyWecomKey;
            }
        }
        return '';
    }

    /**
     * Resolves an allowlisted admin-redacted secret by dot-separated path (and opaque `secret_ref`
     * for repeater group rows) for authenticated on-demand reveal in Settings UI.
     *
     * @param array<string, mixed> $existing
     */
    public static function resolveSecretByPath(array $existing, string $path, string $secretRef = ''): string
    {
        $path = trim($path);
        if ($path === '') {
            return '';
        }

        if (in_array($path, self::CLIENT_REDACTED_TOP_KEYS, true)) {
            $raw = $existing[$path] ?? '';
            return is_string($raw) && !self::isReference($raw) ? trim($raw) : '';
        }

        foreach (self::CLIENT_REDACTED_NESTED_KEYS as [$parent, $child]) {
            if ($path === $parent . '.' . $child) {
                $raw = is_array($existing[$parent] ?? null) ? ($existing[$parent][$child] ?? '') : '';
                return is_string($raw) && !self::isReference($raw) ? trim($raw) : '';
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if ($path === $parent . '.' . $group . '.' . $field) {
                if ($secretRef === '') {
                    return '';
                }
                return self::resolveGroupSecretRef($existing, $parent, $group, $field, $secretRef);
            }
        }

        return '';
    }

    /**
     * Merges submitted settings (from redacted Settings UI or redacted Backup restore) with
     * existing decrypted secrets so blank untouched secret fields preserve stored credentials,
     * explicit clear sentinels wipe them, and untrusted vault refs are rejected.
     *
     * @param array<string, mixed> $incoming
     * @param array<string, mixed> $existing
     * @return array<string, mixed>
     */
    public static function mergeSubmittedSecrets(array $incoming, array $existing, bool $preserveEmpty = true): array
    {
        $mergeScalar = static function (mixed $inVal, mixed $oldVal) use ($preserveEmpty): mixed {
            if (!is_string($inVal)) {
                return $inVal;
            }
            if (self::isClearSentinel($inVal)) {
                return '';
            }
            $trimmed = trim($inVal);
            if ($trimmed === '' || self::isReference($trimmed)) {
                if ($preserveEmpty && is_string($oldVal) && trim($oldVal) !== '' && !self::isReference($oldVal)) {
                    return $oldVal;
                }
                return '';
            }
            return $inVal;
        };

        foreach (self::TOP_LEVEL_KEYS as $key) {
            if (array_key_exists($key, $incoming)) {
                $incoming[$key] = $mergeScalar($incoming[$key], $existing[$key] ?? '');
            }
        }

        foreach (self::NESTED_KEYS as [$parent, $child]) {
            if (isset($incoming[$parent]) && is_array($incoming[$parent]) && array_key_exists($child, $incoming[$parent])) {
                $oldVal = is_array($existing[$parent] ?? null) ? ($existing[$parent][$child] ?? '') : '';
                $incoming[$parent][$child] = $mergeScalar($incoming[$parent][$child], $oldVal);
            }
        }

        foreach (self::GROUP_KEYS as [$parent, $group, $field]) {
            if (!isset($incoming[$parent]) || !is_array($incoming[$parent]) || !isset($incoming[$parent][$group]) || !is_array($incoming[$parent][$group])) {
                continue;
            }
            $oldRows = (isset($existing[$parent]) && is_array($existing[$parent]) && isset($existing[$parent][$group]) && is_array($existing[$parent][$group]))
                ? array_values($existing[$parent][$group])
                : [];
            $oldRowsById = [];
            $hasRowIds = false;
            foreach ($oldRows as $oldRow) {
                if (is_array($oldRow) && is_string($oldRow['id'] ?? null) && trim($oldRow['id']) !== '') {
                    $oldRowsById[trim($oldRow['id'])] = $oldRow;
                    $hasRowIds = true;
                }
            }
            $refField = '__secret_ref_' . $field;

            foreach ($incoming[$parent][$group] as $idx => $row) {
                if (!is_array($row)) {
                    continue;
                }
                $submittedRef = is_string($row[$refField] ?? null) ? trim($row[$refField]) : '';
                unset($incoming[$parent][$group][$idx][$refField]);

                if (!array_key_exists($field, $row) || !is_string($row[$field])) {
                    continue;
                }
                if (self::isClearSentinel($row[$field])) {
                    $incoming[$parent][$group][$idx][$field] = '';
                    continue;
                }
                $trimmed = trim($row[$field]);
                if ($trimmed === '' || self::isReference($trimmed)) {
                    $resolved = '';
                    if ($preserveEmpty) {
                        $rowId = is_string($row['id'] ?? null) ? trim($row['id']) : '';
                        if ($submittedRef !== '') {
                            $resolved = self::resolveGroupSecretRef($existing, $parent, $group, $field, $submittedRef);
                        } elseif ($oldRows !== [] && ($rowId !== '' || $hasRowIds)) {
                            if ($rowId !== '' && isset($oldRowsById[$rowId]) && is_string($oldRowsById[$rowId][$field] ?? null)) {
                                $candidate = trim($oldRowsById[$rowId][$field]);
                                if ($candidate !== '' && !self::isReference($candidate)) {
                                    $resolved = $candidate;
                                }
                            }
                        } elseif (isset($oldRows[$idx]) && is_array($oldRows[$idx]) && is_string($oldRows[$idx][$field] ?? null)) {
                            $candidate = trim($oldRows[$idx][$field]);
                            if ($candidate !== '' && !self::isReference($candidate)) {
                                $resolved = $candidate;
                            }
                        } elseif ($oldRows === [] && count($incoming[$parent][$group]) === 1) {
                            // Belt-and-suspenders legacy migration fallback when first save omits `__secret_ref_*`.
                            if (in_array($parent, ['oyiso_notify_channels', 'woo_notify_channels'], true) && $group === 'telegram_channels' && $field === 'bot_token') {
                                $legacy = is_string($existing['bot_token'] ?? null) ? trim($existing['bot_token']) : '';
                                if ($legacy !== '' && !self::isReference($legacy)) {
                                    $resolved = $legacy;
                                }
                            } elseif (in_array($parent, ['oyiso_notify_channels', 'woo_new_order_email_forward_options'], true) && $group === 'wecom_webhooks' && $field === 'wecom_webhook_key') {
                                $legacy = is_array($existing['woo_new_order_email_forward_options'] ?? null) && is_string($existing['woo_new_order_email_forward_options']['wecom_webhook_key'] ?? null)
                                    ? trim($existing['woo_new_order_email_forward_options']['wecom_webhook_key'])
                                    : '';
                                if ($legacy !== '' && !self::isReference($legacy)) {
                                    $resolved = $legacy;
                                }
                            }
                        }
                    }
                    $incoming[$parent][$group][$idx][$field] = $resolved;
                }
            }
        }

        return $incoming;
    }

    /**
     * Scrubs Telegram bot tokens, WeCom/webhook keys, bearer headers, and explicit secrets from error/log strings.
     *
     * @param list<string> $extraSecrets
     */
    public static function redactString(string $message, array $extraSecrets = []): string
    {
        foreach ($extraSecrets as $secret) {
            $trimmed = trim($secret);
            if ($trimmed !== '') {
                $message = str_replace([$trimmed, rawurlencode($trimmed)], '[已隐藏]', $message);
            }
        }
        $message = (string) preg_replace('/\bbot[0-9]{5,}:[A-Za-z0-9_-]{16,}\b/', 'bot[已隐藏]', $message);
        $message = (string) preg_replace('/([?&](?:key|api[_-]?key|token|access_key|secret)=)[^&\s"\'<>]+/i', '$1[已隐藏]', $message);
        $message = (string) preg_replace('/(?:authorization\s*:\s*(?:(?:Bearer|Basic)\s+)?|Bearer\s+)[^\s"\'<>]+/i', '[已隐藏]', $message);
        return $message;
    }

    /** @return array<string, string> */
    private static function readVault(): array
    {
        self::ensureTableCacheCurrent();
        if (self::$vaultCache !== null) {
            return self::$vaultCache;
        }
        $stored = function_exists('get_option') ? get_option(self::VAULT_OPTION, []) : [];
        if (!is_array($stored)) {
            self::$vaultCache = [];
            return [];
        }
        $clean = [];
        foreach ($stored as $k => $v) {
            if (is_string($k) && is_string($v) && $k !== '' && $v !== '') {
                $clean[$k] = $v;
            }
        }
        self::$vaultCache = $clean;
        return $clean;
    }

    private static function encrypt(string $plain, string $slot): ?string
    {
        if (!function_exists('openssl_encrypt')) {
            return null;
        }
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, $iv, $tag, $slot);
        if (!is_string($cipher) || strlen($tag) !== 16) {
            return null;
        }
        return base64_encode($iv . $tag . $cipher);
    }

    private static function decryptSlot(string $slot): string
    {
        self::ensureTableCacheCurrent();
        if (isset(self::$plainCache[$slot])) {
            return self::$plainCache[$slot];
        }
        $vault = self::readVault();
        $encoded = $vault[$slot] ?? '';
        if ($encoded === '' || !function_exists('openssl_decrypt')) {
            return '';
        }
        $raw = base64_decode($encoded, true);
        if (!is_string($raw) || strlen($raw) < 29) {
            return '';
        }
        $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16), $slot);
        if (!is_string($plain)) {
            // Backward-compatible recovery for vault slots sealed before pluggable.php loaded in v2.0.0.
            $legacyKey = self::legacyEarlyKey();
            if ($legacyKey !== null) {
                $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $legacyKey, OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16), $slot);
            }
        }
        if (!is_string($plain)) {
            return '';
        }
        self::$plainCache[$slot] = $plain;
        return $plain;
    }

    /**
     * Resolves the exact same auth salt as WordPress `wp_salt('auth')`, including during early
     * plugin bootstrap before `wp-includes/pluggable.php` is loaded.
     */
    private static function resolveAuthSalt(): string
    {
        if (function_exists('wp_salt')) {
            return wp_salt('auth');
        }

        $duplicated = ['put your unique phrase here' => true];
        foreach (['AUTH', 'SECURE_AUTH', 'LOGGED_IN', 'NONCE', 'SECRET'] as $first) {
            foreach (['KEY', 'SALT'] as $second) {
                $const = "{$first}_{$second}";
                if (!defined($const)) {
                    continue;
                }
                $val = constant($const);
                if (is_string($val)) {
                    $duplicated[$val] = isset($duplicated[$val]);
                }
            }
        }

        $values = ['key' => '', 'salt' => ''];
        if (defined('SECRET_KEY') && is_string(SECRET_KEY) && SECRET_KEY !== '' && empty($duplicated[SECRET_KEY])) {
            $values['key'] = SECRET_KEY;
        }
        if (defined('SECRET_SALT') && is_string(SECRET_SALT) && SECRET_SALT !== '' && empty($duplicated[SECRET_SALT])) {
            $values['salt'] = SECRET_SALT;
        }

        foreach (['key', 'salt'] as $part) {
            $const = 'AUTH_' . strtoupper($part);
            if (defined($const) && is_string(constant($const)) && constant($const) !== '' && empty($duplicated[constant($const)])) {
                $values[$part] = constant($const);
            } elseif ($values[$part] === '' && function_exists('get_site_option')) {
                $stored = get_site_option('auth_' . $part);
                if (is_string($stored) && $stored !== '') {
                    $values[$part] = $stored;
                }
            }
        }

        $combined = $values['key'] . $values['salt'];
        if ($combined === '') {
            $combined = defined('AUTH_KEY') && is_string(AUTH_KEY) && AUTH_KEY !== '' ? AUTH_KEY : 'oyiso-fallback';
        }

        return function_exists('apply_filters') ? (string) apply_filters('salt', $combined, 'auth') : $combined;
    }

    private static function key(): string
    {
        return hash('sha256', self::resolveAuthSalt() . '|oyiso-plugin-secrets', true);
    }

    /**
     * Legacy v2.0.0 pre-pluggable key (`AUTH_KEY` only, without `AUTH_SALT`), used strictly as a
     * decrypt fallback so secrets accidentally sealed during early plugin load recover cleanly.
     */
    private static function legacyEarlyKey(): ?string
    {
        $earlySalt = defined('AUTH_KEY') ? (string) AUTH_KEY : 'oyiso-fallback';
        $legacy = hash('sha256', $earlySalt . '|oyiso-plugin-secrets', true);
        return hash_equals(self::key(), $legacy) ? null : $legacy;
    }
}
