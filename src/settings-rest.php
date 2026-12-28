<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/settings-lock.php';

final class Oyiso_Settings_REST
{
    private const OPTION = 'oyiso';
    private const VARIATION_OPTIONS = 'oyiso_wc_variation_quick_ops';
    private const CHECKOUT_OPTIONS = 'oyiso_wc_checkout_maintenance_options';
    private const SWATCHES_OPTIONS = 'oyiso_wc_variation_swatches_options';
    private const POST_PRODUCT_CARDS_OPTIONS = 'oyiso_wc_post_product_cards_options';
    private const PRODUCT_TABLE_OPTIONS = 'oyiso_wc_product_table_options';
    private const VARIATION_SPLIT_OPTIONS = 'oyiso_wc_variation_split_options';
    private const VIEW_METRICS_OPTIONS = 'oyiso_content_view_metrics_options';
    private const COMPLIANCE_OPTIONS = 'oyiso_compliance_popup_options';
    private const REGISTRATION_CAPTCHA_OPTIONS = 'oyiso_registration_captcha_options';
    private const SHIPPING_RULES = 'oyiso_wc_shipping_maintenance_rules';
    private const CHECKOUT_FORM_CORE_FIELDS = 'oyiso_wc_checkout_form_core_fields';
    private const CHECKOUT_FORM_CUSTOM_FIELDS = 'oyiso_wc_checkout_form_custom_fields';

    private const SPLIT_COPY_FIELDS = [
        'image',
        'gallery',
        'price',
        'sku',
        'gtin',
        'stock',
        'weight_dimensions',
        'shipping_class',
        'long_description',
        'short_description',
        'categories',
        'brand',
        'tags',
        'attributes',
        'woodmart',
        'seopress',
    ];

    private const SPLIT_DEFAULT_COPY_FIELDS = [
        'image',
        'price',
        'sku',
        'gtin',
        'stock',
        'weight_dimensions',
        'shipping_class',
        'long_description',
        'short_description',
        'categories',
        'tags',
        'attributes',
        'brand',
    ];

    public static function isEnabled(): bool
    {
        $options = get_option(self::OPTION, []);
        return is_array($options) && !empty($options['oyiso_rest_api_enabled']);
    }

    public static function permissionCheck(): bool|WP_Error
    {
        if (!oyiso_can_access_settings_page()) {
            return false;
        }
        if (!self::isEnabled()) {
            return new WP_Error('oyiso_rest_api_disabled', 'REST API 尚未启用，请先在插件设置中开启。', ['status' => 403]);
        }
        return true;
    }

    public static function registerRoutes(): void
    {
        register_rest_route('oyiso/v1', '/settings', [
            [
                'methods' => WP_REST_Server::READABLE,
                'permission_callback' => [self::class, 'permissionCheck'],
                'callback' => [self::class, 'read'],
            ],
            [
                'methods' => 'PATCH',
                'permission_callback' => [self::class, 'permissionCheck'],
                'callback' => [self::class, 'update'],
            ],
        ]);
    }

    public static function read(): WP_REST_Response
    {
        return new WP_REST_Response(self::getSettings(), 200, ['Cache-Control' => 'no-store, private']);
    }

