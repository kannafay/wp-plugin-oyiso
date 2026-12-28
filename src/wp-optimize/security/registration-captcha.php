<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Registration_Captcha
{
    public const OPTION_ENABLED = 'opt-registration-captcha';
    public const OPTION_SETTINGS = 'oyiso_registration_captcha_options';
    public const REFRESH_ACTION = 'oyiso_captcha_refresh';
    public const PREVIEW_CHALLENGE_ACTION = 'oyiso_captcha_preview_challenge';
    public const PREVIEW_VERIFY_ACTION = 'oyiso_captcha_preview_verify';
    public const PREVIEW_NONCE_ACTION = 'oyiso_captcha_preview';
    public const CLEANUP_HOOK = 'oyiso_cleanup_reg_limits';

    private const SUPPORTED_LOCALES = [
        'en_AU' => 'English',
        'de_DE' => 'Deutsch',
        'fr_FR' => 'Français',
        'es_ES' => 'Español',
        'it_IT' => 'Italiano',
        'nl_NL' => 'Nederlands',
        'pl_PL' => 'Polski',
        'cs_CZ' => 'Čeština',
        'sk_SK' => 'Slovenčina',
        'hu_HU' => 'Magyar',
        'ro_RO' => 'Română',
        'zh_CN' => '简体中文',
    ];

    private const LANGUAGE_OPTIONS = [
        'site' => '跟随站点语言',
        'auto' => '跟随访客浏览器',
        'en_AU' => 'English',
        'de_DE' => 'Deutsch',
        'fr_FR' => 'Français',
        'es_ES' => 'Español',
        'it_IT' => 'Italiano',
        'nl_NL' => 'Nederlands',
        'pl_PL' => 'Polski',
        'cs_CZ' => 'Čeština',
        'sk_SK' => 'Slovenčina',
        'hu_HU' => 'Magyar',
        'ro_RO' => 'Română',
        'zh_CN' => '简体中文',
    ];

    public const DEFAULT_BUILTIN_ACCENT = '#3858e9';

    /** @var list<string> */
    public const BUILTIN_MODES = ['click', 'slider', 'code', 'math'];

    private const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    private const CODE_LENGTH = 4;

    private const USED_PREFIX = '_oyiso_cap_used_';
    private const RATE_PREFIX = '_oyiso_reg_rl_';
    private const REFRESH_RATE_PREFIX = '_oyiso_cap_ref_';
    private const REFRESH_RATE_MAX = 30;
    private const REFRESH_RATE_WINDOW = 300;
    private const CHALLENGE_TTL = 600;
    private const TIMESTAMP_MAX_AGE = 7200;
    private const POW_PREFIX = '000';
    private const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
    private const TURNSTILE_SCRIPT_HANDLE = 'oyiso-cf-turnstile';
    private const ASSET_HANDLE = 'oyiso-registration-captcha';

    private const SCOPES = [
        'wp_register',
        'wc_register',
        'wc_checkout_register',
        'wp_login',
        'lost_password',
    ];

    private const REGISTRATION_SCOPES = [
        'wp_register',
        'wc_register',
        'wc_checkout_register',
    ];

    /** @var array<string, true> */
    private static array $verifiedInRequest = [];
    private static bool $assetsEnqueued = false;
    private static bool $turnstileScriptQueued = false;

    private static function defaultBuiltinAccent(): string
    {
        return class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::defaultStorefrontAccent(self::DEFAULT_BUILTIN_ACCENT)
            : self::DEFAULT_BUILTIN_ACCENT;
    }

    /** @return array<string, mixed> */
    public static function getDefaults(): array
    {
        return [
            'provider' => 'builtin',
            'builtin_mode' => 'slider',
            'builtin_theme' => 'light',
            'accent_mode' => 'follow',
            'builtin_accent' => self::defaultBuiltinAccent(),
            'language' => 'site',
            'turnstile_site_key' => '',
            'turnstile_secret_key' => '',
            'turnstile_theme' => 'auto',
            'turnstile_size' => 'normal',
            'turnstile_fail_open' => false,
            'wp_register' => true,
            'wc_register' => true,
            'wc_checkout_register' => true,
            'wp_login' => false,
            'lost_password' => false,
            'honeypot_enabled' => true,
            'min_submit_seconds' => 2,
            'rate_limit_enabled' => true,
            'rate_limit_max' => 5,
            'rate_limit_window_minutes' => 60,
        ];
    }

    /** @return array<string, mixed> */
    public static function sanitizeSettings(mixed $raw): array
    {
        $defaults = self::getDefaults();
        if (!is_array($raw)) {
            return $defaults;
        }

        $bool = static fn(string $key): bool => array_key_exists($key, $raw)
            ? filter_var($raw[$key], FILTER_VALIDATE_BOOLEAN)
            : (bool) $defaults[$key];

        $enum = static function (string $key, array $allowed) use ($raw, $defaults): string {
            $val = is_string($raw[$key] ?? null) ? trim($raw[$key]) : '';
            return in_array($val, $allowed, true) ? $val : (string) $defaults[$key];
        };

        $boundedInt = static function (string $key, int $min, int $max) use ($raw, $defaults): int {
            $val = $raw[$key] ?? null;
            return is_numeric($val) ? max($min, min($max, (int) $val)) : (int) $defaults[$key];
        };

        $cleanKey = static function (string $key) use ($raw): string {
            $val = is_string($raw[$key] ?? null) ? trim($raw[$key]) : '';
            $val = preg_replace('/[^\x21-\x7E]/', '', $val) ?? '';
            return substr($val, 0, 128);
        };

        return [
            'provider' => $enum('provider', ['builtin', 'turnstile']),
            'builtin_mode' => $enum('builtin_mode', self::BUILTIN_MODES),
            'builtin_theme' => $enum('builtin_theme', ['light', 'dark', 'auto']),
            'accent_mode' => class_exists('Oyiso_General_Settings')
                ? Oyiso_General_Settings::resolveStorefrontAccentMode($raw, 'builtin_accent', self::DEFAULT_BUILTIN_ACCENT)
                : $enum('accent_mode', ['follow', 'custom']),
            'builtin_accent' => self::normalizeHexColor($raw['builtin_accent'] ?? null, (string) $defaults['builtin_accent']),
            'language' => $enum('language', array_keys(self::LANGUAGE_OPTIONS)),
            'turnstile_site_key' => $cleanKey('turnstile_site_key'),
            'turnstile_secret_key' => $cleanKey('turnstile_secret_key'),
            'turnstile_theme' => $enum('turnstile_theme', ['auto', 'light', 'dark']),
            'turnstile_size' => $enum('turnstile_size', ['normal', 'flexible', 'compact']),
            'turnstile_fail_open' => $bool('turnstile_fail_open'),
            'wp_register' => $bool('wp_register'),
            'wc_register' => $bool('wc_register'),
            'wc_checkout_register' => $bool('wc_checkout_register'),
            'wp_login' => $bool('wp_login'),
            'lost_password' => $bool('lost_password'),
            'honeypot_enabled' => $bool('honeypot_enabled'),
            'min_submit_seconds' => $boundedInt('min_submit_seconds', 0, 15),
            'rate_limit_enabled' => $bool('rate_limit_enabled'),
            'rate_limit_max' => $boundedInt('rate_limit_max', 1, 50),
            'rate_limit_window_minutes' => $boundedInt('rate_limit_window_minutes', 5, 1440),
        ];
    }

    /** @return array<string, mixed> */
    public static function getSettings(?array $options = null): array
    {
        if ($options === null) {
            $saved = get_option('oyiso', []);
            $options = is_array($saved) ? $saved : [];
        }
        $settings = self::sanitizeSettings($options[self::OPTION_SETTINGS] ?? []);
        if (($settings['accent_mode'] ?? 'follow') === 'follow') {
            $settings['builtin_accent'] = self::defaultBuiltinAccent();
        }
        return $settings;
    }

    /** @return list<array<string, mixed>> */
    public static function getSettingsFields(): array
    {
        $defaults = self::getDefaults();

        return [
            [
                'id' => self::OPTION_ENABLED,
                'type' => 'switcher',
                'title' => '注册人机验证',
                'label' => '拦截批量垃圾注册与自动化脚本提交，支持内置零依赖验证与 Cloudflare Turnstile 双模式。',
                'default' => false,
            ],
            [
                'id' => self::OPTION_SETTINGS,
                'type' => 'tabbed',
                'title' => '人机验证配置',
                'dependency' => [self::OPTION_ENABLED, '==', true],
                'sanitize' => [self::class, 'sanitizeSettings'],
                'tabs' => [
                    [
                        'title' => '验证方式',
                        'icon' => 'fas fa-shield-alt',
                        'fields' => [
                            [
                                'id' => 'provider',
                                'type' => 'tabbed',
                                'title' => '验证引擎',
                                'default' => $defaults['provider'],
                                'tabs' => [
                                    [
                                        'value' => 'builtin',
                                        'title' => '内置零依赖',
                                        'desc' => '无需申请外部密钥，完全在本地生成一次性签名挑战并完成校验。',
                                        'fields' => [
                                            [
                                                'id' => 'builtin_mode',
                                                'type' => 'tabbed',
                                                'title' => '交互形态',
                                                'default' => $defaults['builtin_mode'],
                                                'tabs' => [
                                                    [
                                                        'value' => 'click',
                                                        'title' => '点击验证',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'slider',
                                                        'title' => '滑块验证',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'code',
                                                        'title' => '输入验证码',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'math',
                                                        'title' => '算术验证码',
                                                        'fields' => [],
                                                    ],
                                                ],
                                            ],
                                            [
                                                'id' => 'builtin_theme',
                                                'type' => 'tabbed',
                                                'title' => '组件主题',
                                                'default' => $defaults['builtin_theme'],
                                                'tabs' => [
                                                    [
                                                        'value' => 'light',
                                                        'title' => '浅色',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'dark',
                                                        'title' => '深色',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'auto',
                                                        'title' => '跟随系统',
                                                        'fields' => [],
                                                    ],
                                                ],
                                            ],
                                            [
                                                'id' => 'builtin_accent',
                                                'type' => 'widget',
                                                'widget' => 'registration-captcha-accent',
                                                'title' => '强调色',
                                                'default' => $defaults['builtin_accent'],
                                                'widget_data' => [self::class, 'accentWidgetData'],
                                            ],
                                        ],
                                    ],
                                    [
                                        'value' => 'turnstile',
                                        'title' => 'Cloudflare Turnstile',
                                        'desc' => '在 Cloudflare 控制台创建免费 Turnstile 站点后填入密钥；密钥留空时自动跳过验证以防锁死。',
                                        'fields' => [
                                            [
                                                'id' => 'turnstile_site_key',
                                                'type' => 'text',
                                                'title' => 'Site Key',
                                                'placeholder' => '0x4AAAAAAA...',
                                                'default' => $defaults['turnstile_site_key'],
                                            ],
                                            [
                                                'id' => 'turnstile_secret_key',
                                                'type' => 'text',
                                                'class' => 'oyiso-secret-field',
                                                'title' => 'Secret Key',
                                                'placeholder' => '0x4AAAAAAA...',
                                                'default' => $defaults['turnstile_secret_key'],
                                                'desc' => '仅用于服务端校验，不通过 REST API 或 MCP 暴露。',
                                            ],
                                            [
                                                'id' => 'turnstile_theme',
                                                'type' => 'tabbed',
                                                'title' => '外观主题',
                                                'default' => $defaults['turnstile_theme'],
                                                'tabs' => [
                                                    [
                                                        'value' => 'auto',
                                                        'title' => '跟随系统',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'light',
                                                        'title' => '浅色',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'dark',
                                                        'title' => '深色',
                                                        'fields' => [],
                                                    ],
                                                ],
                                            ],
                                            [
                                                'id' => 'turnstile_size',
                                                'type' => 'tabbed',
                                                'title' => '展示尺寸',
                                                'default' => $defaults['turnstile_size'],
                                                'tabs' => [
                                                    [
                                                        'value' => 'normal',
                                                        'title' => '标准',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'flexible',
                                                        'title' => '自适应',
                                                        'fields' => [],
                                                    ],
                                                    [
                                                        'value' => 'compact',
                                                        'title' => '紧凑',
                                                        'fields' => [],
                                                    ],
                                                ],
                                            ],
                                            [
                                                'id' => 'turnstile_fail_open',
                                                'type' => 'switcher',
                                                'title' => '接口异常放行',
                                                'label' => '当 Cloudflare 校验服务超时或网络异常时放行请求，避免误伤正常访客。',
                                                'default' => $defaults['turnstile_fail_open'],
                                            ],
                                        ],
                                    ],
                                ],
                            ],
                            [
                                'id' => 'language',
                                'type' => 'select',
                                'title' => '显示语言',
                                'options' => self::LANGUAGE_OPTIONS,
                                'default' => $defaults['language'],
                                'desc' => '默认跟随 WordPress 站点语言，同时作用于内置验证与 Cloudflare Turnstile。',
                            ],
                            [
                                'type' => 'widget',
                                'widget' => 'registration-captcha-preview',
                                'title' => '实时体验',
                                'widget_data' => [self::class, 'previewWidgetData'],
                            ],
                        ],
                    ],
                    [
                        'title' => '保护入口',
                        'icon' => 'fas fa-lock',
                        'fields' => [
                            [
                                'id' => 'wp_register',
                                'type' => 'switcher',
                                'title' => 'WordPress 默认注册页',
                                'label' => '保护 wp-login.php?action=register 注册表单。',
                                'default' => $defaults['wp_register'],
                            ],
                            [
                                'id' => 'wc_register',
                                'type' => 'switcher',
                                'title' => 'WooCommerce 我的账户注册',
                                'label' => '保护商城「我的账户」页面中的新用户注册表单。',
                                'default' => $defaults['wc_register'],
                            ],
                            [
                                'id' => 'wc_checkout_register',
                                'type' => 'switcher',
                                'title' => 'WooCommerce 结账页注册',
                                'label' => '仅当访客在结账页勾选「创建账户」或商城强制结账注册时触发，不影响普通游客下单。',
                                'default' => $defaults['wc_checkout_register'],
                            ],
                            [
                                'id' => 'wp_login',
                                'type' => 'switcher',
                                'title' => '登录表单',
                                'label' => '同时保护 WordPress 与 WooCommerce 登录页（不影响 REST API / 应用程序密码）。',
                                'default' => $defaults['wp_login'],
                            ],
                            [
                                'id' => 'lost_password',
                                'type' => 'switcher',
                                'title' => '找回密码表单',
                                'label' => '同时保护 WordPress 与 WooCommerce 找回密码入口，防止邮件轰炸。',
                                'default' => $defaults['lost_password'],
                            ],
                        ],
                    ],
                    [
                        'title' => '防刷策略',
                        'icon' => 'fas fa-filter',
                        'fields' => [
                            [
                                'id' => 'honeypot_enabled',
                                'type' => 'switcher',
                                'title' => '隐形蜜罐与过快提交拦截',
                                'label' => '注入不可见诱饵字段与服务端签名时间戳，自动拦截脚本极速提交。',
                                'default' => $defaults['honeypot_enabled'],
                            ],
                            [
                                'id' => 'min_submit_seconds',
                                'type' => 'number',
                                'title' => '最短提交耗时',
                                'min' => 0,
                                'max' => 15,
                                'step' => 1,
                                'unit' => '秒',
                                'default' => $defaults['min_submit_seconds'],
                                'desc' => '表单渲染后低于该秒数即提交会被拦截（填 0 仅保留蜜罐检测；不作用于登录页以避免影响密码管理器）。',
                                'dependency' => ['honeypot_enabled', '==', true],
                            ],
                            [
                                'id' => 'rate_limit_enabled',
                                'type' => 'switcher',
                                'title' => '同 IP 注册频率限制',
                                'label' => '限制同一 IP 在指定时间窗口内的最大注册次数，防止批量灌水注册。',
                                'default' => $defaults['rate_limit_enabled'],
                            ],
                            [
                                'id' => 'rate_limit_max',
                                'type' => 'number',
                                'title' => '单时段注册上限',
                                'min' => 1,
                                'max' => 50,
                                'step' => 1,
                                'unit' => '次',
                                'default' => $defaults['rate_limit_max'],
                                'dependency' => ['rate_limit_enabled', '==', true],
                            ],
                            [
                                'id' => 'rate_limit_window_minutes',
                                'type' => 'number',
                                'title' => '统计时段',
                                'min' => 5,
                                'max' => 1440,
                                'step' => 5,
                                'unit' => '分钟',
                                'default' => $defaults['rate_limit_window_minutes'],
                                'dependency' => ['rate_limit_enabled', '==', true],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    /** @param array<string, mixed> $options */
    public static function register(array $options): void
    {
        add_action(self::CLEANUP_HOOK, [self::class, 'cleanupRateLimits']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets'], 25);
        add_action('wp_ajax_' . self::PREVIEW_CHALLENGE_ACTION, [self::class, 'ajaxPreviewChallenge']);
        add_action('wp_ajax_' . self::PREVIEW_VERIFY_ACTION, [self::class, 'ajaxPreviewVerify']);

        if (empty($options[self::OPTION_ENABLED])) {
            return;
        }

        $settings = self::getSettings($options);

        // AJAX challenge refresh for built-in slider/math modes
        add_action('wp_ajax_' . self::REFRESH_ACTION, [self::class, 'ajaxRefresh']);
        add_action('wp_ajax_nopriv_' . self::REFRESH_ACTION, [self::class, 'ajaxRefresh']);

        // WordPress login screen hooks (register / login / lostpassword)
        if (!empty($settings['wp_register']) || !empty($settings['wp_login']) || !empty($settings['lost_password'])) {
            add_action('login_enqueue_scripts', static function () use ($settings): void {
                self::enqueueLoginAssets($settings);
            });
        }

        if (!empty($settings['wp_register'])) {
            add_action('register_form', static function () use ($settings): void {
                self::renderField('wp_register', $settings);
            });
            add_filter('registration_errors', static function (WP_Error $errors) use ($settings): WP_Error {
                return self::validateIntoError('wp_register', $errors, $settings);
            }, 20);
        }

        if (!empty($settings['wp_login'])) {
            add_action('login_form', static function () use ($settings): void {
                self::renderField('wp_login', $settings);
            });
            add_action('woocommerce_login_form', static function () use ($settings): void {
                self::renderField('wp_login', $settings);
            });
            add_filter('woocommerce_process_login_errors', static function (WP_Error $errors) use ($settings): WP_Error {
                return self::validateIntoError('wp_login', $errors, $settings);
            }, 20);
            add_filter('authenticate', static function (
                WP_User|WP_Error|null|false $user,
                string $username,
                string $password
            ) use ($settings): WP_User|WP_Error|null|false {
                return self::guardAuthenticate($user, $username, $password, $settings);
            }, 30, 3);
        }

        if (!empty($settings['lost_password'])) {
            add_action('lostpassword_form', static function () use ($settings): void {
                self::renderField('lost_password', $settings);
            });
            add_action('woocommerce_lostpassword_form', static function () use ($settings): void {
                self::renderField('lost_password', $settings);
            });
            add_action('lostpassword_post', static function (WP_Error $errors) use ($settings): void {
                if (is_admin() && (!wp_doing_ajax() || current_user_can('edit_users'))) {
                    return;
                }
                self::validateIntoError('lost_password', $errors, $settings);
            }, 20, 1);
        }

        // WooCommerce frontend registration & checkout hooks
        $hasWcFront = !empty($settings['wc_register'])
            || !empty($settings['wc_checkout_register'])
            || !empty($settings['wp_login'])
            || !empty($settings['lost_password']);

        if ($hasWcFront) {
            add_action('wp_enqueue_scripts', static function () use ($settings): void {
                self::enqueueStorefrontAssets($settings);
            }, 25);
        }

        if (!empty($settings['wc_register'])) {
            add_action('woocommerce_register_form', static function () use ($settings): void {
                self::renderField('wc_register', $settings);
            });
            add_filter('woocommerce_registration_errors', static function (WP_Error $errors) use ($settings): WP_Error {
                return self::validateWooCommerceRegistration($errors, $settings);
            }, 20);
        }

        if (!empty($settings['wc_checkout_register'])) {
            add_action('woocommerce_after_checkout_registration_form', static function () use ($settings): void {
                if (is_user_logged_in()) {
                    return;
                }
                echo '<div class="oyiso-captcha-checkout-wrap">';
                self::renderField('wc_checkout_register', $settings);
                echo '</div>';
            });
            add_action('woocommerce_after_checkout_validation', static function (array $data, WP_Error $errors) use ($settings): void {
                if (!self::shouldValidateCheckoutRegistration($data)) {
                    return;
                }
                self::validateIntoError('wc_checkout_register', $errors, $settings);
            }, 20, 2);
            // When wc_register is disabled, still enforce IP rate-limiting on Store API checkout registrations.
            if (empty($settings['wc_register'])) {
                add_filter('woocommerce_registration_errors', static function (WP_Error $errors) use ($settings): WP_Error {
                    if (self::isStoreApiCheckoutRequest()) {
                        return self::enforceStoreApiRateLimit($errors, $settings);
                    }
                    return $errors;
                }, 20);
            }
        }
    }

    public static function resetRequestState(): void
    {
        self::$verifiedInRequest = [];
        self::$assetsEnqueued = false;
        self::$turnstileScriptQueued = false;
    }

    /** @param array<string, mixed> $data */
    public static function shouldValidateCheckoutRegistration(array $data): bool
    {
        if (is_user_logged_in()) {
            return false;
        }
        if (!empty($data['createaccount']) || !empty($_POST['createaccount'])) {
            return true;
        }
        if (function_exists('WC') && WC() && method_exists(WC(), 'checkout')) {
            $checkout = WC()->checkout();
            if ($checkout && method_exists($checkout, 'is_registration_required') && $checkout->is_registration_required()) {
                return true;
            }
        }
        return false;
    }

    public static function isTurnstileReady(array $settings): bool
    {
        return ($settings['provider'] ?? 'builtin') === 'turnstile'
            && trim((string) ($settings['turnstile_site_key'] ?? '')) !== ''
            && trim((string) ($settings['turnstile_secret_key'] ?? '')) !== '';
    }

    /** @return array<string, string> */
    private static function i18nTemplates(): array
    {
        return [
            'Answer' => oyiso_t('Answer'),
            'Click to verify' => oyiso_t('Click to verify'),
            'Code' => oyiso_t('Code'),
            'Enter the code' => oyiso_t('Enter the code'),
            'Enter the result' => oyiso_t('Enter the result'),
            'Human Verification' => oyiso_t('Human Verification'),
            'Human verification failed. Please click to verify again.' => oyiso_t('Human verification failed. Please click to verify again.'),
            'Human verification failed. Please slide to verify again.' => oyiso_t('Human verification failed. Please slide to verify again.'),
            'Human verification failed. Please try again.' => oyiso_t('Human verification failed. Please try again.'),
            'Incorrect verification answer. Please try again.' => oyiso_t('Incorrect verification answer. Please try again.'),
            'Incorrect verification code. Please try again.' => oyiso_t('Incorrect verification code. Please try again.'),
            'Invalid verification scope.' => oyiso_t('Invalid verification scope.'),
            'Please complete the human verification.' => oyiso_t('Please complete the human verification.'),
            'Please enable JavaScript to complete human verification.' => oyiso_t('Please enable JavaScript to complete human verification.'),
            'Refresh verification' => oyiso_t('Refresh verification'),
            'Slide right to verify' => oyiso_t('Slide right to verify'),
            'Submitted too quickly. Please wait a moment and try again.' => oyiso_t('Submitted too quickly. Please wait a moment and try again.'),
            'Too many registration attempts. Please try again later.' => oyiso_t('Too many registration attempts. Please try again later.'),
            'Verification expired. Please refresh the page and try again.' => oyiso_t('Verification expired. Please refresh the page and try again.'),
            'Verification failed, try again' => oyiso_t('Verification failed, try again'),
            'Verification failed. Please refresh the page and try again.' => oyiso_t('Verification failed. Please refresh the page and try again.'),
            'Verification is disabled.' => oyiso_t('Verification is disabled.'),
            'Verification service unavailable. Please try again later.' => oyiso_t('Verification service unavailable. Please try again later.'),
            'Verified' => oyiso_t('Verified'),
            'Verifying…' => oyiso_t('Verifying…'),
        ];
    }

    /** @param array<string, mixed> $settings */
    public static function resolveLocale(array $settings, ?string $acceptLanguage = null): string
    {
        $configured = is_string($settings['language'] ?? null) ? trim($settings['language']) : 'site';
        if (isset(self::SUPPORTED_LOCALES[$configured])) {
            return $configured;
        }
        if ($configured === 'auto') {
            $header = $acceptLanguage ?? (is_string($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? null) ? $_SERVER['HTTP_ACCEPT_LANGUAGE'] : '');
            $detected = self::matchAcceptLanguage($header);
            if ($detected !== '') {
                return $detected;
            }
        }
        return function_exists('oyiso_get_site_locale') ? oyiso_get_site_locale() : 'en_US';
    }

    public static function matchAcceptLanguage(string $header): string
    {
        if (trim($header) === '') {
            return '';
        }
        $prefixMap = [
            'zh' => 'zh_CN',
            'de' => 'de_DE',
            'fr' => 'fr_FR',
            'es' => 'es_ES',
            'it' => 'it_IT',
            'nl' => 'nl_NL',
            'pl' => 'pl_PL',
            'cs' => 'cs_CZ',
            'sk' => 'sk_SK',
            'hu' => 'hu_HU',
            'ro' => 'ro_RO',
            'en' => 'en_AU',
        ];
        $candidates = [];
        foreach (explode(',', strtolower($header)) as $index => $part) {
            $segments = array_map('trim', explode(';', $part));
            $tag = $segments[0] ?? '';
            if ($tag === '' || $tag === '*') {
                continue;
            }
            $quality = 1.0;
            foreach (array_slice($segments, 1) as $param) {
                if (preg_match('/^q\s*=\s*([0-9]*\.?[0-9]+)$/', $param, $m)) {
                    $quality = (float) $m[1];
                }
            }
            if ($quality <= 0.0) {
                continue;
            }
            $primary = explode('-', str_replace('_', '-', $tag), 2)[0];
            if (isset($prefixMap[$primary])) {
                $candidates[] = ['locale' => $prefixMap[$primary], 'q' => $quality, 'i' => $index];
            }
        }
        if ($candidates === []) {
            return '';
        }
        usort($candidates, static fn(array $a, array $b): int => ($b['q'] <=> $a['q']) ?: ($a['i'] <=> $b['i']));
        return (string) $candidates[0]['locale'];
    }

    /** @param array<string, mixed> $settings */
    public static function resolveTurnstileLanguage(array $settings): string
    {
        $configured = is_string($settings['language'] ?? null) ? trim($settings['language']) : 'site';
        if ($configured === 'auto') {
            return 'auto';
        }
        $locale = self::resolveLocale($settings);
        $norm = strtolower(str_replace('_', '-', $locale));
        if (str_starts_with($norm, 'zh-tw') || str_starts_with($norm, 'zh-hk') || str_starts_with($norm, 'zh-hant')) {
            return 'zh-tw';
        }
        if (str_starts_with($norm, 'zh')) {
            return 'zh-cn';
        }
        $primary = explode('-', $norm, 2)[0];
        return preg_match('/^[a-z]{2}$/', $primary) ? $primary : 'auto';
    }

    /** @param array<string, mixed> $settings */
    public static function translate(string $msgid, array $settings): string
    {
        $locale = self::resolveLocale($settings);
        if (function_exists('oyiso_translate_for_locale')) {
            return oyiso_translate_for_locale($msgid, $locale);
        }
        if (function_exists('oyiso_t')) {
            return oyiso_t($msgid);
        }
        return $msgid;
    }

    public static function normalizeHexColor(mixed $value, string $fallback = self::DEFAULT_BUILTIN_ACCENT): string
    {
        if (!is_string($value)) {
            return $fallback;
        }
        $trimmed = trim($value);
        if (preg_match('/^#([0-9a-fA-F]{3})$/', $trimmed, $m)) {
            $hex = strtolower($m[1]);
            return '#' . $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }
        if (preg_match('/^#[0-9a-fA-F]{6}$/', $trimmed)) {
            return strtolower($trimmed);
        }
        return $fallback;
    }

    public static function buildAccentStyleVars(string $color): string
    {
        $hex = self::normalizeHexColor($color, self::DEFAULT_BUILTIN_ACCENT);
        $r = hexdec(substr($hex, 1, 2));
        $g = hexdec(substr($hex, 3, 2));
        $b = hexdec(substr($hex, 5, 2));
        $lum = (0.2126 * $r + 0.7152 * $g + 0.0722 * $b) / 255;
        $fg = $lum > 0.62 ? '#141926' : '#ffffff';

        return sprintf(
            '--oyiso-rc-primary:%s;--oyiso-rc-primary-fg:%s;--oyiso-rc-primary-soft:rgba(%d,%d,%d,0.14);--oyiso-rc-primary-soft-dark:rgba(%d,%d,%d,0.22);--oyiso-rc-primary-border:rgba(%d,%d,%d,0.46);--oyiso-rc-ring:rgba(%d,%d,%d,0.24);',
            $hex,
            $fg,
            $r,
            $g,
            $b,
            $r,
            $g,
            $b,
            $r,
            $g,
            $b,
            $r,
            $g,
            $b
        );
    }

    /** @return array<string, mixed> */
    public static function accentWidgetData(): array
    {
        $meta = class_exists('Oyiso_General_Settings')
            ? Oyiso_General_Settings::storefrontAccentWidgetMeta(self::OPTION_SETTINGS, 'builtin_accent', self::DEFAULT_BUILTIN_ACCENT)
            : ['default' => self::defaultBuiltinAccent()];
        return $meta + [
            'channel' => 'captcha',
            'presets' => [
                ['color' => '#3858e9', 'label' => '钴蓝'],
                ['color' => '#18181b', 'label' => '曜石'],
                ['color' => '#059669', 'label' => '翠绿'],
                ['color' => '#0f766e', 'label' => '深青'],
                ['color' => '#a36616', 'label' => '琥珀'],
                ['color' => '#e11d48', 'label' => '绯红'],
            ],
        ];
    }

    /** @return array<string, mixed> */
    public static function previewWidgetData(): array
    {
        $settings = self::getSettings();
        $siteLocale = function_exists('oyiso_get_site_locale') ? oyiso_get_site_locale() : 'en_US';
        $keys = [
            'humanVerification' => 'Human Verification',
            'clickPrompt' => 'Click to verify',
            'slidePrompt' => 'Slide right to verify',
            'verifying' => 'Verifying…',
            'verified' => 'Verified',
            'failed' => 'Verification failed, try again',
            'completeFirst' => 'Please complete the human verification.',
            'codePlaceholder' => 'Code',
            'enterCode' => 'Enter the code',
            'answer' => 'Answer',
            'enterResult' => 'Enter the result',
            'refresh' => 'Refresh verification',
        ];
        $buildBundle = static function (string $locale) use ($keys): array {
            $bundle = [];
            foreach ($keys as $prop => $msgid) {
                $bundle[$prop] = function_exists('oyiso_translate_for_locale')
                    ? oyiso_translate_for_locale($msgid, $locale)
                    : $msgid;
            }
            return $bundle;
        };

        $bundles = [];
        foreach (array_keys(self::SUPPORTED_LOCALES) as $loc) {
            $bundles[$loc] = $buildBundle($loc);
        }
        if (!isset($bundles[$siteLocale])) {
            $bundles[$siteLocale] = $buildBundle($siteLocale);
        }

        $localeLabels = self::SUPPORTED_LOCALES;
        if (!isset($localeLabels[$siteLocale])) {
            $localeLabels[$siteLocale] = str_starts_with(strtolower($siteLocale), 'en') ? 'English' : $siteLocale;
        }

        return [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce(self::PREVIEW_NONCE_ACTION),
            'challengeAction' => self::PREVIEW_CHALLENGE_ACTION,
            'verifyAction' => self::PREVIEW_VERIFY_ACTION,
            'siteLocale' => $siteLocale,
            'siteLocaleLabel' => $localeLabels[$siteLocale],
            'localeLabels' => $localeLabels,
            'accentChannel' => 'captcha',
            'bundles' => $bundles,
            'initial' => [
                'provider' => $settings['provider'],
                'builtin_mode' => $settings['builtin_mode'],
                'builtin_theme' => $settings['builtin_theme'],
                'builtin_accent' => $settings['builtin_accent'],
                'language' => $settings['language'],
                'turnstile_site_key' => $settings['turnstile_site_key'],
                'has_secret_key' => trim((string) $settings['turnstile_secret_key']) !== '',
                'turnstile_theme' => $settings['turnstile_theme'],
                'turnstile_size' => $settings['turnstile_size'],
            ],
        ];
    }

    public static function enqueueAdminAssets(string $hook): void
    {
        if (!function_exists('oyiso_is_settings_page_hook') || !oyiso_is_settings_page_hook($hook)) {
            return;
        }
        if (function_exists('oyiso_can_access_settings_page') && !oyiso_can_access_settings_page()) {
            return;
        }
        $maintStyle = dirname(__DIR__, 2) . '/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css';
        if (file_exists($maintStyle) && !wp_style_is('oyiso-wc-checkout-maintenance', 'enqueued')) {
            wp_enqueue_style(
                'oyiso-wc-checkout-maintenance',
                plugins_url('../../plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css', __FILE__),
                [],
                (string) filemtime($maintStyle)
            );
        }
        $baseUrl = plugin_dir_url(__FILE__) . 'assets/';
        $baseDir = __DIR__ . '/assets/';
        $cssVer = file_exists($baseDir . 'registration-captcha.css') ? (string) filemtime($baseDir . 'registration-captcha.css') : '2.0.0';
        wp_enqueue_style(self::ASSET_HANDLE, $baseUrl . 'registration-captcha.css', [], $cssVer);
    }

    public static function ajaxPreviewChallenge(): void
    {
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '权限不足'], 403);
        }
        check_ajax_referer(self::PREVIEW_NONCE_ACTION, 'nonce');
        $rawMode = is_string($_POST['mode'] ?? null) ? trim($_POST['mode']) : 'slider';
        $mode = in_array($rawMode, self::BUILTIN_MODES, true) ? $rawMode : 'slider';
        wp_send_json_success(self::issueChallenge('preview', $mode));
    }

    public static function ajaxPreviewVerify(): void
    {
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '权限不足'], 403);
        }
        check_ajax_referer(self::PREVIEW_NONCE_ACTION, 'nonce');
        $settings = self::getSettings();
        if (is_string($_POST['language'] ?? null) && isset(self::LANGUAGE_OPTIONS[trim($_POST['language'])])) {
            $settings['language'] = trim($_POST['language']);
        }
        $result = self::verifyBuiltin('preview', $_POST, $settings);
        if (is_wp_error($result)) {
            wp_send_json_error([
                'code' => $result->get_error_code(),
                'message' => $result->get_error_message(),
            ], 400);
        }
        wp_send_json_success([
            'verified' => true,
            'message' => self::translate('Verified', $settings),
        ]);
    }

    private static function isStoreApiCheckoutRequest(): bool
    {
        if (!defined('REST_REQUEST') || !REST_REQUEST) {
            return false;
        }
        $uri = is_string($_SERVER['REQUEST_URI'] ?? null) ? $_SERVER['REQUEST_URI'] : '';
        return str_contains($uri, '/wc/store/');
    }

    private static function isClassicCheckoutRequest(): bool
    {
        if (defined('WOOCOMMERCE_CHECKOUT') && WOOCOMMERCE_CHECKOUT) {
            return true;
        }
        if (isset($_POST['woocommerce-process-checkout-nonce']) || isset($_POST['_wpnonce']) && (($_GET['wc-ajax'] ?? '') === 'checkout')) {
            return true;
        }
        return false;
    }

    /** @param array<string, mixed> $settings */
    private static function enforceStoreApiRateLimit(WP_Error $errors, array $settings): WP_Error
    {
        if (empty($settings['wc_checkout_register']) || empty($settings['rate_limit_enabled'])) {
            return $errors;
        }
        if (isset(self::$verifiedInRequest['wc_checkout_register'])) {
            return $errors;
        }
        $rl = self::consumeRateLimitSlot($settings);
        if (is_wp_error($rl)) {
            foreach ($rl->get_error_codes() as $code) {
                $errors->add($code, $rl->get_error_message($code));
            }
            return $errors;
        }
        self::$verifiedInRequest['wc_checkout_register'] = true;
        return $errors;
    }

    /**
     * Handles WooCommerce `woocommerce_registration_errors` without colliding with classic checkout
     * account creation (`wc_checkout_register`), while still rate-limiting Store API checkouts.
     *
     * @param array<string, mixed> $settings
     */
    public static function validateWooCommerceRegistration(WP_Error $errors, array $settings): WP_Error
    {
        if (self::isStoreApiCheckoutRequest()) {
            return self::enforceStoreApiRateLimit($errors, $settings);
        }
        if (!empty(self::$verifiedInRequest['wc_checkout_register'])) {
            return $errors;
        }
        if (self::isClassicCheckoutRequest()) {
            // If checkout registration CAPTCHA is disabled, never hijack checkout with wc_register.
            if (empty($settings['wc_checkout_register'])) {
                return $errors;
            }
            return self::validateIntoError('wc_checkout_register', $errors, $settings);
        }
        return self::validateIntoError('wc_register', $errors, $settings);
    }

    private static function shouldSkipNonInteractiveRequest(): bool
    {
        if (defined('WP_CLI') && WP_CLI) {
            return true;
        }
        if ((defined('REST_REQUEST') && REST_REQUEST) || (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST)) {
            return true;
        }
        if (defined('DOING_CRON') && DOING_CRON) {
            return true;
        }
        return false;
    }

    /** @param array<string, mixed> $settings */
    private static function guardAuthenticate(
        WP_User|WP_Error|null|false $user,
        string $username,
        string $password,
        array $settings
    ): WP_User|WP_Error|null|false {
        if ($username === '' && $password === '') {
            return $user;
        }
        if (self::shouldSkipNonInteractiveRequest()) {
            return $user;
        }
        $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? ''));
        if ($method !== 'POST') {
            return $user;
        }
        // Only guard interactive web form logins (WP wp-login.php or WooCommerce login form).
        $isFormLogin = isset($_POST['wp-submit'])
            || isset($_POST['log'])
            || isset($_POST['woocommerce-login-nonce'])
            || isset($_POST['login']);
        if (!$isFormLogin) {
            return $user;
        }
        if (isset(self::$verifiedInRequest['wp_login'])) {
            return $user;
        }

        $result = self::verifySubmission('wp_login', $_POST, $settings);
        if (is_wp_error($result)) {
            return $result;
        }
        return $user;
    }

    /** @param array<string, mixed> $settings */
    private static function validateIntoError(string $scope, WP_Error $errors, array $settings): WP_Error
    {
        if (self::shouldSkipNonInteractiveRequest()) {
            return $errors;
        }
        $result = self::verifySubmission($scope, $_POST, $settings);
        if (is_wp_error($result)) {
            foreach ($result->get_error_codes() as $code) {
                $errors->add($code, $result->get_error_message($code));
            }
        }
        return $errors;
    }

    /**
     * Full server-side verification pipeline: honeypot/timing -> rate limit -> CAPTCHA provider.
     *
     * @param array<string, mixed> $post
     * @param array<string, mixed> $settings
     */
    public static function verifySubmission(string $scope, array $post, array $settings): true|WP_Error
    {
        if (!in_array($scope, self::SCOPES, true)) {
            return new WP_Error('oyiso_captcha_scope', self::translate('Invalid verification scope.', $settings));
        }
        if (isset(self::$verifiedInRequest[$scope])) {
            return true;
        }

        $provider = (string) ($settings['provider'] ?? 'builtin');
        if ($provider === 'turnstile' && !self::isTurnstileReady($settings)) {
            // Never lock out when Turnstile keys are incomplete; still run honeypot/rate-limit on registrations.
            if ($scope === 'wp_login') {
                return true;
            }
        }

        // 1. Honeypot & minimum submit time
        $hpResult = self::verifyHoneypot($scope, $post, $settings);
        if (is_wp_error($hpResult)) {
            return $hpResult;
        }

        // 2. Per-IP registration rate limit check (before consuming or issuing further work)
        $isRegistration = in_array($scope, self::REGISTRATION_SCOPES, true);
        if ($isRegistration && !empty($settings['rate_limit_enabled'])) {
            $rlCheck = self::checkRateLimit($settings);
            if (is_wp_error($rlCheck)) {
                return $rlCheck;
            }
        }

        // 3. Human challenge verification
        if ($provider === 'turnstile') {
            $captchaResult = self::verifyTurnstile($scope, $post, $settings);
        } else {
            $captchaResult = self::verifyBuiltin($scope, $post, $settings);
        }

        if (is_wp_error($captchaResult)) {
            return $captchaResult;
        }

        // 4. Atomically consume registration rate-limit slot after passing human verification
        if ($isRegistration && !empty($settings['rate_limit_enabled'])) {
            $slot = self::consumeRateLimitSlot($settings);
            if (is_wp_error($slot)) {
                return $slot;
            }
        }

        self::$verifiedInRequest[$scope] = true;
        return true;
    }

    /**
     * @param array<string, mixed> $post
     * @param array<string, mixed> $settings
     */
    public static function verifyHoneypot(string $scope, array $post, array $settings): true|WP_Error
    {
        if (empty($settings['honeypot_enabled'])) {
            return true;
        }

        $trap = trim((string) ($post['oyiso_hp_website'] ?? ''));
        if ($trap !== '') {
            return new WP_Error(
                'oyiso_captcha_honeypot',
                self::translate('Verification failed. Please refresh the page and try again.', $settings)
            );
        }

        $minSeconds = (int) ($settings['min_submit_seconds'] ?? 2);
        if ($scope === 'wp_login' || $minSeconds <= 0) {
            return true;
        }

        $rawTs = $post['oyiso_hp_ts'] ?? '';
        $sig = is_string($post['oyiso_hp_sig'] ?? null) ? trim($post['oyiso_hp_sig']) : '';
        if (!is_scalar($rawTs) || !ctype_digit((string) $rawTs) || $sig === '') {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        $ts = (int) $rawTs;
        $expectedSig = self::signTimestamp($scope, $ts);
        if (!hash_equals($expectedSig, $sig)) {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        $elapsed = time() - $ts;
        if ($elapsed < $minSeconds) {
            return new WP_Error(
                'oyiso_captcha_too_fast',
                self::translate('Submitted too quickly. Please wait a moment and try again.', $settings)
            );
        }
        if ($elapsed > self::TIMESTAMP_MAX_AGE) {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        return true;
    }

    public static function signTimestamp(string $scope, int $ts): string
    {
        return hash_hmac('sha256', $scope . '|' . $ts, wp_salt('nonce'));
    }

    private static function challengeSigningKey(): string
    {
        return hash('sha256', 'oyiso_captcha_v2|' . wp_salt('nonce') . '|' . wp_salt('auth'), true);
    }

    private static function base64UrlEncode(string $raw): string
    {
        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $encoded): ?string
    {
        if ($encoded === '' || !preg_match('/^[A-Za-z0-9_-]+$/', $encoded)) {
            return null;
        }
        $pad = strlen($encoded) % 4;
        if ($pad > 0) {
            $encoded .= str_repeat('=', 4 - $pad);
        }
        $decoded = base64_decode(strtr($encoded, '-_', '+/'), true);
        return is_string($decoded) ? $decoded : null;
    }

    /** @param array<string, mixed> $payload */
    private static function encodeChallengeToken(array $payload): string
    {
        $json = wp_json_encode($payload);
        if (!is_string($json) || $json === '') {
            return '';
        }
        $b64 = self::base64UrlEncode($json);
        $sig = self::base64UrlEncode(hash_hmac('sha256', $b64, self::challengeSigningKey(), true));
        return $b64 . '.' . $sig;
    }

    /** @return array<string, mixed>|null */
    private static function decodeChallengeToken(string $token): ?array
    {
        if ($token === '' || strlen($token) > 512) {
            return null;
        }
        $parts = explode('.', $token);
        if (count($parts) !== 2) {
            return null;
        }
        [$b64, $sig] = $parts;
        $expectedSig = self::base64UrlEncode(hash_hmac('sha256', $b64, self::challengeSigningKey(), true));
        if (!hash_equals($expectedSig, $sig)) {
            return null;
        }
        $raw = self::base64UrlDecode($b64);
        if ($raw === null) {
            return null;
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded) || (int) ($decoded['v'] ?? 0) !== 2) {
            return null;
        }
        return $decoded;
    }

    private static function consumeChallengeNonce(string $nonce, int $expiresAt): bool
    {
        global $wpdb;
        if (!preg_match('/^[a-f0-9]{16}$/', $nonce)) {
            return false;
        }
        if (!isset($wpdb) || !is_object($wpdb)) {
            return false;
        }
        $key = self::USED_PREFIX . $nonce;
        $inserted = $wpdb->query($wpdb->prepare(
            "INSERT IGNORE INTO %i (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
            $wpdb->options,
            $key,
            (string) max(time() + 60, $expiresAt)
        ));
        if ($inserted === 1) {
            if (!wp_next_scheduled(self::CLEANUP_HOOK)) {
                wp_schedule_single_event(time() + HOUR_IN_SECONDS, self::CLEANUP_HOOK);
            }
            return true;
        }
        return false;
    }

    /** @return array<string, mixed> */
    private static function createMathChallenge(string $scope, int $a, string $op, int $b): array
    {
        $answer = $op === '-' ? ($a - $b) : ($a + $b);
        $nonce = bin2hex(random_bytes(8));
        $ipHash = self::clientIpHash();
        $now = time();
        $answerHash = hash_hmac('sha256', $nonce . '|' . $answer, self::challengeSigningKey());
        $token = self::encodeChallengeToken([
            'v' => 2,
            'n' => $nonce,
            'sc' => $scope,
            'm' => 'math',
            'ah' => $answerHash,
            'iat' => $now,
            'ip' => $ipHash !== '' ? substr($ipHash, 0, 24) : '',
        ]);

        return [
            'id' => $token,
            'scope' => $scope,
            'mode' => 'math',
            'svg' => self::renderMathSvg($a, $op, $b),
            'ts' => $now,
            'sig' => self::signTimestamp($scope, $now),
        ];
    }

    /** @return array<string, mixed> */
    private static function createCodeChallenge(string $scope, string $code): array
    {
        $normalized = strtoupper(trim($code));
        $nonce = bin2hex(random_bytes(8));
        $ipHash = self::clientIpHash();
        $now = time();
        $answerHash = hash_hmac('sha256', $nonce . '|code|' . $normalized, self::challengeSigningKey());
        $token = self::encodeChallengeToken([
            'v' => 2,
            'n' => $nonce,
            'sc' => $scope,
            'm' => 'code',
            'ah' => $answerHash,
            'iat' => $now,
            'ip' => $ipHash !== '' ? substr($ipHash, 0, 24) : '',
        ]);

        return [
            'id' => $token,
            'scope' => $scope,
            'mode' => 'code',
            'svg' => self::renderCodeSvg($normalized),
            'ts' => $now,
            'sig' => self::signTimestamp($scope, $now),
        ];
    }

    /** @return array<string, mixed> */
    public static function issueChallenge(string $scope, string $mode = 'slider'): array
    {
        if ($scope !== 'preview' && !in_array($scope, self::SCOPES, true)) {
            $scope = 'wp_register';
        }
        if (!in_array($mode, self::BUILTIN_MODES, true)) {
            $mode = 'slider';
        }

        if ($mode === 'math') {
            $isAdd = random_int(0, 1) === 0;
            if ($isAdd) {
                $a = random_int(2, 15);
                $b = random_int(1, 14);
                $op = '+';
            } else {
                $a = random_int(8, 22);
                $b = random_int(1, $a - 1);
                $op = '-';
            }
            return self::createMathChallenge($scope, $a, $op, $b);
        }

        if ($mode === 'code') {
            $alphabet = self::CODE_ALPHABET;
            $maxIdx = strlen($alphabet) - 1;
            $code = '';
            for ($i = 0; $i < self::CODE_LENGTH; $i++) {
                $code .= $alphabet[random_int(0, $maxIdx)];
            }
            return self::createCodeChallenge($scope, $code);
        }

        $nonce = bin2hex(random_bytes(8));
        $ipHash = self::clientIpHash();
        $now = time();
        $salt = bin2hex(random_bytes(10));
        $token = self::encodeChallengeToken([
            'v' => 2,
            'n' => $nonce,
            'sc' => $scope,
            'm' => $mode,
            's' => $salt,
            'p' => self::POW_PREFIX,
            'iat' => $now,
            'ip' => $ipHash !== '' ? substr($ipHash, 0, 24) : '',
        ]);

        return [
            'id' => $token,
            'scope' => $scope,
            'mode' => $mode,
            'salt' => $salt,
            'prefix' => self::POW_PREFIX,
            'ts' => $now,
            'sig' => self::signTimestamp($scope, $now),
        ];
    }

    /**
     * @param array<string, mixed> $post
     * @param array<string, mixed> $settings
     */
    public static function verifyBuiltin(string $scope, array $post, array $settings): true|WP_Error
    {
        $id = is_string($post['oyiso_captcha_id'] ?? null) ? trim($post['oyiso_captcha_id']) : '';
        if ($id === '') {
            return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
        }

        $record = self::decodeChallengeToken($id);
        if (!is_array($record)) {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        $issuedAt = (int) ($record['iat'] ?? 0);
        if ($issuedAt <= 0 || (time() - $issuedAt) > self::CHALLENGE_TTL || $issuedAt > (time() + 60)) {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        $nonce = is_string($record['n'] ?? null) ? $record['n'] : '';
        // Strictly single-use & atomic: INSERT IGNORE prevents concurrent replay races.
        if (!self::consumeChallengeNonce($nonce, $issuedAt + self::CHALLENGE_TTL)) {
            return new WP_Error(
                'oyiso_captcha_expired',
                self::translate('Verification expired. Please refresh the page and try again.', $settings)
            );
        }

        if (($record['sc'] ?? '') !== $scope) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please try again.', $settings)
            );
        }

        $expectedIpHash = is_string($record['ip'] ?? null) ? $record['ip'] : '';
        $currentIpHash = self::clientIpHash();
        $currentIpPrefix = $currentIpHash !== '' ? substr($currentIpHash, 0, 24) : '';
        if ($expectedIpHash !== '' && $currentIpPrefix !== '' && !hash_equals($expectedIpHash, $currentIpPrefix)) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please try again.', $settings)
            );
        }

        $mode = (string) ($record['m'] ?? 'slider');
        if ($mode === 'math') {
            $answer = is_scalar($post['oyiso_captcha_answer'] ?? null)
                ? trim((string) $post['oyiso_captcha_answer'])
                : '';
            if ($answer === '') {
                return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
            }
            $expectedAnswerHash = is_string($record['ah'] ?? null) ? $record['ah'] : '';
            $submittedHash = hash_hmac('sha256', $nonce . '|' . $answer, self::challengeSigningKey());
            if (!preg_match('/^-?\d{1,4}$/', $answer) || $expectedAnswerHash === '' || !hash_equals($expectedAnswerHash, $submittedHash)) {
                return new WP_Error(
                    'oyiso_captcha_invalid',
                    self::translate('Incorrect verification answer. Please try again.', $settings)
                );
            }
            return true;
        }

        if ($mode === 'code') {
            $answer = is_scalar($post['oyiso_captcha_answer'] ?? null)
                ? strtoupper(trim((string) $post['oyiso_captcha_answer']))
                : '';
            if ($answer === '') {
                return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
            }
            $expectedAnswerHash = is_string($record['ah'] ?? null) ? $record['ah'] : '';
            $submittedHash = hash_hmac('sha256', $nonce . '|code|' . $answer, self::challengeSigningKey());
            if (!preg_match('/^[A-Z0-9]{4,8}$/', $answer) || $expectedAnswerHash === '' || !hash_equals($expectedAnswerHash, $submittedHash)) {
                return new WP_Error(
                    'oyiso_captcha_invalid',
                    self::translate('Incorrect verification code. Please try again.', $settings)
                );
            }
            return true;
        }

        if ($mode === 'click') {
            $pow = is_scalar($post['oyiso_captcha_pow'] ?? null) ? trim((string) $post['oyiso_captcha_pow']) : '';
            $duration = is_numeric($post['oyiso_captcha_duration'] ?? null) ? (int) $post['oyiso_captcha_duration'] : 0;

            if ($pow === '' || strlen($pow) > 64) {
                return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
            }
            if ($duration < 100 || $duration > 600000) {
                return new WP_Error(
                    'oyiso_captcha_invalid',
                    self::translate('Human verification failed. Please click to verify again.', $settings)
                );
            }

            $salt = (string) ($record['s'] ?? '');
            $prefix = (string) ($record['p'] ?? self::POW_PREFIX);
            $digest = hash('sha256', $salt . ':' . $pow);
            if ($salt === '' || !str_starts_with($digest, $prefix)) {
                return new WP_Error(
                    'oyiso_captcha_invalid',
                    self::translate('Human verification failed. Please click to verify again.', $settings)
                );
            }

            return true;
        }

        // Built-in slider: verify proof-of-work digest + plausible drag/keyboard telemetry
        $pow = is_scalar($post['oyiso_captcha_pow'] ?? null) ? trim((string) $post['oyiso_captcha_pow']) : '';
        $duration = is_numeric($post['oyiso_captcha_duration'] ?? null) ? (int) $post['oyiso_captcha_duration'] : 0;
        $moves = is_numeric($post['oyiso_captcha_moves'] ?? null) ? (int) $post['oyiso_captcha_moves'] : 0;

        if ($pow === '' || strlen($pow) > 64) {
            return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
        }
        if ($duration < 120 || $duration > 600000 || $moves < 2) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please slide to verify again.', $settings)
            );
        }

        $salt = (string) ($record['s'] ?? '');
        $prefix = (string) ($record['p'] ?? self::POW_PREFIX);
        $digest = hash('sha256', $salt . ':' . $pow);
        if ($salt === '' || !str_starts_with($digest, $prefix)) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please slide to verify again.', $settings)
            );
        }

        return true;
    }

    /**
     * @param array<string, mixed> $post
     * @param array<string, mixed> $settings
     */
    public static function verifyTurnstile(string $scope, array $post, array $settings): true|WP_Error
    {
        if (!self::isTurnstileReady($settings)) {
            return true;
        }

        $token = is_string($post['cf-turnstile-response'] ?? null) ? trim($post['cf-turnstile-response']) : '';
        if ($token === '' || strlen($token) > 4096) {
            return new WP_Error('oyiso_captcha_missing', self::translate('Please complete the human verification.', $settings));
        }

        $secret = trim((string) $settings['turnstile_secret_key']);
        $remoteIp = self::clientIp();

        $override = apply_filters('oyiso_turnstile_verify_response', null, $token, $settings, $scope);
        if ($override !== null) {
            $response = $override;
        } else {
            $body = [
                'secret' => $secret,
                'response' => $token,
            ];
            if ($remoteIp !== '') {
                $body['remoteip'] = $remoteIp;
            }
            $response = wp_remote_post(self::TURNSTILE_VERIFY_URL, [
                'body' => $body,
                'timeout' => 8,
            ]);
        }

        if (is_wp_error($response)) {
            if (!empty($settings['turnstile_fail_open'])) {
                return true;
            }
            return new WP_Error(
                'oyiso_captcha_unavailable',
                self::translate('Verification service unavailable. Please try again later.', $settings)
            );
        }

        $code = (int) wp_remote_retrieve_response_code($response);
        $rawBody = wp_remote_retrieve_body($response);
        $decoded = is_string($rawBody) ? json_decode($rawBody, true) : null;

        if ($code < 200 || $code >= 300 || !is_array($decoded)) {
            if (!empty($settings['turnstile_fail_open'])) {
                return true;
            }
            return new WP_Error(
                'oyiso_captcha_unavailable',
                self::translate('Verification service unavailable. Please try again later.', $settings)
            );
        }

        if (empty($decoded['success'])) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please try again.', $settings)
            );
        }

        $siteHost = strtolower((string) wp_parse_url(home_url(), PHP_URL_HOST));
        $respHost = isset($decoded['hostname']) && is_string($decoded['hostname']) ? strtolower(trim($decoded['hostname'])) : '';
        if ($siteHost !== '' && ($respHost === '' || !hash_equals($siteHost, $respHost))) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please try again.', $settings)
            );
        }

        $respAction = isset($decoded['action']) && is_string($decoded['action']) ? trim($decoded['action']) : '';
        if ($respAction === '' || !hash_equals($scope, $respAction)) {
            return new WP_Error(
                'oyiso_captcha_invalid',
                self::translate('Human verification failed. Please try again.', $settings)
            );
        }

        return true;
    }

    /** @param array<string, mixed> $settings */
    public static function checkRateLimit(array $settings): true|WP_Error
    {
        $key = self::rateLimitKey();
        if ($key === null) {
            return true;
        }
        $max = max(1, (int) ($settings['rate_limit_max'] ?? 5));
        $now = time();
        $raw = self::readRateRecord($key);
        [$expires, $count] = self::parseRateRecord($raw, $now);

        if ($expires > $now && $count >= $max) {
            return new WP_Error(
                'oyiso_reg_rate_limited',
                self::translate('Too many registration attempts. Please try again later.', $settings)
            );
        }

        return true;
    }

    /**
     * Atomically checks and increments a fixed-window IP counter using CAS on wp_options.
     */
    private static function consumeCounterSlot(string $key, int $max, int $windowSeconds): bool
    {
        global $wpdb;
        if ($key === '' || $max < 1 || !isset($wpdb) || !is_object($wpdb)) {
            return true;
        }

        for ($retry = 0; $retry < 8; $retry++) {
            $now = time();
            $previous = self::readRateRecord($key);
            [$expires, $count] = self::parseRateRecord($previous, $now);
            if ($expires <= $now) {
                $expires = $now + $windowSeconds;
                $count = 0;
            }
            if ($count >= $max) {
                return false;
            }
            $count++;
            $next = $expires . ':' . $count;

            $updated = $previous === null
                ? $wpdb->query($wpdb->prepare(
                    "INSERT IGNORE INTO %i (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
                    $wpdb->options,
                    $key,
                    $next
                ))
                : $wpdb->query($wpdb->prepare(
                    'UPDATE %i SET option_value = %s WHERE option_name = %s AND option_value = %s',
                    $wpdb->options,
                    $next,
                    $key,
                    $previous
                ));

            if ($updated === 1) {
                if (!wp_next_scheduled(self::CLEANUP_HOOK)) {
                    wp_schedule_single_event($now + HOUR_IN_SECONDS, self::CLEANUP_HOOK);
                }
                return true;
            }
            if ($updated === false) {
                return true;
            }
        }
        return false;
    }

    /** @param array<string, mixed> $settings */
    public static function consumeRateLimitSlot(array $settings): true|WP_Error
    {
        $key = self::rateLimitKey();
        if ($key === null) {
            return true;
        }
        $max = max(1, (int) ($settings['rate_limit_max'] ?? 5));
        $windowSeconds = max(300, (int) ($settings['rate_limit_window_minutes'] ?? 60) * 60);
        if (!self::consumeCounterSlot($key, $max, $windowSeconds)) {
            return new WP_Error(
                'oyiso_reg_rate_limited',
                self::translate('Too many registration attempts. Please try again later.', $settings)
            );
        }
        return true;
    }

    /** @param array<string, mixed> $settings */
    public static function recordRateLimitHit(array $settings): void
    {
        self::consumeRateLimitSlot($settings);
    }

    public static function cleanupRateLimits(): void
    {
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb)) {
            return;
        }
        $now = time();
        foreach ([self::RATE_PREFIX, self::REFRESH_RATE_PREFIX] as $prefix) {
            $pattern = $wpdb->esc_like($prefix) . '%';
            $wpdb->query($wpdb->prepare(
                "DELETE FROM %i WHERE option_name LIKE %s AND CAST(SUBSTRING_INDEX(option_value, ':', 1) AS UNSIGNED) <= %d",
                $wpdb->options,
                $pattern,
                $now
            ));
        }
        $usedPattern = $wpdb->esc_like(self::USED_PREFIX) . '%';
        $wpdb->query($wpdb->prepare(
            "DELETE FROM %i WHERE option_name LIKE %s AND CAST(option_value AS UNSIGNED) <= %d",
            $wpdb->options,
            $usedPattern,
            $now
        ));

        $hasRemaining = false;
        foreach ([self::RATE_PREFIX, self::REFRESH_RATE_PREFIX, self::USED_PREFIX] as $prefix) {
            $found = $wpdb->get_var($wpdb->prepare(
                'SELECT 1 FROM %i WHERE option_name LIKE %s LIMIT 1',
                $wpdb->options,
                $wpdb->esc_like($prefix) . '%'
            ));
            if ($found !== null) {
                $hasRemaining = true;
                break;
            }
        }
        if ($hasRemaining && function_exists('wp_next_scheduled') && function_exists('wp_schedule_single_event') && !wp_next_scheduled(self::CLEANUP_HOOK)) {
            wp_schedule_single_event($now + HOUR_IN_SECONDS, self::CLEANUP_HOOK);
        }
    }

    private static function readRateRecord(string $key): ?string
    {
        global $wpdb;
        if (!isset($wpdb) || !is_object($wpdb)) {
            return null;
        }
        $val = $wpdb->get_var($wpdb->prepare(
            'SELECT option_value FROM %i WHERE option_name = %s',
            $wpdb->options,
            $key
        ));
        return is_string($val) ? $val : null;
    }

    /** @return array{0: int, 1: int} */
    private static function parseRateRecord(?string $raw, int $now): array
    {
        if ($raw !== null && preg_match('/^(\d+):(\d+)$/D', $raw, $m)) {
            $expires = (int) $m[1];
            $count = (int) $m[2];
            if ($expires > $now) {
                return [$expires, $count];
            }
        }
        return [0, 0];
    }

    private static function clientIp(): string
    {
        if (class_exists('Oyiso_General_Settings')) {
            return Oyiso_General_Settings::getClientIp();
        }
        $ip = $_SERVER['REMOTE_ADDR'] ?? '';
        if (!is_string($ip) || !filter_var($ip, FILTER_VALIDATE_IP)) {
            return '';
        }
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return $ip;
        }
        if (strlen($packed) === 16 && substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
            $packed = substr($packed, 12);
        }
        $normalized = @inet_ntop($packed);
        return is_string($normalized) ? $normalized : $ip;
    }

    private static function clientIpHash(): string
    {
        $ip = self::clientIp();
        if ($ip === '') {
            return '';
        }
        return hash_hmac('sha256', $ip, wp_salt('auth'));
    }

    private static function rateLimitKey(): ?string
    {
        $hash = self::clientIpHash();
        return $hash !== '' ? self::RATE_PREFIX . substr($hash, 0, 48) : null;
    }

    private static function refreshRateLimitKey(): ?string
    {
        $hash = self::clientIpHash();
        return $hash !== '' ? self::REFRESH_RATE_PREFIX . substr($hash, 0, 48) : null;
    }

    /** @return array<string, string> Normalized 8x12 vector stroke paths for digits & operators. */
    private static function mathGlyphPaths(): array
    {
        return [
            '0' => 'M4 1 C1.2 1 0.8 3.5 0.8 6 C0.8 8.5 1.2 11 4 11 C6.8 11 7.2 8.5 7.2 6 C7.2 3.5 6.8 1 4 1 Z',
            '1' => 'M2.2 3 L4.4 1 L4.4 11 M2 11 L6.6 11',
            '2' => 'M1.2 3.2 C1.4 1.2 6.8 0.8 6.8 3.4 C6.8 5.6 1.2 8.4 1.2 11 L7 11',
            '3' => 'M1.4 2.4 C2 0.9 6.6 1 6.6 3.5 C6.6 5.2 4.8 5.8 3.2 5.9 C5.2 6.1 7 7 7 8.8 C7 11.1 2 11.4 1.2 9.4',
            '4' => 'M5.8 11 L5.8 1 L1 7.8 L7.4 7.8',
            '5' => 'M6.6 1.2 L1.8 1.2 L1.4 5.4 C2.8 4.4 6.8 4.8 6.8 8.2 C6.8 11 2.2 11.5 1.2 9.5',
            '6' => 'M6.4 2.2 C5 0.8 1.2 1.8 1.2 6.6 C1.2 10.6 6.8 11.4 6.8 8 C6.8 5.4 2.4 5 1.4 7.2',
            '7' => 'M1.2 1.2 L7 1.2 L3 11',
            '8' => 'M4 5.8 C1.6 5.4 1.4 1.2 4 1.2 C6.6 1.2 6.4 5.4 4 5.8 C1.2 6.2 1 11 4 11 C7 11 6.8 6.2 4 5.8 Z',
            '9' => 'M1.6 9.8 C3 11.2 6.8 10.2 6.8 5.4 C6.8 1.4 1.2 0.8 1.2 4 C1.2 6.6 5.6 6.8 6.6 4.8',
            '+' => 'M4 2.5 L4 9.5 M0.6 6 L7.4 6',
            '-' => 'M1 6 L7 6',
            '=' => 'M0.8 4.2 L7.2 4.2 M0.8 7.8 L7.2 7.8',
            '?' => 'M1.6 3.2 C1.8 1 6.6 0.9 6.6 3.4 C6.6 5.2 4.1 5.6 4.1 7.6 M4.1 10.6 L4.1 10.8',
        ];
    }

    public static function renderMathSvg(int $a, string $op, int $b): string
    {
        $chars = str_split($a . ' ' . $op . ' ' . $b . ' = ?');
        $glyphs = self::mathGlyphPaths();
        $width = 136;
        $height = 38;
        $x = 10;
        $glyphNodes = '';
        foreach ($chars as $ch) {
            if ($ch === ' ') {
                $x += 5;
                continue;
            }
            $pathData = $glyphs[$ch] ?? null;
            if ($pathData === null) {
                continue;
            }
            $rot = random_int(-11, 11);
            $dx = random_int(-1, 1);
            $dy = random_int(-2, 2);
            $scaleX = round(1.0 + (random_int(-6, 6) / 100), 2);
            $scaleY = round(1.0 + (random_int(-6, 6) / 100), 2);
            $gx = $x + $dx;
            $gy = 13 + $dy;
            $glyphNodes .= sprintf(
                '<g transform="translate(%d %d) rotate(%d 4 6) scale(%.2F %.2F)"><path d="%s" class="oyiso-captcha-svg-glyph" /></g>',
                $gx,
                $gy,
                $rot,
                $scaleX,
                $scaleY,
                $pathData
            );
            $x += 12;
        }

        $y1 = random_int(8, 30);
        $y2 = random_int(8, 30);
        $y3 = random_int(6, 32);
        $y4 = random_int(6, 32);

        return sprintf(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" class="oyiso-captcha-math-svg" role="img" aria-label="%s">'
            . '<path d="M4 %d Q 68 %d 132 %d" class="oyiso-captcha-svg-noise" fill="none" />'
            . '<path d="M8 %d Q 68 %d 128 %d" class="oyiso-captcha-svg-noise" fill="none" />'
            . '%s</svg>',
            $width,
            $height,
            $width,
            $height,
            esc_attr('Human Verification'),
            $y1,
            $y3,
            $y2,
            $y4,
            $y1,
            $y3,
            $glyphNodes
        );
    }

    /** @return array<string, string> Normalized 8x12 vector stroke paths for alphanumeric verification codes. */
    private static function codeGlyphPaths(): array
    {
        return self::mathGlyphPaths() + [
            'A' => 'M1 11 L4 1 L7 11 M2.1 7.6 L5.9 7.6',
            'B' => 'M1.4 11 L1.4 1 L4.8 1 C6.7 1 6.8 5.4 4.6 5.8 L1.4 5.8 M4.8 5.8 C7.1 6 7.1 11 4.8 11 L1.4 11',
            'C' => 'M6.8 2.8 C5.6 0.9 1.2 1.2 1.2 6 C1.2 10.8 5.6 11.1 6.8 9.2',
            'D' => 'M1.4 11 L1.4 1 L4.2 1 C7.2 1 7.2 11 4.2 11 L1.4 11',
            'E' => 'M6.8 1.2 L1.6 1.2 L1.6 10.8 L6.8 10.8 M1.6 5.9 L5.8 5.9',
            'F' => 'M6.8 1.2 L1.6 1.2 L1.6 11 M1.6 6 L5.8 6',
            'G' => 'M6.8 2.8 C5.6 0.9 1.2 1.2 1.2 6 C1.2 10.8 5.6 11.2 6.8 9.2 L6.8 6.2 L4.2 6.2',
            'H' => 'M1.4 1 L1.4 11 M6.6 1 L6.6 11 M1.4 5.9 L6.6 5.9',
            'J' => 'M6.2 1 L6.2 8.2 C6.2 11.1 2.2 11.4 1.2 9',
            'K' => 'M1.4 1 L1.4 11 M6.8 1 L1.8 6.2 L7 11',
            'M' => 'M1 11 L1 1 L4 6.8 L7 1 L7 11',
            'N' => 'M1.3 11 L1.3 1 L6.7 11 L6.7 1',
            'P' => 'M1.5 11 L1.5 1 L4.9 1 C7.2 1 7.2 6.4 4.9 6.4 L1.5 6.4',
            'Q' => 'M4 1 C1.2 1 1 3.6 1 6 C1 8.4 1.2 11 4 11 C6.8 11 7 8.4 7 6 C7 3.6 6.8 1 4 1 Z M4.9 8.5 L7.3 11.2',
            'R' => 'M1.5 11 L1.5 1 L4.9 1 C7.1 1 7.1 6.1 4.9 6.1 L1.5 6.1 M4.4 6.1 L7 11',
            'S' => 'M6.6 2.6 C5.8 0.9 1.4 0.9 1.4 3.4 C1.4 5.7 6.8 5.7 6.8 8.4 C6.8 11.1 2.2 11.3 1.2 9.4',
            'T' => 'M0.8 1.2 L7.2 1.2 M4 1.2 L4 11',
            'U' => 'M1.4 1 L1.4 7.8 C1.4 11.2 6.6 11.2 6.6 7.8 L6.6 1',
            'V' => 'M1 1 L4 11 L7 1',
            'W' => 'M0.6 1 L2.2 11 L4 5 L5.8 11 L7.4 1',
            'X' => 'M1.2 1 L6.8 11 M6.8 1 L1.2 11',
            'Y' => 'M1 1 L4 5.8 L7 1 M4 5.8 L4 11',
            'Z' => 'M1.2 1.2 L6.8 1.2 L1.2 10.8 L6.8 10.8',
        ];
    }

    public static function renderCodeSvg(string $code): string
    {
        $chars = str_split(strtoupper(trim($code)));
        $glyphs = self::codeGlyphPaths();
        $width = 136;
        $height = 38;
        $count = max(1, count($chars));
        $step = (int) floor(($width - 24) / $count);
        $x = 16;
        $glyphNodes = '';
        foreach ($chars as $ch) {
            $pathData = $glyphs[$ch] ?? null;
            if ($pathData === null) {
                continue;
            }
            $rot = random_int(-14, 14);
            $dx = random_int(-2, 2);
            $dy = random_int(-3, 3);
            $scaleX = round(1.18 + (random_int(-6, 8) / 100), 2);
            $scaleY = round(1.18 + (random_int(-6, 8) / 100), 2);
            $gx = $x + $dx;
            $gy = 12 + $dy;
            $glyphNodes .= sprintf(
                '<g transform="translate(%d %d) rotate(%d 4 6) scale(%.2F %.2F)"><path d="%s" class="oyiso-captcha-svg-glyph" /></g>',
                $gx,
                $gy,
                $rot,
                $scaleX,
                $scaleY,
                $pathData
            );
            $x += $step;
        }

        $y1 = random_int(7, 31);
        $y2 = random_int(7, 31);
        $y3 = random_int(5, 33);
        $y4 = random_int(5, 33);
        $dots = '';
        for ($d = 0; $d < 5; $d++) {
            $dots .= sprintf(
                '<circle cx="%d" cy="%d" r="1.15" class="oyiso-captcha-svg-dot" />',
                random_int(10, $width - 10),
                random_int(6, $height - 6)
            );
        }

        return sprintf(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" class="oyiso-captcha-math-svg oyiso-captcha-code-svg" role="img" aria-label="%s">'
            . '<path d="M4 %d Q 68 %d 132 %d" class="oyiso-captcha-svg-noise" fill="none" />'
            . '<path d="M8 %d Q 68 %d 128 %d" class="oyiso-captcha-svg-noise" fill="none" />'
            . '%s%s</svg>',
            $width,
            $height,
            $width,
            $height,
            esc_attr('Human Verification'),
            $y1,
            $y3,
            $y2,
            $y4,
            $y1,
            $y3,
            $dots,
            $glyphNodes
        );
    }

    public static function ajaxRefresh(): void
    {
        $options = get_option('oyiso', []);
        $settings = self::getSettings(is_array($options) ? $options : []);
        if (!is_array($options) || empty($options[self::OPTION_ENABLED])) {
            wp_send_json_error(['message' => self::translate('Verification is disabled.', $settings)], 403);
        }
        if (($settings['provider'] ?? 'builtin') !== 'builtin') {
            wp_send_json_error(['message' => self::translate('Verification is disabled.', $settings)], 403);
        }

        $refreshKey = self::refreshRateLimitKey();
        if ($refreshKey !== null && !self::consumeCounterSlot($refreshKey, self::REFRESH_RATE_MAX, self::REFRESH_RATE_WINDOW)) {
            wp_send_json_error(['message' => self::translate('Too many registration attempts. Please try again later.', $settings)], 429);
        }

        $scope = is_string($_POST['scope'] ?? null) ? trim($_POST['scope']) : 'wp_register';
        if (!in_array($scope, self::SCOPES, true)) {
            $scope = 'wp_register';
        }
        $rawMode = (string) ($settings['builtin_mode'] ?? 'slider');
        $mode = in_array($rawMode, self::BUILTIN_MODES, true) ? $rawMode : 'slider';
        $challenge = self::issueChallenge($scope, $mode);

        wp_send_json_success($challenge);
    }

    /** @param array<string, mixed> $settings */
    public static function renderField(string $scope, array $settings): void
    {
        self::enqueueRuntimeAssets($settings);

        $provider = (string) ($settings['provider'] ?? 'builtin');
        $useTurnstile = $provider === 'turnstile' && self::isTurnstileReady($settings);
        $theme = $useTurnstile
            ? (string) ($settings['turnstile_theme'] ?? 'auto')
            : (string) ($settings['builtin_theme'] ?? 'light');
        $now = time();
        $sig = self::signTimestamp($scope, $now);
        $accentStyle = !$useTurnstile && $provider === 'builtin'
            ? ' style="' . esc_attr(self::buildAccentStyleVars((string) ($settings['builtin_accent'] ?? self::defaultBuiltinAccent()))) . '"'
            : '';

        echo '<div class="oyiso-captcha-field" data-oyiso-captcha-scope="' . esc_attr($scope) . '" data-oyiso-captcha-provider="' . esc_attr($useTurnstile ? 'turnstile' : 'builtin') . '" data-oyiso-captcha-theme="' . esc_attr($theme) . '"' . $accentStyle . '>';

        // Honeypot + signed render timestamp
        if (!empty($settings['honeypot_enabled'])) {
            echo '<div class="oyiso-captcha-hp" aria-hidden="true">';
            echo '<label for="oyiso_hp_' . esc_attr($scope) . '">Website</label>';
            echo '<input type="text" id="oyiso_hp_' . esc_attr($scope) . '" name="oyiso_hp_website" value="" autocomplete="new-password" tabindex="-1" />';
            echo '</div>';
            echo '<input type="hidden" name="oyiso_hp_ts" value="' . esc_attr((string) $now) . '" data-oyiso-hp-ts="" />';
            echo '<input type="hidden" name="oyiso_hp_sig" value="' . esc_attr($sig) . '" data-oyiso-hp-sig="" />';
        }

        if ($useTurnstile) {
            printf(
                '<div class="oyiso-turnstile-slot" data-sitekey="%s" data-theme="%s" data-size="%s" data-language="%s" data-action="%s"></div>',
                esc_attr((string) $settings['turnstile_site_key']),
                esc_attr((string) ($settings['turnstile_theme'] ?? 'auto')),
                esc_attr((string) ($settings['turnstile_size'] ?? 'normal')),
                esc_attr(self::resolveTurnstileLanguage($settings)),
                esc_attr($scope)
            );
            echo '<noscript><p class="oyiso-captcha-noscript">' . esc_html(self::translate('Please enable JavaScript to complete human verification.', $settings)) . '</p></noscript>';
            echo '</div>';
            return;
        }

        if ($provider === 'turnstile') {
            // Turnstile selected without keys: skip widget so forms stay usable.
            echo '</div>';
            return;
        }

        $rawMode = (string) ($settings['builtin_mode'] ?? 'slider');
        $mode = in_array($rawMode, self::BUILTIN_MODES, true) ? $rawMode : 'slider';
        $challenge = self::issueChallenge($scope, $mode);

        if ($mode === 'click') {
            echo '<div class="oyiso-captcha-box oyiso-captcha-click" data-oyiso-captcha-mode="click" data-state="idle" data-salt="' . esc_attr((string) $challenge['salt']) . '" data-prefix="' . esc_attr((string) $challenge['prefix']) . '">';
            echo '<input type="hidden" name="oyiso_captcha_id" value="' . esc_attr((string) $challenge['id']) . '" data-oyiso-captcha-id="" />';
            echo '<input type="hidden" name="oyiso_captcha_pow" value="" data-oyiso-captcha-pow="" />';
            echo '<input type="hidden" name="oyiso_captcha_duration" value="" data-oyiso-captcha-duration="" />';
            echo '<button type="button" class="oyiso-captcha-click-btn" data-oyiso-captcha-click="" role="checkbox" aria-checked="false" aria-label="' . esc_attr(self::translate('Click to verify', $settings)) . '">';
            echo '<span class="oyiso-captcha-click-check" aria-hidden="true">';
            echo '<svg class="oyiso-captcha-click-spinner" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';
            echo '<svg class="oyiso-captcha-click-tick" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
            echo '</span>';
            echo '<span class="oyiso-captcha-click-label" data-oyiso-captcha-prompt="" aria-live="polite">' . esc_html(self::translate('Click to verify', $settings)) . '</span>';
            echo '<span class="oyiso-captcha-click-shield" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg></span>';
            echo '</button>';
            echo '<noscript><p class="oyiso-captcha-noscript">' . esc_html(self::translate('Please enable JavaScript to complete human verification.', $settings)) . '</p></noscript>';
            echo '</div>';
            echo '</div>';
            return;
        }

        if ($mode === 'code') {
            echo '<div class="oyiso-captcha-box oyiso-captcha-math oyiso-captcha-code" data-oyiso-captcha-mode="code">';
            echo '<input type="hidden" name="oyiso_captcha_id" value="' . esc_attr((string) $challenge['id']) . '" data-oyiso-captcha-id="" />';
            echo '<div class="oyiso-captcha-math-top">';
            echo '<span class="oyiso-captcha-math-label">' . esc_html(self::translate('Human Verification', $settings)) . '</span>';
            echo '<button type="button" class="oyiso-captcha-refresh" data-oyiso-captcha-refresh="" aria-label="' . esc_attr(self::translate('Refresh verification', $settings)) . '">';
            echo '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
            echo '</button>';
            echo '</div>';
            echo '<div class="oyiso-captcha-math-row">';
            echo '<div class="oyiso-captcha-math-visual oyiso-captcha-code-visual" data-oyiso-captcha-svg="" data-oyiso-captcha-refresh-visual="" title="' . esc_attr(self::translate('Refresh verification', $settings)) . '">' . $challenge['svg'] . '</div>';
            echo '<input type="text" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" class="oyiso-captcha-math-input oyiso-captcha-code-input" name="oyiso_captcha_answer" placeholder="' . esc_attr(self::translate('Code', $settings)) . '" aria-label="' . esc_attr(self::translate('Enter the code', $settings)) . '" required />';
            echo '</div>';
            echo '</div>';
            echo '</div>';
            return;
        }

        if ($mode === 'math') {
            echo '<div class="oyiso-captcha-box oyiso-captcha-math" data-oyiso-captcha-mode="math">';
            echo '<input type="hidden" name="oyiso_captcha_id" value="' . esc_attr((string) $challenge['id']) . '" data-oyiso-captcha-id="" />';
            echo '<div class="oyiso-captcha-math-top">';
            echo '<span class="oyiso-captcha-math-label">' . esc_html(self::translate('Human Verification', $settings)) . '</span>';
            echo '<button type="button" class="oyiso-captcha-refresh" data-oyiso-captcha-refresh="" aria-label="' . esc_attr(self::translate('Refresh verification', $settings)) . '">';
            echo '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
            echo '</button>';
            echo '</div>';
            echo '<div class="oyiso-captcha-math-row">';
            echo '<div class="oyiso-captcha-math-visual" data-oyiso-captcha-svg="">' . $challenge['svg'] . '</div>';
            echo '<input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="oyiso-captcha-math-input" name="oyiso_captcha_answer" placeholder="' . esc_attr(self::translate('Answer', $settings)) . '" aria-label="' . esc_attr(self::translate('Enter the result', $settings)) . '" required />';
            echo '</div>';
            echo '</div>';
            echo '</div>';
            return;
        }

        // Built-in interactive slider challenge
        echo '<div class="oyiso-captcha-box oyiso-captcha-slider" data-oyiso-captcha-mode="slider" data-state="idle" data-salt="' . esc_attr((string) $challenge['salt']) . '" data-prefix="' . esc_attr((string) $challenge['prefix']) . '">';
        echo '<input type="hidden" name="oyiso_captcha_id" value="' . esc_attr((string) $challenge['id']) . '" data-oyiso-captcha-id="" />';
        echo '<input type="hidden" name="oyiso_captcha_pow" value="" data-oyiso-captcha-pow="" />';
        echo '<input type="hidden" name="oyiso_captcha_duration" value="" data-oyiso-captcha-duration="" />';
        echo '<input type="hidden" name="oyiso_captcha_moves" value="" data-oyiso-captcha-moves="" />';
        echo '<div class="oyiso-captcha-track" data-oyiso-captcha-track="">';
        echo '<div class="oyiso-captcha-fill" data-oyiso-captcha-fill=""></div>';
        echo '<span class="oyiso-captcha-prompt" data-oyiso-captcha-prompt="" aria-live="polite">' . esc_html(self::translate('Slide right to verify', $settings)) . '</span>';
        echo '<button type="button" class="oyiso-captcha-handle" data-oyiso-captcha-handle="" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="' . esc_attr(self::translate('Slide right to verify', $settings)) . '">';
        echo '<svg class="oyiso-captcha-icon-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
        echo '<svg class="oyiso-captcha-icon-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
        echo '</button>';
        echo '</div>';
        echo '<noscript><p class="oyiso-captcha-noscript">' . esc_html(self::translate('Please enable JavaScript to complete human verification.', $settings)) . '</p></noscript>';
        echo '</div>';
        echo '</div>';
    }

    /** @param array<string, mixed> $settings */
    private static function enqueueLoginAssets(array $settings): void
    {
        $action = is_string($_REQUEST['action'] ?? null) ? $_REQUEST['action'] : 'login';
        $needed = ($action === 'register' && !empty($settings['wp_register']))
            || (($action === 'lostpassword' || $action === 'retrievepassword') && !empty($settings['lost_password']))
            || (($action === 'login' || $action === '') && !empty($settings['wp_login']));

        if ($needed) {
            self::enqueueRuntimeAssets($settings);
        }
    }

    /** @param array<string, mixed> $settings */
    private static function enqueueStorefrontAssets(array $settings): void
    {
        $isAccount = function_exists('is_account_page') && is_account_page();
        $isCheckout = function_exists('is_checkout') && is_checkout();
        $needed = ($isAccount && (!empty($settings['wc_register']) || !empty($settings['wp_login']) || !empty($settings['lost_password'])))
            || ($isCheckout && !is_user_logged_in() && !empty($settings['wc_checkout_register']));

        if (!$needed && is_singular()) {
            $post = get_post();
            if ($post && is_string($post->post_content)) {
                if (str_contains($post->post_content, 'woocommerce_my_account') || str_contains($post->post_content, 'woocommerce_checkout')) {
                    $needed = true;
                }
            }
        }

        if ($needed) {
            self::enqueueRuntimeAssets($settings);
        }
    }

    /** @param array<string, mixed> $settings */
    private static function enqueueRuntimeAssets(array $settings): void
    {
        if (!self::$assetsEnqueued) {
            self::$assetsEnqueued = true;
            $baseUrl = plugin_dir_url(__FILE__) . 'assets/';
            $baseDir = __DIR__ . '/assets/';

            $cssVer = file_exists($baseDir . 'registration-captcha.css') ? (string) filemtime($baseDir . 'registration-captcha.css') : '2.0.0';
            $jsVer = file_exists($baseDir . 'registration-captcha.js') ? (string) filemtime($baseDir . 'registration-captcha.js') : '2.0.0';

            wp_enqueue_style(self::ASSET_HANDLE, $baseUrl . 'registration-captcha.css', [], $cssVer);
            wp_enqueue_script(self::ASSET_HANDLE, $baseUrl . 'registration-captcha.js', [], $jsVer, true);
            wp_localize_script(self::ASSET_HANDLE, 'oyisoRegCaptcha', [
                'ajaxUrl' => admin_url('admin-ajax.php'),
                'refreshAction' => self::REFRESH_ACTION,
                'i18n' => [
                    'clickPrompt' => self::translate('Click to verify', $settings),
                    'slidePrompt' => self::translate('Slide right to verify', $settings),
                    'verifying' => self::translate('Verifying…', $settings),
                    'verified' => self::translate('Verified', $settings),
                    'failed' => self::translate('Verification failed, try again', $settings),
                    'completeFirst' => self::translate('Please complete the human verification.', $settings),
                ],
            ]);
        }

        if (self::isTurnstileReady($settings) && !self::$turnstileScriptQueued) {
            self::$turnstileScriptQueued = true;
            wp_enqueue_script(
                self::TURNSTILE_SCRIPT_HANDLE,
                'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=oyisoTurnstileReady',
                [self::ASSET_HANDLE],
                null,
                true
            );
        }
    }
}
