<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Login_Protection
{
    private const PREFIX = '_oyiso_login_limit_';
    private const CLEANUP_HOOK = 'oyiso_cleanup_login_limits';
    private const UNLOCK_ACTION = 'oyiso_unlock_login_limits';
    private const LIST_ACTION = 'oyiso_list_login_limits';

    private readonly int $maxAttempts;
    private readonly int $windowSeconds;
    private readonly int $lockSeconds;

    /** @param array<string, mixed> $options */
    public function __construct(private readonly wpdb $db, array $options)
    {
        $this->maxAttempts = self::sanitizeAttempts($options['opt-login-max-attempts'] ?? null);
        $this->windowSeconds = self::sanitizeWindow($options['opt-login-window-minutes'] ?? null) * 60;
        $this->lockSeconds = self::sanitizeLock($options['opt-login-lock-minutes'] ?? null) * 60;
    }

    /** @param array<string, mixed> $options */
    public static function register(array $options): void
    {
        global $wpdb;
        $protection = new self($wpdb, $options);
        add_action(self::CLEANUP_HOOK, [$protection, 'cleanup']);
        add_action('wp_ajax_' . self::UNLOCK_ACTION, [$protection, 'unlock']);
        add_action('wp_ajax_' . self::LIST_ACTION, [$protection, 'listRecords']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueueAssets'], 25);

        if (!empty($options['opt-limit-login'])) {
            add_filter('wp_authenticate_user', [$protection, 'guardPasswordCheck'], PHP_INT_MAX);
            add_filter('authenticate', [$protection, 'authenticate'], PHP_INT_MAX, 3);
        }
    }

    public static function sanitizeAttempts(mixed $value): int
    {
        return self::boundedNumber($value, 5, 3, 20);
    }

    public static function sanitizeWindow(mixed $value): int
    {
        return self::boundedNumber($value, 15, 1, 60);
    }

    public static function sanitizeLock(mixed $value): int
    {
        return self::boundedNumber($value, 15, 1, 1440);
    }

    private static function boundedNumber(mixed $value, int $default, int $min, int $max): int
    {
        return is_numeric($value) ? max($min, min($max, (int) $value)) : $default;
    }

    /** @return array{key: string, ip: string}|null */
    private function clientIdentity(): ?array
    {
        // REST API uses separate authentication (cookies / Application Passwords).
        // XML-RPC password logins remain protected against brute-force attempts.
        if (defined('REST_REQUEST') && REST_REQUEST) {
            return null;
        }
        $ip = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::getClientIp()
            : (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '');
        if (!is_string($ip) || !filter_var($ip, FILTER_VALIDATE_IP)) {
            return null;
        }
        $packed = inet_pton($ip);
        if ($packed === false) {
            return null;
        }
        // Normalize IPv4-mapped IPv6 addresses to the same identity as IPv4.
        if (strlen($packed) === 16 && substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
            $packed = substr($packed, 12);
        }
        $normalizedIp = inet_ntop($packed);
        return [
            'key' => self::PREFIX . hash_hmac('sha256', $packed, wp_salt('auth')),
            'ip' => is_string($normalizedIp) ? $normalizedIp : $ip,
        ];
    }

    private function clientKey(): ?string
    {
        return $this->clientIdentity()['key'] ?? null;
    }

    private function read(string $key): ?string
    {
        // Private non-autoloaded records bypass the options cache so concurrent requests see fresh state.
        $value = $this->db->get_var($this->db->prepare(
            'SELECT option_value FROM %i WHERE option_name = %s',
            $this->db->options,
            $key
        ));
        return is_string($value) ? $value : null;
    }

    /** @param literal-string $query */
    private function execute(string $query, string|int ...$args): int|bool
    {
        $prepared = $this->db->prepare($query, ...$args);
        return $prepared === null ? false : $this->db->query($prepared);
    }

    /** @return array{int, int, int} Expiry, failure count, locked-until timestamp. */
    private function state(?string $value, int $now): array
    {
        if ($value !== null) {
            $core = explode('|', $value, 2)[0];
            if (preg_match('/^(\d+):(\d+):(\d+)$/D', $core)) {
                [$expires, $count, $lockedUntil] = array_map('intval', explode(':', $core));
                if ($expires > $now) {
                    return [$expires, $count, $lockedUntil];
                }
            }
        }
        return [$now + $this->windowSeconds, 0, 0];
    }

    /** @return array{expires: int, count: int, locked_until: int, last_attempt: int, ip: string, username: string}|null */
    private function parseRecord(string $value, int $now): ?array
    {
        $parts = explode('|', $value, 4);
        $core = $parts[0] ?? '';
        if (!preg_match('/^(\d+):(\d+):(\d+)$/D', $core)) {
            return null;
        }
        [$expires, $count, $lockedUntil] = array_map('intval', explode(':', $core));
        if ($expires <= $now) {
            return null;
        }
        $lastAttempt = isset($parts[1]) && ctype_digit($parts[1]) ? (int) $parts[1] : 0;
        $ip = isset($parts[2]) ? trim($parts[2]) : '';
        $username = isset($parts[3]) ? trim(rawurldecode($parts[3])) : '';
        return [
            'expires' => $expires,
            'count' => $count,
            'locked_until' => $lockedUntil,
            'last_attempt' => $lastAttempt,
            'ip' => $ip !== '' ? $ip : '历史加密记录',
            'username' => $username,
        ];
    }

    private function limitedError(): WP_Error
    {
        return new WP_Error('oyiso_login_limited', oyiso_t('Login temporarily restricted. Please try again later.'));
    }

    public function guardPasswordCheck(WP_User|WP_Error $user): WP_User|WP_Error
    {
        $key = $this->clientKey();
        if ($key !== null) {
            $previous = $this->read($key);
            if ($this->db->last_error !== '' || $this->state($previous, time())[2] > time()) {
                return $this->limitedError();
            }
        }
        return $user;
    }

    public function authenticate(
        WP_User|WP_Error|null|false $user,
        string $username,
        #[SensitiveParameter] string $password
    ): WP_User|WP_Error|null|false {
        $identity = $this->clientIdentity();
        $key = $identity['key'] ?? null;
        if ($key === null || $username === '' || $password === '') {
            return $user;
        }
        $clientIp = $identity['ip'];
        $safeUser = sanitize_text_field($username);
        $safeUser = function_exists('mb_substr') ? mb_substr($safeUser, 0, 64) : substr($safeUser, 0, 64);
        $failed = $user instanceof WP_Error && array_intersect(
            ['invalid_username', 'invalid_email', 'incorrect_password'],
            $user->get_error_codes()
        ) !== [];

        // Compare-and-swap prevents lost failures and success resets bypassing a concurrent lockout.
        for ($retry = 0; $retry < 10; $retry++) {
            $now = time();
            $previous = $this->read($key);
            if ($this->db->last_error !== '') {
                return $this->limitedError();
            }
            [$expires, $count, $lockedUntil] = $this->state($previous, $now);
            if ($lockedUntil > $now) {
                return $this->limitedError();
            }
            if (!$failed && !($user instanceof WP_User)) {
                return $user;
            }
            if ($user instanceof WP_User) {
                if ($previous === null || $this->execute(
                    'DELETE FROM %i WHERE option_name = %s AND option_value = %s',
                    $this->db->options,
                    $key,
                    $previous
                ) === 1) {
                    return $user;
                }
                continue;
            }

            $count++;
            if ($count >= $this->maxAttempts) {
                $expires = $lockedUntil = $now + $this->lockSeconds;
            }
            $next = "$expires:$count:$lockedUntil|$now|$clientIp|" . rawurlencode($safeUser);
            $updated = $previous === null
                ? $this->execute(
                    "INSERT IGNORE INTO %i (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
                    $this->db->options,
                    $key,
                    $next
                )
                : $this->execute(
                    'UPDATE %i SET option_value = %s WHERE option_name = %s AND option_value = %s',
                    $this->db->options,
                    $next,
                    $key,
                    $previous
                );
            if ($updated === 1) {
                $this->scheduleCleanup();
                return $lockedUntil > $now ? $this->limitedError() : $user;
            }
            if ($updated === false) {
                break;
            }
        }
        return $this->limitedError();
    }

    private function scheduleCleanup(): void
    {
        if (!wp_next_scheduled(self::CLEANUP_HOOK)) {
            wp_schedule_single_event(time() + HOUR_IN_SECONDS, self::CLEANUP_HOOK);
        }
    }

    public function cleanup(): void
    {
        $pattern = $this->db->esc_like(self::PREFIX) . '%';
        $this->execute(
            "DELETE FROM %i WHERE option_name LIKE %s AND CAST(SUBSTRING_INDEX(option_value, ':', 1) AS UNSIGNED) <= %d",
            $this->db->options,
            $pattern,
            time()
        );
        if ($this->db->get_var($this->db->prepare(
            'SELECT option_id FROM %i WHERE option_name LIKE %s LIMIT 1',
            $this->db->options,
            $pattern
        )) !== null) {
            $this->scheduleCleanup();
        }
    }

    public function listRecords(): void
    {
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '无权查看登录拦截详情。'], 403);
        }
        check_ajax_referer(self::UNLOCK_ACTION, 'nonce');

        $now = time();
        $pattern = $this->db->esc_like(self::PREFIX) . '%';
        $rows = $this->db->get_results($this->db->prepare(
            "SELECT option_name, option_value FROM %i WHERE option_name LIKE %s AND CAST(SUBSTRING_INDEX(option_value, ':', 1) AS UNSIGNED) > %d LIMIT 200",
            $this->db->options,
            $pattern,
            $now
        ), ARRAY_A);

        if (!is_array($rows)) {
            wp_send_json_error(['message' => '读取拦截记录失败，请稍后重试。'], 500);
        }

        $items = [];
        $lockedCount = 0;
        $trackingCount = 0;
        foreach ($rows as $row) {
            $name = is_string($row['option_name'] ?? null) ? $row['option_name'] : '';
            $value = is_string($row['option_value'] ?? null) ? $row['option_value'] : '';
            if (!preg_match('/^' . preg_quote(self::PREFIX, '/') . '[a-f0-9]{64}$/D', $name)) {
                continue;
            }
            $parsed = $this->parseRecord($value, $now);
            if ($parsed === null) {
                continue;
            }
            $locked = $parsed['locked_until'] > $now;
            if ($locked) {
                $lockedCount++;
            } else {
                $trackingCount++;
            }
            $remaining = $locked ? max(0, $parsed['locked_until'] - $now) : max(0, $parsed['expires'] - $now);
            $items[] = [
                'key' => $name,
                'ip' => $parsed['ip'],
                'username' => $parsed['username'],
                'attempts' => $parsed['count'],
                'max_attempts' => $this->maxAttempts,
                'locked' => $locked,
                'remaining_seconds' => $remaining,
                'last_attempt_ts' => $parsed['last_attempt'],
                'last_attempt' => $parsed['last_attempt'] > 0 ? wp_date('Y-m-d H:i:s', $parsed['last_attempt']) : '',
            ];
        }

        usort($items, static function (array $a, array $b): int {
            if ($a['locked'] !== $b['locked']) {
                return $a['locked'] ? -1 : 1;
            }
            return $b['last_attempt_ts'] <=> $a['last_attempt_ts'];
        });

        wp_send_json_success([
            'items' => $items,
            'locked_count' => $lockedCount,
            'tracking_count' => $trackingCount,
        ]);
    }

    public function unlock(): void
    {
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '无权解除登录限制。'], 403);
        }
        check_ajax_referer(self::UNLOCK_ACTION, 'nonce');
        $rawKey = $_POST['key'] ?? '';
        $singleKey = is_string($rawKey) ? trim(wp_unslash($rawKey)) : '';
        if ($singleKey !== '') {
            if (!preg_match('/^' . preg_quote(self::PREFIX, '/') . '[a-f0-9]{64}$/D', $singleKey)) {
                wp_send_json_error(['message' => '无效的记录标识。'], 400);
            }
            $deleted = $this->execute(
                'DELETE FROM %i WHERE option_name = %s',
                $this->db->options,
                $singleKey
            );
            if ($deleted === false) {
                wp_send_json_error(['message' => '解除失败，请稍后重试。'], 500);
            }
            wp_send_json_success(['message' => '已解除该 IP 的登录限制。']);
        }

        $rawKeys = $_POST['keys'] ?? null;
        if ($rawKeys !== null) {
            if (is_string($rawKeys)) {
                $decoded = json_decode(wp_unslash($rawKeys), true);
                $rawKeys = is_array($decoded) ? $decoded : [];
            }
            if (!is_array($rawKeys) || $rawKeys === []) {
                wp_send_json_error(['message' => '请先选择需要解除的记录。'], 400);
            }
            $pattern = '/^' . preg_quote(self::PREFIX, '/') . '[a-f0-9]{64}$/D';
            $validKeys = [];
            foreach ($rawKeys as $candidate) {
                if (!is_string($candidate)) {
                    wp_send_json_error(['message' => '包含无效的记录标识。'], 400);
                }
                $key = trim($candidate);
                if (!preg_match($pattern, $key)) {
                    wp_send_json_error(['message' => '包含无效的记录标识。'], 400);
                }
                $validKeys[$key] = $key;
            }
            $validList = array_values($validKeys);
            $placeholders = implode(', ', array_fill(0, count($validList), '%s'));
            $deleted = $this->execute(
                'DELETE FROM %i WHERE option_name IN (' . $placeholders . ')',
                $this->db->options,
                ...$validList
            );
            if ($deleted === false) {
                wp_send_json_error(['message' => '解除失败，请稍后重试。'], 500);
            }
            wp_send_json_success([
                'message' => sprintf('已解除所选 %d 条登录限制。', count($validList)),
                'keys' => $validList,
            ]);
        }
        $deleted = $this->execute(
            'DELETE FROM %i WHERE option_name LIKE %s',
            $this->db->options,
            $this->db->esc_like(self::PREFIX) . '%'
        );
        if ($deleted === false) {
            wp_send_json_error(['message' => '解除失败，请稍后重试。'], 500);
        }
        wp_send_json_success(['message' => '已解除本站全部登录限制，并重置失败次数。']);
    }

    public static function enqueueAssets(string $hook): void
    {
        if (!oyiso_is_settings_page_hook($hook) || !current_user_can('manage_options')) {
            return;
        }
        wp_localize_script('oyiso-settings', 'oyisoLoginProtection', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce(self::UNLOCK_ACTION),
        ]);
    }
}
