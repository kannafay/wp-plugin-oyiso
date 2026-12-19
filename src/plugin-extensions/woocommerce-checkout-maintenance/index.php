<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_WC_Checkout_Maintenance
{
    private const OPTION_ENABLED = 'oyiso_wc_checkout_maintenance_enabled';
    private const OPTION_SETTINGS = 'oyiso_wc_checkout_maintenance_options';
    private const ERROR_CODE = 'oyiso_checkout_maintenance';
    private const ASSET_HANDLE = 'oyiso-wc-checkout-maintenance';

    public static function init(): void
    {
        add_action('rest_api_init', [self::class, 'registerStatusRoute']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);

        if (!class_exists('WooCommerce')) {
            return;
        }

        add_action('woocommerce_before_checkout_process', [self::class, 'validateClassic'], 0);
        add_action('woocommerce_checkout_create_order', [self::class, 'validateClassic'], 0, 0);
        add_filter('rest_pre_dispatch', [self::class, 'validateStoreApi'], 0, 3);
        add_action('wp_enqueue_scripts', [self::class, 'enqueueFrontendAssets']);
        add_action('wp_footer', [self::class, 'renderFrontendDialog']);
    }

    private static function defaultAccentColor(): string
    {
        return class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::defaultStorefrontAccent('#a36616')
            : '#a36616';
    }

    /** @return array{mode: string, template: string, theme: string, accent: string, title: string, message: string, button: string, confirm_title: string, confirm_message: string, confirm_button: string, confirm_cancel_button: string} */
    public static function getDefaults(): array
    {
        return [
            'mode' => 'block',
            'template' => 'default',
            'theme' => 'light',
            'accent_mode' => 'follow',
            'accent' => self::defaultAccentColor(),
            'title' => oyiso_t('Checkout is under maintenance'),
            'message' => oyiso_t('Checkout is currently under maintenance. Please try placing your order again later.'),
            'button' => oyiso_t('Got it'),
            'confirm_title' => oyiso_t('Confirm your order'),
            'confirm_message' => oyiso_t('Please review your order details and shipping address before submitting.'),
            'confirm_button' => oyiso_t('Confirm order'),
            'confirm_cancel_button' => oyiso_t('Cancel'),
        ];
    }

    /** @return array<string, string> */
    public static function getModeOptions(): array
    {
        return [
            'block' => '下单维护拦截',
            'confirm' => '下单前二次确认',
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

    public static function isEnabled(): bool
    {
        $options = get_option('oyiso', []);
        return is_array($options) && in_array($options[self::OPTION_ENABLED] ?? false, [true, 1, '1', 'true', 'yes'], true);
    }

    public static function isBlockingMode(): bool
    {
        return self::isEnabled() && self::getSettings()['mode'] === 'block';
    }

    public static function isConfirmMode(): bool
    {
        return self::isEnabled() && self::getSettings()['mode'] === 'confirm';
    }

    /** @return array{mode: string, template: string, theme: string, accent: string, title: string, message: string, button: string, confirm_title: string, confirm_message: string, confirm_button: string, confirm_cancel_button: string} */
    public static function getSettings(): array
    {
        $options = get_option('oyiso', []);
        $settings = self::sanitizeSettings(is_array($options) ? ($options[self::OPTION_SETTINGS] ?? []) : []);
        if (($settings['accent_mode'] ?? 'follow') === 'follow') {
            $settings['accent'] = self::defaultAccentColor();
        }
        return $settings;
    }

    /** @return array{mode: string, template: string, theme: string, accent: string, title: string, message: string, button: string, confirm_title: string, confirm_message: string, confirm_button: string, confirm_cancel_button: string} */
    public static function sanitizeSettings(mixed $value): array
    {
        $settings = self::getDefaults();
        if (!is_array($value)) {
            return $settings;
        }

        $rawMode = is_string($value['mode'] ?? null) ? trim($value['mode']) : '';
        if (in_array($rawMode, ['block', 'confirm'], true)) {
            $settings['mode'] = $rawMode;
        }

        $rawTemplate = is_string($value['template'] ?? null) ? trim($value['template']) : '';
        $rawTheme = is_string($value['theme'] ?? null) ? trim($value['theme']) : '';

        if ($rawTemplate === 'dark') {
            $settings['template'] = 'default';
            if (!in_array($rawTheme, ['light', 'dark'], true)) {
                $settings['theme'] = 'dark';
            }
        } elseif ($rawTemplate !== '' && array_key_exists($rawTemplate, self::getTemplateOptions())) {
            $settings['template'] = $rawTemplate;
        }

        if (in_array($rawTheme, ['light', 'dark'], true)) {
            $settings['theme'] = $rawTheme;
        }
        $settings['accent_mode'] = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::resolveStorefrontAccentMode($value, 'accent', '#a36616')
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

        foreach (['title', 'message', 'button', 'confirm_title', 'confirm_message', 'confirm_button', 'confirm_cancel_button'] as $field) {
            if (!is_string($value[$field] ?? null)) {
                continue;
            }
            $isHtml = $field === 'message' || $field === 'confirm_message';
            $text = trim($isHtml ? self::sanitizeMessage($value[$field]) : sanitize_text_field($value[$field]));
            if ($isHtml) {
                $plain = html_entity_decode(wp_strip_all_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
                if (!preg_match('/[^\s\x{00a0}\x{200b}]/u', $plain) && !preg_match('~<(?:img|hr)\b~i', $text)) {
                    continue;
                }
            }
            if ($text !== '') {
                $settings[$field] = $text;
            }
        }

        return $settings;
    }

    private static function sanitizeMessage(string $message): string
    {
        $allowed = wp_kses_allowed_html('post');
        // Themes can expand the post allowlist. A checkout notice must remain passive HTML.
        foreach (['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'option', 'link', 'meta', 'base', 'svg', 'math', 'audio', 'video'] as $tag) {
            unset($allowed[$tag]);
        }
        foreach ($allowed as &$attributes) {
            foreach (array_keys($attributes) as $attribute) {
                if (str_starts_with(strtolower($attribute), 'on')) {
                    unset($attributes[$attribute]);
                }
            }
        }
        return wp_kses($message, $allowed);
    }

    /** @param array<string, string> $settings
     *  @return array<string, string>
     */
    public static function prepareSettings(array $settings): array
    {
        // Format old plain-text messages and editor HTML identically in previews and checkout.
        $settings['messageHtml'] = self::sanitizeMessage(wpautop($settings['message']));
        $settings['confirmMessageHtml'] = self::sanitizeMessage(wpautop($settings['confirm_message'] ?? self::getDefaults()['confirm_message']));
        return $settings;
    }

    public static function validateClassic(): void
    {
        if (!self::isBlockingMode()) {
            return;
        }

        $settings = self::prepareSettings(self::getSettings());
        // WooCommerce catches this before creating an order; the notice still works without JavaScript.
        $payload = wp_json_encode($settings, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
        throw new Exception('<div class="oyiso-checkout-maintenance-notice" data-oyiso-checkout-maintenance="' . esc_attr((string) $payload) . '">'
            . $settings['messageHtml'] . '</div>');
    }

    /** @param WP_REST_Request<array<string, mixed>> $request */
    public static function validateStoreApi(mixed $result, WP_REST_Server $server, WP_REST_Request $request): mixed
    {
        if (!empty($result) || !self::isBlockingMode() || $request->get_method() !== 'POST') {
            return $result;
        }

        // Reject order submission before Store API can create a draft, reserve stock or process payment.
        // GET/PUT/PATCH checkout requests and all cart requests remain available during maintenance.
        if (!preg_match('~^/wc/store(?:/v\d+)?/checkout(?:/\d+)?/?$~i', $request->get_route())) {
            return $result;
        }

        $settings = self::prepareSettings(self::getSettings());
        // Blocks renders API errors as HTML notices, applying its own sanitization as well.
        $notice = '<div class="oyiso-checkout-maintenance-notice">' . $settings['messageHtml'] . '</div>';
        return rest_convert_error_to_response(new WP_Error(self::ERROR_CODE, $notice, [
            'status' => 503,
            self::ERROR_CODE => $settings,
        ]));
    }

    public static function registerStatusRoute(): void
    {
        register_rest_route('oyiso/v1', '/checkout-maintenance', [
            'methods' => WP_REST_Server::READABLE,
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'getStatus'],
        ]);
        register_rest_route('oyiso/v1', '/checkout-maintenance/preview', [
            'methods' => WP_REST_Server::CREATABLE,
            'permission_callback' => static fn (): bool => current_user_can('manage_options'),
            'callback' => static fn (WP_REST_Request $request): WP_REST_Response => new WP_REST_Response(
                self::prepareSettings(self::sanitizeSettings($request->get_json_params())),
                200,
                ['Cache-Control' => 'no-store']
            ),
        ]);
    }

    public static function getStatus(): WP_REST_Response
    {
        $enabled = self::isEnabled();
        return new WP_REST_Response([
            'enabled' => $enabled,
            'settings' => $enabled ? self::prepareSettings(self::getSettings()) : null,
        ], 200, ['Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0']);
    }

    private static function isCheckoutPage(): bool
    {
        return !is_order_received_page() && (is_checkout() || has_block('woocommerce/checkout'));
    }

    public static function enqueueFrontendAssets(): void
    {
        if (self::isCheckoutPage()) {
            // Also listen on an already-open checkout if maintenance is enabled after the page was loaded.
            self::enqueueAssets(['jquery', 'wp-api-fetch']);
        }
    }

    public static function enqueueAdminAssets(): void
    {
        if (($_GET['page'] ?? '') === 'oyiso') {
            wp_enqueue_style(self::ASSET_HANDLE, plugins_url('assets/checkout-maintenance.css', __FILE__), [], (string) filemtime(__DIR__ . '/assets/checkout-maintenance.css'));
        }
    }

    /** @return array{default: string, theme: string, accent: string, templates: list<array{id: string, label: string}>} */
    public static function templateWidgetData(): array
    {
        $templates = [];
        foreach (self::getTemplateOptions() as $id => $label) {
            $templates[] = ['id' => $id, 'label' => $label];
        }
        $settings = self::getSettings();
        return [
            'default' => self::getDefaults()['template'],
            'theme' => $settings['theme'],
            'accent' => $settings['accent'],
            'templates' => $templates,
        ];
    }

    /** @return array<string, mixed> */
    public static function accentWidgetData(): array
    {
        $meta = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::storefrontAccentWidgetMeta(self::OPTION_SETTINGS, 'accent', '#a36616')
            : ['default' => self::defaultAccentColor()];
        return $meta + [
            'presets' => [
                ['color' => '#a36616', 'label' => '默认琥珀'],
                ['color' => '#18181b', 'label' => '曜石黑'],
                ['color' => '#3858e9', 'label' => '钴蓝'],
                ['color' => '#0f766e', 'label' => '深青'],
                ['color' => '#e11d48', 'label' => '绯红'],
                ['color' => '#4f46e5', 'label' => '靛蓝'],
            ],
        ];
    }

    /** @return array<string, mixed> */
    public static function previewWidgetData(): array
    {
        return [
            'defaults' => self::getDefaults(),
            'templates' => array_keys(self::getTemplateOptions()),
            'settingsRoot' => 'oyiso[' . self::OPTION_SETTINGS . ']',
            'previewUrl' => rest_url('oyiso/v1/checkout-maintenance/preview'),
            'nonce' => wp_create_nonce('wp_rest'),
        ];
    }

    /** @param list<string> $dependencies */
    private static function enqueueAssets(array $dependencies): void
    {
        wp_enqueue_style(self::ASSET_HANDLE, plugins_url('assets/checkout-maintenance.css', __FILE__), [], (string) filemtime(__DIR__ . '/assets/checkout-maintenance.css'));
        wp_enqueue_script(self::ASSET_HANDLE, plugins_url('assets/checkout-maintenance.js', __FILE__), $dependencies, (string) filemtime(__DIR__ . '/assets/checkout-maintenance.js'), true);
        $enabled = self::isEnabled();
        $config = [
            'enabled' => $enabled,
            'defaults' => self::getDefaults(),
            'templates' => array_keys(self::getTemplateOptions()),
            'settings' => ($enabled || is_admin()) ? self::prepareSettings(self::getSettings()) : null,
            'settingsRoot' => 'oyiso[' . self::OPTION_SETTINGS . ']',
            'statusUrl' => rest_url('oyiso/v1/checkout-maintenance'),
        ];
        if (is_admin()) {
            $config['previewUrl'] = rest_url('oyiso/v1/checkout-maintenance/preview');
            $config['nonce'] = wp_create_nonce('wp_rest');
        }
        wp_localize_script(self::ASSET_HANDLE, 'oyisoCheckoutMaintenance', $config);
    }

    public static function renderAccentField(): void
    {
        $accent = self::getSettings()['accent'];
        $colors = ['#a36616' => '默认琥珀', '#18181b' => '曜石黑', '#3858e9' => '钴蓝', '#0f766e' => '深青', '#e11d48' => '绯红', '#4f46e5' => '靛蓝'];
        echo '<div class="oyiso-maintenance-accent-control">';
        echo '<input type="color" name="oyiso[' . self::OPTION_SETTINGS . '][accent]" value="' . esc_attr($accent) . '" aria-label="选择强调色" data-oyiso-maintenance-accent>';
        echo '<input type="text" value="' . esc_attr($accent) . '" maxlength="7" pattern="#[a-fA-F0-9]{3}([a-fA-F0-9]{3})?" aria-label="强调色色值" data-oyiso-maintenance-accent-hex>';
        echo '</div><div class="oyiso-maintenance-color-presets" role="group" aria-label="预设颜色">';
        foreach ($colors as $color => $label) {
            echo '<button type="button" class="oyiso-maintenance-color-preset" data-oyiso-maintenance-color="' . esc_attr($color) . '" style="--oyiso-preset-color:' . esc_attr($color) . '" aria-label="' . esc_attr($label) . '" title="' . esc_attr($label) . '" aria-pressed="' . ($accent === $color ? 'true' : 'false') . '"></button>';
        }
        echo '</div><p class="description">选择预设色或点击色块自定义颜色，也可直接输入色值。其他配色会自动由强调色生成。</p>';
    }

    public static function renderPreview(): void
    {
        echo '<button type="button" class="button button-secondary" data-oyiso-checkout-maintenance-preview>预览弹窗</button>';
        echo '<p class="description">预览当前填写的内容，无需保存或开启维护。</p>';
        echo '<p role="alert" data-oyiso-maintenance-preview-error hidden>预览失败，请刷新页面后重试。</p>';
    }

    public static function renderFrontendDialog(): void
    {
        if (self::isCheckoutPage()) {
            self::renderDialog();
        }
    }

    public static function renderAdminDialog(): void
    {
        if (($_GET['page'] ?? '') === 'oyiso') {
            self::renderDialog();
        }
    }

    private static function renderDialog(): void
    {
        ?>
        <dialog id="oyiso-checkout-maintenance-dialog" class="oyiso-checkout-maintenance-dialog" data-mode="block" aria-labelledby="oyiso-checkout-maintenance-title" aria-describedby="oyiso-checkout-maintenance-message">
            <div class="oyiso-checkout-maintenance-dialog__content">
                <button type="button" class="oyiso-checkout-maintenance-dialog__close" aria-label="<?php echo esc_attr(oyiso_t('Close')); ?>" data-oyiso-maintenance-close>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                </button>
                <div class="oyiso-checkout-maintenance-dialog__header">
                    <div class="oyiso-checkout-maintenance-dialog__icon" aria-hidden="true">
                        <svg class="oyiso-checkout-maintenance-dialog__icon-block" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                        <svg class="oyiso-checkout-maintenance-dialog__icon-confirm" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                    </div>
                    <h2 id="oyiso-checkout-maintenance-title" class="oyiso-checkout-maintenance-dialog__title"></h2>
                </div>
                <div id="oyiso-checkout-maintenance-message" class="oyiso-checkout-maintenance-dialog__message"></div>
                <div class="oyiso-checkout-maintenance-dialog__actions">
                    <button type="button" class="oyiso-checkout-maintenance-dialog__cancel" data-oyiso-maintenance-cancel data-oyiso-maintenance-close hidden></button>
                    <button type="button" class="oyiso-checkout-maintenance-dialog__button" data-oyiso-maintenance-confirm data-oyiso-maintenance-close></button>
                </div>
            </div>
        </dialog>
        <?php
    }
}

Oyiso_WC_Checkout_Maintenance::init();
