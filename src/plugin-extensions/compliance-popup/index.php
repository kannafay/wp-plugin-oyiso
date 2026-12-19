<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once dirname(__DIR__, 2) . '/i18n.php';

final class Oyiso_Compliance_Popup
{
    public const OPTION_ENABLED = 'oyiso_compliance_popup_enabled';
    public const OPTION_SETTINGS = 'oyiso_compliance_popup_options';
    public const ASSET_HANDLE = 'oyiso-compliance-popup';
    public const COOKIE_AGE = 'oyiso_age_verified';
    public const COOKIE_CONSENT = 'oyiso_cookie_consent';

    private const BOT_UA_PATTERN = '/googlebot|bingbot|slurp|duckduckbot|baiduspider|yandex(?:bot|images|mobilebot|media)|sogou|exabot|facebot|facebookexternalhit|ia_archiver|applebot|twitterbot|linkedinbot|pinterest(?:bot)?|ahrefsbot|semrushbot|mj12bot|dotbot|rogerbot|gptbot|oai-searchbot|claudebot|anthropic-ai|perplexitybot|bytespider|petalbot|screaming\s*frog|chrome-lighthouse|pagespeed/i';

    public static function init(): void
    {
        add_action('rest_api_init', [self::class, 'registerPreviewRoute']);
        add_action('wp_enqueue_scripts', [self::class, 'enqueueFrontendAssets']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);
        add_action('wp_footer', [self::class, 'renderFrontend'], 95);
    }

    private static function defaultAccentColor(): string
    {
        return class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::defaultStorefrontAccent('#18181b')
            : '#18181b';
    }

    /** @return array<string, mixed> */
    public static function getDefaults(): array
    {
        return [
            'age_enabled' => true,
            'age_minimum' => 18,
            'age_title' => oyiso_t('Age Verification'),
            'age_message' => oyiso_t('You must be at least {age} years old to enter this website. Please confirm your age to continue.'),
            'age_confirm_button' => oyiso_t('I am {age}+, Enter'),
            'age_deny_button' => oyiso_t('Under {age}, Exit'),
            'age_deny_url' => 'https://www.google.com',
            'age_remember_days' => 30,
            'cookie_enabled' => false,
            'cookie_layout' => 'card',
            'cookie_title' => oyiso_t('We use cookies'),
            'cookie_message' => oyiso_t('We use cookies to improve your browsing experience, personalize content, and analyze site traffic.'),
            'cookie_accept_button' => oyiso_t('Accept All'),
            'cookie_reject_button' => oyiso_t('Reject Non-Essential'),
            'cookie_privacy_url' => '',
            'cookie_privacy_label' => oyiso_t('Privacy Policy'),
            'cookie_remember_days' => 180,
            'template' => 'default',
            'theme' => 'light',
            'accent_mode' => 'follow',
            'accent' => self::defaultAccentColor(),
            'bypass_role' => 'off',
            'excluded_pages' => [],
            'seo_allow_bots' => true,
        ];
    }

    /** @return array<string, string> */
    public static function getTemplateOptions(): array
    {
        return [
            'default' => '标准卡片',
            'minimal' => '极简纯白',
            'soft' => '居中提示',
            'sheet' => '底栏分隔',
            'editorial' => '衬线画报',
            'banner' => '顶部色头',
            'outline' => '硬边线稿',
            'compact' => '紧凑轻窗',
        ];
    }

    /** @return array<string, string> */
    public static function getCookieLayoutOptions(): array
    {
        return [
            'card' => '右下浮卡',
            'banner' => '底部横幅',
            'modal' => '居中弹窗',
        ];
    }

    /** @return array<string, string> */
    public static function getBypassRoleOptions(): array
    {
        return [
            'off' => '不豁免',
            'admin' => '仅管理员',
            'logged_in' => '所有已登录用户',
        ];
    }

    public static function isEnabled(): bool
    {
        $options = get_option('oyiso', []);
        return is_array($options) && in_array($options[self::OPTION_ENABLED] ?? false, [true, 1, '1', 'true', 'yes'], true);
    }

