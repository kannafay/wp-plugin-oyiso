<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_Email_Control', false)) {
    final class Oyiso_Email_Control
    {
        // 3 WordPress Core email types without native admin UI switches (hook-managed, stored in `oyiso`).
        public const HOOK_AUTO_UPDATE = 'oyiso_email_disable_auto_update';
        public const HOOK_PASSWORD_CHANGE_ADMIN = 'oyiso_email_disable_password_change_admin';
        public const HOOK_NEW_USER_ADMIN = 'oyiso_email_disable_new_user_admin';

        // 5 native-backed switches (Single Source of Truth: read/write original WP or plugin options directly, NO hooks).
        public const NATIVE_WP_COMMENT = 'oyiso_email_sync_wp_comment_notify';
        public const NATIVE_WC_STOCK = 'oyiso_email_sync_wc_stock_alerts';
        public const NATIVE_WC_CANCELLED_ADMIN = 'oyiso_email_sync_wc_cancelled_order_admin';
        public const NATIVE_FF_WEEKLY_SUMMARY = 'oyiso_email_sync_fluentform_weekly_summary';
        public const NATIVE_WF_NON_CRITICAL = 'oyiso_email_sync_wordfence_non_critical';

        /** @var list<string> */
        public const HOOK_SWITCH_KEYS = [
            self::HOOK_AUTO_UPDATE,
            self::HOOK_PASSWORD_CHANGE_ADMIN,
            self::HOOK_NEW_USER_ADMIN,
        ];

        /** @var list<string> */
        public const NATIVE_SWITCH_KEYS = [
            self::NATIVE_WP_COMMENT,
            self::NATIVE_WC_STOCK,
            self::NATIVE_WC_CANCELLED_ADMIN,
            self::NATIVE_FF_WEEKLY_SUMMARY,
            self::NATIVE_WF_NON_CRITICAL,
        ];

        public const WF_BACKUP_OPTION = 'oyiso_wordfence_email_backup';

        /**
         * Wordfence non-critical alert & summary keys to silence.
         * Fatal alerts (`alertOn_wafDeactivated`, `alertOn_wordfenceDeactivated`) are intentionally preserved.
         *
         * @var array<string, string> Key => standard Wordfence default value when re-enabling without backup.
         */
        public const WORDFENCE_NON_CRITICAL_DEFAULTS = [
            'email_summary_enabled'          => '1',
            'alertOn_scanIssues'             => '1',
            'alertOn_severityLevel'          => '100',
            'alertOn_update'                 => '1',
            'alertOn_block'                  => '1',
            'alertOn_loginLockout'           => '1',
            'alertOn_breachLogin'            => '1',
            'alertOn_lostPasswdForm'         => '1',
            'alertOn_adminLogin'             => '1',
            'alertOn_firstAdminLoginOnly'    => '0',
            'alertOn_nonAdminLogin'          => '0',
            'alertOn_firstNonAdminLoginOnly' => '0',
            'wafAlertOnAttacks'              => '1',
        ];

        private static bool $settingsRegistered = false;
        private static bool $hooksRegistered = false;
        private static bool $removedPasswordResetHook = false;

        /** @return array<string, mixed> */
        public static function options(?array $options = null): array
        {
            if ($options !== null) {
                return $options;
            }
            $stored = get_option('oyiso', []);
            return is_array($stored) ? $stored : [];
        }

        public static function isHookFlagEnabled(string $key, ?array $options = null): bool
        {
            $opts = self::options($options);
            return !empty($opts[$key]);
        }

        public static function isWooCommerceActive(): bool
        {
            return class_exists('WooCommerce');
        }

        public static function isFluentFormsActive(): bool
        {
            return defined('FLUENTFORM');
        }

        public static function isWordfenceActive(): bool
        {
            return class_exists('wfConfig') && method_exists('wfConfig', 'get') && method_exists('wfConfig', 'set');
        }

        private static function isWordfenceValueOff(mixed $val): bool
        {
            return $val === false || $val === null || $val === 0 || $val === '0' || $val === '';
        }

        public static function readNativeWpCommentDisabled(): bool
        {
            return empty(get_option('comments_notify')) && empty(get_option('moderation_notify'));
        }

        public static function readNativeWcStockDisabled(): bool
        {
            if (!self::isWooCommerceActive()) {
                return false;
            }
            return get_option('woocommerce_notify_low_stock', 'yes') === 'no'
                && get_option('woocommerce_notify_no_stock', 'yes') === 'no';
        }

        public static function readNativeWcCancelledAdminDisabled(): bool
        {
            if (!self::isWooCommerceActive()) {
                return false;
            }
            $settings = get_option('woocommerce_cancelled_order_settings', []);
            return is_array($settings) && ($settings['enabled'] ?? 'yes') === 'no';
        }

        public static function readNativeFluentFormSummaryDisabled(): bool
        {
            if (!self::isFluentFormsActive()) {
                return false;
            }
            $settings = get_option('_fluentform_email_report_summary', []);
            return is_array($settings) && ($settings['status'] ?? 'yes') === 'no';
        }

        public static function readNativeWordfenceNonCriticalDisabled(): bool
        {
            if (!self::isWordfenceActive()) {
                return false;
            }
            foreach (array_keys(self::WORDFENCE_NON_CRITICAL_DEFAULTS) as $key) {
                if (!self::isWordfenceValueOff(wfConfig::get($key))) {
                    return false;
                }
            }
            return true;
        }

        /** @return array<string, bool> */
        public static function readAllNativeSwitchStates(): array
        {
            return [
                self::NATIVE_WP_COMMENT         => self::readNativeWpCommentDisabled(),
                self::NATIVE_WC_STOCK           => self::readNativeWcStockDisabled(),
                self::NATIVE_WC_CANCELLED_ADMIN => self::readNativeWcCancelledAdminDisabled(),
                self::NATIVE_FF_WEEKLY_SUMMARY  => self::readNativeFluentFormSummaryDisabled(),
                self::NATIVE_WF_NON_CRITICAL    => self::readNativeWordfenceNonCriticalDisabled(),
            ];
        }

        public static function writeNativeSwitch(string $key, bool $disable): bool
        {
            if ($key === self::NATIVE_WP_COMMENT) {
                update_option('comments_notify', $disable ? '' : '1');
                update_option('moderation_notify', $disable ? '' : '1');
                return true;
            }

            if ($key === self::NATIVE_WC_STOCK) {
                if (!self::isWooCommerceActive()) {
                    return false;
                }
                update_option('woocommerce_notify_low_stock', $disable ? 'no' : 'yes');
                update_option('woocommerce_notify_no_stock', $disable ? 'no' : 'yes');
                return true;
            }

            if ($key === self::NATIVE_WC_CANCELLED_ADMIN) {
                if (!self::isWooCommerceActive()) {
                    return false;
                }
                $settings = get_option('woocommerce_cancelled_order_settings', []);
                $settings = is_array($settings) ? $settings : [];
                $settings['enabled'] = $disable ? 'no' : 'yes';
                update_option('woocommerce_cancelled_order_settings', $settings);
                return true;
            }

            if ($key === self::NATIVE_FF_WEEKLY_SUMMARY) {
                if (!self::isFluentFormsActive()) {
                    return false;
                }
                $defaults = [
                    'status'            => 'yes',
                    'send_to_type'      => 'admin_email',
                    'custom_recipients' => '',
                    'sending_day'       => 'Mon',
                ];
                $current = get_option('_fluentform_email_report_summary', []);
                $settings = is_array($current) ? wp_parse_args($current, $defaults) : $defaults;
                $settings['status'] = $disable ? 'no' : 'yes';
                update_option('_fluentform_email_report_summary', $settings);
                return true;
            }

            if ($key === self::NATIVE_WF_NON_CRITICAL) {
                if (!self::isWordfenceActive()) {
                    return false;
                }
                if ($disable) {
                    $existingBackup = get_option(self::WF_BACKUP_OPTION, null);
                    if (!is_array($existingBackup)) {
                        $snapshot = [];
                        foreach (array_keys(self::WORDFENCE_NON_CRITICAL_DEFAULTS) as $wfKey) {
                            $val = wfConfig::get($wfKey);
                            $snapshot[$wfKey] = is_scalar($val) ? (string) $val : '';
                        }
                        update_option(self::WF_BACKUP_OPTION, $snapshot, false);
                    }
                    foreach (array_keys(self::WORDFENCE_NON_CRITICAL_DEFAULTS) as $wfKey) {
                        wfConfig::set($wfKey, '0');
                    }
                    return true;
                }

                $backup = get_option(self::WF_BACKUP_OPTION, null);
                foreach (self::WORDFENCE_NON_CRITICAL_DEFAULTS as $wfKey => $defaultVal) {
                    $restoreVal = is_array($backup) && array_key_exists($wfKey, $backup)
                        ? (string) $backup[$wfKey]
                        : $defaultVal;
                    wfConfig::set($wfKey, $restoreVal);
                }
                delete_option(self::WF_BACKUP_OPTION);
                return true;
            }

            return false;
        }

        /**
         * Applies only explicitly submitted native switches (delta-safe).
         *
         * @param array<string, mixed> $incoming
         */
        public static function applySubmittedNativeSwitches(array $incoming): void
        {
            foreach (self::NATIVE_SWITCH_KEYS as $key) {
                if (!array_key_exists($key, $incoming)) {
                    continue;
                }
                $raw = $incoming[$key];
                $disable = !empty($raw) && $raw !== '0' && $raw !== 'false';
                self::writeNativeSwitch($key, $disable);
            }
        }

        /**
         * Restores all active native switches back to enabled (unblocked) state on page reset.
         */
        public static function resetNativeSwitches(): void
        {
            foreach (self::NATIVE_SWITCH_KEYS as $key) {
                self::writeNativeSwitch($key, false);
            }
        }

        /**
         * Removes native-backed keys from `oyiso` option array so native options stay the sole source of truth.
         *
         * @param array<string, mixed> $options
         * @return array<string, mixed>
         */
        public static function stripNativeKeys(array $options): array
        {
            foreach (self::NATIVE_SWITCH_KEYS as $key) {
                unset($options[$key]);
            }
            return $options;
        }

        /**
         * Overlays live native states for UI rendering / client response synchronization.
         *
         * @param array<string, mixed> $options
         * @return array<string, mixed>
         */
        public static function overlayNativeStates(array $options): array
        {
            return array_merge($options, self::readAllNativeSwitchStates());
        }

        /** @return array{active: int, total: int} */
        public static function summaryCounts(?array $options = null): array
        {
            $opts = self::options($options);
            $active = 0;
            $total = 4; // 3 WP hook switches + 1 WP native comment switch

            foreach (self::HOOK_SWITCH_KEYS as $key) {
                if (self::isHookFlagEnabled($key, $opts)) {
                    $active++;
                }
            }
            if (self::readNativeWpCommentDisabled()) {
                $active++;
            }

            if (self::isWooCommerceActive()) {
                $total += 2;
                if (self::readNativeWcStockDisabled()) {
                    $active++;
                }
                if (self::readNativeWcCancelledAdminDisabled()) {
                    $active++;
                }
            }

            if (self::isFluentFormsActive()) {
                $total += 1;
                if (self::readNativeFluentFormSummaryDisabled()) {
                    $active++;
                }
            }

            if (self::isWordfenceActive()) {
                $total += 1;
                if (self::readNativeWordfenceNonCriticalDisabled()) {
                    $active++;
                }
            }

            return [
                'active' => $active,
                'total'  => $total,
            ];
        }

        /** @return list<array<string, mixed>> */
        public static function getSettingsFields(): array
        {
            $wcActive = self::isWooCommerceActive();
            $ffActive = self::isFluentFormsActive();
            $wfActive = self::isWordfenceActive();

            return [
                [
                    'type'    => 'heading',
                    'content' => '禁用邮件通知',
                ],
                [
                    'type'    => 'heading',
                    'content' => 'WordPress 核心',
                ],
                [
                    'id'      => self::HOOK_AUTO_UPDATE,
                    'type'    => 'switcher',
                    'title'   => '自动更新通知',
                    'label'   => '禁用核心、插件与主题自动更新邮件（WP 原生无开关，由本插件接管）。',
                    'default' => false,
                ],
                [
                    'id'      => self::HOOK_PASSWORD_CHANGE_ADMIN,
                    'type'    => 'switcher',
                    'title'   => '用户改密抄送管理员',
                    'label'   => '拦截用户重置密码时抄送管理员的邮件，不影响客户本人收件（WP 原生无开关，由本插件接管）。',
                    'default' => false,
                ],
                [
                    'id'      => self::HOOK_NEW_USER_ADMIN,
                    'type'    => 'switcher',
                    'title'   => '新用户注册抄送管理员',
                    'label'   => '拦截新用户注册时抄送管理员的邮件，不影响客户接收注册邮件（WP 原生无开关，由本插件接管）。',
                    'default' => false,
                ],
                [
                    'id'      => self::NATIVE_WP_COMMENT,
                    'type'    => 'switcher',
                    'title'   => '文章评论与待审核提醒',
                    'label'   => '同步读写「设置 → 讨论」中的新评论与待审核邮件开关。',
                    'default' => self::class . '::readNativeWpCommentDisabled',
                ],
                [
                    'type'    => 'heading',
                    'content' => '第三方插件',
                ],
                [
                    'id'         => self::NATIVE_WC_STOCK,
                    'type'       => 'switcher',
                    'title'      => 'WooCommerce 低库存 / 缺货提醒',
                    'label'      => '同步读写「WooCommerce → 商品 → 库存」中的低库存与缺货管理员提醒开关。',
                    'desc'       => $wcActive ? '' : '当前未检测到 WooCommerce 插件。',
                    'attributes' => $wcActive ? [] : ['disabled' => true],
                    'default'    => self::class . '::readNativeWcStockDisabled',
                ],
                [
                    'id'         => self::NATIVE_WC_CANCELLED_ADMIN,
                    'type'       => 'switcher',
                    'title'      => 'WooCommerce 取消订单管理员通知',
                    'label'      => '同步读写「WooCommerce → 电子邮件 → 已取消的订单」开关（不影响客户侧取消邮件）。',
                    'desc'       => $wcActive ? '' : '当前未检测到 WooCommerce 插件。',
                    'attributes' => $wcActive ? [] : ['disabled' => true],
                    'default'    => self::class . '::readNativeWcCancelledAdminDisabled',
                ],
                [
                    'id'         => self::NATIVE_FF_WEEKLY_SUMMARY,
                    'type'       => 'switcher',
                    'title'      => 'Fluent Forms 7 日表单汇总周报',
                    'label'      => '同步读写「Fluent Forms → Global Settings → Email Summaries」开关（不影响表单提交管理员通知）。',
                    'desc'       => $ffActive ? '' : '当前未检测到 Fluent Forms 插件。',
                    'attributes' => $ffActive ? [] : ['disabled' => true],
                    'default'    => self::class . '::readNativeFluentFormSummaryDisabled',
                ],
                [
                    'id'         => self::NATIVE_WF_NON_CRITICAL,
                    'type'       => 'switcher',
                    'title'      => 'Wordfence 非致命安全告警与周报',
                    'label'      => '同步读写 Wordfence 邮件告警配置，关闭周报、扫描、登录、拦截、锁定与找回密码告警，仅保留防火墙与插件停用告警。',
                    'desc'       => $wfActive ? '' : '当前未检测到 Wordfence 插件。',
                    'attributes' => $wfActive ? [] : ['disabled' => true],
                    'default'    => self::class . '::readNativeWordfenceNonCriticalDisabled',
                ],
            ];
        }

        public static function registerSettings(): void
        {
            if (self::$settingsRegistered || !class_exists('Oyiso_Admin_Settings')) {
                return;
            }
            self::$settingsRegistered = true;

            Oyiso_Admin_Settings::register([
                'parent'   => 'wp-optimize',
                'id'       => 'email-control',
                'title'    => '禁用邮件通知',
                'icon'     => 'fas fa-envelope-open-text',
                'priority' => 2,
                'fields'   => self::getSettingsFields(),
            ]);
        }

        public static function bootstrap(): void
        {
            if (did_action('plugins_loaded') > 0) {
                self::registerSettings();
                self::registerHooks();
            } else {
                add_action('plugins_loaded', [self::class, 'registerSettings'], 5);
                add_action('plugins_loaded', [self::class, 'registerHooks'], 20);
            }
        }

        /**
         * Hooks ONLY the 3 WordPress Core emails that have no native admin UI toggle.
         * All other items are managed directly via their native options (Single Source of Truth).
         */
        public static function registerHooks(): void
        {
            if (self::$hooksRegistered) {
                return;
            }
            self::$hooksRegistered = true;

            $autoUpdateFilter = static function ($send) {
                return self::isHookFlagEnabled(self::HOOK_AUTO_UPDATE) ? false : $send;
            };
            add_filter('auto_core_update_send_email', $autoUpdateFilter, 999);
            add_filter('auto_plugin_update_send_email', $autoUpdateFilter, 999);
            add_filter('auto_theme_update_send_email', $autoUpdateFilter, 999);

            add_filter('wp_send_new_user_notification_to_admin', static function ($send) {
                return self::isHookFlagEnabled(self::HOOK_NEW_USER_ADMIN) ? false : $send;
            }, 999);

            self::syncPasswordResetHook();
            add_action('init', [self::class, 'syncPasswordResetHook'], 20, 0);
            add_action('update_option_oyiso', [self::class, 'handleOptionUpdated'], 20, 2);
            add_action('add_option_oyiso', [self::class, 'handleOptionAdded'], 20, 2);
        }

        public static function syncPasswordResetHook(mixed $options = null): void
        {
            $opts = is_array($options) ? $options : null;
            if (self::isHookFlagEnabled(self::HOOK_PASSWORD_CHANGE_ADMIN, $opts)) {
                if (has_action('after_password_reset', 'wp_password_change_notification') !== false) {
                    remove_action('after_password_reset', 'wp_password_change_notification');
                    self::$removedPasswordResetHook = true;
                }
            } elseif (self::$removedPasswordResetHook) {
                if (has_action('after_password_reset', 'wp_password_change_notification') === false) {
                    add_action('after_password_reset', 'wp_password_change_notification');
                }
                self::$removedPasswordResetHook = false;
            }
        }

        /**
         * @param mixed $oldValue
         * @param mixed $newValue
         */
        public static function handleOptionUpdated(mixed $oldValue, mixed $newValue): void
        {
            unset($oldValue);
            self::syncPasswordResetHook(is_array($newValue) ? $newValue : []);
        }

        /**
         * @param string $option
         * @param mixed  $value
         */
        public static function handleOptionAdded(string $option, mixed $value): void
        {
            unset($option);
            self::syncPasswordResetHook(is_array($value) ? $value : []);
        }
    }
}

Oyiso_Email_Control::bootstrap();
