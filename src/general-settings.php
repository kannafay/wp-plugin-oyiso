<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_General_Settings
{
    public const CACHE_CLEAR_ACTION = 'oyiso_clear_plugin_cache';
    public const CACHE_CLEAR_NONCE  = 'oyiso_clear_plugin_cache';

    /** @return array<string, mixed> */
    private static function options(?array $override = null): array
    {
        if ($override !== null) {
            return $override;
        }
        $stored = function_exists('get_option') ? get_option('oyiso', []) : [];
        return is_array($stored) ? $stored : [];
    }

    public static function showAdminBarMenu(?array $options = null): bool
    {
        $opts = self::options($options);
        if (!array_key_exists('oyiso_show_admin_bar_menu', $opts)) {
            return true;
        }
        return !empty($opts['oyiso_show_admin_bar_menu']);
    }

    public static function debugLoggingEnabled(?array $options = null): bool
    {
        $opts = self::options($options);
        return !empty($opts['oyiso_debug_logging']);
    }

    public static function deleteDataOnUninstall(?array $options = null): bool
    {
        $opts = self::options($options);
        return !empty($opts['oyiso_delete_data_on_uninstall']);
    }

    /** @return list<string> */
    public static function trustedProxyEntries(?array $options = null): array
    {
        $opts = self::options($options);
        $raw = $opts['oyiso_proxy_options']['trusted_proxies'] ?? '';
        if (!is_string($raw) || trim($raw) === '') {
            return [];
        }
        $lines = preg_split('/[\r\n,]+/', $raw);
        if (!is_array($lines)) {
            return [];
        }
        $entries = [];
        foreach ($lines as $line) {
            $item = trim($line);
            if ($item !== '' && self::isValidIpOrCidr($item)) {
                $entries[$item] = $item;
            }
        }
        return array_values($entries);
    }

    /** @param array<string, mixed>|mixed $value
     *  @return array{trusted_proxies: string}
     */
    public static function sanitizeProxyOptions(mixed $value): array
    {
        $raw = is_array($value) && is_scalar($value['trusted_proxies'] ?? null)
            ? (string) $value['trusted_proxies']
            : '';
        $lines = preg_split('/[\r\n,]+/', $raw);
        $clean = [];
        if (is_array($lines)) {
            foreach (array_slice($lines, 0, 100) as $line) {
                $item = trim((string) $line);
                if ($item !== '' && self::isValidIpOrCidr($item)) {
                    $clean[$item] = $item;
                }
            }
        }
        return [
            'trusted_proxies' => implode("\n", array_values($clean)),
        ];
    }

    public static function isValidIpOrCidr(string $entry): bool
    {
        if (str_contains($entry, '/')) {
            [$ip, $prefix] = explode('/', $entry, 2);
            if (!ctype_digit($prefix)) {
                return false;
            }
            $bits = (int) $prefix;
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                return $bits >= 0 && $bits <= 32;
            }
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
                return $bits >= 0 && $bits <= 128;
            }
            return false;
        }
        return filter_var($entry, FILTER_VALIDATE_IP) !== false;
    }

    public static function normalizeIp(string $ip): string
    {
        $ip = trim($ip);
        if ($ip === '' || filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return '';
        }
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return $ip;
        }
        if (strlen($packed) === 16 && str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
            $packed = substr($packed, 12);
        }
        $normalized = @inet_ntop($packed);
        return is_string($normalized) ? $normalized : $ip;
    }

    public static function ipMatchesCidr(string $ip, string $cidr): bool
    {
        $ip = self::normalizeIp($ip);
        if ($ip === '') {
            return false;
        }
        if (!str_contains($cidr, '/')) {
            $target = self::normalizeIp($cidr);
            return $target !== '' && $ip === $target;
        }
        [$subnet, $prefixStr] = explode('/', $cidr, 2);
        if (!ctype_digit($prefixStr)) {
            return false;
        }
        $subnet = self::normalizeIp($subnet);
        if ($subnet === '') {
            return false;
        }
        $ipBin = @inet_pton($ip);
        $subnetBin = @inet_pton($subnet);
        if ($ipBin === false || $subnetBin === false || strlen($ipBin) !== strlen($subnetBin)) {
            return false;
        }
        $bits = (int) $prefixStr;
        $maxBits = strlen($ipBin) * 8;
        if ($bits < 0 || $bits > $maxBits) {
            return false;
        }
        $fullBytes = intdiv($bits, 8);
        $remBits = $bits % 8;
        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subnetBin, 0, $fullBytes)) {
            return false;
        }
        if ($remBits > 0) {
            $mask = (0xFF << (8 - $remBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($subnetBin[$fullBytes]) & $mask)) {
                return false;
            }
        }
        return true;
    }

    public static function shouldTrustProxyHeaders(string $remoteAddr = '', ?array $options = null): bool
    {
        $opts = self::options($options);
        $enabled = !empty($opts['oyiso_trust_proxy_headers']);
        if (function_exists('apply_filters')) {
            $enabled = (bool) apply_filters('oyiso_trust_proxy_headers', $enabled);
        }
        if (!$enabled) {
            return false;
        }
        $trusted = self::trustedProxyEntries($opts);
        if ($trusted === []) {
            return true;
        }
        $remote = self::normalizeIp($remoteAddr);
        if ($remote === '') {
            return false;
        }
        foreach ($trusted as $entry) {
            if (self::ipMatchesCidr($remote, $entry)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Resolves normalized client IP across all plugin modules (security, views, notifications).
     */
    public static function getClientIp(?array $server = null, ?array $options = null): string
    {
        $srv = $server ?? $_SERVER;
        $rawRemote = isset($srv['REMOTE_ADDR']) && is_string($srv['REMOTE_ADDR']) ? trim($srv['REMOTE_ADDR']) : '';
        $remoteIp = self::normalizeIp($rawRemote);

        if (self::shouldTrustProxyHeaders($remoteIp, $options)) {
            foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR'] as $header) {
                if (empty($srv[$header]) || !is_string($srv[$header])) {
                    continue;
                }
                $raw = function_exists('wp_unslash') ? wp_unslash($srv[$header]) : $srv[$header];
                if (str_contains($raw, ',')) {
                    $raw = trim(explode(',', $raw)[0]);
                }
                $candidate = self::normalizeIp($raw);
                if ($candidate !== '') {
                    return $candidate;
                }
            }
        }

        return $remoteIp;
    }

    /** @param array<string, mixed> $context */
    public static function debugLog(string $channel, string $message, array $context = []): void
    {
        if (!self::debugLoggingEnabled()) {
            return;
        }
        $line = '[' . sanitize_key($channel) . '] ' . $message;
        if ($context !== []) {
            $encoded = function_exists('wp_json_encode')
                ? wp_json_encode($context, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                : json_encode($context);
            if (is_string($encoded) && $encoded !== '') {
                $line .= ' ' . $encoded;
            }
        }
        if (class_exists('Oyiso_Secrets')) {
            $line = Oyiso_Secrets::redactString($line);
        }
        if (function_exists('wc_get_logger')) {
            wc_get_logger()->debug($line, ['source' => 'oyiso-debug']);
            return;
        }
        error_log('[Oyiso Debug] ' . $line);
    }

    /**
     * Clears plugin transient/object caches without touching any saved settings or user data.
     *
     * @return array{cleared: list<string>, count: int}
     */
    public static function clearPluginCaches(): array
    {
        $cleared = [];

        if (class_exists('Oyiso_Admin_Settings') && method_exists('Oyiso_Admin_Settings', 'flushOverviewCache')) {
            Oyiso_Admin_Settings::flushOverviewCache();
            $cleared[] = '概览统计缓存';
        }

        if (class_exists('Oyiso_WC_Product_Table') && method_exists('Oyiso_WC_Product_Table', 'flushRowsCache')) {
            Oyiso_WC_Product_Table::flushRowsCache();
            $cleared[] = '商品目录缓存';
        } else {
            global $wpdb;
            if (isset($wpdb) && is_object($wpdb) && !empty($wpdb->options) && method_exists($wpdb, 'query') && method_exists($wpdb, 'prepare')) {
                $wpdb->query($wpdb->prepare(
                    "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
                    $wpdb->esc_like('_transient_oyiso_pt_rows_v1_') . '%',
                    $wpdb->esc_like('_transient_timeout_oyiso_pt_rows_v1_') . '%'
                ));
                $cleared[] = '商品目录缓存';
            }
        }

        if (function_exists('delete_site_transient')) {
            delete_site_transient('oyiso_github_release_meta');
            delete_site_transient('oyiso_github_release_history');
            delete_site_transient('oyiso_github_release_history_error');
            $cleared[] = '更新检查缓存';
        }

        if (function_exists('wp_cache_flush_group')) {
            @wp_cache_flush_group('oyiso_views');
            $cleared[] = '浏览量去重缓存';
        }

        self::debugLog('cache', 'Cleared plugin caches', ['items' => $cleared]);

        return [
            'cleared' => $cleared,
            'count'   => count($cleared),
        ];
    }

    /**
     * Purges all plugin data for the current site. ONLY called on uninstall when
     * `oyiso_delete_data_on_uninstall` is explicitly enabled.
     */
    public static function purgeCurrentSiteData(bool $force = false): bool
    {
        $opts = self::options();
        if (!$force && !self::deleteDataOnUninstall($opts)) {
            return false;
        }

        global $wpdb;

        $exactOptions = [
            'oyiso',
            'oyiso_secrets',
            'oyiso_onboarding',
            'oyiso_agent_providers',
            'oyiso_agent_connections',
            'oyiso_agent_secrets',
            'oyiso_agent_private_files_migrated',
            'oyiso_coupon_lottery_db_version',
            'oyiso_order_email_last_cron_run',
            'oyiso_order_email_last_cleanup_error',
            'oyiso_order_email_cleanup_lock',
            'oyiso_order_email_legacy_actions_removed',
        ];
        foreach ($exactOptions as $optName) {
            delete_option($optName);
        }

        if (function_exists('delete_site_transient')) {
            delete_site_transient('oyiso_github_release_meta');
            delete_site_transient('oyiso_github_release_history');
            delete_site_transient('oyiso_github_release_history_error');
        }

        if (isset($wpdb) && is_object($wpdb) && method_exists($wpdb, 'query') && method_exists($wpdb, 'prepare')) {
            $optionPrefixes = [
                '_transient_oyiso_',
                '_transient_timeout_oyiso_',
                'oyiso_tg_new_order_lock_',
                '_oyiso_pt_rl_',
                'oyiso_login_',
            ];
            foreach ($optionPrefixes as $prefix) {
                $wpdb->query($wpdb->prepare(
                    "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s",
                    $wpdb->esc_like($prefix) . '%'
                ));
            }

            // Delete AI agent CPT posts + associated postmeta
            if (!empty($wpdb->posts) && !empty($wpdb->postmeta)) {
                $cptIds = $wpdb->get_col(
                    "SELECT ID FROM {$wpdb->posts} WHERE post_type IN ('oyiso_agent_task', 'oyiso_agent_file')"
                );
                if (is_array($cptIds) && $cptIds !== []) {
                    $idsSql = implode(',', array_map('intval', $cptIds));
                    $wpdb->query("DELETE FROM {$wpdb->postmeta} WHERE post_id IN ({$idsSql})");
                    $wpdb->query("DELETE FROM {$wpdb->posts} WHERE ID IN ({$idsSql})");
                }

                $metaKeys = [
                    '_oyiso_view_count',
                    '_oyiso_click_count',
                    '_oyiso_daily_view_counts',
                    '_oyiso_hourly_view_counts',
                    '_oyiso_post_editor_mode',
                    '_oyiso_post_product_cards',
                ];
                $placeholders = implode(',', array_fill(0, count($metaKeys), '%s'));
                $wpdb->query($wpdb->prepare(
                    "DELETE FROM {$wpdb->postmeta} WHERE meta_key IN ({$placeholders})",
                    $metaKeys
                ));
            }

            // Drop coupon lottery custom table if present
            $lotteryTable = $wpdb->prefix . 'oyiso_coupon_lottery_records';
            if (preg_match('/^[A-Za-z0-9_]+$/', $lotteryTable)) {
                $wpdb->query("DROP TABLE IF EXISTS `{$lotteryTable}`");
            }
        }

        if (function_exists('wp_clear_scheduled_hook')) {
            foreach (['oyiso_new_order_email_cleanup', 'oyiso_agent_step'] as $hook) {
                wp_clear_scheduled_hook($hook);
            }
        }

        if (class_exists('Oyiso_Secrets')) {
            Oyiso_Secrets::resetCache();
        }

        return true;
    }

    /** @return list<array<string, mixed>> */
    public static function getSettingsFields(): array
    {
        return [
            [
                'id'      => 'oyiso_show_admin_bar_menu',
                'type'    => 'switcher',
                'title'   => '顶部工具栏入口',
                'label'   => '在 WordPress 顶部工具栏显示「橘子猫头」快捷菜单与更新提示。',
                'default' => true,
            ],
            [
                'id'      => 'oyiso_trust_proxy_headers',
                'type'    => 'switcher',
                'title'   => '信任反向代理 IP',
                'label'   => '站点位于 Cloudflare / Nginx 等反向代理后时，读取代理头获取真实访客 IP（供安全防护、浏览量去重与事件通知共用）。',
                'default' => false,
            ],
            [
                'id'         => 'oyiso_proxy_options',
                'type'       => 'fieldset',
                'title'      => '反代白名单配置',
                'dependency' => ['oyiso_trust_proxy_headers', '==', true],
                'sanitize'   => [self::class, 'sanitizeProxyOptions'],
                'fields'     => [
                    [
                        'id'          => 'trusted_proxies',
                        'type'        => 'textarea',
                        'title'       => '受信任代理 IP / CIDR',
                        'placeholder' => "例如 127.0.0.1\n10.0.0.0/8",
                        'desc'        => '可选，每行填写一个反代或 CDN 出口 IP / 网段。填写后仅在直连来源匹配时才采信代理头，防止客户端伪造 IP；留空则接受全部代理头。',
                        'default'     => '',
                    ],
                ],
            ],
            [
                'id'      => 'oyiso_debug_logging',
                'type'    => 'switcher',
                'title'   => '调试日志',
                'label'   => '记录插件关键运行与排查日志到 WooCommerce 日志（source: oyiso-debug）或 PHP 错误日志。',
                'default' => false,
            ],
            [
                'type'   => 'widget',
                'widget' => 'plugin-cache-clear',
                'title'  => '插件缓存',
            ],
            [
                'id'      => 'oyiso_delete_data_on_uninstall',
                'type'    => 'switcher',
                'title'   => '卸载时清理数据',
                'label'   => '删除插件时彻底清理所有配置、加密密钥、统计记录与 AI 助手数据（默认关闭，保留数据便于重装恢复）。',
                'default' => false,
            ],
        ];
    }

    public static function register(): void
    {
        if (class_exists('Oyiso_Admin_Settings')) {
            Oyiso_Admin_Settings::register([
                'id'       => 'oyiso-general',
                'title'    => '常规设置',
                'icon'     => 'fas fa-sliders-h',
                'priority' => 45,
                'fields'   => self::getSettingsFields(),
            ]);
        }

        add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets'], 25);
        add_action('wp_ajax_' . self::CACHE_CLEAR_ACTION, [self::class, 'handleAjaxClearCache']);
    }

    public static function enqueueAdminAssets(string $hook): void
    {
        if (!function_exists('oyiso_is_settings_page_hook') || !oyiso_is_settings_page_hook($hook)) {
            return;
        }
        wp_localize_script('oyiso-settings', 'oyisoGeneralSettings', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce'   => wp_create_nonce(self::CACHE_CLEAR_NONCE),
        ]);
    }

    public static function handleAjaxClearCache(): void
    {
        if (
            !function_exists('oyiso_can_access_settings_page')
            || !oyiso_can_access_settings_page()
            || !check_ajax_referer(self::CACHE_CLEAR_NONCE, 'nonce', false)
        ) {
            wp_send_json_error(['message' => '无权限执行该操作或会话已失效，请刷新页面。'], 403);
        }

        $result = self::clearPluginCaches();
        $summary = $result['cleared'] !== []
            ? ('已清除：' . implode('、', $result['cleared']))
            : '插件缓存已清除';

        wp_send_json_success([
            'message' => $summary,
            'cleared' => $result['cleared'],
            'count'   => $result['count'],
        ]);
    }
}
