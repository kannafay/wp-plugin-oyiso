<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/settings-rest.php';

final class Oyiso_MCP_Server
{
    public const OPTION = 'oyiso';
    public const OPTION_ENABLED = 'oyiso_mcp_enabled';
    public const ROUTE_NAMESPACE = 'oyiso/v1';
    public const ROUTE_PATH = '/mcp';
    public const DEFAULT_PROTOCOL = '2025-03-26';
    private const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

    public static function isEnabled(): bool
    {
        $options = get_option(self::OPTION, []);
        return is_array($options) && !empty($options[self::OPTION_ENABLED]);
    }

    public static function endpointUrl(): string
    {
        return rest_url(self::ROUTE_NAMESPACE . self::ROUTE_PATH);
    }

    public static function isMcpAdapterActive(): bool
    {
        return class_exists('WP\\MCP\\Core\\McpAdapter')
            || defined('WP_MCP_DIR')
            || did_action('mcp_adapter_init') > 0
            || has_action('rest_api_init', 'mcp_adapter_init') !== false;
    }

    public static function permissionCheck(): bool|WP_Error
    {
        if (!oyiso_can_access_settings_page()) {
            return false;
        }
        if (!self::isEnabled()) {
            return new WP_Error('oyiso_mcp_disabled', 'MCP 服务尚未启用，请先在插件设置中开启。', ['status' => 403]);
        }
        return true;
    }

    public static function registerRoutes(): void
    {
        register_rest_route(self::ROUTE_NAMESPACE, self::ROUTE_PATH, [
            [
                'methods' => WP_REST_Server::CREATABLE,
                'permission_callback' => [self::class, 'permissionCheck'],
                'callback' => [self::class, 'handlePost'],
            ],
            [
                'methods' => WP_REST_Server::DELETABLE,
                'permission_callback' => [self::class, 'permissionCheck'],
                'callback' => [self::class, 'handleDelete'],
            ],
            [
                'methods' => WP_REST_Server::READABLE,
                'permission_callback' => [self::class, 'permissionCheck'],
                'callback' => [self::class, 'handleGet'],
            ],
        ]);
    }

    public static function registerAbilityCategory(): void
    {
        if (!function_exists('wp_register_ability_category')) {
            return;
        }
        wp_register_ability_category('oyiso-mcp', [
            'label' => '橘子猫头 MCP',
            'description' => '查询与管理橘子猫头插件设置、维护状态与模块概览。',
        ]);
    }

    public static function registerAbilities(): void
    {
        if (!function_exists('wp_register_ability')) {
            return;
        }

        foreach (self::toolDefinitions() as $slug => $tool) {
            $abilityName = 'oyiso/' . $slug;
            $annotations = $tool['annotations'];

            wp_register_ability($abilityName, [
                'label' => $tool['title'],
                'description' => $tool['description'],
                'category' => 'oyiso-mcp',
                'input_schema' => $tool['inputSchema'],
                'output_schema' => [
                    'type' => 'object',
                    'additionalProperties' => true,
                ],
                'permission_callback' => static fn(): bool => oyiso_can_access_settings_page() && self::isEnabled(),
                'execute_callback' => static function (mixed $input = []) use ($slug): array|WP_Error {
                    return self::executeTool($slug, is_array($input) ? $input : []);
                },
                'meta' => [
                    'show_in_rest' => true,
                    'mcp' => [
                        'public' => true,
                        'type' => 'tool',
                    ],
                    'annotations' => [
                        'readonly' => (bool) $annotations['readOnlyHint'],
                        'destructive' => (bool) $annotations['destructiveHint'],
                        'idempotent' => (bool) $annotations['idempotentHint'],
                    ],
                ],
            ]);
        }
    }