    /** @return array<string, mixed> */
    public static function getSettings(): array
    {
        $options = get_option('oyiso', []);
        $settings = self::sanitizeSettings(is_array($options) ? ($options[self::OPTION_SETTINGS] ?? []) : []);
        if (($settings['accent_mode'] ?? 'follow') === 'follow') {
            $settings['accent'] = self::defaultAccentColor();
        }
        return $settings;
    }

    /** @return array<string, mixed> */
    public static function sanitizeSettings(mixed $value): array
    {
        $defaults = self::getDefaults();
        $settings = $defaults;
        if (!is_array($value)) {
            return $settings;
        }

        foreach (['age_enabled', 'cookie_enabled', 'seo_allow_bots'] as $boolKey) {
            if (array_key_exists($boolKey, $value)) {
                $settings[$boolKey] = in_array($value[$boolKey], [true, 1, '1', 'true', 'yes', 'on'], true);
            }
        }

        if (isset($value['age_minimum']) && is_numeric($value['age_minimum'])) {
            $settings['age_minimum'] = max(13, min(25, (int) $value['age_minimum']));
        }

        if (isset($value['age_remember_days']) && is_numeric($value['age_remember_days'])) {
            $settings['age_remember_days'] = max(0, min(365, (int) $value['age_remember_days']));
        }

        if (isset($value['cookie_remember_days']) && is_numeric($value['cookie_remember_days'])) {
            $settings['cookie_remember_days'] = max(1, min(365, (int) $value['cookie_remember_days']));
        }

        $cookieLayout = is_string($value['cookie_layout'] ?? null) ? trim($value['cookie_layout']) : '';
        if (array_key_exists($cookieLayout, self::getCookieLayoutOptions())) {
            $settings['cookie_layout'] = $cookieLayout;
        }

        $template = is_string($value['template'] ?? null) ? trim($value['template']) : '';
        if (array_key_exists($template, self::getTemplateOptions())) {
            $settings['template'] = $template;
        }

        $theme = is_string($value['theme'] ?? null) ? trim($value['theme']) : '';
        if (in_array($theme, ['light', 'dark'], true)) {
            $settings['theme'] = $theme;
        }

        $settings['accent_mode'] = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::resolveStorefrontAccentMode($value, 'accent', '#18181b')
            : (in_array(trim((string) ($value['accent_mode'] ?? '')), ['follow', 'custom'], true) ? trim((string) $value['accent_mode']) : 'follow');

        if (is_string($value['accent'] ?? null)) {
            $accent = sanitize_hex_color(trim($value['accent']));
            if ($accent) {
                if (strlen($accent) === 4) {
                    $accent = '#' . $accent[1] . $accent[1] . $accent[2] . $accent[2] . $accent[3] . $accent[3];
                }
                $settings['accent'] = strtolower($accent);
            }
        }

        $bypassRole = is_string($value['bypass_role'] ?? null) ? trim($value['bypass_role']) : '';
        if (array_key_exists($bypassRole, self::getBypassRoleOptions())) {
            $settings['bypass_role'] = $bypassRole;
        }

        if (array_key_exists('excluded_pages', $value)) {
            $rawPages = is_array($value['excluded_pages']) ? $value['excluded_pages'] : [];
            $cleanPages = [];
            foreach ($rawPages as $item) {
                $id = is_numeric($item) ? (int) $item : 0;
                if ($id > 0) {
                    $cleanPages[(string) $id] = (string) $id;
                }
            }
            $settings['excluded_pages'] = array_values($cleanPages);
        }

        foreach (['age_deny_url', 'cookie_privacy_url'] as $urlKey) {
            if (!array_key_exists($urlKey, $value)) {
                continue;
            }
            $rawUrl = is_string($value[$urlKey]) ? trim($value[$urlKey]) : '';
            $settings[$urlKey] = self::sanitizeUrl($rawUrl);
        }

        $requiredTextFields = [
            'age_title',
            'age_confirm_button',
            'age_deny_button',
            'cookie_title',
            'cookie_accept_button',
            'cookie_privacy_label',
        ];
        foreach ($requiredTextFields as $field) {
            if (!is_string($value[$field] ?? null)) {
                continue;
            }
            $clean = trim(sanitize_text_field($value[$field]));
            if ($clean !== '') {
                $settings[$field] = $clean;
            }
        }

        if (array_key_exists('cookie_reject_button', $value) && is_string($value['cookie_reject_button'])) {
            $settings['cookie_reject_button'] = trim(sanitize_text_field($value['cookie_reject_button']));
        }

        foreach (['age_message', 'cookie_message'] as $htmlField) {
            if (!is_string($value[$htmlField] ?? null)) {
                continue;
            }
            $clean = trim(self::sanitizeMessage($value[$htmlField]));
            $plain = html_entity_decode(wp_strip_all_tags($clean), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            if ($clean !== '' && (preg_match('/[^\s\x{00a0}\x{200b}]/u', $plain) || preg_match('~<(?:img|hr)\b~i', $clean))) {
                $settings[$htmlField] = $clean;
            }
        }

        return $settings;
    }

    public static function sanitizeUrl(string $raw): string
    {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return '';
        }

        if (str_starts_with($trimmed, '/') && !str_starts_with($trimmed, '//')) {
            return esc_url_raw($trimmed);
        }

        $sanitized = esc_url_raw($trimmed, ['http', 'https']);
        if (!is_string($sanitized) || $sanitized === '') {
            return '';
        }

        $scheme = strtolower((string) wp_parse_url($sanitized, PHP_URL_SCHEME));
        return in_array($scheme, ['http', 'https'], true) ? $sanitized : '';
    }

