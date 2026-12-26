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

        // WordPress native discussion email options (Single Source of Truth).
        public const NATIVE_WP_COMMENT_AUTHOR = 'oyiso_email_sync_wp_comments_notify';
        public const NATIVE_WP_COMMENT_MODERATION = 'oyiso_email_sync_wp_moderation_notify';

        // WooCommerce native email options (Single Source of Truth).
        public const NATIVE_WC_LOW_STOCK = 'oyiso_email_sync_wc_low_stock';
        public const NATIVE_WC_NO_STOCK = 'oyiso_email_sync_wc_no_stock';
        public const NATIVE_WC_CANCELLED_ADMIN = 'oyiso_email_sync_wc_cancelled_order_admin';

        // Fluent Forms native email summary option (Single Source of Truth).
        public const NATIVE_FF_WEEKLY_SUMMARY = 'oyiso_email_sync_fluentform_weekly_summary';

        // Wordfence native email alert & summary options (Single Source of Truth; fatal WAF/plugin deactivation alerts untouched).
        public const NATIVE_WF_SUMMARY = 'oyiso_email_sync_wf_summary';
        public const NATIVE_WF_SCAN = 'oyiso_email_sync_wf_scan';
        public const NATIVE_WF_UPDATE = 'oyiso_email_sync_wf_update';
        public const NATIVE_WF_ADMIN_LOGIN = 'oyiso_email_sync_wf_admin_login';
        public const NATIVE_WF_NON_ADMIN_LOGIN = 'oyiso_email_sync_wf_non_admin_login';
        public const NATIVE_WF_BLOCK = 'oyiso_email_sync_wf_block';
        public const NATIVE_WF_LOCKOUT = 'oyiso_email_sync_wf_lockout';
        public const NATIVE_WF_PASSWORD = 'oyiso_email_sync_wf_password';

        /** @var list<string> */
        public const HOOK_SWITCH_KEYS = [
            self::HOOK_AUTO_UPDATE,
            self::HOOK_PASSWORD_CHANGE_ADMIN,
            self::HOOK_NEW_USER_ADMIN,
        ];

        /** @var list<string> */
        public const NATIVE_SWITCH_KEYS = [
            self::NATIVE_WP_COMMENT_AUTHOR,
            self::NATIVE_WP_COMMENT_MODERATION,
            self::NATIVE_WC_LOW_STOCK,
            self::NATIVE_WC_NO_STOCK,
            self::NATIVE_WC_CANCELLED_ADMIN,
            self::NATIVE_FF_WEEKLY_SUMMARY,
            self::NATIVE_WF_SUMMARY,
            self::NATIVE_WF_SCAN,
            self::NATIVE_WF_UPDATE,
            self::NATIVE_WF_ADMIN_LOGIN,
            self::NATIVE_WF_NON_ADMIN_LOGIN,
            self::NATIVE_WF_BLOCK,
            self::NATIVE_WF_LOCKOUT,
            self::NATIVE_WF_PASSWORD,
        ];

        public const WF_BACKUP_OPTION = 'oyiso_wordfence_email_backup';

        /**
         * Maps each Wordfence UI switch to its native `wfConfig` key(s) and default enabled values.
         * Fatal alerts (`alertOn_wafDeactivated`, `alertOn_wordfenceDeactivated`) are intentionally excluded.
         *
         * @var array<string, array<string, string>>
         */
        public const WORDFENCE_SWITCH_MAP = [
            self::NATIVE_WF_SUMMARY => [
                'email_summary_enabled' => '1',
            ],
            self::NATIVE_WF_SCAN => [
                'alertOn_scanIssues' => '1',
            ],
            self::NATIVE_WF_UPDATE => [
                'alertOn_update' => '1',
            ],
            self::NATIVE_WF_ADMIN_LOGIN => [
                'alertOn_adminLogin' => '1',
            ],
            self::NATIVE_WF_NON_ADMIN_LOGIN => [
                'alertOn_nonAdminLogin' => '1',
            ],
            self::NATIVE_WF_BLOCK => [
                'alertOn_block'     => '1',
                'wafAlertOnAttacks' => '1',
            ],
            self::NATIVE_WF_LOCKOUT => [
                'alertOn_loginLockout' => '1',
            ],
            self::NATIVE_WF_PASSWORD => [
                'alertOn_breachLogin'    => '1',
                'alertOn_lostPasswdForm' => '1',
            ],
        ];

        /**
         * Legacy child preference keys that earlier versions zeroed into WF_BACKUP_OPTION.
         * Restored automatically if still zeroed so existing sites self-heal without corrupting Wordfence sub-settings.
         *
         * @var array<string, list<string>>
         */
        private const WORDFENCE_LEGACY_CHILD_KEYS = [
            self::NATIVE_WF_SCAN            => ['alertOn_severityLevel'],
            self::NATIVE_WF_ADMIN_LOGIN     => ['alertOn_firstAdminLoginOnly'],
            self::NATIVE_WF_NON_ADMIN_LOGIN => ['alertOn_firstNonAdminLoginOnly'],
        ];

        private static bool $settingsRegistered = false;
        private static bool $hooksRegistered = false;
        private static int|false $removedPasswordResetPriority = false;
        /** @var array{to: mixed, subject: string}|null */
        private static ?array $pendingPasswordChangeMail = null;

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

        public static function readNativeWpCommentAuthorDisabled(): bool
        {
            return empty(get_option('comments_notify'));
        }

        public static function readNativeWpCommentModerationDisabled(): bool
        {
            return empty(get_option('moderation_notify'));
        }

        public static function readNativeWcLowStockDisabled(): bool
        {
            if (!self::isWooCommerceActive()) {
                return false;
            }
            return get_option('woocommerce_notify_low_stock', 'yes') === 'no';
        }

        public static function readNativeWcNoStockDisabled(): bool
        {
            if (!self::isWooCommerceActive()) {
                return false;
            }
            return get_option('woocommerce_notify_no_stock', 'yes') === 'no';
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

        private static function readWordfenceSwitchDisabled(string $switchKey): bool
        {
            if (!self::isWordfenceActive() || !isset(self::WORDFENCE_SWITCH_MAP[$switchKey])) {
                return false;
            }
            foreach (array_keys(self::WORDFENCE_SWITCH_MAP[$switchKey]) as $wfKey) {
                if (!self::isWordfenceValueOff(wfConfig::get($wfKey))) {
                    return false;
                }
            }
            return true;
        }

        public static function readNativeWfSummaryDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_SUMMARY); }
        public static function readNativeWfScanDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_SCAN); }
        public static function readNativeWfUpdateDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_UPDATE); }
        public static function readNativeWfAdminLoginDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_ADMIN_LOGIN); }
        public static function readNativeWfNonAdminLoginDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_NON_ADMIN_LOGIN); }
        public static function readNativeWfBlockDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_BLOCK); }
        public static function readNativeWfLockoutDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_LOCKOUT); }
        public static function readNativeWfPasswordDisabled(): bool { return self::readWordfenceSwitchDisabled(self::NATIVE_WF_PASSWORD); }

        /** @return array<string, bool> */
        public static function readAllNativeSwitchStates(): array
        {
            return [
                self::NATIVE_WP_COMMENT_AUTHOR     => self::readNativeWpCommentAuthorDisabled(),
                self::NATIVE_WP_COMMENT_MODERATION => self::readNativeWpCommentModerationDisabled(),
                self::NATIVE_WC_LOW_STOCK          => self::readNativeWcLowStockDisabled(),
                self::NATIVE_WC_NO_STOCK           => self::readNativeWcNoStockDisabled(),
                self::NATIVE_WC_CANCELLED_ADMIN    => self::readNativeWcCancelledAdminDisabled(),
                self::NATIVE_FF_WEEKLY_SUMMARY     => self::readNativeFluentFormSummaryDisabled(),
                self::NATIVE_WF_SUMMARY            => self::readNativeWfSummaryDisabled(),
                self::NATIVE_WF_SCAN               => self::readNativeWfScanDisabled(),
                self::NATIVE_WF_UPDATE             => self::readNativeWfUpdateDisabled(),
                self::NATIVE_WF_ADMIN_LOGIN        => self::readNativeWfAdminLoginDisabled(),
                self::NATIVE_WF_NON_ADMIN_LOGIN    => self::readNativeWfNonAdminLoginDisabled(),
                self::NATIVE_WF_BLOCK              => self::readNativeWfBlockDisabled(),
                self::NATIVE_WF_LOCKOUT            => self::readNativeWfLockoutDisabled(),
                self::NATIVE_WF_PASSWORD           => self::readNativeWfPasswordDisabled(),
            ];
        }

        public static function writeNativeSwitch(string $key, bool $disable): bool
        {
            if ($key === self::NATIVE_WP_COMMENT_AUTHOR) {
                update_option('comments_notify', $disable ? '' : '1');
                return true;
            }
            if ($key === self::NATIVE_WP_COMMENT_MODERATION) {
                update_option('moderation_notify', $disable ? '' : '1');
                return true;
            }

            if ($key === self::NATIVE_WC_LOW_STOCK) {
                if (!self::isWooCommerceActive()) {
                    return false;
                }
                update_option('woocommerce_notify_low_stock', $disable ? 'no' : 'yes');
                return true;
            }
            if ($key === self::NATIVE_WC_NO_STOCK) {
                if (!self::isWooCommerceActive()) {
                    return false;
                }
                update_option('woocommerce_notify_no_stock', $disable ? 'no' : 'yes');
                return true;
            }
            if ($key === self::NATIVE_WC_CANCELLED_ADMIN) {
                if (!self::isWooCommerceActive()) {
                    return false;
                }
                if (self::readNativeWcCancelledAdminDisabled() === $disable) {
                    return true;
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
                if (self::readNativeFluentFormSummaryDisabled() === $disable) {
                    return true;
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

            if (isset(self::WORDFENCE_SWITCH_MAP[$key])) {
                if (!self::isWordfenceActive()) {
                    return false;
                }
                $wfMap = self::WORDFENCE_SWITCH_MAP[$key];
                $backup = get_option(self::WF_BACKUP_OPTION, []);
                $backup = is_array($backup) ? $backup : [];
                $backupChanged = false;
                $wasDisabled = self::readWordfenceSwitchDisabled($key);

                foreach (self::WORDFENCE_LEGACY_CHILD_KEYS[$key] ?? [] as $legacyKey) {
                    if (array_key_exists($legacyKey, $backup)) {
                        if (self::isWordfenceValueOff(wfConfig::get($legacyKey))) {
                            wfConfig::set($legacyKey, (string) $backup[$legacyKey]);
                        }
                        unset($backup[$legacyKey]);
                        $backupChanged = true;
                    }
                }

                if ($disable) {
                    if (!$wasDisabled) {
                        foreach (array_keys($wfMap) as $wfKey) {
                            if (!array_key_exists($wfKey, $backup)) {
                                $val = wfConfig::get($wfKey);
                                $backup[$wfKey] = is_scalar($val) ? (string) $val : '';
                                $backupChanged = true;
                            }
                            wfConfig::set($wfKey, '0');
                        }
                        if ($key === self::NATIVE_WF_SUMMARY && class_exists('wfActivityReport') && method_exists('wfActivityReport', 'disableCronJob')) {
                            wfActivityReport::disableCronJob();
                        }
                    }
                } else {
                    if ($wasDisabled) {
                        $restored = [];
                        $allRestoredOff = true;
                        foreach ($wfMap as $wfKey => $defaultVal) {
                            $val = array_key_exists($wfKey, $backup) ? (string) $backup[$wfKey] : $defaultVal;
                            $restored[$wfKey] = $val;
                            if (!self::isWordfenceValueOff($val)) {
                                $allRestoredOff = false;
                            }
                        }
                        if ($allRestoredOff) {
                            $restored = $wfMap;
                        }
                        foreach ($restored as $wfKey => $restoreVal) {
                            wfConfig::set($wfKey, $restoreVal);
                        }
                        if ($key === self::NATIVE_WF_SUMMARY && class_exists('wfActivityReport') && method_exists('wfActivityReport', 'scheduleCronJob')) {
                            wfActivityReport::scheduleCronJob();
                        }
                    }
                    foreach (array_keys($wfMap) as $wfKey) {
                        if (array_key_exists($wfKey, $backup)) {
                            unset($backup[$wfKey]);
                            $backupChanged = true;
                        }
                    }
                }

                if ($backupChanged) {
                    if ($backup === []) {
                        delete_option(self::WF_BACKUP_OPTION);
                    } else {
                        update_option(self::WF_BACKUP_OPTION, $backup, false);
                    }
                }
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
            $total = 5; // 3 WP hook switches + 2 WP native discussion switches

            foreach (self::HOOK_SWITCH_KEYS as $key) {
                if (self::isHookFlagEnabled($key, $opts)) {
                    $active++;
                }
            }
            if (self::readNativeWpCommentAuthorDisabled()) {
                $active++;
            }
            if (self::readNativeWpCommentModerationDisabled()) {
                $active++;
            }

            if (self::isWooCommerceActive()) {
                $total += 3;
                if (self::readNativeWcLowStockDisabled()) {
                    $active++;
                }
                if (self::readNativeWcNoStockDisabled()) {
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
                $total += count(self::WORDFENCE_SWITCH_MAP);
                foreach (array_keys(self::WORDFENCE_SWITCH_MAP) as $wfSwitchKey) {
                    if (self::readWordfenceSwitchDisabled($wfSwitchKey)) {
                        $active++;
                    }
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

            $wcAttrs = $wcActive ? [] : ['disabled' => true];
            $ffAttrs = $ffActive ? [] : ['disabled' => true];
            $wfAttrs = $wfActive ? [] : ['disabled' => true];

            return [
                [
                    'type'    => 'heading',
                    'content' => '禁用邮件通知',
                ],
                [
                    'type'  => 'tabbed',
                    'title' => '通知来源',
                    'tabs'  => [
                        [
                            'title'  => 'WordPress',
                            'icon'   => 'fas fa-globe',
                            'fields' => [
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
                                    'label'   => '拦截改密抄送管理员邮件，不影响用户收件（WP 原生无开关，由本插件接管）。',
                                    'default' => false,
                                ],
                                [
                                    'id'      => self::HOOK_NEW_USER_ADMIN,
                                    'type'    => 'switcher',
                                    'title'   => '新用户注册抄送管理员',
                                    'label'   => '拦截新用户注册抄送管理员邮件，不影响用户收件（WP 原生无开关，由本插件接管）。',
                                    'default' => false,
                                ],
                                [
                                    'id'      => self::NATIVE_WP_COMMENT_AUTHOR,
                                    'type'    => 'switcher',
                                    'title'   => '新评论通知作者',
                                    'label'   => '同步「设置 → 讨论」中的有人发表评论提醒开关。',
                                    'default' => self::class . '::readNativeWpCommentAuthorDisabled',
                                ],
                                [
                                    'id'      => self::NATIVE_WP_COMMENT_MODERATION,
                                    'type'    => 'switcher',
                                    'title'   => '评论待审核提醒',
                                    'label'   => '同步「设置 → 讨论」中的评论待审核提醒开关。',
                                    'default' => self::class . '::readNativeWpCommentModerationDisabled',
                                ],
                            ],
                        ],
                        [
                            'title'  => 'WooCommerce',
                            'icon'   => 'fas fa-shopping-cart',
                            'desc'   => $wcActive ? '' : '当前未检测到 WooCommerce，激活后即可同步管理以下原生开关。',
                            'fields' => [
                                [
                                    'id'         => self::NATIVE_WC_LOW_STOCK,
                                    'type'       => 'switcher',
                                    'title'      => '低库存提醒',
                                    'label'      => '同步「商品 → 库存」中的低库存管理员邮件开关。',
                                    'attributes' => $wcAttrs,
                                    'default'    => self::class . '::readNativeWcLowStockDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WC_NO_STOCK,
                                    'type'       => 'switcher',
                                    'title'      => '缺货提醒',
                                    'label'      => '同步「商品 → 库存」中的缺货管理员邮件开关。',
                                    'attributes' => $wcAttrs,
                                    'default'    => self::class . '::readNativeWcNoStockDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WC_CANCELLED_ADMIN,
                                    'type'       => 'switcher',
                                    'title'      => '取消订单管理员通知',
                                    'label'      => '同步「电子邮件 → 已取消的订单」开关，不影响客户邮件。',
                                    'attributes' => $wcAttrs,
                                    'default'    => self::class . '::readNativeWcCancelledAdminDisabled',
                                ],
                            ],
                        ],
                        [
                            'title'  => 'Fluent Forms',
                            'icon'   => 'fas fa-file',
                            'desc'   => $ffActive ? '' : '当前未检测到 Fluent Forms，激活后即可同步管理以下原生开关。',
                            'fields' => [
                                [
                                    'id'         => self::NATIVE_FF_WEEKLY_SUMMARY,
                                    'type'       => 'switcher',
                                    'title'      => '7 日表单汇总周报',
                                    'label'      => '同步「Global Settings → Email Summaries」开关，不影响表单提交通知。',
                                    'attributes' => $ffAttrs,
                                    'default'    => self::class . '::readNativeFluentFormSummaryDisabled',
                                ],
                            ],
                        ],
                        [
                            'title'  => 'Wordfence',
                            'icon'   => 'fas fa-shield-alt',
                            'desc'   => $wfActive
                                ? '以下均为非致命安全通知（直接同步 Wordfence 原生选项），防火墙与插件停用告警始终保留。'
                                : '当前未检测到 Wordfence，激活后即可同步管理以下原生开关。',
                            'fields' => [
                                [
                                    'id'         => self::NATIVE_WF_SUMMARY,
                                    'type'       => 'switcher',
                                    'title'      => '活动摘要周报',
                                    'label'      => '关闭定期安全活动汇总周报。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfSummaryDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_SCAN,
                                    'type'       => 'switcher',
                                    'title'      => '扫描问题告警',
                                    'label'      => '关闭安全扫描发现问题时的邮件告警。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfScanDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_UPDATE,
                                    'type'       => 'switcher',
                                    'title'      => 'Wordfence 自动更新提醒',
                                    'label'      => '关闭 Wordfence 自身自动更新完成时的邮件提醒（插件/主题过旧告警归属「扫描问题告警」）。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfUpdateDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_ADMIN_LOGIN,
                                    'type'       => 'switcher',
                                    'title'      => '管理员登录提醒',
                                    'label'      => '关闭管理员账号登录时的邮件通知。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfAdminLoginDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_NON_ADMIN_LOGIN,
                                    'type'       => 'switcher',
                                    'title'      => '非管理员登录提醒',
                                    'label'      => '关闭普通用户账号登录时的邮件通知。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfNonAdminLoginDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_BLOCK,
                                    'type'       => 'switcher',
                                    'title'      => 'IP 拦截与攻击告警',
                                    'label'      => '关闭 IP 拦截及攻击量激增邮件告警。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfBlockDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_LOCKOUT,
                                    'type'       => 'switcher',
                                    'title'      => '登录锁定告警',
                                    'label'      => '关闭触发登录失败锁定时的邮件告警。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfLockoutDisabled',
                                ],
                                [
                                    'id'         => self::NATIVE_WF_PASSWORD,
                                    'type'       => 'switcher',
                                    'title'      => '泄露与找回密码告警',
                                    'label'      => '关闭密码泄露登录与找回密码表单邮件告警。',
                                    'attributes' => $wfAttrs,
                                    'default'    => self::class . '::readNativeWfPasswordDisabled',
                                ],
                            ],
                        ],
                    ],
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
            add_filter('send_core_update_notification_email', $autoUpdateFilter, 999);
            add_filter('auto_plugin_update_send_email', $autoUpdateFilter, 999);
            add_filter('auto_theme_update_send_email', $autoUpdateFilter, 999);

            add_filter('wp_send_new_user_notification_to_admin', static function ($send) {
                return self::isHookFlagEnabled(self::HOOK_NEW_USER_ADMIN) ? false : $send;
            }, 999);

            // WooCommerce My Account password reset bypasses after_password_reset and calls wp_password_change_notification() directly.
            add_filter('woocommerce_disable_password_change_notification', static function ($disable) {
                return self::isHookFlagEnabled(self::HOOK_PASSWORD_CHANGE_ADMIN) ? true : $disable;
            }, 999);

            // Universal fallback when any third-party plugin invokes wp_password_change_notification() directly.
            add_filter('wp_password_change_notification_email', [self::class, 'markPasswordChangeAdminMail'], 999, 3);
            add_filter('pre_wp_mail', [self::class, 'interceptMarkedPasswordChangeMail'], 999, 2);

            self::syncPasswordResetHook();
            add_action('init', [self::class, 'syncPasswordResetHook'], 20, 0);
            add_action('update_option_oyiso', [self::class, 'handleOptionUpdated'], 20, 2);
            add_action('add_option_oyiso', [self::class, 'handleOptionAdded'], 20, 2);
        }

        /**
         * @param mixed  $email
         * @param mixed  $user
         * @param string $blogname
         * @return mixed
         */
        public static function markPasswordChangeAdminMail(mixed $email, mixed $user = null, string $blogname = ''): mixed
        {
            unset($user);
            if (!self::isHookFlagEnabled(self::HOOK_PASSWORD_CHANGE_ADMIN) || !is_array($email)) {
                self::$pendingPasswordChangeMail = null;
                return $email;
            }
            $rawSubject = is_string($email['subject'] ?? null) ? $email['subject'] : '';
            try {
                $formattedSubject = sprintf($rawSubject, $blogname);
            } catch (\Throwable) {
                $formattedSubject = $rawSubject;
            }
            if (function_exists('wp_specialchars_decode')) {
                $formattedSubject = wp_specialchars_decode($formattedSubject);
            }
            self::$pendingPasswordChangeMail = [
                'to'      => $email['to'] ?? '',
                'subject' => $formattedSubject,
            ];
            return $email;
        }

        private static function normalizeMailRecipient(mixed $to): string
        {
            if (is_array($to)) {
                return strtolower(implode(',', array_map(static fn($v): string => trim((string) $v), $to)));
            }
            return strtolower(trim((string) $to));
        }

        /**
         * @param mixed $return
         * @param mixed $atts
         * @return mixed
         */
        public static function interceptMarkedPasswordChangeMail(mixed $return, mixed $atts = []): mixed
        {
            if (self::$pendingPasswordChangeMail === null) {
                return $return;
            }
            $pending = self::$pendingPasswordChangeMail;
            self::$pendingPasswordChangeMail = null;

            if (!self::isHookFlagEnabled(self::HOOK_PASSWORD_CHANGE_ADMIN) || !is_array($atts)) {
                return $return;
            }
            if (
                self::normalizeMailRecipient($atts['to'] ?? '') === self::normalizeMailRecipient($pending['to'])
                && (string) ($atts['subject'] ?? '') === $pending['subject']
            ) {
                return false;
            }
            return $return;
        }

        public static function syncPasswordResetHook(mixed $options = null): void
        {
            $opts = is_array($options) ? $options : null;
            if (self::isHookFlagEnabled(self::HOOK_PASSWORD_CHANGE_ADMIN, $opts)) {
                $priority = has_action('after_password_reset', 'wp_password_change_notification');
                if ($priority !== false) {
                    $prioInt = is_int($priority) ? $priority : 10;
                    remove_action('after_password_reset', 'wp_password_change_notification', $prioInt);
                    self::$removedPasswordResetPriority = $prioInt;
                }
            } elseif (self::$removedPasswordResetPriority !== false) {
                if (has_action('after_password_reset', 'wp_password_change_notification') === false) {
                    add_action('after_password_reset', 'wp_password_change_notification', self::$removedPasswordResetPriority);
                }
                self::$removedPasswordResetPriority = false;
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
