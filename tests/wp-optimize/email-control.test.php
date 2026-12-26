<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('WP_ADMIN', true);
define('DISABLE_WP_CRON', true);

if (!defined('FLUENTFORM')) {
    define('FLUENTFORM', '5.0.0-test');
}
if (!class_exists('wfConfig', false)) {
    final class wfConfig
    {
        /** @var array<string, mixed> */
        public static array $store = [
            'email_summary_enabled'          => '1',
            'alertOn_scanIssues'             => '1',
            'alertOn_severityLevel'          => '75',
            'alertOn_update'                 => '1',
            'alertOn_block'                  => '1',
            'alertOn_loginLockout'           => '1',
            'alertOn_breachLogin'            => '1',
            'alertOn_lostPasswdForm'         => '1',
            'alertOn_adminLogin'             => '1',
            'alertOn_firstAdminLoginOnly'    => '1',
            'alertOn_nonAdminLogin'          => '0',
            'alertOn_firstNonAdminLoginOnly' => '0',
            'wafAlertOnAttacks'              => '1',
            'alertOn_wafDeactivated'         => '1',
            'alertOn_wordfenceDeactivated'   => '1',
        ];

        public static function get(string $key, mixed $default = false): mixed
        {
            return array_key_exists($key, self::$store) ? self::$store[$key] : $default;
        }

        public static function set(string $key, mixed $val): void
        {
            self::$store[$key] = $val;
        }
    }
}
if (!class_exists('wfActivityReport', false)) {
    final class wfActivityReport
    {
        public static int $disableCalls = 0;
        public static int $scheduleCalls = 0;

        public static function disableCronJob(): void
        {
            self::$disableCalls++;
        }

        public static function scheduleCronJob(): void
        {
            self::$scheduleCalls++;
        }
    }
}

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;
require_once dirname(__DIR__, 2) . '/src/admin/settings-fields.php';
require_once dirname(__DIR__, 2) . '/src/admin/settings.php';

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
};

$origOyiso = get_option('oyiso', null);
$origVault = get_option(Oyiso_Secrets::VAULT_OPTION, null);
$origCommentsNotify = get_option('comments_notify', null);
$origModerationNotify = get_option('moderation_notify', null);
$origWcLow = get_option('woocommerce_notify_low_stock', null);
$origWcNo = get_option('woocommerce_notify_no_stock', null);
$origWcCancelled = get_option('woocommerce_cancelled_order_settings', null);
$origFfSummary = get_option('_fluentform_email_report_summary', null);
$origWfBackup = get_option(Oyiso_Email_Control::WF_BACKUP_OPTION, null);
$failed = null;