    public static function sanitizeMessage(string $message): string
    {
        $allowed = [
            'p' => [],
            'br' => [],
            'strong' => [],
            'b' => [],
            'em' => [],
            'i' => [],
            'u' => [],
            's' => [],
            'del' => [],
            'ul' => [],
            'ol' => [],
            'li' => [],
            'blockquote' => [],
            'code' => [],
            'span' => [],
            'a' => [
                'href' => true,
                'title' => true,
                'target' => true,
                'rel' => true,
            ],
        ];
        return trim(wp_kses($message, $allowed));
    }

    public static function isHtmlMessage(string $message): bool
    {
        return (bool) preg_match('/<[a-z][^>]*>/i', $message);
    }

    public static function interpolateAge(string $text, int $age): string
    {
        return str_replace('{age}', (string) $age, $text);
    }

    public static function formatMessageHtml(string $message, int $age = 18): string
    {
        $sanitized = self::interpolateAge(self::sanitizeMessage($message), $age);
        if ($sanitized === '') {
            return '';
        }
        return self::isHtmlMessage($sanitized)
            ? wpautop($sanitized)
            : nl2br(esc_html($sanitized));
    }

    public static function isCrawlerUserAgent(string $userAgent): bool
    {
        $ua = trim($userAgent);
        if ($ua === '') {
            return false;
        }
        return (bool) preg_match(self::BOT_UA_PATTERN, $ua);
    }

    public static function resolvePrivacyUrl(array $settings): string
    {
        $custom = is_string($settings['cookie_privacy_url'] ?? null) ? trim($settings['cookie_privacy_url']) : '';
        if ($custom !== '') {
            return $custom;
        }
        if (function_exists('get_privacy_policy_url')) {
            $wpPrivacy = trim((string) get_privacy_policy_url());
            if ($wpPrivacy !== '') {
                return $wpPrivacy;
            }
        }
        return '';
    }