    /** @return array<string, array<string, mixed>> */
    public static function schema(): array
    {
        $commentPostTypes = class_exists('Oyiso_Comments_Protection')
            ? array_keys(Oyiso_Comments_Protection::postTypeOptions())
            : ['post', 'page', 'attachment'];

        $schema = [
            // 编辑器与评论
            'opt-editor-post' => ['type' => 'enum', 'group' => 'editor_comments', 'label' => '文章编辑器', 'enum' => ['block', 'classic', 'oyiso'], 'default' => 'block'],
            'opt-editor-page' => ['type' => 'enum', 'group' => 'editor_comments', 'label' => '页面编辑器', 'enum' => ['block', 'classic', 'oyiso'], 'default' => 'block'],
            'opt-gutenberg-post' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '文章禁用区块编辑器', 'default' => false],
            'opt-gutenberg-page' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '页面禁用区块编辑器', 'default' => false],
            'opt-disable-comments' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '禁用评论', 'default' => false],
            'opt-disable-comments-scope' => ['type' => 'enum', 'group' => 'editor_comments', 'label' => '评论禁用范围', 'enum' => ['selected', 'all'], 'default' => 'selected'],
            'opt-disable-comments-post-types' => ['type' => 'string_list', 'group' => 'editor_comments', 'label' => '禁用评论的内容类型', 'enum' => $commentPostTypes, 'default' => []],
            'opt-disable-comments-show-existing' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '保留历史评论展示', 'default' => true],
            'opt-disable-comments-xmlrpc' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '拦截 XML-RPC 评论提交', 'default' => false],
            'opt-disable-comments-rest' => ['type' => 'bool', 'group' => 'editor_comments', 'label' => '拦截 REST API 评论提交', 'default' => false],

            // 安全防护
            'opt-disable-pingback' => ['type' => 'bool', 'group' => 'security', 'label' => 'Pingback 防护', 'default' => false],
            'opt-disable-xmlrpc' => ['type' => 'bool', 'group' => 'security', 'label' => 'XML-RPC 防护', 'default' => false],
            'opt-disable-file-edit' => ['type' => 'bool', 'group' => 'security', 'label' => '后台文件编辑防护', 'default' => false],
            'opt-limit-login' => ['type' => 'bool', 'group' => 'security', 'label' => '登录尝试限制', 'default' => false],
            'opt-login-max-attempts' => ['type' => 'int', 'group' => 'security', 'label' => '登录失败次数上限', 'min' => 3, 'max' => 20, 'default' => 5],
            'opt-login-window-minutes' => ['type' => 'int', 'group' => 'security', 'label' => '登录失败统计时段（分钟）', 'min' => 1, 'max' => 60, 'default' => 15],
            'opt-login-lock-minutes' => ['type' => 'int', 'group' => 'security', 'label' => '登录锁定时长（分钟）', 'min' => 1, 'max' => 1440, 'default' => 15],
            'opt-checkout-input-protection' => ['type' => 'bool', 'group' => 'security', 'label' => '结账恶意输入拦截', 'default' => false],
            'opt-registration-captcha' => ['type' => 'bool', 'group' => 'security', 'label' => '注册人机验证', 'default' => false],
            self::REGISTRATION_CAPTCHA_OPTIONS => [
                'type' => 'object',
                'group' => 'security',
                'label' => '注册人机验证配置',
                'properties' => [
                    'provider' => ['type' => 'enum', 'label' => '验证引擎', 'enum' => ['builtin', 'turnstile'], 'default' => 'builtin'],
                    'builtin_mode' => ['type' => 'enum', 'label' => '内置交互形态', 'enum' => ['click', 'slider', 'code', 'math'], 'default' => 'slider'],
                    'builtin_theme' => ['type' => 'enum', 'label' => '内置组件主题', 'enum' => ['light', 'dark', 'auto'], 'default' => 'light'],
                    'accent_mode' => ['type' => 'enum', 'label' => '强调色模式', 'enum' => ['follow', 'custom'], 'default' => 'follow'],
                    'builtin_accent' => ['type' => 'string', 'label' => '内置组件强调色', 'pattern' => '^#[0-9a-fA-F]{6}$', 'default' => '#3858e9'],
                    'language' => ['type' => 'enum', 'label' => '显示语言', 'enum' => ['site', 'auto', 'en_AU', 'de_DE', 'fr_FR', 'es_ES', 'it_IT', 'nl_NL', 'pl_PL', 'cs_CZ', 'sk_SK', 'hu_HU', 'ro_RO', 'zh_CN'], 'default' => 'site'],
                    'turnstile_site_key' => ['type' => 'string', 'label' => 'Turnstile Site Key', 'maxLength' => 128, 'default' => ''],
                    'turnstile_theme' => ['type' => 'enum', 'label' => 'Turnstile 外观主题', 'enum' => ['auto', 'light', 'dark'], 'default' => 'auto'],
                    'turnstile_size' => ['type' => 'enum', 'label' => 'Turnstile 展示尺寸', 'enum' => ['normal', 'flexible', 'compact'], 'default' => 'normal'],
                    'turnstile_fail_open' => ['type' => 'bool', 'label' => 'Turnstile 接口异常放行', 'default' => false],
                    'wp_register' => ['type' => 'bool', 'label' => 'WordPress 默认注册页', 'default' => true],
                    'wc_register' => ['type' => 'bool', 'label' => 'WooCommerce 我的账户注册', 'default' => true],
                    'wc_checkout_register' => ['type' => 'bool', 'label' => 'WooCommerce 结账页注册', 'default' => true],
                    'wp_login' => ['type' => 'bool', 'label' => '登录表单', 'default' => false],
                    'lost_password' => ['type' => 'bool', 'label' => '找回密码表单', 'default' => false],
                    'honeypot_enabled' => ['type' => 'bool', 'label' => '隐形蜜罐与过快提交拦截', 'default' => true],
                    'min_submit_seconds' => ['type' => 'int', 'label' => '最短提交耗时（秒）', 'min' => 0, 'max' => 15, 'default' => 2],
                    'rate_limit_enabled' => ['type' => 'bool', 'label' => '同 IP 注册频率限制', 'default' => true],
                    'rate_limit_max' => ['type' => 'int', 'label' => '单时段注册上限', 'min' => 1, 'max' => 50, 'default' => 5],
                    'rate_limit_window_minutes' => ['type' => 'int', 'label' => '频率统计时段（分钟）', 'min' => 5, 'max' => 1440, 'default' => 60],
                ],
            ],

            // 自动更新控制
            'opt-ban-wp-core-auto-update' => ['type' => 'bool', 'group' => 'updates', 'label' => '禁用 WordPress 核心自动更新', 'default' => false],
            'opt-ban-wp-plugin-auto-update' => ['type' => 'bool', 'group' => 'updates', 'label' => '禁用插件自动更新', 'default' => false],
            'opt-ban-wp-theme-auto-update' => ['type' => 'bool', 'group' => 'updates', 'label' => '禁用主题自动更新', 'default' => false],

            // 浏览量统计
            self::VIEW_METRICS_OPTIONS => [
                'type' => 'object',
                'group' => 'view_metrics',
                'label' => '内容浏览量统计',
                'properties' => [
                    'oyiso_content_view_metrics_post_enabled' => ['type' => 'bool', 'label' => '文章记录浏览量', 'default' => true],
                    'oyiso_content_view_metrics_post_show_column' => ['type' => 'bool', 'label' => '文章列表展示浏览量', 'default' => false],
                    'oyiso_content_view_metrics_post_polling' => ['type' => 'bool', 'label' => '文章列表实时轮询', 'default' => false],
                    'oyiso_content_view_metrics_product_enabled' => ['type' => 'bool', 'label' => '商品记录浏览量', 'default' => true],
                    'oyiso_content_view_metrics_product_show_column' => ['type' => 'bool', 'label' => '商品列表展示浏览量', 'default' => false],
                    'oyiso_content_view_metrics_product_polling' => ['type' => 'bool', 'label' => '商品列表实时轮询', 'default' => false],
                    'oyiso_content_view_metrics_page_enabled' => ['type' => 'bool', 'label' => '页面记录浏览量', 'default' => true],
                    'oyiso_content_view_metrics_page_show_column' => ['type' => 'bool', 'label' => '页面列表展示浏览量', 'default' => false],
                    'oyiso_content_view_metrics_page_polling' => ['type' => 'bool', 'label' => '页面列表实时轮询', 'default' => false],
                ],
            ],

            // 插件扩展
            'opt-elementor-widgets' => ['type' => 'bool', 'group' => 'extensions', 'label' => 'Elementor 专属小部件', 'default' => false],
            'oyiso_elementor_widgets_options' => [
                'type' => 'object',
                'group' => 'extensions',
                'label' => 'Elementor 小部件子开关',
                'properties' => [
                    'info_card' => ['type' => 'bool', 'label' => '信息卡片', 'default' => true],
                    'coupon_display' => ['type' => 'bool', 'label' => '优惠券展示', 'default' => true],
                    'coupon_lottery' => ['type' => 'bool', 'label' => '优惠券抽奖', 'default' => true],
                ],
            ],
            'oyiso_seopress_remove_archive_links' => ['type' => 'bool', 'group' => 'extensions', 'label' => 'SEOPress 站点地图归档去重', 'default' => false],

            // AI 助手基础设置
            'agent_enabled' => ['type' => 'bool', 'group' => 'ai_agent', 'label' => '启用 AI 助手', 'default' => false],
            'agent_frontend' => ['type' => 'bool', 'group' => 'ai_agent', 'label' => 'AI 助手前台入口', 'default' => false],
            'agent_language' => ['type' => 'agent_language', 'group' => 'ai_agent', 'label' => 'AI 内容语言', 'default' => ''],
            'agent_reply_language' => ['type' => 'agent_reply_language', 'group' => 'ai_agent', 'label' => 'AI 回复语言', 'default' => ''],
            'agent_reply_detail' => ['type' => 'enum', 'group' => 'ai_agent', 'label' => 'AI 回复详略', 'enum' => ['brief', 'standard', 'detailed'], 'default' => 'standard'],
            'agent_instructions' => ['type' => 'string', 'group' => 'ai_agent', 'label' => 'AI 助手偏好', 'maxLength' => 12000, 'multiline' => true, 'default' => ''],

            // 插件常规设置
            'oyiso_admin_accent_color' => ['type' => 'hex_color', 'group' => 'general', 'label' => '后台强调色', 'default' => '#3858e9'],
            'oyiso_storefront_accent_mode' => ['type' => 'enum', 'group' => 'general', 'label' => '前台默认品牌色模式', 'enum' => ['follow_admin', 'custom'], 'default' => 'follow_admin'],
            'oyiso_storefront_accent_color' => ['type' => 'hex_color', 'group' => 'general', 'label' => '前台默认品牌色', 'default' => '#3858e9'],
            'oyiso_show_admin_bar_menu' => ['type' => 'bool', 'group' => 'general', 'label' => '顶部工具栏入口', 'default' => true],
            'oyiso_trust_proxy_headers' => ['type' => 'bool', 'group' => 'general', 'label' => '信任反向代理 IP', 'default' => false],
            'oyiso_debug_logging' => ['type' => 'bool', 'group' => 'general', 'label' => '调试日志', 'default' => false],
            'oyiso_delete_data_on_uninstall' => ['type' => 'bool', 'group' => 'general', 'label' => '卸载时清理数据', 'default' => false],
        ];

        if (class_exists('Oyiso_Compliance_Popup')) {
            $complianceDefaults = Oyiso_Compliance_Popup::getDefaults();
            $complianceTemplates = array_keys(Oyiso_Compliance_Popup::getTemplateOptions());
            $schema['oyiso_compliance_popup_enabled'] = ['type' => 'bool', 'group' => 'compliance', 'label' => '网站合规弹窗', 'default' => false];
            $schema[self::COMPLIANCE_OPTIONS] = [
                'type' => 'object',
                'group' => 'compliance',
                'label' => '网站合规弹窗配置',
                'properties' => [
                    'age_enabled' => ['type' => 'bool', 'label' => '启用年龄验证', 'default' => (bool) $complianceDefaults['age_enabled']],
                    'age_minimum' => ['type' => 'int', 'label' => '法定最低年龄', 'min' => 13, 'max' => 25, 'default' => (int) $complianceDefaults['age_minimum']],
                    'age_title' => ['type' => 'string', 'label' => '年龄弹窗标题', 'maxLength' => 200, 'default' => (string) $complianceDefaults['age_title']],
                    'age_message' => ['type' => 'html', 'label' => '年龄验证说明', 'maxLength' => 4000, 'default' => (string) $complianceDefaults['age_message']],
                    'age_confirm_button' => ['type' => 'string', 'label' => '确认进入按钮', 'maxLength' => 120, 'default' => (string) $complianceDefaults['age_confirm_button']],
                    'age_deny_button' => ['type' => 'string', 'label' => '拒绝离开按钮', 'maxLength' => 120, 'default' => (string) $complianceDefaults['age_deny_button']],
                    'age_deny_url' => ['type' => 'url', 'label' => '拒绝后跳转链接', 'allowEmpty' => true, 'default' => (string) $complianceDefaults['age_deny_url']],
                    'age_remember_days' => ['type' => 'int', 'label' => '记住验证天数', 'min' => 0, 'max' => 365, 'default' => (int) $complianceDefaults['age_remember_days']],
                    'cookie_enabled' => ['type' => 'bool', 'label' => '启用 Cookie 同意', 'default' => (bool) $complianceDefaults['cookie_enabled']],
                    'cookie_layout' => ['type' => 'enum', 'label' => 'Cookie 展示形态', 'enum' => ['card', 'banner', 'modal'], 'default' => (string) $complianceDefaults['cookie_layout']],
                    'cookie_title' => ['type' => 'string', 'label' => 'Cookie 标题', 'maxLength' => 200, 'default' => (string) $complianceDefaults['cookie_title']],
                    'cookie_message' => ['type' => 'html', 'label' => 'Cookie 说明内容', 'maxLength' => 4000, 'default' => (string) $complianceDefaults['cookie_message']],
                    'cookie_accept_button' => ['type' => 'string', 'label' => '接受按钮文案', 'maxLength' => 120, 'default' => (string) $complianceDefaults['cookie_accept_button']],
                    'cookie_reject_button' => ['type' => 'string', 'label' => '拒绝按钮文案', 'maxLength' => 120, 'default' => (string) $complianceDefaults['cookie_reject_button']],
                    'cookie_privacy_url' => ['type' => 'url', 'label' => '隐私政策链接', 'allowEmpty' => true, 'default' => (string) $complianceDefaults['cookie_privacy_url']],
                    'cookie_privacy_label' => ['type' => 'string', 'label' => '隐私链接文案', 'maxLength' => 120, 'default' => (string) $complianceDefaults['cookie_privacy_label']],
                    'cookie_remember_days' => ['type' => 'int', 'label' => '记住选择天数', 'min' => 1, 'max' => 365, 'default' => (int) $complianceDefaults['cookie_remember_days']],
                    'template' => ['type' => 'enum', 'label' => '弹窗模板', 'enum' => $complianceTemplates, 'default' => (string) $complianceDefaults['template']],
                    'theme' => ['type' => 'enum', 'label' => '弹窗主题', 'enum' => ['light', 'dark'], 'default' => (string) $complianceDefaults['theme']],
                    'accent_mode' => ['type' => 'enum', 'label' => '强调色模式', 'enum' => ['follow', 'custom'], 'default' => 'follow'],
                    'accent' => ['type' => 'hex_color', 'label' => '强调色', 'allowEmpty' => false, 'default' => (string) $complianceDefaults['accent']],
                    'bypass_role' => ['type' => 'enum', 'label' => '登录用户免弹窗', 'enum' => ['off', 'admin', 'logged_in'], 'default' => (string) $complianceDefaults['bypass_role']],
                    'excluded_pages' => ['type' => 'page_id_list', 'label' => '排除页面 ID 列表', 'default' => []],
                    'seo_allow_bots' => ['type' => 'bool', 'label' => 'SEO 友好（放行爬虫）', 'default' => (bool) $complianceDefaults['seo_allow_bots']],
                ],
            ];
        }

        if (!class_exists('Oyiso_WC_Checkout_Maintenance')) {
            return $schema;
        }

        $checkoutDefaults = Oyiso_WC_Checkout_Maintenance::getDefaults();
        $checkoutTemplates = array_keys(Oyiso_WC_Checkout_Maintenance::getTemplateOptions());
        $productTableFields = class_exists('Oyiso_WC_Product_Table')
            ? array_keys(Oyiso_WC_Product_Table::getOptionalFieldOptions())
            : ['cover', 'link', 'brand', 'type', 'regular_price', 'sale_price', 'specs', 'stock_status'];

        $schema['oyiso_wc_product_table_enabled'] = ['type' => 'bool', 'group' => 'wc_admin', 'label' => '商品目录', 'default' => false];
        $schema[self::PRODUCT_TABLE_OPTIONS] = [
            'type' => 'object',
            'group' => 'wc_admin',
            'label' => '商品目录配置',
            'properties' => [
                'slug' => ['type' => 'slug', 'label' => '页面路径（Slug）', 'default' => 'catalog'],
                'access_mode' => ['type' => 'enum', 'label' => '访问权限', 'enum' => ['public', 'admin', 'token'], 'default' => 'admin'],
                'extra_fields' => ['type' => 'string_list', 'label' => '显示字段', 'enum' => $productTableFields, 'default' => ['cover', 'link', 'brand', 'type', 'regular_price', 'sale_price', 'specs', 'stock_status']],
            ],
        ];
        $schema['oyiso_wc_variation_split_enabled'] = ['type' => 'bool', 'group' => 'wc_admin', 'label' => '变体拆分', 'default' => false];
        $schema[self::VARIATION_SPLIT_OPTIONS] = [
            'type' => 'object',
            'group' => 'wc_admin',
            'label' => '变体拆分配置',
            'properties' => [
                'naming_rule' => ['type' => 'string', 'label' => '命名规则', 'maxLength' => 200, 'default' => '{parent} {attr}'],
                'new_product_status' => ['type' => 'enum', 'label' => '生成商品状态', 'enum' => ['publish', 'draft', 'pending'], 'default' => 'draft'],
                'original_product_action' => ['type' => 'enum', 'label' => '原商品处理方式', 'enum' => ['keep', 'draft', 'trash'], 'default' => 'keep'],
                'copy_fields' => ['type' => 'string_list', 'label' => '同步字段', 'enum' => self::SPLIT_COPY_FIELDS, 'default' => self::SPLIT_DEFAULT_COPY_FIELDS],
            ],
        ];
        $schema[self::VARIATION_OPTIONS] = [
            'type' => 'object',
            'group' => 'wc_admin',
            'label' => '变体快捷运维',
            'properties' => [
                'oyiso_wc_quick_attributes_enabled' => ['type' => 'bool', 'label' => '快速属性', 'default' => false],
                'oyiso_wc_variation_inline_enabled' => ['type' => 'bool', 'label' => '变体行内编辑', 'default' => false],
                'oyiso_wc_variation_image_match_enabled' => ['type' => 'bool', 'label' => '变体封面匹配', 'default' => false],
                'oyiso_wc_variation_inline_unlimited_pagination' => ['type' => 'bool', 'label' => '变体不分页加载', 'default' => false],
            ],
        ];

        if (class_exists('Oyiso_WC_Variation_Swatches')) {
            $swatchesDefaults = Oyiso_WC_Variation_Swatches::getDefaults();
            $imageSizes = array_values(array_filter(
                array_keys(Oyiso_WC_Variation_Swatches::getImageSizeOptions()),
                static fn(string $size): bool => $size !== '' && $size !== 'full'
            ));
            $schema['oyiso_wc_variation_swatches_enabled'] = ['type' => 'bool', 'group' => 'wc_swatches', 'label' => '变体色块与选规格', 'default' => false];
            $schema[self::SWATCHES_OPTIONS] = [
                'type' => 'object',
                'group' => 'wc_swatches',
                'label' => '变体色块设置',
                'properties' => [
                    'single_enabled' => ['type' => 'bool', 'label' => '替换详情页选择器', 'default' => (bool) $swatchesDefaults['single_enabled']],
                    'single_show_selected' => ['type' => 'bool', 'label' => '显示当前已选名称', 'default' => (bool) $swatchesDefaults['single_show_selected']],
                    'card_mode' => ['type' => 'enum', 'label' => '卡片变体模式', 'enum' => ['hybrid', 'modal', 'off'], 'default' => (string) $swatchesDefaults['card_mode']],
                    'card_limit_mode' => ['type' => 'enum', 'label' => '卡片显示数量模式', 'enum' => ['auto', 'fixed', 'all'], 'default' => (string) $swatchesDefaults['card_limit_mode']],
                    'card_max_rows' => ['type' => 'int', 'label' => '卡片最多显示行数', 'min' => 1, 'max' => 5, 'default' => (int) $swatchesDefaults['card_max_rows']],
                    'card_max_swatches' => ['type' => 'int', 'label' => '卡片最多显示数量', 'min' => 0, 'max' => 99, 'default' => (int) $swatchesDefaults['card_max_swatches']],
                    'card_primary_attribute' => ['type' => 'attribute_slug', 'label' => '卡片主属性', 'default' => (string) $swatchesDefaults['card_primary_attribute']],
                    'card_update_image' => ['type' => 'bool', 'label' => '点选切换卡片封面', 'default' => (bool) $swatchesDefaults['card_update_image']],
                    'modal_show_sku' => ['type' => 'bool', 'label' => '弹窗显示 SKU 与库存', 'default' => (bool) $swatchesDefaults['modal_show_sku']],
                    'modal_default_view' => ['type' => 'enum', 'label' => '弹窗默认视图', 'enum' => ['small', 'large', 'list'], 'default' => (string) $swatchesDefaults['modal_default_view']],
                    'after_add_to_cart' => ['type' => 'enum', 'label' => '加购后行为', 'enum' => ['drawer', 'stay', 'redirect'], 'default' => (string) $swatchesDefaults['after_add_to_cart']],
                    'show_tooltip' => ['type' => 'bool', 'label' => '悬停名称浮层', 'default' => (bool) $swatchesDefaults['show_tooltip']],
                    'tooltip_font_size' => ['type' => 'int', 'label' => '浮层提示字号（px）', 'min' => 10, 'max' => 20, 'default' => (int) $swatchesDefaults['tooltip_font_size']],
                    'default_style' => ['type' => 'enum', 'label' => '默认属性样式', 'enum' => ['auto_image', 'image_label', 'label'], 'default' => (string) $swatchesDefaults['default_style']],
                    'swatch_image_size' => ['type' => 'enum', 'label' => '变体图片尺寸', 'enum' => $imageSizes !== [] ? $imageSizes : ['thumbnail'], 'default' => (string) $swatchesDefaults['swatch_image_size']],
                    'oos_behavior' => ['type' => 'enum', 'label' => '缺货样式', 'enum' => ['cross', 'blur', 'hide'], 'default' => (string) $swatchesDefaults['oos_behavior']],
                    'border_radius' => ['type' => 'int', 'label' => '色块圆角（px）', 'min' => 0, 'max' => 999, 'default' => (int) $swatchesDefaults['border_radius']],
                    'swatch_size' => ['type' => 'int', 'label' => '详情页/弹窗图块尺寸（px）', 'min' => 20, 'max' => 72, 'default' => (int) $swatchesDefaults['swatch_size']],
                    'card_swatch_size' => ['type' => 'int', 'label' => '卡片图块尺寸（px）', 'min' => 18, 'max' => 56, 'default' => (int) $swatchesDefaults['card_swatch_size']],
                    'theme_mode' => ['type' => 'enum', 'label' => '深浅色模式', 'enum' => ['auto', 'light', 'dark'], 'default' => (string) $swatchesDefaults['theme_mode']],
                    'accent_mode' => ['type' => 'enum', 'label' => '强调色模式', 'enum' => ['follow', 'custom'], 'default' => 'follow'],
                    'accent_color' => ['type' => 'hex_color', 'label' => '强调色', 'allowEmpty' => true, 'default' => (string) $swatchesDefaults['accent_color']],
                    'accent_text_mode' => ['type' => 'enum', 'label' => '强调色文字模式', 'enum' => ['auto', 'custom'], 'default' => (string) $swatchesDefaults['accent_text_mode']],
                    'accent_text_color' => ['type' => 'hex_color', 'label' => '强调色文字颜色', 'allowEmpty' => true, 'default' => (string) $swatchesDefaults['accent_text_color']],
                ],
            ];
        }

        if (class_exists('Oyiso_WC_Post_Product_Cards')) {
            $cardsDefaults = Oyiso_WC_Post_Product_Cards::getDefaults();
            $schema['oyiso_wc_post_product_cards_enabled'] = ['type' => 'bool', 'group' => 'wc_post_cards', 'label' => '文章商品卡片', 'default' => false];
            $schema[self::POST_PRODUCT_CARDS_OPTIONS] = [
                'type' => 'object',
                'group' => 'wc_post_cards',
                'label' => '文章商品卡片配置',
                'properties' => [
                    'template' => ['type' => 'enum', 'label' => '卡片模板', 'enum' => Oyiso_WC_Post_Product_Cards::TEMPLATES, 'default' => (string) $cardsDefaults['template']],
                    'theme' => ['type' => 'enum', 'label' => '明暗主题', 'enum' => ['light', 'dark'], 'default' => (string) $cardsDefaults['theme']],
                    'accent_mode' => ['type' => 'enum', 'label' => '强调色模式', 'enum' => ['follow', 'custom'], 'default' => 'follow'],
                    'accent' => ['type' => 'hex_color', 'label' => '强调色', 'allowEmpty' => false, 'default' => (string) $cardsDefaults['accent']],
                    'placement' => ['type' => 'enum', 'label' => '默认插入规则', 'enum' => Oyiso_WC_Post_Product_Cards::PLACEMENTS, 'default' => (string) $cardsDefaults['placement']],
                    'section_title' => ['type' => 'string', 'label' => '组合区标题', 'maxLength' => 60, 'default' => (string) $cardsDefaults['section_title']],
                    'cta_text' => ['type' => 'string', 'label' => '按钮文案', 'maxLength' => 32, 'default' => (string) $cardsDefaults['cta_text']],
                    'show_price' => ['type' => 'bool', 'label' => '显示商品价格', 'default' => (bool) $cardsDefaults['show_price']],
                    'show_attributes' => ['type' => 'bool', 'label' => '显示规格与变体', 'default' => (bool) $cardsDefaults['show_attributes']],
                    'show_excerpt' => ['type' => 'bool', 'label' => '显示商品简介', 'default' => (bool) $cardsDefaults['show_excerpt']],
                    'open_new_tab' => ['type' => 'bool', 'label' => '新标签页打开', 'default' => (bool) $cardsDefaults['open_new_tab']],
                    'nofollow' => ['type' => 'bool', 'label' => '添加 nofollow', 'default' => (bool) $cardsDefaults['nofollow']],
                ],
            ];
        }

        $schema['oyiso_wc_checkout_maintenance_enabled'] = ['type' => 'bool', 'group' => 'wc_checkout_shipping', 'label' => '结账弹窗（维护拦截/下单确认）', 'default' => false];
        $schema[self::CHECKOUT_OPTIONS] = [
            'type' => 'object',
            'group' => 'wc_checkout_shipping',
            'label' => '结账弹窗配置',
            'properties' => [
                'mode' => ['type' => 'enum', 'label' => '触发模式', 'enum' => ['block', 'confirm'], 'default' => $checkoutDefaults['mode']],
                'template' => ['type' => 'enum', 'label' => '弹窗模板', 'enum' => $checkoutTemplates, 'default' => $checkoutDefaults['template']],
                'theme' => ['type' => 'enum', 'label' => '弹窗主题', 'enum' => ['light', 'dark'], 'default' => $checkoutDefaults['theme']],
                'accent_mode' => ['type' => 'enum', 'label' => '强调色模式', 'enum' => ['follow', 'custom'], 'default' => 'follow'],
                'accent' => ['type' => 'hex_color', 'label' => '强调色', 'allowEmpty' => false, 'default' => $checkoutDefaults['accent']],
                'title' => ['type' => 'string', 'label' => '维护弹窗标题', 'maxLength' => 300, 'default' => $checkoutDefaults['title']],
                'message' => ['type' => 'html', 'label' => '维护提示正文', 'maxLength' => 8000, 'default' => $checkoutDefaults['message']],
                'button' => ['type' => 'string', 'label' => '维护关闭按钮文案', 'maxLength' => 120, 'default' => $checkoutDefaults['button']],
                'confirm_title' => ['type' => 'string', 'label' => '确认框标题', 'maxLength' => 300, 'default' => $checkoutDefaults['confirm_title']],
                'confirm_message' => ['type' => 'html', 'label' => '确认框提示正文', 'maxLength' => 8000, 'default' => $checkoutDefaults['confirm_message']],
                'confirm_button' => ['type' => 'string', 'label' => '确认提交文案', 'maxLength' => 120, 'default' => $checkoutDefaults['confirm_button']],
                'confirm_cancel_button' => ['type' => 'string', 'label' => '取消按钮文案', 'maxLength' => 120, 'default' => $checkoutDefaults['confirm_cancel_button']],
            ],
        ];
        $schema['oyiso_wc_shipping_maintenance_enabled'] = ['type' => 'bool', 'group' => 'wc_checkout_shipping', 'label' => '运输方式维护', 'default' => false];
        $schema[self::SHIPPING_RULES] = ['type' => 'shipping_rules', 'group' => 'wc_checkout_shipping', 'label' => '运输方式维护规则', 'default' => []];
        $schema['oyiso_wc_checkout_form_enabled'] = ['type' => 'bool', 'group' => 'wc_checkout_shipping', 'label' => '结账表单定制', 'default' => false];
        $schema[self::CHECKOUT_FORM_CORE_FIELDS] = ['type' => 'checkout_core_fields', 'group' => 'wc_checkout_shipping', 'label' => '结账核心字段规则', 'default' => []];
        $schema[self::CHECKOUT_FORM_CUSTOM_FIELDS] = ['type' => 'checkout_custom_fields', 'group' => 'wc_checkout_shipping', 'label' => '结账额外自定义字段', 'default' => []];

        // 消息通知非敏感开关与格式
        $schema['woo_notify'] = ['type' => 'bool', 'group' => 'notifications', 'label' => '事件消息通知', 'default' => false];
        $schema['woo_new_order_email_html_archive'] = ['type' => 'bool', 'group' => 'notifications', 'label' => '订单截图转发', 'default' => false];
        $schema['woo_new_order_email_image_format'] = ['type' => 'enum', 'group' => 'notifications', 'label' => '订单截图图片格式', 'enum' => ['png', 'jpeg'], 'default' => 'png'];

        return $schema;
    }

    /** @return array<string, string> */
    public static function groups(): array
    {
        $groups = [
            'general' => '常规设置',
            'editor_comments' => '编辑器与评论',
            'security' => '安全防护',
            'updates' => '自动更新控制',
            'view_metrics' => '浏览量统计',
            'extensions' => '插件扩展',
            'ai_agent' => 'AI 助手',
        ];
        if (class_exists('Oyiso_Compliance_Popup')) {
            $groups['compliance'] = '网站合规弹窗';
        }
        if (class_exists('Oyiso_WC_Checkout_Maintenance')) {
            $groups['wc_admin'] = 'WooCommerce 后台工具';
            if (class_exists('Oyiso_WC_Variation_Swatches')) {
                $groups['wc_swatches'] = '前台变体色块';
            }
            if (class_exists('Oyiso_WC_Post_Product_Cards')) {
                $groups['wc_post_cards'] = '文章商品卡片';
            }
            $groups['wc_checkout_shipping'] = '结账与配送';
            $groups['notifications'] = '消息通知';
        }
        return $groups;
    }

    /** @param list<string>|null $fields
     *  @return array<string, mixed>
     */
    public static function getSettings(?string $group = null, ?array $fields = null): array
    {
        $options = get_option(self::OPTION, []);
        $options = is_array($options) ? $options : [];
        $schema = self::schema();
        $fieldFilter = $fields !== null ? array_fill_keys($fields, true) : null;

        $result = [];
        foreach ($schema as $key => $spec) {
            if ($group !== null && ($spec['group'] ?? '') !== $group) {
                continue;
            }
            if ($fieldFilter !== null && !isset($fieldFilter[$key])) {
                continue;
            }
            $result[$key] = self::readField($key, $spec, $options);
        }

        return $result;
    }

    private static function readField(string $key, array $spec, array $options): mixed
    {
        if ($key === 'oyiso_wc_checkout_maintenance_enabled' && class_exists('Oyiso_WC_Checkout_Maintenance')) {
            return Oyiso_WC_Checkout_Maintenance::isEnabled();
        }
        if ($key === self::CHECKOUT_OPTIONS && class_exists('Oyiso_WC_Checkout_Maintenance')) {
            $current = Oyiso_WC_Checkout_Maintenance::getSettings();
            return array_intersect_key($current, $spec['properties']);
        }
        if ($key === 'oyiso_wc_variation_swatches_enabled' && class_exists('Oyiso_WC_Variation_Swatches')) {
            return Oyiso_WC_Variation_Swatches::isEnabled();
        }
        if ($key === self::SWATCHES_OPTIONS && class_exists('Oyiso_WC_Variation_Swatches')) {
            $current = Oyiso_WC_Variation_Swatches::getSettings();
            return array_intersect_key($current, $spec['properties']);
        }
        if ($key === 'oyiso_wc_post_product_cards_enabled' && class_exists('Oyiso_WC_Post_Product_Cards')) {
            return Oyiso_WC_Post_Product_Cards::isEnabled($options);
        }
        if ($key === self::POST_PRODUCT_CARDS_OPTIONS && class_exists('Oyiso_WC_Post_Product_Cards')) {
            $current = Oyiso_WC_Post_Product_Cards::getSettings(
                is_array($options[$key] ?? null) ? $options[$key] : []
            );
            return array_intersect_key($current, $spec['properties']);
        }
        if ($key === 'oyiso_compliance_popup_enabled' && class_exists('Oyiso_Compliance_Popup')) {
            return Oyiso_Compliance_Popup::isEnabled();
        }
        if ($key === self::COMPLIANCE_OPTIONS && class_exists('Oyiso_Compliance_Popup')) {
            $current = Oyiso_Compliance_Popup::getSettings();
            return array_intersect_key($current, $spec['properties']);
        }
        if ($key === self::REGISTRATION_CAPTCHA_OPTIONS && class_exists('Oyiso_Registration_Captcha')) {
            $current = Oyiso_Registration_Captcha::getSettings($options);
            return array_intersect_key($current, $spec['properties']);
        }
        if ($key === self::SHIPPING_RULES && class_exists('Oyiso_WC_Shipping_Maintenance')) {
            return Oyiso_WC_Shipping_Maintenance::sanitizeRules($options[$key] ?? []);
        }
        if ($key === self::PRODUCT_TABLE_OPTIONS) {
            $raw = is_array($options[$key] ?? null) ? $options[$key] : [];
            $slug = function_exists('oyiso_wc_product_table_sanitize_slug')
                ? oyiso_wc_product_table_sanitize_slug($raw['slug'] ?? 'catalog')
                : (is_string($raw['slug'] ?? null) && $raw['slug'] !== '' ? $raw['slug'] : 'catalog');
            $accessMode = function_exists('oyiso_wc_product_table_sanitize_access_mode')
                ? oyiso_wc_product_table_sanitize_access_mode($raw['access_mode'] ?? 'admin')
                : (in_array($raw['access_mode'] ?? null, ['public', 'admin', 'token'], true) ? $raw['access_mode'] : 'admin');
            $extra = array_key_exists('extra_fields', $raw)
                ? (function_exists('oyiso_wc_product_table_sanitize_extra_fields')
                    ? oyiso_wc_product_table_sanitize_extra_fields($raw['extra_fields'])
                    : (is_array($raw['extra_fields']) ? array_values($raw['extra_fields']) : []))
                : $spec['properties']['extra_fields']['default'];
            return ['slug' => $slug, 'access_mode' => $accessMode, 'extra_fields' => $extra];
        }
        if ($key === self::VARIATION_SPLIT_OPTIONS) {
            $raw = is_array($options[$key] ?? null) ? $options[$key] : [];
            $props = $spec['properties'];
            $naming = is_string($raw['naming_rule'] ?? null) && trim($raw['naming_rule']) !== ''
                ? trim($raw['naming_rule'])
                : $props['naming_rule']['default'];
            $status = is_string($raw['new_product_status'] ?? null) && in_array($raw['new_product_status'], $props['new_product_status']['enum'], true)
                ? $raw['new_product_status']
                : $props['new_product_status']['default'];
            $action = is_string($raw['original_product_action'] ?? null) && in_array($raw['original_product_action'], $props['original_product_action']['enum'], true)
                ? $raw['original_product_action']
                : $props['original_product_action']['default'];
            $copyFields = array_key_exists('copy_fields', $raw) && is_array($raw['copy_fields'])
                ? array_values(array_intersect($raw['copy_fields'], self::SPLIT_COPY_FIELDS))
                : self::SPLIT_DEFAULT_COPY_FIELDS;
            return [
                'naming_rule' => $naming,
                'new_product_status' => $status,
                'original_product_action' => $action,
                'copy_fields' => $copyFields,
            ];
        }
        if ($key === 'opt-editor-post' && class_exists('Oyiso_Post_Editor')) {
            return Oyiso_Post_Editor::resolveModeForType('post', $options);
        }
        if ($key === 'opt-editor-page' && class_exists('Oyiso_Post_Editor')) {
            return Oyiso_Post_Editor::resolveModeForType('page', $options);
        }
        if ($key === 'opt-disable-comments-post-types' && class_exists('Oyiso_Comments_Protection')) {
            return Oyiso_Comments_Protection::sanitizePostTypes($options[$key] ?? []);
        }
        if ($key === 'oyiso_wc_checkout_form_enabled' && class_exists('Oyiso_WC_Checkout_Form')) {
            return Oyiso_WC_Checkout_Form::isEnabled($options);
        }
        if ($key === self::CHECKOUT_FORM_CORE_FIELDS && class_exists('Oyiso_WC_Checkout_Form')) {
            return Oyiso_WC_Checkout_Form::getCoreFieldRules($options);
        }
        if ($key === self::CHECKOUT_FORM_CUSTOM_FIELDS && class_exists('Oyiso_WC_Checkout_Form')) {
            return Oyiso_WC_Checkout_Form::sanitizeCustomFields($options[$key] ?? []);
        }

        $type = $spec['type'];
        if ($type === 'object') {
            $raw = is_array($options[$key] ?? null) ? $options[$key] : [];
            $out = [];
            foreach ($spec['properties'] as $childKey => $childSpec) {
                $out[$childKey] = self::readScalar($childSpec, $raw, $childKey);
            }
            return $out;
        }

        return self::readScalar($spec, $options, $key);
    }

    private static function readScalar(array $spec, array $source, string $key): mixed
    {
        $has = array_key_exists($key, $source);
        $raw = $has ? $source[$key] : null;
        $default = $spec['default'] ?? null;

        return match ($spec['type']) {
            'bool' => $has ? self::isTruthy($raw) : (bool) $default,
            'int' => is_numeric($raw)
                ? max((int) ($spec['min'] ?? PHP_INT_MIN), min((int) ($spec['max'] ?? PHP_INT_MAX), (int) $raw))
                : (int) $default,
            'enum' => is_string($raw) && in_array($raw, $spec['enum'] ?? [], true)
                ? $raw
                : (string) $default,
            'string_list' => is_array($raw)
                ? array_values(array_unique(array_filter(
                    $raw,
                    static fn(mixed $item): bool => is_string($item) && ($spec['enum'] === [] || in_array($item, $spec['enum'], true))
                )))
                : (is_array($default) ? $default : []),
            default => is_string($raw) ? $raw : (string) $default,
        };
    }

    private static function isTruthy(mixed $value): bool
    {
        if (is_bool($value)) return $value;
        if (is_int($value) || is_float($value)) return $value !== 0 && $value !== 0.0;
        if (is_string($value)) {
            $norm = strtolower(trim($value));
            return $norm !== '' && !in_array($norm, ['0', 'false', 'off', 'no'], true);
        }
        return !empty($value);
    }

    public static function update(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $body = $request->is_json_content_type() ? json_decode($request->get_body()) : null;
        if (!$body instanceof stdClass) {
            return new WP_Error('oyiso_settings_invalid_body', '请提交 JSON 对象。', ['status' => 400]);
        }

        $patch = self::validateObject($body, self::schema());
        if (is_wp_error($patch)) {
            return $patch;
        }

        $saved = self::save($patch);
        if (is_wp_error($saved)) {
            return $saved;
        }

        return new WP_REST_Response($saved, 200, ['Cache-Control' => 'no-store, private']);
    }

    /** Public entry point shared by MCP Server and internal callers.
     *  @param array<string, mixed> $input
     *  @return array<string, mixed>|WP_Error
     */
    public static function applyPatch(array $input): array|WP_Error
    {
        if ($input === []) {
            return new WP_Error('oyiso_settings_empty_patch', '请至少提供一项设置。', ['status' => 400]);
        }
        $schema = self::schema();
        foreach ($input as $key => $val) {
            if (isset($schema[$key]) && in_array($schema[$key]['type'] ?? '', ['object', 'checkout_core_fields'], true) && $val === []) {
                $input[$key] = new stdClass();
            }
        }
        $encoded = wp_json_encode($input);
        $decoded = is_string($encoded) ? json_decode($encoded) : null;
        if (!$decoded instanceof stdClass) {
            return new WP_Error('oyiso_settings_invalid_body', '请提交 JSON 对象。', ['status' => 400]);
        }
        $patch = self::validateObject($decoded, self::schema());
        if (is_wp_error($patch)) {
            return $patch;
        }
        return self::save($patch);
    }

    /** @param array<string, array<string, mixed>> $schema
     *  @return array<string, mixed>|WP_Error
     */
    private static function validateObject(stdClass $body, array $schema, string $prefix = ''): array|WP_Error
    {
        $raw = get_object_vars($body);
        if ($raw === []) {
            return new WP_Error('oyiso_settings_empty_patch', '请至少提供一项设置。', ['status' => 400]);
        }

        $sanitized = [];
        foreach ($raw as $field => $value) {
            $path = $prefix . $field;
            if (!isset($schema[$field])) {
                return new WP_Error('oyiso_settings_unknown_field', '此设置项未开放。', ['status' => 400, 'param' => $path]);
            }

            $spec = $schema[$field];
            $validated = self::validateValue($value, $spec, $path);
            if (is_wp_error($validated)) {
                return $validated;
            }
            $sanitized[$field] = $validated;
        }

        if (isset($sanitized[self::CHECKOUT_OPTIONS]) && class_exists('Oyiso_WC_Checkout_Maintenance')) {
            $copy = $sanitized[self::CHECKOUT_OPTIONS];
            if (isset($copy['accent']) && $copy['accent'] !== '' && !array_key_exists('accent_mode', $copy)) {
                $copy['accent_mode'] = 'custom';
            }
            $sanitized[self::CHECKOUT_OPTIONS] = array_intersect_key(Oyiso_WC_Checkout_Maintenance::sanitizeSettings($copy), $copy);
        }

        if (isset($sanitized[self::SWATCHES_OPTIONS]) && class_exists('Oyiso_WC_Variation_Swatches')) {
            $copy = $sanitized[self::SWATCHES_OPTIONS];
            if (isset($copy['accent_color']) && $copy['accent_color'] !== '' && !array_key_exists('accent_mode', $copy)) {
                $copy['accent_mode'] = 'custom';
            }
            $sanitized[self::SWATCHES_OPTIONS] = array_intersect_key(Oyiso_WC_Variation_Swatches::sanitizeSettings($copy), $copy);
        }

        if (isset($sanitized[self::POST_PRODUCT_CARDS_OPTIONS]) && class_exists('Oyiso_WC_Post_Product_Cards')) {
            $copy = $sanitized[self::POST_PRODUCT_CARDS_OPTIONS];
            if (isset($copy['accent']) && $copy['accent'] !== '' && !array_key_exists('accent_mode', $copy)) {
                $copy['accent_mode'] = 'custom';
            }
            $sanitized[self::POST_PRODUCT_CARDS_OPTIONS] = array_intersect_key(Oyiso_WC_Post_Product_Cards::sanitizeSettings($copy), $copy);
        }

        if (isset($sanitized[self::COMPLIANCE_OPTIONS]) && class_exists('Oyiso_Compliance_Popup')) {
            $copy = $sanitized[self::COMPLIANCE_OPTIONS];
            if (isset($copy['accent']) && $copy['accent'] !== '' && !array_key_exists('accent_mode', $copy)) {
                $copy['accent_mode'] = 'custom';
            }
            $sanitized[self::COMPLIANCE_OPTIONS] = array_intersect_key(Oyiso_Compliance_Popup::sanitizeSettings($copy), $copy);
        }

        if (isset($sanitized[self::REGISTRATION_CAPTCHA_OPTIONS]) && class_exists('Oyiso_Registration_Captcha')) {
            $copy = $sanitized[self::REGISTRATION_CAPTCHA_OPTIONS];
            if (isset($copy['builtin_accent']) && $copy['builtin_accent'] !== '' && !array_key_exists('accent_mode', $copy)) {
                $copy['accent_mode'] = 'custom';
            }
            $sanitized[self::REGISTRATION_CAPTCHA_OPTIONS] = array_intersect_key(Oyiso_Registration_Captcha::sanitizeSettings($copy), $copy);
        }

        return $sanitized;
    }

    private static function validateValue(mixed $value, array $spec, string $path): mixed
    {
        $type = $spec['type'];

        if ($type === 'object') {
            if (!$value instanceof stdClass) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确。', ['status' => 400, 'param' => $path]);
            }
            return self::validateObject($value, $spec['properties'], $path . '.');
        }

        if ($type === 'bool') {
            if (!is_bool($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确，应为布尔值。', ['status' => 400, 'param' => $path]);
            }
            return $value;
        }

        if ($type === 'int') {
            if (!is_int($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确，应为整数。', ['status' => 400, 'param' => $path]);
            }
            $min = (int) ($spec['min'] ?? PHP_INT_MIN);
            $max = (int) ($spec['max'] ?? PHP_INT_MAX);
            if ($value < $min || $value > $max) {
                return new WP_Error('oyiso_settings_out_of_range', sprintf('设置项取值需在 %d 至 %d 之间。', $min, $max), ['status' => 400, 'param' => $path]);
            }
            return $value;
        }

        if ($type === 'enum') {
            if (!is_string($value) || !in_array($value, $spec['enum'] ?? [], true)) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值不在允许范围内。', ['status' => 400, 'param' => $path]);
            }
            return $value;
        }

        if ($type === 'string_list') {
            if (!is_array($value) || ($value !== [] && !array_is_list($value))) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确，应为字符串数组。', ['status' => 400, 'param' => $path]);
            }
            $allowed = $spec['enum'] ?? [];
            $clean = [];
            foreach ($value as $item) {
                if (!is_string($item)) {
                    return new WP_Error('oyiso_settings_invalid_value', '数组元素必须为字符串。', ['status' => 400, 'param' => $path]);
                }
                if ($allowed !== [] && !in_array($item, $allowed, true)) {
                    return new WP_Error('oyiso_settings_invalid_value', '数组包含不支持的选项：' . $item, ['status' => 400, 'param' => $path]);
                }
                if (!in_array($item, $clean, true)) {
                    $clean[] = $item;
                }
            }
            return $clean;
        }

        if ($type === 'hex_color') {
            if (!is_string($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '颜色值必须为十六进制字符串。', ['status' => 400, 'param' => $path]);
            }
            $trimmed = trim($value);
            if ($trimmed === '') {
                if (!empty($spec['allowEmpty'])) {
                    return '';
                }
                return new WP_Error('oyiso_settings_invalid_value', '颜色值不能为空。', ['status' => 400, 'param' => $path]);
            }
            $hex = sanitize_hex_color($trimmed);
            if (!$hex) {
                return new WP_Error('oyiso_settings_invalid_value', '颜色格式不正确，应为 #RRGGBB 或 #RGB。', ['status' => 400, 'param' => $path]);
            }
            if (strlen($hex) === 4) {
                $hex = '#' . $hex[1] . $hex[1] . $hex[2] . $hex[2] . $hex[3] . $hex[3];
            }
            return strtolower($hex);
        }

        if ($type === 'slug') {
            if (!is_string($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '路径必须为字符串。', ['status' => 400, 'param' => $path]);
            }
            return function_exists('oyiso_wc_product_table_sanitize_slug')
                ? oyiso_wc_product_table_sanitize_slug($value)
                : sanitize_title($value);
        }

        if ($type === 'url') {
            if (!is_string($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '链接必须为字符串。', ['status' => 400, 'param' => $path]);
            }
            $trimmed = trim($value);
            if ($trimmed === '') {
                return !empty($spec['allowEmpty'])
                    ? ''
                    : new WP_Error('oyiso_settings_invalid_value', '链接不能为空。', ['status' => 400, 'param' => $path]);
            }
            $sanitized = class_exists('Oyiso_Compliance_Popup')
                ? Oyiso_Compliance_Popup::sanitizeUrl($trimmed)
                : esc_url_raw($trimmed, ['http', 'https']);
            if ($sanitized === '') {
                return new WP_Error('oyiso_settings_invalid_value', '链接格式不正确，仅支持 http/https 或站内相对路径。', ['status' => 400, 'param' => $path]);
            }
            return $sanitized;
        }

        if ($type === 'page_id_list') {
            if (!is_array($value) || ($value !== [] && !array_is_list($value))) {
                return new WP_Error('oyiso_settings_invalid_value', '页面列表必须为数组。', ['status' => 400, 'param' => $path]);
            }
            $clean = [];
            foreach ($value as $item) {
                if (!(is_int($item) || (is_string($item) && preg_match('/^[1-9][0-9]*$/D', $item))) || (int) $item <= 0) {
                    return new WP_Error('oyiso_settings_invalid_value', '页面 ID 必须为正整数。', ['status' => 400, 'param' => $path]);
                }
                $id = (string) (int) $item;
                if (!in_array($id, $clean, true)) {
                    $clean[] = $id;
                }
            }
            return $clean;
        }

        if ($type === 'attribute_slug') {
            if (!is_string($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '属性标识必须为字符串。', ['status' => 400, 'param' => $path]);
            }
            $trimmed = trim($value);
            if ($trimmed === '') {
                return '';
            }
            $slug = sanitize_key($trimmed);
            if (!str_starts_with($slug, 'pa_')) {
                return new WP_Error('oyiso_settings_invalid_value', '属性标识须为空或以 pa_ 开头。', ['status' => 400, 'param' => $path]);
            }
            return $slug;
        }

        if ($type === 'agent_language' || $type === 'agent_reply_language') {
            if (!is_string($value)) {
                return new WP_Error('oyiso_settings_invalid_value', '语言配置必须为字符串。', ['status' => 400, 'param' => $path]);
            }
            $trimmed = trim($value);
            if (class_exists('Oyiso_Agent_Personalization')) {
                $error = $type === 'agent_language'
                    ? Oyiso_Agent_Personalization::validateLanguage($trimmed)
                    : Oyiso_Agent_Personalization::validateReplyLanguage($trimmed);
                if ($error !== null) {
                    return new WP_Error('oyiso_settings_invalid_value', $error, ['status' => 400, 'param' => $path]);
                }
            }
            return $trimmed;
        }

        if ($type === 'checkout_core_fields') {
            if (!$value instanceof stdClass) {
                return new WP_Error('oyiso_settings_invalid_value', '核心字段配置必须为对象。', ['status' => 400, 'param' => $path]);
            }
            $defs = class_exists('Oyiso_WC_Checkout_Form') ? Oyiso_WC_Checkout_Form::coreFieldDefinitions() : [];
            $vars = get_object_vars($value);
            $normalized = [];
            foreach ($vars as $fieldKey => $entry) {
                if (!isset($defs[$fieldKey])) {
                    return new WP_Error('oyiso_settings_unknown_field', '不支持的核心字段：' . $fieldKey, ['status' => 400, 'param' => $path . '.' . $fieldKey]);
                }
                if (!$entry instanceof stdClass) {
                    return new WP_Error('oyiso_settings_invalid_value', '字段配置必须为对象。', ['status' => 400, 'param' => $path . '.' . $fieldKey]);
                }
                $entryVars = get_object_vars($entry);
                $supportsValidation = !empty($defs[$fieldKey]['supportsFormatValidation']);
                $supportsPhoneFormat = !empty($defs[$fieldKey]['supportsPhoneFormat']);
                $supportsSplit = !empty($defs[$fieldKey]['supportsSplitHouseNumber']);
                $allowedEntryKeys = ['mode' => true, 'label' => true, 'placeholder' => true];
                if ($supportsValidation) {
                    $allowedEntryKeys['validate_format'] = true;
                }
                if ($supportsPhoneFormat) {
                    $allowedEntryKeys['phone_format'] = true;
                }
                if ($supportsSplit) {
                    $allowedEntryKeys['split_house_number'] = true;
                    $allowedEntryKeys['split_countries'] = true;
                }
                foreach (array_keys($entryVars) as $k) {
                    if (!isset($allowedEntryKeys[$k])) {
                        return new WP_Error('oyiso_settings_unknown_field', '核心字段配置包含不支持的属性：' . $k, ['status' => 400, 'param' => $path . '.' . $fieldKey . '.' . $k]);
                    }
                }
                $mode = $entryVars['mode'] ?? 'default';
                if (!is_string($mode) || !in_array($mode, $defs[$fieldKey]['modes'], true)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'mode 取值不在允许范围内。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.mode']);
                }
                $label = $entryVars['label'] ?? '';
                if (!is_string($label)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'label 必须为字符串。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.label']);
                }
                $placeholder = $entryVars['placeholder'] ?? '';
                if (!is_string($placeholder)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'placeholder 必须为字符串。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.placeholder']);
                }
                $entryNormalized = [
                    'mode' => $mode,
                    'label' => $label,
                    'placeholder' => $placeholder,
                ];
                if ($supportsValidation && array_key_exists('validate_format', $entryVars)) {
                    if (!is_bool($entryVars['validate_format'])) {
                        return new WP_Error('oyiso_settings_invalid_value', 'validate_format 必须为布尔值。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.validate_format']);
                    }
                    $entryNormalized['validate_format'] = $entryVars['validate_format'];
                }
                if ($supportsPhoneFormat && array_key_exists('phone_format', $entryVars)) {
                    $rawPhoneFormat = $entryVars['phone_format'];
                    if (!is_string($rawPhoneFormat) || !in_array($rawPhoneFormat, ['international', 'local'], true)) {
                        return new WP_Error('oyiso_settings_invalid_value', 'phone_format 仅支持 international 或 local。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.phone_format']);
                    }
                    $entryNormalized['phone_format'] = $rawPhoneFormat;
                }
                if ($supportsSplit && array_key_exists('split_house_number', $entryVars)) {
                    if (!is_bool($entryVars['split_house_number'])) {
                        return new WP_Error('oyiso_settings_invalid_value', 'split_house_number 必须为布尔值。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.split_house_number']);
                    }
                    $entryNormalized['split_house_number'] = $entryVars['split_house_number'];
                }
                if ($supportsSplit && array_key_exists('split_countries', $entryVars)) {
                    $rawCountries = $entryVars['split_countries'];
                    if (!is_array($rawCountries) || ($rawCountries !== [] && !array_is_list($rawCountries))) {
                        return new WP_Error('oyiso_settings_invalid_value', 'split_countries 必须为 ISO 国家代码数组。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.split_countries']);
                    }
                    foreach ($rawCountries as $cIdx => $code) {
                        if (!is_string($code) || !preg_match('/^[A-Za-z]{2}$/', trim($code))) {
                            return new WP_Error('oyiso_settings_invalid_value', 'split_countries 仅支持两位 ISO 国家代码（如 PL、DE）。', ['status' => 400, 'param' => $path . '.' . $fieldKey . '.split_countries[' . $cIdx . ']']);
                        }
                    }
                    $entryNormalized['split_countries'] = $rawCountries;
                }
                $normalized[$fieldKey] = $entryNormalized;
            }
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::sanitizeCoreFields($normalized)
                : $normalized;
        }

        if ($type === 'checkout_custom_fields') {
            if (!is_array($value) || ($value !== [] && !array_is_list($value))) {
                return new WP_Error('oyiso_settings_invalid_value', '额外字段必须为数组。', ['status' => 400, 'param' => $path]);
            }
            $rows = [];
            $allowedKeys = [
                'key' => true,
                'label' => true,
                'type' => true,
                'location' => true,
                'required' => true,
                'enabled' => true,
                'placeholder' => true,
                'options' => true,
                'show_in_order_confirmation' => true,
            ];
            foreach ($value as $index => $row) {
                if (!$row instanceof stdClass) {
                    return new WP_Error('oyiso_settings_invalid_value', '额外字段项必须为对象。', ['status' => 400, 'param' => $path . '[' . $index . ']']);
                }
                $vars = get_object_vars($row);
                foreach (array_keys($vars) as $k) {
                    if (!isset($allowedKeys[$k])) {
                        return new WP_Error('oyiso_settings_unknown_field', '额外字段包含不支持的属性：' . $k, ['status' => 400, 'param' => $path . '[' . $index . '].' . $k]);
                    }
                }
                if (!is_string($vars['label'] ?? null) || trim($vars['label']) === '') {
                    return new WP_Error('oyiso_settings_invalid_value', 'label 必须为非空字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].label']);
                }
                if (isset($vars['key']) && !is_string($vars['key'])) {
                    return new WP_Error('oyiso_settings_invalid_value', 'key 必须为字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].key']);
                }
                $fieldType = $vars['type'] ?? 'text';
                if (!is_string($fieldType) || !in_array($fieldType, ['text', 'select', 'checkbox'], true)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'type 必须为 text、select 或 checkbox。', ['status' => 400, 'param' => $path . '[' . $index . '].type']);
                }
                $location = $vars['location'] ?? 'order';
                if (!is_string($location) || !in_array($location, ['order', 'contact', 'address'], true)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'location 必须为 order、contact 或 address。', ['status' => 400, 'param' => $path . '[' . $index . '].location']);
                }
                foreach (['required', 'enabled', 'show_in_order_confirmation'] as $boolKey) {
                    if (array_key_exists($boolKey, $vars) && !is_bool($vars[$boolKey])) {
                        return new WP_Error('oyiso_settings_invalid_value', $boolKey . ' 必须为布尔值。', ['status' => 400, 'param' => $path . '[' . $index . '].' . $boolKey]);
                    }
                }
                if (isset($vars['placeholder']) && !is_string($vars['placeholder'])) {
                    return new WP_Error('oyiso_settings_invalid_value', 'placeholder 必须为字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].placeholder']);
                }
                $optionsRaw = $vars['options'] ?? [];
                $optionsList = [];
                if (is_string($optionsRaw)) {
                    $optionsList = $optionsRaw;
                } elseif (is_array($optionsRaw) && ($optionsRaw === [] || array_is_list($optionsRaw))) {
                    foreach ($optionsRaw as $optIdx => $opt) {
                        if ($opt instanceof stdClass) {
                            $optVars = get_object_vars($opt);
                            if (isset($optVars['value']) && !is_string($optVars['value'])) {
                                return new WP_Error('oyiso_settings_invalid_value', '选项 value 必须为字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].options[' . $optIdx . '].value']);
                            }
                            if (isset($optVars['label']) && !is_string($optVars['label'])) {
                                return new WP_Error('oyiso_settings_invalid_value', '选项 label 必须为字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].options[' . $optIdx . '].label']);
                            }
                            $optionsList[] = [
                                'value' => (string) ($optVars['value'] ?? ''),
                                'label' => (string) ($optVars['label'] ?? ''),
                            ];
                        } elseif (is_string($opt)) {
                            $optionsList[] = $opt;
                        } else {
                            return new WP_Error('oyiso_settings_invalid_value', '选项项必须为对象或字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].options[' . $optIdx . ']']);
                        }
                    }
                } else {
                    return new WP_Error('oyiso_settings_invalid_value', 'options 必须为数组或字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].options']);
                }

                $rows[] = [
                    'key' => (string) ($vars['key'] ?? ''),
                    'label' => $vars['label'],
                    'type' => $fieldType,
                    'location' => $location,
                    'required' => (bool) ($vars['required'] ?? false),
                    'enabled' => array_key_exists('enabled', $vars) ? (bool) $vars['enabled'] : true,
                    'placeholder' => (string) ($vars['placeholder'] ?? ''),
                    'options' => $optionsList,
                    'show_in_order_confirmation' => array_key_exists('show_in_order_confirmation', $vars) ? (bool) $vars['show_in_order_confirmation'] : true,
                ];
            }

            if (class_exists('Oyiso_WC_Checkout_Form')) {
                $error = Oyiso_WC_Checkout_Form::validateCustomFields($rows);
                if ($error !== '') {
                    return new WP_Error('oyiso_settings_invalid_value', $error, ['status' => 400, 'param' => $path]);
                }
                return Oyiso_WC_Checkout_Form::sanitizeCustomFields($rows);
            }
            return $rows;
        }

        if ($type === 'shipping_rules') {
            if (!is_array($value) || ($value !== [] && !array_is_list($value))) {
                return new WP_Error('oyiso_settings_invalid_value', '运输维护规则必须为数组。', ['status' => 400, 'param' => $path]);
            }
            $rows = [];
            foreach ($value as $index => $row) {
                if (!$row instanceof stdClass) {
                    return new WP_Error('oyiso_settings_invalid_value', '规则项必须为对象。', ['status' => 400, 'param' => $path . '[' . $index . ']']);
                }
                $vars = get_object_vars($row);
                $allowedKeys = ['method' => true, 'enabled' => true, 'mode' => true, 'message' => true];
                foreach (array_keys($vars) as $k) {
                    if (!isset($allowedKeys[$k])) {
                        return new WP_Error('oyiso_settings_unknown_field', '规则包含不支持的字段：' . $k, ['status' => 400, 'param' => $path . '[' . $index . '].' . $k]);
                    }
                }
                if (!is_string($vars['method'] ?? null) || !preg_match('/^[a-z0-9_-]+:[1-9][0-9]*$/D', $vars['method'])) {
                    return new WP_Error('oyiso_settings_invalid_value', 'method 格式应为 method_id:instance_id。', ['status' => 400, 'param' => $path . '[' . $index . '].method']);
                }
                if (!is_bool($vars['enabled'] ?? null)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'enabled 必须为布尔值。', ['status' => 400, 'param' => $path . '[' . $index . '].enabled']);
                }
                $mode = $vars['mode'] ?? 'hide';
                if (!is_string($mode) || !in_array($mode, ['hide', 'disabled'], true)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'mode 必须为 hide 或 disabled。', ['status' => 400, 'param' => $path . '[' . $index . '].mode']);
                }
                $message = $vars['message'] ?? '';
                if (!is_string($message)) {
                    return new WP_Error('oyiso_settings_invalid_value', 'message 必须为字符串。', ['status' => 400, 'param' => $path . '[' . $index . '].message']);
                }
                $rows[] = [
                    'method' => $vars['method'],
                    'enabled' => $vars['enabled'],
                    'mode' => $mode,
                    'message' => trim(sanitize_textarea_field($message)),
                ];
            }
            if (class_exists('Oyiso_WC_Shipping_Maintenance')) {
                $error = Oyiso_WC_Shipping_Maintenance::validateRules($rows);
                if ($error !== '') {
                    return new WP_Error('oyiso_settings_invalid_value', $error, ['status' => 400, 'param' => $path]);
                }
                return Oyiso_WC_Shipping_Maintenance::sanitizeRules($rows);
            }
            return $rows;
        }

        // 'string' or 'html'
        if (!is_string($value)) {
            return new WP_Error('oyiso_settings_invalid_value', '设置项的值类型不正确，应为字符串。', ['status' => 400, 'param' => $path]);
        }
        $maxLength = (int) ($spec['maxLength'] ?? 0);
        if ($maxLength > 0 && mb_strlen($value, 'UTF-8') > $maxLength) {
            return new WP_Error('oyiso_settings_out_of_range', sprintf('内容长度不能超过 %d 个字符。', $maxLength), ['status' => 400, 'param' => $path]);
        }
        if (isset($spec['pattern']) && is_string($spec['pattern']) && $spec['pattern'] !== '') {
            $regex = '/' . str_replace('/', '\/', $spec['pattern']) . '/D';
            if (preg_match($regex, $value) !== 1) {
                return new WP_Error('oyiso_settings_invalid_value', '设置项的格式不正确。', ['status' => 400, 'param' => $path]);
            }
        }
        if ($type === 'html') {
            return $value;
        }
        return !empty($spec['multiline']) ? sanitize_textarea_field($value) : sanitize_text_field($value);
    }

    /** Schema-aware merge: merges associative object keys, replaces scalar and list values cleanly. */
    private static function mergePatch(array $stored, array $patch, array $schema): array
    {
        $next = $stored;
        foreach ($patch as $key => $value) {
            $spec = $schema[$key] ?? null;
            $type = is_array($spec) ? ($spec['type'] ?? '') : '';
            if ($type === 'object' && is_array($value)) {
                $existing = is_array($stored[$key] ?? null) ? $stored[$key] : [];
                $next[$key] = self::mergePatch($existing, $value, $spec['properties'] ?? []);
            } elseif ($type === 'checkout_core_fields' && is_array($value)) {
                if ($value === []) {
                    $next[$key] = [];
                } else {
                    $existing = is_array($stored[$key] ?? null) ? $stored[$key] : [];
                    $merged = array_replace($existing, $value);
                    $next[$key] = class_exists('Oyiso_WC_Checkout_Form')
                        ? Oyiso_WC_Checkout_Form::sanitizeCoreFields($merged)
                        : $merged;
                }
            } else {
                $next[$key] = $value;
            }
        }
        return $next;
    }

    /** @return array<string, mixed>|WP_Error */
    private static function save(array $patch): array|WP_Error
    {
        return oyiso_with_settings_lock(static fn(): array|WP_Error => self::savePatch($patch));
    }

    /** @return array<string, mixed>|WP_Error */
    private static function savePatch(array $patch): array|WP_Error
    {
        global $wpdb;

        $schema = self::schema();

        foreach ([['opt-editor-post', 'opt-gutenberg-post'], ['opt-editor-page', 'opt-gutenberg-page']] as [$modeKey, $legacyKey]) {
            $hasMode = array_key_exists($modeKey, $patch);
            $hasLegacy = array_key_exists($legacyKey, $patch);
            if ($hasLegacy && !$hasMode) {
                $patch[$modeKey] = !empty($patch[$legacyKey]) ? 'classic' : 'block';
            } elseif ($hasMode && !$hasLegacy) {
                $patch[$legacyKey] = $patch[$modeKey] !== 'block';
            }
        }

        // Use the stored value for the merge so legacy keys survive read-time migrations.
        $raw = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", self::OPTION));
        if ($wpdb->last_error !== '') {
            return self::saveError();
        }
        $stored = is_string($raw) && is_serialized($raw)
            ? @unserialize($raw, ['allowed_classes' => false])
            : $raw;
        $stored = is_array($stored) ? $stored : [];

        $next = self::mergePatch($stored, $patch, $schema);
        if ($next === $stored) {
            return self::getSettings();
        }

        // Keep core's option sanitizers on submitted values while preserving omitted fields.
        $finalOption = null;
        $preserveOmitted = static function (mixed $sanitized) use ($stored, $patch, $schema, &$finalOption): array {
            if (!is_array($sanitized)) {
                $finalOption = $stored;
                return $stored;
            }
            $changes = array_intersect_key($sanitized, $patch);
            foreach ($changes as $field => $value) {
                $isObject = (($schema[$field]['type'] ?? '') === 'object');
                if ($isObject && is_array($patch[$field]) && is_array($value)) {
                    $changes[$field] = array_intersect_key($value, $patch[$field]);
                } elseif ($isObject && is_array($patch[$field])) {
                    unset($changes[$field]);
                }
            }
            $finalOption = self::mergePatch($stored, $changes, $schema);
            if (class_exists('Oyiso_General_Settings')) {
                $skipTargets = [];
                foreach (Oyiso_General_Settings::STOREFRONT_ACCENT_TARGETS as $target) {
                    $optKey = $target['option'];
                    $fieldKey = $target['key'];
                    if (isset($changes[$optKey]) && is_array($changes[$optKey]) && array_key_exists($fieldKey, $changes[$optKey])) {
                        $skipTargets[$optKey][$fieldKey] = true;
                    }
                }
                $finalOption = Oyiso_General_Settings::syncStorefrontBrandTargets($finalOption, $stored, $skipTargets);
            }
            return $finalOption;
        };
        add_filter('sanitize_option_oyiso', $preserveOmitted, PHP_INT_MAX);
        $previousSuppression = $wpdb->suppress_errors(true);
        try {
            $saved = update_option(self::OPTION, $next);
            $hadDbError = $wpdb->last_error !== '';
        } finally {
            $wpdb->suppress_errors($previousSuppression);
            remove_filter('sanitize_option_oyiso', $preserveOmitted, PHP_INT_MAX);
        }

        if (!$saved && !$hadDbError && $finalOption === $stored) {
            return self::getSettings();
        }

        return $saved ? self::getSettings() : self::saveError();
    }

    private static function saveError(): WP_Error
    {
        return new WP_Error('oyiso_settings_save_failed', '插件设置保存失败。', ['status' => 500]);
    }
}

add_action('rest_api_init', [Oyiso_Settings_REST::class, 'registerRoutes']);