try {
    wp_set_current_user(1);

    // 1. Page registered under 站点维护 with 4 source tabs & synced Admin Bar menu
    [$menu, $pages] = Oyiso_Admin_Settings::layout();
    $siteMenu = null;
    foreach ($menu as $group) {
        if (($group['id'] ?? '') === 'site') {
            $siteMenu = $group;
            break;
        }
    }
    $check(is_array($siteMenu), 'Site maintenance menu group must exist.');
    $emailMenuItem = null;
    foreach ($siteMenu['pages'] ?? [] as $item) {
        if (($item['id'] ?? '') === 'wp-optimize/email-control') {
            $emailMenuItem = $item;
            break;
        }
    }
    $check(($emailMenuItem['title'] ?? '') === '禁用邮件通知', 'Sidebar menu must list 禁用邮件通知 under 站点维护.');
    $check(isset($pages['wp-optimize/email-control']), 'Email control page must be registered.');

    $tabField = $pages['wp-optimize/email-control']['fields'][1] ?? [];
    $tabTitles = array_map(static fn(array $t): string => (string) ($t['title'] ?? ''), $tabField['tabs'] ?? []);
    $check(
        ($tabField['type'] ?? '') === 'tabbed'
        && $tabTitles === ['WordPress', 'WooCommerce', 'Fluent Forms', 'Wordfence'],
        'Email control page must use standard segmented tabs for WordPress / WooCommerce / Fluent Forms / Wordfence.'
    );

    $adminBarHasEmail = false;
    foreach (Oyiso_General_Settings::adminBarMenuGroups() as $grp) {
        if (($grp['id'] ?? '') === 'site') {
            foreach ($grp['pages'] ?? [] as $abPage) {
                if (($abPage['id'] ?? '') === 'wp-optimize/email-control' && ($abPage['title'] ?? '') === '禁用邮件通知') {
                    $adminBarHasEmail = true;
                }
            }
        }
    }
    $check($adminBarHasEmail, 'WP Admin Bar menu must stay synced with 禁用邮件通知.');

    // 2. Verify NO hidden hooks are registered for native-backed controls
    $check(has_filter('notify_post_author') === false, 'Must NOT hook notify_post_author.');
    $check(has_filter('notify_moderator') === false, 'Must NOT hook notify_moderator.');
    $check(has_filter('woocommerce_should_send_low_stock_notification') === false, 'Must NOT hook WC low stock notification.');
    $check(has_filter('woocommerce_should_send_no_stock_notification') === false, 'Must NOT hook WC no stock notification.');
    $check(has_filter('woocommerce_email_enabled_cancelled_order') === false, 'Must NOT hook WC cancelled order email.');
    $check(has_filter('fluentform/email_summary_settings') === false, 'Must NOT hook Fluent Forms email summary.');

    // 3. The 3 WP Core hook-managed controls (WP native has no admin UI toggle)
    update_option('oyiso', []);
    $check(apply_filters('auto_core_update_send_email', true, 'success', null, null) === true, 'Auto-update core email allowed by default.');
    $check(apply_filters('send_core_update_notification_email', true, null) === true, 'Manual core update notification email allowed by default.');
    $check(apply_filters('auto_plugin_update_send_email', true, []) === true, 'Auto-update plugin email allowed by default.');
    $check(apply_filters('auto_theme_update_send_email', true, []) === true, 'Auto-update theme email allowed by default.');
    $check(apply_filters('wp_send_new_user_notification_to_admin', true, null) === true, 'New user admin email allowed by default.');
    $check(has_action('after_password_reset', 'wp_password_change_notification') !== false, 'Password reset admin notification hook intact by default.');
    $check(apply_filters('woocommerce_disable_password_change_notification', false) === false, 'WC password change admin notification allowed by default.');

    $saveHooks = Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::HOOK_AUTO_UPDATE           => '1',
        Oyiso_Email_Control::HOOK_PASSWORD_CHANGE_ADMIN => '1',
        Oyiso_Email_Control::HOOK_NEW_USER_ADMIN        => '1',
    ]);
    $check(!is_wp_error($saveHooks) && $saveHooks['errors'] === [], 'Saving the 3 WP Core hook switches succeeds.');
    $check(apply_filters('auto_core_update_send_email', true, 'success', null, null) === false, 'Auto-update core email intercepted when enabled.');
    $check(apply_filters('send_core_update_notification_email', true, null) === false, 'Manual core update notification email intercepted when enabled.');
    $check(apply_filters('auto_plugin_update_send_email', true, []) === false, 'Auto-update plugin email intercepted when enabled.');
    $check(apply_filters('auto_theme_update_send_email', true, []) === false, 'Auto-update theme email intercepted when enabled.');
    $check(apply_filters('wp_send_new_user_notification_to_admin', true, null) === false, 'New user admin email intercepted when enabled.');
    $check(has_action('after_password_reset', 'wp_password_change_notification') === false, 'Password reset admin notification removed when enabled.');
    $check(apply_filters('woocommerce_disable_password_change_notification', false) === true, 'WC My Account password reset admin notification disabled when enabled.');

    // Direct wp_password_change_notification() call fallback: short-circuits only the matching admin mail, never unrelated mail.
    $adminEmail = (string) get_option('admin_email');
    $blogName = 'Vape & Store';
    $filteredAdminMail = apply_filters('wp_password_change_notification_email', [
        'to'      => $adminEmail,
        'subject' => '[%s] Password Changed',
        'message' => 'Password changed for user: alice',
        'headers' => '',
    ], (object) ['user_login' => 'alice'], $blogName);
    $shortCircuited = apply_filters('pre_wp_mail', null, [
        'to'      => $filteredAdminMail['to'],
        'subject' => wp_specialchars_decode(sprintf($filteredAdminMail['subject'], $blogName)),
        'message' => $filteredAdminMail['message'],
        'headers' => '',
    ]);
    $check($shortCircuited === false, 'Direct wp_password_change_notification() mail is short-circuited via pre_wp_mail.');

    $unrelatedMail = apply_filters('pre_wp_mail', null, [
        'to'      => 'customer@example.com',
        'subject' => '[Vape & Store] Password Changed',
        'message' => 'Hi customer, your password was changed.',
        'headers' => '',
    ]);
    $check($unrelatedMail === null, 'Customer password change confirmation email is never intercepted.');

    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::HOOK_PASSWORD_CHANGE_ADMIN => '0',
    ]);
    $check(has_action('after_password_reset', 'wp_password_change_notification') !== false, 'Disabling password reset switch restores wp_password_change_notification.');
    $check(apply_filters('woocommerce_disable_password_change_notification', false) === false, 'Disabling password reset switch restores WC password change admin notification.');

    // 4. Granular 1-to-1 native Single Source of Truth read/write across WP, WooCommerce, Fluent Forms & Wordfence
    update_option('comments_notify', '1');
    update_option('moderation_notify', '1');
    update_option('woocommerce_notify_low_stock', 'yes');
    update_option('woocommerce_notify_no_stock', 'yes');
    update_option('woocommerce_cancelled_order_settings', ['enabled' => 'yes', 'recipient' => 'ops@example.com']);
    update_option('_fluentform_email_report_summary', ['status' => 'yes', 'send_to_type' => 'admin_email', 'sending_day' => 'Mon']);
    delete_option(Oyiso_Email_Control::WF_BACKUP_OPTION);

    // Toggle individual switches (leaving siblings untouched!)
    $saveNative = Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WP_COMMENT_AUTHOR  => '1',
        Oyiso_Email_Control::NATIVE_WC_LOW_STOCK       => '1',
        Oyiso_Email_Control::NATIVE_WC_CANCELLED_ADMIN => '1',
        Oyiso_Email_Control::NATIVE_FF_WEEKLY_SUMMARY  => '1',
        Oyiso_Email_Control::NATIVE_WF_SUMMARY         => '1',
        Oyiso_Email_Control::NATIVE_WF_SCAN            => '1',
        Oyiso_Email_Control::NATIVE_WF_ADMIN_LOGIN     => '1',
        Oyiso_Email_Control::NATIVE_WF_BLOCK           => '1',
    ]);
    $check(!is_wp_error($saveNative) && $saveNative['errors'] === [], 'Saving granular native switches succeeds.');

    // Native keys must NOT be mirrored inside wp_options['oyiso']
    $storedOyiso = get_option('oyiso', []);
    foreach (Oyiso_Email_Control::NATIVE_SWITCH_KEYS as $nativeKey) {
        $check(!array_key_exists($nativeKey, $storedOyiso), "Native key {$nativeKey} must not be duplicated in wp_options['oyiso'].");
    }

    // Verify independent granular native writes (siblings unaffected)
    $check(get_option('comments_notify') === '' && get_option('moderation_notify') === '1', 'Disabling comments_notify leaves moderation_notify untouched.');
    $check(get_option('woocommerce_notify_low_stock') === 'no' && get_option('woocommerce_notify_no_stock') === 'yes', 'Disabling low_stock leaves no_stock untouched.');
    $wcCancelledAfter = get_option('woocommerce_cancelled_order_settings', []);
    $check(($wcCancelledAfter['enabled'] ?? '') === 'no' && ($wcCancelledAfter['recipient'] ?? '') === 'ops@example.com', 'WC cancelled order enabled=no while preserving recipient.');
    $ffAfter = get_option('_fluentform_email_report_summary', []);
    $check(($ffAfter['status'] ?? '') === 'no' && ($ffAfter['sending_day'] ?? '') === 'Mon', 'Fluent Forms summary status=no while preserving sending_day.');
    $check(
        wfConfig::get('email_summary_enabled') === '0'
        && wfActivityReport::$disableCalls === 1
        && wfConfig::get('alertOn_scanIssues') === '0'
        && wfConfig::get('alertOn_severityLevel') === '75'
        && wfConfig::get('alertOn_adminLogin') === '0'
        && wfConfig::get('alertOn_firstAdminLoginOnly') === '1'
        && wfConfig::get('alertOn_block') === '0'
        && wfConfig::get('wafAlertOnAttacks') === '0',
        'Selected Wordfence switches silence main alert flags, unschedule summary cron, and preserve child preferences (severityLevel / firstAdminLoginOnly).'
    );
    $check(
        Oyiso_Email_Control::readNativeWfScanDisabled() === true
        && Oyiso_Email_Control::readNativeWfAdminLoginDisabled() === true,
        'Wordfence switches read as disabled even when child preferences (alertOn_severityLevel / alertOn_firstAdminLoginOnly) remain non-zero.'
    );
    $check(
        wfConfig::get('alertOn_update') === '1'
        && wfConfig::get('alertOn_loginLockout') === '1'
        && wfConfig::get('alertOn_wafDeactivated') === '1'
        && wfConfig::get('alertOn_wordfenceDeactivated') === '1',
        'Unselected Wordfence alerts and fatal deactivation alerts remain untouched.'
    );

    // Toggling individual Wordfence scan switch back OFF restores alertOn_scanIssues and keeps severityLevel='75' intact
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_SCAN => '0',
    ]);
    $check(
        wfConfig::get('alertOn_scanIssues') === '1'
        && wfConfig::get('alertOn_severityLevel') === '75'
        && wfConfig::get('email_summary_enabled') === '0',
        'Re-enabling single Wordfence switch restores alertOn_scanIssues without disturbing sibling switches or severityLevel.'
    );

    // Already-disabled Wordfence option (alertOn_nonAdminLogin='0' by default) must NOT be trapped by a '0' backup on unrelated saves
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_NON_ADMIN_LOGIN => '1',
        Oyiso_Email_Control::NATIVE_WF_SUMMARY         => '1',
    ]);
    $check(wfActivityReport::$disableCalls === 1, 'Saving already-disabled WF summary does not redundantly call disableCronJob.');
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_NON_ADMIN_LOGIN => '0',
    ]);
    $check(
        wfConfig::get('alertOn_nonAdminLogin') === '1'
        && Oyiso_Email_Control::readNativeWfNonAdminLoginDisabled() === false,
        'Toggling OFF an initially-disabled Wordfence switch re-enables alertOn_nonAdminLogin instead of sticking at 0.'
    );

    // Legacy poisoned backup self-healing: zeroed child preference restored & poisoned '0' main backup bypassed
    wfConfig::set('alertOn_scanIssues', '0');
    wfConfig::set('alertOn_severityLevel', '0');
    wfConfig::set('alertOn_nonAdminLogin', '0');
    update_option(Oyiso_Email_Control::WF_BACKUP_OPTION, [
        'alertOn_scanIssues'    => '1',
        'alertOn_severityLevel' => '50',
        'alertOn_nonAdminLogin' => '0',
    ], false);
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_SCAN            => '1',
        Oyiso_Email_Control::NATIVE_WF_NON_ADMIN_LOGIN => '0',
    ]);
    $check(
        wfConfig::get('alertOn_severityLevel') === '50'
        && wfConfig::get('alertOn_scanIssues') === '0'
        && wfConfig::get('alertOn_nonAdminLogin') === '1',
        'Legacy zeroed severityLevel self-heals immediately on save and poisoned 0 backup cannot block re-enabling.'
    );

    // Saving already-enabled WF summary does not redundantly reschedule cron
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_SUMMARY => '0',
    ]);
    $scheduleAfterReenable = wfActivityReport::$scheduleCalls;
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_SUMMARY => '0',
    ]);
    $check(
        $scheduleAfterReenable === 1 && wfActivityReport::$scheduleCalls === 1,
        'scheduleCronJob runs once when re-enabling WF summary and does not reset schedule on subsequent saves.'
    );
    // Re-disable summary so reset_page below verifies full restore path
    Oyiso_Admin_Settings::save('save', 'wp-optimize/email-control', [
        Oyiso_Email_Control::NATIVE_WF_SUMMARY => '1',
    ]);

    // Live bidirectional sync: external change in WooCommerce admin reflects immediately in Oyiso
    update_option('woocommerce_notify_low_stock', 'yes');
    $check(Oyiso_Email_Control::readNativeWcLowStockDisabled() === false, 'Re-enabling low_stock in WooCommerce immediately reflects in Oyiso.');
    update_option('woocommerce_notify_low_stock', 'no');

    // Rendered controls resolve native states cleanly
    $renderer = new Oyiso_Admin_Settings_Fields();
    $renderFields = $pages['wp-optimize/email-control']['fields'];
    array_shift($renderFields);
    ob_start();
    $renderer->renderPage($renderFields, Oyiso_Email_Control::overlayNativeStates(Oyiso_Admin_Settings::options()), 'oyiso');
    ob_end_clean();
    $controlsById = [];
    foreach ($renderer->controls() as $c) {
        if (!empty($c['id'])) {
            $controlsById[$c['id']] = $c;
        }
    }
    $check(count($controlsById) === 17, 'All 17 switches render across the 4 tabs.');
    $check(($controlsById[Oyiso_Email_Control::NATIVE_WC_LOW_STOCK]['value'] ?? null) === true, 'Rendered WC low stock switch reflects live disabled state.');
    $check(($controlsById[Oyiso_Email_Control::NATIVE_WC_NO_STOCK]['value'] ?? null) === false, 'Rendered WC no stock switch reflects live enabled state.');
    $check(is_bool($controlsById[Oyiso_Email_Control::NATIVE_WF_SUMMARY]['default'] ?? null), 'Descriptor default resolves cleanly to bool.');

    // 5. Resetting page restores all native options and Wordfence backup cleanly
    $resetRes = Oyiso_Admin_Settings::save('reset_page', 'wp-optimize/email-control', []);
    $check(!is_wp_error($resetRes) && $resetRes['errors'] === [], 'reset_page on wp-optimize/email-control succeeds.');
    $check(get_option('comments_notify') === '1' && get_option('moderation_notify') === '1', 'reset_page restores WP discussion email notifications.');
    $check(get_option('woocommerce_notify_low_stock') === 'yes' && get_option('woocommerce_notify_no_stock') === 'yes', 'reset_page restores WC stock notifications.');
    $check((get_option('woocommerce_cancelled_order_settings', [])['enabled'] ?? '') === 'yes', 'reset_page restores WC cancelled order notification.');
    $check((get_option('_fluentform_email_report_summary', [])['status'] ?? '') === 'yes', 'reset_page restores Fluent Forms weekly summary.');
    $check(wfConfig::get('email_summary_enabled') === '1' && wfActivityReport::$scheduleCalls >= 1 && wfConfig::get('alertOn_firstAdminLoginOnly') === '1' && wfConfig::get('alertOn_block') === '1', 'reset_page restores Wordfence values and reschedules summary cron.');
    $check(get_option(Oyiso_Email_Control::WF_BACKUP_OPTION, null) === null, 'Wordfence backup option cleaned up after full restore.');
    $check(Oyiso_Email_Control::summaryCounts()['active'] === 0, 'Summary count returns 0 active after page reset.');

    echo "OK ({$checks} checks passed)\n";
} catch (Throwable $e) {
    $failed = $e;
} finally {
    $restore = static function (string $name, mixed $orig): void {
        if ($orig === null || $orig === false) {
            delete_option($name);
        } else {
            update_option($name, $orig);
        }
    };
    $restore('comments_notify', $origCommentsNotify);
    $restore('moderation_notify', $origModerationNotify);
    $restore('woocommerce_notify_low_stock', $origWcLow);
    $restore('woocommerce_notify_no_stock', $origWcNo);
    $restore('woocommerce_cancelled_order_settings', $origWcCancelled);
    $restore('_fluentform_email_report_summary', $origFfSummary);
    $restore(Oyiso_Email_Control::WF_BACKUP_OPTION, $origWfBackup);
    if ($origVault === null || $origVault === false) {
        delete_option(Oyiso_Secrets::VAULT_OPTION);
    } else {
        update_option(Oyiso_Secrets::VAULT_OPTION, $origVault, false);
    }
    Oyiso_Secrets::resetCache();
    $restore('oyiso', $origOyiso);
    Oyiso_Secrets::resetCache();
}
if ($failed !== null) {
    fwrite(STDERR, 'FAIL: ' . $failed->getMessage() . "\n");
    exit(1);
}