    public static function shouldRenderOnCurrentRequest(): bool
    {
        if (!self::isEnabled()) {
            return false;
        }

        if (
            is_admin()
            || wp_doing_ajax()
            || wp_doing_cron()
            || (defined('REST_REQUEST') && REST_REQUEST)
            || is_feed()
            || is_embed()
            || is_preview()
            || is_customize_preview()
            || (isset($_GET['elementor-preview']) && current_user_can('edit_posts'))
        ) {
            return false;
        }

        if (class_exists('Oyiso_WC_Product_Table') && Oyiso_WC_Product_Table::isCurrentRequest()) {
            return false;
        }

        $settings = self::getSettings();
        if (empty($settings['age_enabled']) && empty($settings['cookie_enabled'])) {
            return false;
        }

        $bypassRole = (string) ($settings['bypass_role'] ?? 'off');
        if ($bypassRole === 'admin' && current_user_can('manage_options')) {
            return false;
        }
        if ($bypassRole === 'logged_in' && is_user_logged_in()) {
            return false;
        }

        // SEO bot suppression runs client-side in compliance-popup.js (via seoAllowBots)
        // so crawlers warming a full-page cache never serve popup-less HTML to human visitors.
        $excluded = is_array($settings['excluded_pages'] ?? null) ? $settings['excluded_pages'] : [];
        if ($excluded !== []) {
            $pageId = self::resolveCurrentPageId();
            if ($pageId > 0 && in_array((string) $pageId, $excluded, true)) {
                return false;
            }
        }

        return true;
    }

    public static function resolveCurrentPageId(): int
    {
        if (is_page()) {
            return (int) get_queried_object_id();
        }
        if (function_exists('is_shop') && is_shop() && function_exists('wc_get_page_id')) {
            return max(0, (int) wc_get_page_id('shop'));
        }
        if (is_home() && !is_front_page()) {
            return max(0, (int) get_option('page_for_posts', 0));
        }
        return 0;
    }

    public static function registerPreviewRoute(): void
    {
        register_rest_route('oyiso/v1', '/compliance-popup/preview', [
            'methods' => 'POST',
            'callback' => [self::class, 'previewRoute'],
            'permission_callback' => static fn(): bool => current_user_can('manage_options'),
        ]);
    }

    public static function previewRoute(WP_REST_Request $request): WP_REST_Response
    {
        $raw = $request->get_json_params();
        $settings = self::sanitizeSettings(is_array($raw) ? $raw : []);
        $age = (int) $settings['age_minimum'];

        $payload = [
            'age_enabled' => (bool) $settings['age_enabled'],
            'age_minimum' => $age,
            'age_title' => self::interpolateAge((string) $settings['age_title'], $age),
            'age_message' => self::interpolateAge((string) $settings['age_message'], $age),
            'ageMessageHtml' => self::formatMessageHtml((string) $settings['age_message'], $age),
            'age_confirm_button' => self::interpolateAge((string) $settings['age_confirm_button'], $age),
            'age_deny_button' => self::interpolateAge((string) $settings['age_deny_button'], $age),
            'age_deny_url' => (string) $settings['age_deny_url'],
            'cookie_enabled' => (bool) $settings['cookie_enabled'],
            'cookie_layout' => (string) $settings['cookie_layout'],
            'cookie_title' => (string) $settings['cookie_title'],
            'cookie_message' => (string) $settings['cookie_message'],
            'cookieMessageHtml' => self::formatMessageHtml((string) $settings['cookie_message'], $age),
            'cookie_accept_button' => (string) $settings['cookie_accept_button'],
            'cookie_reject_button' => (string) $settings['cookie_reject_button'],
            'cookie_privacy_url' => self::resolvePrivacyUrl($settings),
            'cookie_privacy_label' => (string) $settings['cookie_privacy_label'],
            'template' => (string) $settings['template'],
            'theme' => (string) $settings['theme'],
            'accent' => (string) $settings['accent'],
        ];

        $response = new WP_REST_Response($payload, 200);
        $response->header('Cache-Control', 'no-store');
        return $response;
    }