    /** @return array<string, array<string, mixed>> */
    public static function toolDefinitions(): array
    {
        $groupEnum = array_keys(Oyiso_Settings_REST::groups());
        $checkoutTemplates = class_exists('Oyiso_WC_Checkout_Maintenance')
            ? array_keys(Oyiso_WC_Checkout_Maintenance::getTemplateOptions())
            : ['default', 'minimal', 'soft', 'sheet', 'editorial', 'banner', 'outline', 'compact'];

        return [
            'get-overview' => [
                'mcpName' => 'oyiso-get-overview',
                'abilityName' => 'oyiso/get-overview',
                'title' => '获取插件运行概览',
                'description' => '返回橘子猫头插件版本、站点环境、各模块启用状态以及当前维护提醒。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => (object) [],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => true,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'get-settings-schema' => [
                'mcpName' => 'oyiso-get-settings-schema',
                'abilityName' => 'oyiso/get-settings-schema',
                'title' => '查看可管理设置字段与约束',
                'description' => '列出所有通过 API/MCP 开放的非敏感设置字段、类型、默认值、允许枚举值及取值范围。修改前建议先查询。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'group' => [
                            'type' => 'string',
                            'description' => '可选分组筛选：' . implode('、', $groupEnum),
                            'enum' => $groupEnum,
                        ],
                    ],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => true,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'get-settings' => [
                'mcpName' => 'oyiso-get-settings',
                'abilityName' => 'oyiso/get-settings',
                'title' => '读取插件当前设置',
                'description' => '读取当前生效的橘子猫头非敏感设置（不包含密钥、Webhook 与自定义代码）。支持按 group 或 fields 过滤。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'group' => [
                            'type' => 'string',
                            'description' => '按分组读取，可选：' . implode('、', $groupEnum),
                            'enum' => $groupEnum,
                        ],
                        'fields' => [
                            'type' => 'array',
                            'items' => ['type' => 'string'],
                            'description' => '只读取指定顶层字段名列表。',
                        ],
                    ],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => true,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'update-settings' => [
                'mcpName' => 'oyiso-update-settings',
                'abilityName' => 'oyiso/update-settings',
                'title' => '更新插件设置',
                'description' => '局部更新已开放的橘子猫头非敏感设置。对象字段按子键合并，数组字段整体替换；任一字段校验失败则整次拒绝不落库。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'settings' => [
                            'type' => 'object',
                            'description' => '要更新的设置键值对象，字段名与类型须符合 get-settings-schema 返回的约束。',
                            'additionalProperties' => true,
                        ],
                    ],
                    'required' => ['settings'],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => false,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'get-maintenance-status' => [
                'mcpName' => 'oyiso-get-maintenance-status',
                'abilityName' => 'oyiso/get-maintenance-status',
                'title' => '查看结账与配送维护状态',
                'description' => '读取下单维护开关与弹窗配置、运输方式维护规则，以及当前 WooCommerce 已启用的配送方式列表。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => (object) [],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => true,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'set-checkout-maintenance' => [
                'mcpName' => 'oyiso-set-checkout-maintenance',
                'abilityName' => 'oyiso/set-checkout-maintenance',
                'title' => '切换或配置结账弹窗',
                'description' => '快捷开启/关闭 WooCommerce 结账弹窗（支持下单维护拦截或下单前二次确认二选一），并同步更新弹窗样式与文案。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'enabled' => ['type' => 'boolean', 'description' => '是否开启结账弹窗。'],
                        'mode' => ['type' => 'string', 'enum' => ['block', 'confirm'], 'description' => '触发模式：block 为下单维护拦截，confirm 为下单前二次确认。'],
                        'template' => ['type' => 'string', 'enum' => $checkoutTemplates, 'description' => '弹窗模板样式。'],
                        'theme' => ['type' => 'string', 'enum' => ['light', 'dark'], 'description' => '弹窗明暗主题。'],
                        'accent' => ['type' => 'string', 'description' => '强调色 HEX 色值（如 #3858e9）。'],
                        'title' => ['type' => 'string', 'description' => '维护拦截弹窗标题。'],
                        'message' => ['type' => 'string', 'description' => '维护拦截提示正文（支持安全 HTML）。'],
                        'button' => ['type' => 'string', 'description' => '维护拦截关闭按钮文案。'],
                        'confirm_title' => ['type' => 'string', 'description' => '下单前确认框标题。'],
                        'confirm_message' => ['type' => 'string', 'description' => '下单前确认框提示正文（支持安全 HTML）。'],
                        'confirm_button' => ['type' => 'string', 'description' => '确认提交按钮文案。'],
                        'confirm_cancel_button' => ['type' => 'string', 'description' => '取消返回按钮文案。'],
                    ],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => false,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
            'list-dynamic-options' => [
                'mcpName' => 'oyiso-list-dynamic-options',
                'abilityName' => 'oyiso/list-dynamic-options',
                'title' => '查询站点动态可选项',
                'description' => '获取当前站点动态选项列表（支持评论的内容类型、已启用的运输方式、商品属性、缩略图规格、结账定制国家及商品目录列），便于精准构造设置参数。',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => (object) [],
                    'additionalProperties' => false,
                ],
                'annotations' => [
                    'readOnlyHint' => true,
                    'destructiveHint' => false,
                    'idempotentHint' => true,
                    'openWorldHint' => false,
                ],
            ],
        ];
    }

    /** @return list<array<string, mixed>> */
    public static function mcpToolList(): array
    {
        $tools = [];
        foreach (self::toolDefinitions() as $tool) {
            $tools[] = [
                'name' => $tool['mcpName'],
                'title' => $tool['title'],
                'description' => $tool['description'],
                'inputSchema' => $tool['inputSchema'],
                'annotations' => $tool['annotations'],
            ];
        }
        return $tools;
    }

    /** @return list<array<string, string>> */
    public static function mcpResourceList(): array
    {
        return [
            [
                'uri' => 'oyiso://overview',
                'name' => 'overview',
                'title' => '插件运行概览',
                'description' => '橘子猫头插件版本、环境、模块状态与维护提醒。',
                'mimeType' => 'application/json',
            ],
            [
                'uri' => 'oyiso://settings',
                'name' => 'settings',
                'title' => '当前插件设置',
                'description' => '所有已开放非敏感设置项的当前生效值。',
                'mimeType' => 'application/json',
            ],
            [
                'uri' => 'oyiso://settings-schema',
                'name' => 'settings-schema',
                'title' => '设置字段与约束 Schema',
                'description' => '所有已开放非敏感设置项的类型、默认值、枚举及范围说明。',
                'mimeType' => 'application/json',
            ],
        ];
    }

    /** @param array<string, mixed> $arguments
     *  @return array<string, mixed>|WP_Error
     */
    public static function executeTool(string $name, array $arguments = []): array|WP_Error
    {
        $slug = self::normalizeToolSlug($name);
        $defs = self::toolDefinitions();
        if ($slug === null || !isset($defs[$slug])) {
            return new WP_Error('oyiso_mcp_unknown_tool', '未找到指定的 MCP 工具：' . $name, ['status' => 404]);
        }

        return match ($slug) {
            'get-overview' => self::buildOverview(),
            'get-settings-schema' => self::buildSchemaResult($arguments),
            'get-settings' => self::buildSettingsResult($arguments),
            'update-settings' => self::handleUpdateSettings($arguments),
            'get-maintenance-status' => self::buildMaintenanceStatus(),
            'set-checkout-maintenance' => self::handleSetCheckoutMaintenance($arguments),
            'list-dynamic-options' => self::buildDynamicOptions(),
            default => new WP_Error('oyiso_mcp_unknown_tool', '未找到指定的 MCP 工具：' . $name, ['status' => 404]),
        };
    }

    private static function normalizeToolSlug(string $name): ?string
    {
        $trimmed = trim($name);
        if ($trimmed === '') {
            return null;
        }
        $defs = self::toolDefinitions();
        if (isset($defs[$trimmed])) {
            return $trimmed;
        }
        if (str_starts_with($trimmed, 'oyiso/')) {
            $slug = substr($trimmed, 6);
            return isset($defs[$slug]) ? $slug : null;
        }
        if (str_starts_with($trimmed, 'oyiso-')) {
            $slug = substr($trimmed, 6);
            return isset($defs[$slug]) ? $slug : null;
        }
        return null;
    }

    private static function pluginVersion(): string
    {
        static $version = null;
        if ($version !== null) {
            return $version;
        }
        $file = dirname(__DIR__) . '/oyiso.php';
        if (is_readable($file)) {
            $head = file_get_contents($file, false, null, 0, 2048);
            if (is_string($head) && preg_match('/^[ \t\/*#@]*Version:\s*([^\r\n]+)/mi', $head, $m)) {
                $version = trim($m[1]);
                return $version;
            }
        }
        $version = '2.0.0';
        return $version;
    }

    /** @return array<string, mixed> */
    private static function buildOverview(): array
    {
        $settings = Oyiso_Settings_REST::getSettings();
        $wcActive = class_exists('WooCommerce');
        $hasWcModules = class_exists('Oyiso_WC_Checkout_Maintenance');

        $securityCount = (int) !empty($settings['opt-disable-pingback'])
            + (int) !empty($settings['opt-disable-xmlrpc'])
            + (int) !empty($settings['opt-disable-file-edit'])
            + (int) !empty($settings['opt-limit-login'])
            + (int) !empty($settings['opt-checkout-input-protection'])
            + (int) !empty($settings['opt-registration-captcha']);

        $updateBlocked = (int) !empty($settings['opt-ban-wp-core-auto-update'])
            + (int) !empty($settings['opt-ban-wp-plugin-auto-update'])
            + (int) !empty($settings['opt-ban-wp-theme-auto-update']);

        $postEditor = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('post', $settings)
            : (!empty($settings['opt-gutenberg-post']) ? 'classic' : 'block');
        $pageEditor = class_exists('Oyiso_Post_Editor')
            ? Oyiso_Post_Editor::resolveModeForType('page', $settings)
            : (!empty($settings['opt-gutenberg-page']) ? 'classic' : 'block');

        $modules = [
            'editor_comments' => [
                'post_editor' => $postEditor,
                'page_editor' => $pageEditor,
                'classic_editor' => $postEditor === 'classic' || $pageEditor === 'classic',
                'oyiso_editor' => $postEditor === 'oyiso' || $pageEditor === 'oyiso',
                'disable_comments' => !empty($settings['opt-disable-comments']),
            ],
            'security' => [
                'enabled_count' => $securityCount,
                'total' => 6,
            ],
            'auto_updates_blocked' => [
                'blocked_count' => $updateBlocked,
                'total' => 3,
            ],
            'extensions' => [
                'elementor_widgets' => !empty($settings['opt-elementor-widgets']),
                'seopress_remove_archive_links' => !empty($settings['oyiso_seopress_remove_archive_links']),
                'compliance_popup_enabled' => !empty($settings['oyiso_compliance_popup_enabled']),
            ],
            'ai_agent' => [
                'enabled' => !empty($settings['agent_enabled']),
                'frontend_enabled' => !empty($settings['agent_frontend']),
            ],
            'api' => [
                'rest_api_enabled' => Oyiso_Settings_REST::isEnabled(),
                'mcp_enabled' => self::isEnabled(),
            ],
        ];

        $alerts = [];
        if ($hasWcModules) {
            $quickOps = is_array($settings['oyiso_wc_variation_quick_ops'] ?? null) ? $settings['oyiso_wc_variation_quick_ops'] : [];
            $checkoutOpts = is_array($settings['oyiso_wc_checkout_maintenance_options'] ?? null) ? $settings['oyiso_wc_checkout_maintenance_options'] : [];
            $checkoutMode = ($checkoutOpts['mode'] ?? 'block') === 'confirm' ? 'confirm' : 'block';
            $modules['woocommerce'] = [
                'product_table_enabled' => !empty($settings['oyiso_wc_product_table_enabled']),
                'product_table_url' => ($wcActive && !empty($settings['oyiso_wc_product_table_enabled']) && class_exists('Oyiso_WC_Product_Table'))
                    ? Oyiso_WC_Product_Table::getRouteUrl()
                    : '',
                'variation_split_enabled' => !empty($settings['oyiso_wc_variation_split_enabled']),
                'variation_swatches_enabled' => !empty($settings['oyiso_wc_variation_swatches_enabled']),
                'post_product_cards_enabled' => !empty($settings['oyiso_wc_post_product_cards_enabled']),
                'variation_quick_ops_enabled' => count(array_filter($quickOps)),
                'checkout_form_enabled' => !empty($settings['oyiso_wc_checkout_form_enabled']),
                'checkout_maintenance_enabled' => !empty($settings['oyiso_wc_checkout_maintenance_enabled']),
                'checkout_dialog_mode' => $checkoutMode,
                'shipping_maintenance_enabled' => !empty($settings['oyiso_wc_shipping_maintenance_enabled']),
                'shipping_maintenance_rule_count' => count(is_array($settings['oyiso_wc_shipping_maintenance_rules'] ?? null) ? $settings['oyiso_wc_shipping_maintenance_rules'] : []),
                'telegram_notify_enabled' => !empty($settings['woo_notify']),
                'order_screenshot_archive_enabled' => !empty($settings['woo_new_order_email_html_archive']),
            ];
            if ($wcActive && !empty($settings['oyiso_wc_checkout_maintenance_enabled']) && $checkoutMode === 'block') {
                $alerts[] = ['module' => 'checkout_maintenance', 'message' => '下单维护已开启'];
            }
            if ($wcActive && !empty($settings['oyiso_wc_shipping_maintenance_enabled'])) {
                $alerts[] = ['module' => 'shipping_maintenance', 'message' => '运输方式维护已开启'];
            }
        }

        return [
            'plugin' => [
                'name' => '橘子猫头',
                'version' => self::pluginVersion(),
            ],
            'environment' => [
                'site_url' => home_url('/'),
                'wordpress_version' => (string) get_bloginfo('version'),
                'php_version' => PHP_VERSION,
                'woocommerce_active' => $wcActive,
                'mcp_adapter_active' => self::isMcpAdapterActive(),
            ],
            'alerts' => $alerts,
            'modules' => $modules,
        ];
    }

    /** @param array<string, mixed> $arguments
     *  @return array<string, mixed>|WP_Error
     */
    private static function buildSchemaResult(array $arguments): array|WP_Error
    {
        $groups = Oyiso_Settings_REST::groups();
        $group = null;
        if (isset($arguments['group'])) {
            if (!is_string($arguments['group']) || !isset($groups[$arguments['group']])) {
                return new WP_Error('oyiso_mcp_invalid_group', '不支持的设置分组。', ['status' => 400]);
            }
            $group = $arguments['group'];
        }

        $schema = Oyiso_Settings_REST::schema();
        if ($group !== null) {
            $schema = array_filter($schema, static fn(array $spec): bool => ($spec['group'] ?? '') === $group);
        }

        return [
            'groups' => $groups,
            'fields' => $schema,
        ];
    }

    /** @param array<string, mixed> $arguments
     *  @return array<string, mixed>|WP_Error
     */
    private static function buildSettingsResult(array $arguments): array|WP_Error
    {
        $groups = Oyiso_Settings_REST::groups();
        $group = null;
        if (isset($arguments['group'])) {
            if (!is_string($arguments['group']) || !isset($groups[$arguments['group']])) {
                return new WP_Error('oyiso_mcp_invalid_group', '不支持的设置分组。', ['status' => 400]);
            }
            $group = $arguments['group'];
        }

        $fields = null;
        if (isset($arguments['fields'])) {
            if (!is_array($arguments['fields'])) {
                return new WP_Error('oyiso_mcp_invalid_fields', 'fields 必须为字符串数组。', ['status' => 400]);
            }
            $fields = array_values(array_filter($arguments['fields'], 'is_string'));
        }

        return [
            'settings' => Oyiso_Settings_REST::getSettings($group, $fields),
        ];
    }

    /** @param array<string, mixed> $arguments
     *  @return array<string, mixed>|WP_Error
     */
    private static function handleUpdateSettings(array $arguments): array|WP_Error
    {
        $patch = $arguments['settings'] ?? null;
        if (!is_array($patch) || $patch === []) {
            return new WP_Error('oyiso_settings_empty_patch', '请在 settings 参数中提供至少一项要更新的设置。', ['status' => 400]);
        }
        $updatedKeys = array_keys($patch);
        $saved = Oyiso_Settings_REST::applyPatch($patch);
        if (is_wp_error($saved)) {
            return $saved;
        }
        return [
            'updated_fields' => $updatedKeys,
            'settings' => array_intersect_key($saved, array_flip($updatedKeys)),
        ];
    }

    /** @return array<string, mixed>|WP_Error */
    private static function buildMaintenanceStatus(): array|WP_Error
    {
        if (!class_exists('Oyiso_WC_Checkout_Maintenance')) {
            return new WP_Error('oyiso_mcp_wc_inactive', '当前站点未启用 WooCommerce。', ['status' => 400]);
        }
        $settings = Oyiso_Settings_REST::getSettings('wc_checkout_shipping');
        return [
            'checkout_maintenance' => [
                'enabled' => (bool) ($settings['oyiso_wc_checkout_maintenance_enabled'] ?? false),
                'options' => $settings['oyiso_wc_checkout_maintenance_options'] ?? [],
            ],
            'shipping_maintenance' => [
                'enabled' => (bool) ($settings['oyiso_wc_shipping_maintenance_enabled'] ?? false),
                'rules' => $settings['oyiso_wc_shipping_maintenance_rules'] ?? [],
                'available_methods' => class_exists('Oyiso_WC_Shipping_Maintenance')
                    ? Oyiso_WC_Shipping_Maintenance::getMethodGroups()
                    : [],
            ],
        ];
    }

    /** @param array<string, mixed> $arguments
     *  @return array<string, mixed>|WP_Error
     */
    private static function handleSetCheckoutMaintenance(array $arguments): array|WP_Error
    {
        if (!class_exists('Oyiso_WC_Checkout_Maintenance')) {
            return new WP_Error('oyiso_mcp_wc_inactive', '当前站点未启用 WooCommerce。', ['status' => 400]);
        }

        $patch = [];
        if (array_key_exists('enabled', $arguments)) {
            $patch['oyiso_wc_checkout_maintenance_enabled'] = $arguments['enabled'];
        }
        $optionKeys = [
            'mode', 'template', 'theme', 'accent',
            'title', 'message', 'button',
            'confirm_title', 'confirm_message', 'confirm_button', 'confirm_cancel_button',
        ];
        $optionsPatch = [];
        foreach ($optionKeys as $key) {
            if (array_key_exists($key, $arguments)) {
                $optionsPatch[$key] = $arguments[$key];
            }
        }
        if ($optionsPatch !== []) {
            $patch['oyiso_wc_checkout_maintenance_options'] = $optionsPatch;
        }
        if ($patch === []) {
            return new WP_Error('oyiso_settings_empty_patch', '请至少提供 enabled 或弹窗配置字段之一。', ['status' => 400]);
        }

        $saved = Oyiso_Settings_REST::applyPatch($patch);
        if (is_wp_error($saved)) {
            return $saved;
        }

        return [
            'enabled' => (bool) ($saved['oyiso_wc_checkout_maintenance_enabled'] ?? false),
            'options' => $saved['oyiso_wc_checkout_maintenance_options'] ?? [],
        ];
    }

    /** @return array<string, mixed> */
    private static function buildDynamicOptions(): array
    {
        $data = [
            'comment_post_types' => class_exists('Oyiso_Comments_Protection')
                ? Oyiso_Comments_Protection::postTypeOptions()
                : ['post' => '文章', 'page' => '页面'],
        ];

        if (class_exists('Oyiso_WC_Shipping_Maintenance')) {
            $data['shipping_methods'] = Oyiso_WC_Shipping_Maintenance::getMethodGroups();
        }
        if (class_exists('Oyiso_WC_Variation_Swatches')) {
            $data['product_attributes'] = Oyiso_WC_Variation_Swatches::getAttributeSelectOptions();
            $data['swatch_image_sizes'] = Oyiso_WC_Variation_Swatches::getImageSizeOptions();
        }
        if (class_exists('Oyiso_WC_Post_Product_Cards')) {
            $data['post_product_cards_templates'] = Oyiso_WC_Post_Product_Cards::getTemplateDefinitions();
            $data['post_product_cards_placements'] = Oyiso_WC_Post_Product_Cards::getPlacementLabels();
        }
        if (function_exists('oyiso_wc_checkout_form_get_country_options')) {
            $data['checkout_countries'] = oyiso_wc_checkout_form_get_country_options();
        }
        if (class_exists('Oyiso_WC_Checkout_Form')) {
            $data['checkout_core_fields'] = array_values(Oyiso_WC_Checkout_Form::coreFieldDefinitions());
        }
        if (class_exists('Oyiso_WC_Product_Table')) {
            $data['product_table_fields'] = Oyiso_WC_Product_Table::getOptionalFieldOptions();
        }

        return $data;
    }

    public static function handleDelete(): WP_REST_Response
    {
        return new WP_REST_Response(['closed' => true], 200, [
            'Cache-Control' => 'no-store, private',
            'MCP-Protocol-Version' => self::DEFAULT_PROTOCOL,
        ]);
    }

    public static function handleGet(): WP_Error
    {
        return new WP_Error('oyiso_mcp_method_not_allowed', '请通过 POST 发送 MCP Streamable HTTP JSON-RPC 请求。', ['status' => 405]);
    }

    public static function handlePost(WP_REST_Request $request): WP_REST_Response
    {
        $protocolHeader = $request->get_header('mcp-protocol-version');
        $activeProtocol = is_string($protocolHeader) && in_array($protocolHeader, self::SUPPORTED_PROTOCOLS, true)
            ? $protocolHeader
            : self::DEFAULT_PROTOCOL;

        $headers = [
            'Cache-Control' => 'no-store, private',
            'MCP-Protocol-Version' => $activeProtocol,
        ];

        $raw = $request->get_body();
        $decoded = json_decode($raw, true);
        if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
            return new WP_REST_Response(self::jsonRpcError(null, -32700, 'Parse error: 无效的 JSON 请求体。'), 400, $headers);
        }

        // JSON-RPC 2.0 batch support
        if ($decoded !== [] && array_is_list($decoded)) {
            if (count($decoded) > 20) {
                return new WP_REST_Response(self::jsonRpcError(null, -32600, 'Invalid Request: 批处理单次最多包含 20 条请求。'), 400, $headers);
            }
            $responses = [];
            foreach ($decoded as $item) {
                if (!is_array($item)) {
                    $responses[] = self::jsonRpcError(null, -32600, 'Invalid Request');
                    continue;
                }
                [$reply, $negotiated] = self::dispatchJsonRpc($item);
                if ($negotiated !== null) {
                    $headers['MCP-Protocol-Version'] = $negotiated;
                }
                if ($reply !== null) {
                    $responses[] = $reply;
                }
            }
            if ($responses === []) {
                return new WP_REST_Response(null, 202, $headers);
            }
            return new WP_REST_Response($responses, 200, $headers);
        }

        [$reply, $negotiated] = self::dispatchJsonRpc($decoded);
        if ($negotiated !== null) {
            $headers['MCP-Protocol-Version'] = $negotiated;
        }
        if ($reply === null) {
            return new WP_REST_Response(null, 202, $headers);
        }

        return new WP_REST_Response($reply, 200, $headers);
    }

    /** @param array<string, mixed> $payload
     *  @return array{0: array<string, mixed>|null, 1: string|null}
     */
    private static function dispatchJsonRpc(array $payload): array
    {
        $hasId = array_key_exists('id', $payload);
        $id = $hasId ? $payload['id'] : null;

        if (($payload['jsonrpc'] ?? null) !== '2.0' || !is_string($payload['method'] ?? null) || $payload['method'] === '') {
            return [self::jsonRpcError($id, -32600, 'Invalid Request: 需要有效的 jsonrpc 2.0 与 method 字段。'), null];
        }

        $method = $payload['method'];
        $params = $payload['params'] ?? [];
        if ($params !== null && !is_array($params)) {
            return [$hasId ? self::jsonRpcError($id, -32602, 'Invalid params: params 必须为对象。') : null, null];
        }
        $params = is_array($params) ? $params : [];

        // Notifications (no id) require no JSON-RPC response body
        if (!$hasId) {
            return [null, null];
        }

        if ($method === 'initialize') {
            $requested = is_string($params['protocolVersion'] ?? null) ? $params['protocolVersion'] : self::DEFAULT_PROTOCOL;
            $negotiated = in_array($requested, self::SUPPORTED_PROTOCOLS, true) ? $requested : self::DEFAULT_PROTOCOL;
            return [
                self::jsonRpcResult($id, [
                    'protocolVersion' => $negotiated,
                    'capabilities' => [
                        'tools' => ['listChanged' => false],
                        'resources' => ['subscribe' => false, 'listChanged' => false],
                    ],
                    'serverInfo' => [
                        'name' => 'oyiso-plugin',
                        'title' => '橘子猫头 (Oyiso)',
                        'version' => self::pluginVersion(),
                    ],
                    'instructions' => '使用 oyiso-get-overview、oyiso-get-settings-schema 和 oyiso-get-settings 查询当前配置与约束，再用 oyiso-update-settings 或 oyiso-set-checkout-maintenance 提交局部修改。密钥与自定义代码未开放。',
                ]),
                $negotiated,
            ];
        }

        if ($method === 'ping') {
            return [self::jsonRpcResult($id, (object) []), null];
        }

        if ($method === 'tools/list') {
            return [self::jsonRpcResult($id, ['tools' => self::mcpToolList()]), null];
        }

        if ($method === 'tools/call') {
            $toolName = $params['name'] ?? null;
            if (!is_string($toolName) || $toolName === '') {
                return [self::jsonRpcError($id, -32602, 'Invalid params: 缺少工具名 name。'), null];
            }
            $arguments = $params['arguments'] ?? [];
            if (!is_array($arguments)) {
                return [self::jsonRpcError($id, -32602, 'Invalid params: arguments 必须为对象。'), null];
            }
            if (self::normalizeToolSlug($toolName) === null) {
                return [self::jsonRpcError($id, -32602, '未知工具：' . $toolName), null];
            }

            $result = self::executeTool($toolName, $arguments);
            if (is_wp_error($result)) {
                $errPayload = [
                    'error' => $result->get_error_code(),
                    'message' => $result->get_error_message(),
                ];
                $errData = $result->get_error_data();
                if (is_array($errData) && isset($errData['param'])) {
                    $errPayload['param'] = $errData['param'];
                }
                return [
                    self::jsonRpcResult($id, [
                        'content' => [[
                            'type' => 'text',
                            'text' => (string) wp_json_encode($errPayload, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
                        ]],
                        'structuredContent' => $errPayload,
                        'isError' => true,
                    ]),
                    null,
                ];
            }

            return [
                self::jsonRpcResult($id, [
                    'content' => [[
                        'type' => 'text',
                        'text' => (string) wp_json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
                    ]],
                    'structuredContent' => $result,
                    'isError' => false,
                ]),
                null,
            ];
        }

        if ($method === 'resources/list') {
            return [self::jsonRpcResult($id, ['resources' => self::mcpResourceList()]), null];
        }

        if ($method === 'resources/read') {
            $uri = $params['uri'] ?? null;
            if (!is_string($uri) || $uri === '') {
                return [self::jsonRpcError($id, -32602, 'Invalid params: 缺少资源 uri。'), null];
            }
            $resourceData = match ($uri) {
                'oyiso://overview' => self::buildOverview(),
                'oyiso://settings' => Oyiso_Settings_REST::getSettings(),
                'oyiso://settings-schema' => [
                    'groups' => Oyiso_Settings_REST::groups(),
                    'fields' => Oyiso_Settings_REST::schema(),
                ],
                default => null,
            };
            if ($resourceData === null) {
                return [self::jsonRpcError($id, -32002, 'Resource not found: ' . $uri), null];
            }
            return [
                self::jsonRpcResult($id, [
                    'contents' => [[
                        'uri' => $uri,
                        'mimeType' => 'application/json',
                        'text' => (string) wp_json_encode($resourceData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
                    ]],
                ]),
                null,
            ];
        }

        return [self::jsonRpcError($id, -32601, 'Method not found: ' . $method), null];
    }

    /** @return array<string, mixed> */
    private static function jsonRpcResult(mixed $id, mixed $result): array
    {
        return [
            'jsonrpc' => '2.0',
            'id' => $id,
            'result' => $result,
        ];
    }

    /** @return array<string, mixed> */
    private static function jsonRpcError(mixed $id, int $code, string $message): array
    {
        return [
            'jsonrpc' => '2.0',
            'id' => $id,
            'error' => [
                'code' => $code,
                'message' => $message,
            ],
        ];
    }
}

add_action('rest_api_init', [Oyiso_MCP_Server::class, 'registerRoutes']);
add_action('wp_abilities_api_categories_init', [Oyiso_MCP_Server::class, 'registerAbilityCategory']);
add_action('wp_abilities_api_init', [Oyiso_MCP_Server::class, 'registerAbilities']);