    public static function enqueueFrontendAssets(): void
    {
        if (!self::shouldRenderOnCurrentRequest()) {
            return;
        }

        $settings = self::getSettings();
        $stylePath = __DIR__ . '/assets/compliance-popup.css';
        $scriptPath = __DIR__ . '/assets/compliance-popup.js';

        wp_enqueue_style(
            self::ASSET_HANDLE,
            plugins_url('assets/compliance-popup.css', __FILE__),
            [],
            file_exists($stylePath) ? (string) filemtime($stylePath) : '1.0.0'
        );

        wp_enqueue_script(
            self::ASSET_HANDLE,
            plugins_url('assets/compliance-popup.js', __FILE__),
            [],
            file_exists($scriptPath) ? (string) filemtime($scriptPath) : '1.0.0',
            true
        );

        wp_localize_script(self::ASSET_HANDLE, 'oyisoCompliancePopup', [
            'ageEnabled' => (bool) $settings['age_enabled'],
            'cookieEnabled' => (bool) $settings['cookie_enabled'],
            'cookieLayout' => (string) $settings['cookie_layout'],
            'ageRememberDays' => (int) $settings['age_remember_days'],
            'cookieRememberDays' => (int) $settings['cookie_remember_days'],
            'denyUrl' => (string) $settings['age_deny_url'],
            'seoAllowBots' => (bool) $settings['seo_allow_bots'],
            'ageCookieName' => self::COOKIE_AGE,
            'consentCookieName' => self::COOKIE_CONSENT,
            'secure' => is_ssl(),
        ]);
    }

    public static function enqueueAdminAssets(string $hook): void
    {
        if (!function_exists('oyiso_is_settings_page_hook') || !oyiso_is_settings_page_hook($hook)) {
            return;
        }
        if (function_exists('oyiso_can_access_settings_page') && !oyiso_can_access_settings_page()) {
            return;
        }

        // Reuse template-card & accent-picker styles even when WooCommerce is inactive.
        $maintStyle = dirname(__DIR__) . '/woocommerce-checkout-maintenance/assets/checkout-maintenance.css';
        if (file_exists($maintStyle) && !wp_style_is('oyiso-wc-checkout-maintenance', 'enqueued')) {
            wp_enqueue_style(
                'oyiso-wc-checkout-maintenance',
                plugins_url('../woocommerce-checkout-maintenance/assets/checkout-maintenance.css', __FILE__),
                [],
                (string) filemtime($maintStyle)
            );
        }

        $stylePath = __DIR__ . '/assets/compliance-popup.css';
        wp_enqueue_style(
            self::ASSET_HANDLE,
            plugins_url('assets/compliance-popup.css', __FILE__),
            ['oyiso-wc-checkout-maintenance'],
            file_exists($stylePath) ? (string) filemtime($stylePath) : '1.0.0'
        );
    }

    /** @return array<string, string> */
    public static function getPageOptions(): array
    {
        static $options = null;
        if (is_array($options)) {
            return $options;
        }

        $options = [];
        $pages = get_posts([
            'post_type' => 'page',
            'post_status' => 'publish',
            'posts_per_page' => 200,
            'orderby' => 'title',
            'order' => 'ASC',
            'no_found_rows' => true,
            'update_post_meta_cache' => false,
            'update_post_term_cache' => false,
        ]);

        foreach ($pages as $page) {
            if ($page instanceof WP_Post) {
                $title = trim(wp_strip_all_tags($page->post_title));
                $options[(string) $page->ID] = ($title !== '' ? $title : '#' . $page->ID) . ' (#' . $page->ID . ')';
            }
        }

        return $options;
    }

    /** @return array<string, mixed> */
    public static function templateWidgetData(): array
    {
        $settings = self::getSettings();
        $templates = [];
        foreach (self::getTemplateOptions() as $id => $label) {
            $templates[] = ['id' => $id, 'label' => $label];
        }

        return [
            'default' => 'default',
            'theme' => $settings['theme'],
            'accent' => $settings['accent'],
            'channel' => 'compliance',
            'templates' => $templates,
        ];
    }

    /** @return array<string, mixed> */
    public static function accentWidgetData(): array
    {
        $meta = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::storefrontAccentWidgetMeta(self::OPTION_SETTINGS, 'accent', '#18181b')
            : ['default' => self::defaultAccentColor()];
        return $meta + [
            'channel' => 'compliance',
            'presets' => [
                ['color' => '#18181b', 'label' => '默认曜石'],
                ['color' => '#3858e9', 'label' => '钴蓝'],
                ['color' => '#a36616', 'label' => '琥珀'],
                ['color' => '#0f766e', 'label' => '深青'],
                ['color' => '#e11d48', 'label' => '绯红'],
                ['color' => '#4f46e5', 'label' => '靛蓝'],
            ],
        ];
    }

    /** @return array<string, mixed> */
    public static function previewWidgetData(): array
    {
        $settings = self::getSettings();

        return [
            'previewUrl' => rest_url('oyiso/v1/compliance-popup/preview'),
            'nonce' => wp_create_nonce('wp_rest'),
            'settingsRoot' => 'oyiso[' . self::OPTION_SETTINGS . ']',
            'channel' => 'compliance',
            'templates' => array_keys(self::getTemplateOptions()),
            'wpPrivacyUrl' => function_exists('get_privacy_policy_url') ? trim((string) get_privacy_policy_url()) : '',
            'defaults' => self::getDefaults(),
            'initial' => $settings,
            'deniedCopy' => [
                'title' => oyiso_t('Access Restricted'),
                'message' => oyiso_t('Sorry, you do not meet the minimum age requirement to access this website.'),
                'back' => oyiso_t('Go Back'),
            ],
        ];
    }

    public static function renderFrontend(): void
    {
        if (!self::shouldRenderOnCurrentRequest()) {
            return;
        }

        $settings = self::getSettings();
        $age = (int) $settings['age_minimum'];
        $template = (string) $settings['template'];
        $theme = (string) $settings['theme'];
        $colorStyle = self::buildColorStyle((string) $settings['accent']);
        $privacyUrl = self::resolvePrivacyUrl($settings);
        $ageMessageHtml = self::formatMessageHtml((string) $settings['age_message'], $age);
        $ageMessageFormat = self::isHtmlMessage((string) $settings['age_message']) ? 'html' : 'text';
        $cookieMessageHtml = self::formatMessageHtml((string) $settings['cookie_message'], $age);
        $cookieMessageFormat = self::isHtmlMessage((string) $settings['cookie_message']) ? 'html' : 'text';
        ?>
        <div id="oyiso-compliance-root" class="oyiso-compliance-root" data-oyiso-compliance-root data-nosnippet>
            <?php if (!empty($settings['age_enabled'])) : ?>
                <dialog
                    id="oyiso-compliance-age-dialog"
                    class="oyiso-compliance-dialog oyiso-compliance-dialog--age"
                    data-oyiso-compliance-age
                    data-template="<?php echo esc_attr($template); ?>"
                    data-theme="<?php echo esc_attr($theme); ?>"
                    data-nosnippet
                    style="<?php echo esc_attr($colorStyle); ?>"
                    aria-modal="true"
                    tabindex="-1"
                    aria-labelledby="oyiso-compliance-age-title"
                    aria-describedby="oyiso-compliance-age-message"
                >
                    <div class="oyiso-compliance-dialog__content" data-oyiso-age-main>
                        <div class="oyiso-compliance-dialog__header">
                            <div class="oyiso-compliance-dialog__icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                    <path d="m9 12 2 2 4-4" />
                                </svg>
                            </div>
                            <div id="oyiso-compliance-age-title" class="oyiso-compliance-dialog__title" role="heading" aria-level="2">
                                <?php echo esc_html(self::interpolateAge((string) $settings['age_title'], $age)); ?>
                            </div>
                        </div>
                        <div id="oyiso-compliance-age-message" class="oyiso-compliance-dialog__message" data-format="<?php echo esc_attr($ageMessageFormat); ?>">
                            <?php echo $ageMessageHtml; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Sanitized via sanitizeMessage()/esc_html(). ?>
                        </div>
                        <div class="oyiso-compliance-dialog__actions">
                            <button type="button" class="oyiso-compliance-dialog__secondary" data-oyiso-age-deny>
                                <?php echo esc_html(self::interpolateAge((string) $settings['age_deny_button'], $age)); ?>
                            </button>
                            <button type="button" class="oyiso-compliance-dialog__primary" data-oyiso-age-confirm>
                                <?php echo esc_html(self::interpolateAge((string) $settings['age_confirm_button'], $age)); ?>
                            </button>
                        </div>
                    </div>
                    <div class="oyiso-compliance-dialog__content oyiso-compliance-dialog__denied" data-oyiso-age-denied hidden>
                        <div class="oyiso-compliance-dialog__header">
                            <div class="oyiso-compliance-dialog__icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                                    <circle cx="12" cy="12" r="10" />
                                    <path d="m4.9 4.9 14.2 14.2" />
                                </svg>
                            </div>
                            <div class="oyiso-compliance-dialog__title" role="heading" aria-level="2">
                                <?php echo esc_html(oyiso_t('Access Restricted')); ?>
                            </div>
                        </div>
                        <div class="oyiso-compliance-dialog__message" data-format="text">
                            <?php echo esc_html(oyiso_t('Sorry, you do not meet the minimum age requirement to access this website.')); ?>
                        </div>
                        <div class="oyiso-compliance-dialog__actions">
                            <button type="button" class="oyiso-compliance-dialog__secondary" data-oyiso-age-retry>
                                <?php echo esc_html(oyiso_t('Go Back')); ?>
                            </button>
                        </div>
                    </div>
                </dialog>
            <?php endif; ?>

            <?php if (!empty($settings['cookie_enabled'])) : ?>
                <?php
                $cookieLayout = (string) $settings['cookie_layout'];
                $isCookieModal = $cookieLayout === 'modal';
                $cookieTag = $isCookieModal ? 'dialog' : 'div';
                $cookieClass = $isCookieModal
                    ? 'oyiso-compliance-dialog oyiso-compliance-dialog--cookie'
                    : 'oyiso-compliance-dialog oyiso-compliance-surface oyiso-compliance-surface--' . $cookieLayout;
                ?>
                <<?php echo $cookieTag; ?>
                    id="oyiso-compliance-cookie-dialog"
                    class="<?php echo esc_attr($cookieClass); ?>"
                    data-oyiso-compliance-cookie
                    data-layout="<?php echo esc_attr($cookieLayout); ?>"
                    data-template="<?php echo esc_attr($template); ?>"
                    data-theme="<?php echo esc_attr($theme); ?>"
                    data-nosnippet
                    style="<?php echo esc_attr($colorStyle); ?>"
                    role="dialog"
                    aria-modal="<?php echo $isCookieModal ? 'true' : 'false'; ?>"
                    <?php echo $isCookieModal ? 'tabindex="-1"' : ''; ?>
                    aria-labelledby="oyiso-compliance-cookie-title"
                    aria-describedby="oyiso-compliance-cookie-message"
                    <?php echo $isCookieModal ? '' : 'hidden'; ?>
                >
                    <div class="oyiso-compliance-dialog__content oyiso-compliance-cookie__content">
                        <div class="oyiso-compliance-cookie__body">
                            <div class="oyiso-compliance-dialog__header">
                                <div class="oyiso-compliance-dialog__icon" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                                        <path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5" />
                                        <path d="M8.5 8.5v.01" />
                                        <path d="M16 15.5v.01" />
                                        <path d="M12 12v.01" />
                                        <path d="M11 17v.01" />
                                        <path d="M7 14v.01" />
                                    </svg>
                                </div>
                                <div id="oyiso-compliance-cookie-title" class="oyiso-compliance-dialog__title" role="heading" aria-level="2">
                                    <?php echo esc_html((string) $settings['cookie_title']); ?>
                                </div>
                            </div>
                            <div id="oyiso-compliance-cookie-message" class="oyiso-compliance-dialog__message" data-format="<?php echo esc_attr($cookieMessageFormat); ?>">
                                <?php echo $cookieMessageHtml; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Sanitized via sanitizeMessage()/esc_html(). ?>
                                <?php if ($privacyUrl !== '') : ?>
                                    <div class="oyiso-compliance-cookie__policy">
                                        <a href="<?php echo esc_url($privacyUrl); ?>" target="_blank" rel="noopener noreferrer">
                                            <?php echo esc_html((string) $settings['cookie_privacy_label']); ?>
                                        </a>
                                    </div>
                                <?php endif; ?>
                            </div>
                        </div>
                        <div class="oyiso-compliance-dialog__actions">
                            <?php if ((string) $settings['cookie_reject_button'] !== '') : ?>
                                <button type="button" class="oyiso-compliance-dialog__secondary" data-oyiso-cookie-reject>
                                    <?php echo esc_html((string) $settings['cookie_reject_button']); ?>
                                </button>
                            <?php endif; ?>
                            <button type="button" class="oyiso-compliance-dialog__primary" data-oyiso-cookie-accept>
                                <?php echo esc_html((string) $settings['cookie_accept_button']); ?>
                            </button>
                        </div>
                    </div>
                </<?php echo $cookieTag; ?>>
            <?php endif; ?>
        </div>
        <?php
    }

    public static function buildColorStyle(string $accent): string
    {
        $hex = sanitize_hex_color($accent) ?: self::defaultAccentColor();
        if (strlen($hex) === 4) {
            $hex = '#' . $hex[1] . $hex[1] . $hex[2] . $hex[2] . $hex[3] . $hex[3];
        }
        $hex = strtolower($hex);
        $lum = self::hexLuminance($hex);

        if ($lum < 0.04) {
            $hover = self::adjustHex($hex, 22);
        } else {
            $hover = self::scaleHex($hex, 0.9);
        }

        $darkAccent = $lum < 0.06 ? '#f4f4f5' : $hex;
        $darkHover = $lum < 0.06 ? '#ffffff' : $hover;

        return sprintf(
            '--oyiso-compliance-accent:%s;--oyiso-compliance-on-accent:%s;--oyiso-compliance-accent-hover:%s;--oyiso-compliance-on-accent-hover:%s;--oyiso-compliance-dark-accent:%s;--oyiso-compliance-on-dark-accent:%s;--oyiso-compliance-dark-accent-hover:%s;--oyiso-compliance-on-dark-accent-hover:%s;',
            $hex,
            self::contrastingText($hex),
            $hover,
            self::contrastingText($hover),
            $darkAccent,
            self::contrastingText($darkAccent),
            $darkHover,
            self::contrastingText($darkHover)
        );
    }

    private static function hexLuminance(string $hex): float
    {
        $channels = [];
        for ($i = 1; $i < 7; $i += 2) {
            $v = hexdec(substr($hex, $i, 2)) / 255;
            $channels[] = $v <= 0.04045 ? $v / 12.92 : (($v + 0.055) / 1.055) ** 2.4;
        }
        return $channels[0] * 0.2126 + $channels[1] * 0.7152 + $channels[2] * 0.0722;
    }

    private static function contrastingText(string $hex): string
    {
        $lum = self::hexLuminance($hex);
        return ($lum + 0.05) / 0.05 > 1.05 / ($lum + 0.05) ? '#000000' : '#ffffff';
    }

    private static function adjustHex(string $hex, int $delta): string
    {
        $out = '#';
        for ($i = 1; $i < 7; $i += 2) {
            $val = max(0, min(255, hexdec(substr($hex, $i, 2)) + $delta));
            $out .= str_pad(dechex($val), 2, '0', STR_PAD_LEFT);
        }
        return $out;
    }

    private static function scaleHex(string $hex, float $factor): string
    {
        $out = '#';
        for ($i = 1; $i < 7; $i += 2) {
            $val = max(0, min(255, (int) round(hexdec(substr($hex, $i, 2)) * $factor)));
            $out .= str_pad(dechex($val), 2, '0', STR_PAD_LEFT);
        }
        return $out;
    }
}

Oyiso_Compliance_Popup::init();
