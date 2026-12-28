<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * Reuse the abilities published by WoodMart MCP and other local MCP plugins.
 * @phpstan-import-type Run from Oyiso_Agent_Store
 */
final class Oyiso_Agent_MCP
{
    public const BUILTIN_NAMESPACE = 'oyiso-woocommerce';
    public const SETTINGS_VERSION = 'agent_plugin_tools_version';

    /** @param array<string, mixed>|null $options
     * @return list<string>
     */
    public static function namespaces(?array $options = null): array
    {
        $options ??= Oyiso_Agent_Config::options();
        $stored = $options['agent_mcp_namespaces'] ?? ['woodmart'];
        $namespaces = is_array($stored) ? array_values(array_filter($stored, 'is_string')) : [];
        // Older settings always enabled built-in WooCommerce tools independently of MCP.
        if (!in_array($options[self::SETTINGS_VERSION] ?? null, [1, '1', 2, '2'], true)) $namespaces[] = self::BUILTIN_NAMESPACE;
        if (!in_array($options[self::SETTINGS_VERSION] ?? null, [2, '2'], true)) $namespaces[] = 'oyiso-wordpress';
        return array_values(array_unique($namespaces));
    }

    public static function builtinEnabled(bool $fresh = false): bool
    {
        return in_array(self::BUILTIN_NAMESPACE, self::namespaces(Oyiso_Agent_Config::options($fresh)), true);
    }

    /** @return array<string, array<string, WP_Ability>> */
    private static function plugins(): array
    {
        $plugins = [];
        if (function_exists('wp_get_ability')) foreach (array_merge(array_diff(Oyiso_Agent_Content::TOOLS, Oyiso_Agent_Query::LEGACY), ['prepare-post-status'], Oyiso_Agent_Menus::TOOLS, Oyiso_Agent_Plugins::TOOLS, Oyiso_Agent_Query::TOOLS) as $name) { $ability = wp_get_ability('oyiso/' . $name); if ($ability !== null) $plugins['wordpress'][$ability->get_name()] = $ability; }
        $builtins = Oyiso_Agent_Abilities::woocommerce();
        if ($builtins !== []) $plugins['woocommerce'] = $builtins;
        foreach (Oyiso_Agent_Query_Catalog::sources() as $source) foreach (Oyiso_Agent_Query::TOOLS as $name) {
            $ability = wp_get_ability('oyiso/' . $name);
            if ($ability !== null) $plugins[Oyiso_Agent_Query_Catalog::pluginGroup($source->namespace)][$ability->get_name()] = $ability;
        }
        foreach (self::catalog() as $name => $ability) { $namespace = explode('/', $name, 2)[0]; $plugins[$namespace === 'core' ? 'wordpress' : $namespace][$name] = $ability; }
        ksort($plugins);
        return isset($plugins['wordpress']) ? ['wordpress' => $plugins['wordpress']] + $plugins : $plugins;
    }

    public static function assets(string $hook): void
    {
        if ($hook !== 'plugins_page_oyiso' || !current_user_can('manage_options') || is_network_admin() || is_user_admin()) return;
        wp_enqueue_style('oyiso-mcp-settings', plugins_url('assets/mcp-settings.css', __FILE__), ['oyiso-admin-theme'], (string) filemtime(__DIR__ . '/assets/mcp-settings.css'));
    }

    /** @return array{supported:bool, settingsVersionName:string, writeOptionName:string, hasWoodmart:bool, plugins:list<array<string, mixed>>, pendingPlugins:list<array{id:string, label:string, typeLabel:string, status:string, toolCount:int, tools:list<array{name:string, label:string, kind:string}>, canEnable:bool, settingsUrl:string}>, enableUrl:string, restNonce:string} */
    public static function widgetData(): array
    {
        if (!Oyiso_Agent_Config::supported()) {
            return [
                'supported' => false,
                'settingsVersionName' => self::SETTINGS_VERSION,
                'writeOptionName' => Oyiso_Agent_Permissions::OPTION,
                'hasWoodmart' => false,
                'plugins' => [],
                'pendingPlugins' => [],
                'enableUrl' => '',
                'restNonce' => '',
            ];
        }
        $plugins = self::plugins();
        $granted = array_fill_keys(Oyiso_Agent_Permissions::configured(), true);
        $namespaces = self::namespaces();
        $writable = Oyiso_Agent_Permissions::writable();
        $rows = [];
        foreach ($plugins as $namespace => $tools) {
            $label = self::namespaceLabel($namespace);
            $writes = array_intersect_key($writable, $tools);
            $members = self::pluginMembers($namespace, $tools);
            $toolList = [];
            foreach ($tools as $ability) {
                $name = $ability->get_name();
                $kind = isset($writes[$name]) ? '写入' : (Oyiso_Agent_Permissions::required($name) !== null ? '方案预览' : '只读');
                if ($name === 'oyiso/dismiss-product-trash') {
                    $kind = '取消方案';
                }
                $toolList[] = [
                    'name' => $name,
                    'label' => $ability->get_label(),
                    'kind' => $kind,
                ];
            }
            $rows[] = [
                'namespace' => $namespace,
                'label' => $label,
                'typeLabel' => $namespace === 'wordpress' ? '系统' : '插件',
                'description' => match ($namespace) {
                    'wordpress' => '文章、页面、菜单、插件管理和站点信息，',
                    'woocommerce' => '商品管理、订单统计等，',
                    default => '',
                },
                'tools' => $toolList,
                'members' => $members,
                'enabledMembers' => array_values(array_intersect($members, $namespaces)),
                'writes' => array_keys($writes),
                'grantedWrites' => array_keys(array_intersect_key($writes, $granted)),
            ];
        }
        return [
            'supported' => true,
            'settingsVersionName' => self::SETTINGS_VERSION,
            'writeOptionName' => Oyiso_Agent_Permissions::OPTION,
            'hasWoodmart' => isset($plugins['woodmart']),
            'plugins' => $rows,
            'pendingPlugins' => self::pendingPlugins($plugins),
            'enableUrl' => rest_url('oyiso-agent/v1/mcp/enable'),
            'restNonce' => wp_create_nonce('wp_rest'),
        ];
    }

    public static function routes(): void
    {
        register_rest_route('oyiso-agent/v1', '/mcp/enable', [
            'methods' => 'POST',
            'permission_callback' => static fn(): bool => current_user_can('manage_options'),
            'callback' => [self::class, 'enablePluginRoute'],
            'args' => [
                'plugin' => [
                    'type' => 'string',
                    'required' => true,
                    'minLength' => 1,
                    'maxLength' => 64,
                ],
            ],
        ]);
    }

    /** @param WP_REST_Request<array{plugin?:string}> $request */
    public static function enablePluginRoute(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        if (!Oyiso_Agent_Config::supported()) {
            return new WP_Error('agent_not_ready', 'AI Agent 需要 WordPress 7.0 或以上版本，当前环境暂不可用。', ['status' => 400]);
        }
        $plugin = $request->get_param('plugin');
        $result = self::enablePendingPlugin(is_string($plugin) ? $plugin : '');
        return is_wp_error($result) ? $result : new WP_REST_Response($result, 200, ['Cache-Control' => 'no-store, private']);
    }

    /**
     * Scan active plugins whose MCP/Abilities exposure is currently turned off.
     *
     * @param array<string, array<string, WP_Ability>>|null $activePlugins
     * @return list<array{id:string, label:string, typeLabel:string, status:string, toolCount:int, tools:list<array{name:string, label:string, kind:string}>, canEnable:bool, settingsUrl:string}>
     */
    public static function pendingPlugins(?array $activePlugins = null): array
    {
        if (!Oyiso_Agent_Config::supported()) {
            return [];
        }
        $active = $activePlugins ?? self::plugins();
        $hiddenTools = self::hiddenMcpTools($active);
        $pending = [];
        $handled = [];

        if (self::elementorMcpAvailable()) {
            $handled['elementor'] = true;
            if (!isset($active['elementor']) && !self::elementorMcpEnabled()) {
                $tools = self::elementorPreviewTools();
                $pending['elementor'] = [
                    'id' => 'elementor',
                    'label' => 'Elementor',
                    'typeLabel' => '插件',
                    'status' => 'MCP 功能未开启',
                    'toolCount' => count($tools),
                    'tools' => $tools,
                    'canEnable' => self::elementorMcpCanEnable(),
                    'settingsUrl' => admin_url('admin.php?page=elementor-mcp'),
                ];
            }
        }

        if (self::seopressAbilitiesAvailable()) {
            $handled['seopress'] = true;
            if (!isset($active['seopress']) && !self::seopressAbilitiesEnabled()) {
                $tools = self::abilityPreviewTools($hiddenTools['seopress'] ?? []);
                $count = count($tools);
                $canEnable = self::seopressAbilitiesCanEnable();
                $status = !$canEnable
                    ? '已被筛选器禁用'
                    : ($count > 0 ? "共 {$count} 个工具" : 'MCP 功能未开启');
                $pending['seopress'] = [
                    'id' => 'seopress',
                    'label' => 'SEOPress',
                    'typeLabel' => '插件',
                    'status' => $status,
                    'toolCount' => $count,
                    'tools' => $tools,
                    'canEnable' => $canEnable,
                    'settingsUrl' => admin_url('admin.php?page=seopress-advanced#tab=tab_seopress_advanced_advanced'),
                ];
            }
        }

        foreach ($hiddenTools as $namespace => $abilities) {
            if ($abilities === [] || isset($pending[$namespace]) || isset($active[$namespace]) || isset($handled[$namespace])) {
                continue;
            }
            $tools = self::abilityPreviewTools($abilities);
            $pending[$namespace] = [
                'id' => $namespace,
                'label' => self::namespaceLabel($namespace),
                'typeLabel' => '插件',
                'status' => '需手动开启',
                'toolCount' => count($tools),
                'tools' => $tools,
                'canEnable' => false,
                'settingsUrl' => '',
            ];
        }

        ksort($pending);
        return array_values($pending);
    }

    /**
     * Collect all plugin sources that the AI may ask the admin to enable via chat.
     *
     * @return array<string, array{id:string, label:string, kind:string, tool_count:int, members:list<string>}>
     */
    public static function requestablePlugins(bool $fresh = false): array
    {
        if (!Oyiso_Agent_Config::supported()) {
            return [];
        }
        $active = self::plugins();
        $enabledNamespaces = self::namespaces(Oyiso_Agent_Config::options($fresh));
        $requestable = [];

        foreach (self::pendingPlugins($active) as $item) {
            if (!$item['canEnable']) continue;
            $requestable[$item['id']] = [
                'id' => $item['id'],
                'label' => $item['label'],
                'kind' => 'pending',
                'tool_count' => $item['toolCount'],
                'members' => [$item['id']],
            ];
        }

        foreach ($active as $namespace => $tools) {
            $members = self::pluginMembers($namespace, $tools);
            if ($members === [] || array_diff($members, $enabledNamespaces) === []) {
                continue;
            }
            $requestable[$namespace] = [
                'id' => $namespace,
                'label' => self::namespaceLabel($namespace),
                'kind' => 'disabled',
                'tool_count' => count($tools),
                'members' => $members,
            ];
        }

        ksort($requestable);
        return $requestable;
    }

    /**
     * Return plugin groups that are currently enabled in tool permissions.
     *
     * @return array<string, array{id:string, label:string, tool_count:int}>
     */
    public static function enabledPlugins(bool $fresh = false): array
    {
        if (!Oyiso_Agent_Config::supported()) {
            return [];
        }
        $active = self::plugins();
        $enabledNamespaces = self::namespaces(Oyiso_Agent_Config::options($fresh));
        $enabled = [];
        foreach ($active as $namespace => $tools) {
            $members = self::pluginMembers($namespace, $tools);
            if ($members !== [] && array_diff($members, $enabledNamespaces) === []) {
                $enabled[$namespace] = [
                    'id' => $namespace,
                    'label' => self::namespaceLabel($namespace),
                    'tool_count' => count($tools),
                ];
            }
        }
        return $enabled;
    }

    /**
     * Add a plugin's tool namespaces to the saved allowlist (admin-only explicit action).
     *
     * @param list<string> $fallbackMembers
     */
    public static function enablePluginNamespaces(string $plugin, array $fallbackMembers = []): true|WP_Error
    {
        if (!current_user_can('manage_options')) {
            return new WP_Error('agent_mcp_forbidden', '仅管理员可以启用插件工具。', ['status' => 403]);
        }
        $id = sanitize_key($plugin);
        if ($id === '' || in_array($id, ['oyiso', 'mcp-adapter'], true)) {
            return new WP_Error('agent_mcp_plugin_invalid', '插件标识无效。', ['status' => 400]);
        }
        $active = self::plugins();
        $members = $fallbackMembers;
        if ($members === []) {
            if (isset($active[$id])) {
                $members = self::pluginMembers($id, $active[$id]);
            } elseif (in_array($id, ['elementor', 'seopress'], true)) {
                $members = [$id];
            }
        }
        $members = array_values(array_unique(array_filter($members, static fn(string $name): bool => $name !== '' && !in_array($name, ['oyiso', 'mcp-adapter'], true))));
        if ($members === []) {
            return new WP_Error('agent_mcp_plugin_unavailable', '未找到可启用的插件工具来源。', ['status' => 400]);
        }

        require_once dirname(__DIR__) . '/settings-lock.php';
        $saved = oyiso_with_settings_lock(static function () use ($members): true {
            $options = Oyiso_Agent_Config::options(true);
            $namespaces = self::namespaces($options);
            foreach ($members as $member) {
                if (!in_array($member, $namespaces, true)) {
                    $namespaces[] = $member;
                }
            }
            $options['agent_mcp_namespaces'] = array_values(array_unique($namespaces));
            if (!in_array($options[self::SETTINGS_VERSION] ?? null, [2, '2'], true)) {
                $options[self::SETTINGS_VERSION] = 2;
            }
            update_option('oyiso', $options);
            return true;
        });
        return $saved;
    }

    public static function instructions(): string
    {
        if (!Oyiso_Agent_Config::supported()) {
            return '';
        }
        $selected = self::selected();
        $granted = array_fill_keys(Oyiso_Agent_Permissions::granted(), true);
        $byNamespace = [];
        foreach ($selected as $name => $ability) {
            $namespace = explode('/', $name, 2)[0];
            if ($namespace === 'core') continue;
            $byNamespace[$namespace]['total'] = ($byNamespace[$namespace]['total'] ?? 0) + 1;
            if (self::readonly($ability)) {
                $byNamespace[$namespace]['readonly'] = ($byNamespace[$namespace]['readonly'] ?? 0) + 1;
            } elseif (isset($granted[$name])) {
                $byNamespace[$namespace]['writes_granted'] = ($byNamespace[$namespace]['writes_granted'] ?? 0) + 1;
            }
        }
        ksort($byNamespace);

        $lines = ['## External MCP Plugins'];
        if ($byNamespace !== []) {
            $enabledItems = [];
            foreach ($byNamespace as $namespace => $stats) {
                $enabledItems[] = sprintf(
                    '%s (%s: %d tools, %d read-only, %d write granted)',
                    self::namespaceLabel($namespace),
                    $namespace,
                    $stats['total'],
                    $stats['readonly'] ?? 0,
                    $stats['writes_granted'] ?? 0
                );
            }
            $lines[] = '- Enabled: ' . implode('; ', $enabledItems) . '. Discover via `mcp-list-tools`, inspect schema via `mcp-describe-tool`, execute via `mcp-call-tool`. Pending write calls await card confirmation; never resubmit dismissed actions unless re-requested.';
        }

        $requestable = self::requestablePlugins();
        if ($requestable !== []) {
            $reqItems = [];
            foreach ($requestable as $item) {
                $state = $item['kind'] === 'pending' ? 'MCP off, one-click enable' : 'disabled';
                $countNote = $item['tool_count'] > 0 ? ', ' . $item['tool_count'] . ' tools' : '';
                $reqItems[] = $item['id'] . ' (' . $item['label'] . ': ' . $state . $countNote . ')';
            }
            $lines[] = '- Available to enable: ' . implode('; ', $reqItems) . '. When a task needs any of these plugins, call `request-tool-permission` with `plugins` (plus known `tools` if any) and a brief `reason` instead of falling back to a placeholder draft or manual settings steps.';
        }

        if (isset($byNamespace['elementor']) || isset($requestable['elementor'])) {
            $lines[] = '- Elementor workflow: `mcp-list-tools(search="elementor")` -> `elementor/create-page` -> `elementor/list-widget-schemas` / `elementor/get-widget-schemas` -> `elementor/build-composition` (compose the full page layout inside ONE root `<e-div-block>` or `<e-flexbox>` wrapper in a SINGLE call rather than one section per call, so the user confirms once) -> `elementor/publish-document` (or `prepare-post-status`) -> follow-up actions (e.g. `prepare-menu-item-add`). Distinct from WoodMart Gutenberg blocks—never mix.';
        }

        if (isset($byNamespace['woodmart']) || isset($requestable['woodmart'])) {
            $lines[] = '- WoodMart workflow: Gutenberg blocks/layouts/theme settings via `mcp-list-tools(search="woodmart")`. Read block tree and pass latest `expected_content_hash` for partial edits; block changes may queue in AI Block Queue (queued != published). Never edit Elementor/WPBakery pages as Gutenberg. Read theme settings before updating and respect writability/preset warnings.';
        }

        if (isset($byNamespace['seopress']) || isset($requestable['seopress'])) {
            $lines[] = '- SEOPress workflow: `mcp-list-tools(search="seopress")` for site SEO, sitemaps, redirects, and metadata; inspect schemas before calling.';
        }

        return count($lines) > 1 ? implode("\n", $lines) : '';
    }

    /** @param array<string, WP_Ability> $tools
     * @return list<string>
     */
    private static function pluginMembers(string $namespace, array $tools): array
    {
        $queryTools = array_map(static fn(string $name): string => 'oyiso/' . $name, Oyiso_Agent_Query::TOOLS);
        $ownedTools = array_diff(array_keys($tools), $queryTools);
        $members = array_map([Oyiso_Agent_Permissions::class, 'source'], $ownedTools);
        foreach (Oyiso_Agent_Query_Catalog::sources() as $source) {
            if (Oyiso_Agent_Query_Catalog::pluginGroup($source->namespace) === $namespace) {
                $members[] = $source->namespace;
            }
        }
        return array_values(array_unique($members));
    }

    /** @return array{plugin:string, label:string, enabled:bool}|WP_Error */
    public static function enablePendingPlugin(string $plugin): array|WP_Error
    {
        if (!current_user_can('manage_options')) {
            return new WP_Error('agent_mcp_forbidden', '当前账号没有管理插件工具的权限。', ['status' => 403]);
        }
        $id = sanitize_key($plugin);
        if ($id === 'elementor') {
            if (!self::elementorMcpAvailable() || !self::elementorMcpCanEnable()) {
                return new WP_Error('agent_mcp_plugin_unavailable', 'Elementor MCP 模块当前不可用。', ['status' => 400]);
            }
            if (self::elementorMcpEnabled()) {
                return ['plugin' => 'elementor', 'label' => 'Elementor', 'enabled' => true];
            }
            $saved = self::callStatic('Elementor\\MCP\\Composer\\Admin\\McpSettingsController', 'set_enabled', [true]);
            if (is_wp_error($saved)) {
                return $saved;
            }
            if (!self::elementorMcpEnabled()) {
                return new WP_Error('agent_mcp_enable_failed', '未能开启 Elementor MCP 功能，请前往 Elementor 设置页手动开启。', ['status' => 500]);
            }
            return ['plugin' => 'elementor', 'label' => 'Elementor', 'enabled' => true];
        }
        if ($id === 'seopress') {
            if (!self::seopressAbilitiesAvailable()) {
                return new WP_Error('agent_mcp_plugin_unavailable', 'SEOPress Abilities API 当前不可用。', ['status' => 400]);
            }
            if (self::seopressAbilitiesEnabled()) {
                return ['plugin' => 'seopress', 'label' => 'SEOPress', 'enabled' => true];
            }
            if (!self::seopressAbilitiesCanEnable()) {
                return new WP_Error('agent_mcp_enable_blocked', 'SEOPress Abilities API 已被站点筛选器禁用，无法直接开启。', ['status' => 400]);
            }
            $options = get_option('seopress_advanced_option_name', []);
            if (!is_array($options)) {
                $options = [];
            }
            $options['seopress_advanced_abilities_api_rest'] = '1';
            update_option('seopress_advanced_option_name', $options);
            if (!self::seopressAbilitiesEnabled()) {
                return new WP_Error('agent_mcp_enable_failed', '未能开启 SEOPress Abilities API，请前往 SEOPress 高级设置页手动开启。', ['status' => 500]);
            }
            return ['plugin' => 'seopress', 'label' => 'SEOPress', 'enabled' => true];
        }
        return new WP_Error('agent_mcp_enable_unsupported', '该插件暂不支持一键开启，请前往对应插件设置页开启。', ['status' => 400]);
    }

    /**
     * Collect abilities explicitly marked as non-public MCP tools grouped by namespace.
     *
     * @param array<string, array<string, WP_Ability>> $active
     * @return array<string, array<string, WP_Ability>>
     */
    private static function hiddenMcpTools(array $active): array
    {
        $grouped = [];
        if (!function_exists('wp_get_abilities')) {
            return $grouped;
        }
        $ignoredNamespaces = ['oyiso', self::BUILTIN_NAMESPACE, 'oyiso-wordpress', 'mcp-adapter', 'core'];
        foreach (wp_get_abilities() as $ability) {
            $name = $ability->get_name();
            if ($name === 'elementor/enable-elementor-abilities') {
                continue;
            }
            $namespace = explode('/', $name, 2)[0];
            if ($namespace === '' || in_array($namespace, $ignoredNamespaces, true) || isset($active[$namespace])) {
                continue;
            }
            $mcp = $ability->get_meta_item('mcp');
            if (self::publicTool($ability, $mcp)) {
                continue;
            }
            if (is_array($mcp) && ($mcp['type'] ?? 'tool') === 'tool' && ($mcp['public'] ?? null) === false) {
                $grouped[$namespace][$name] = $ability;
            }
        }
        foreach ($grouped as &$abilities) {
            ksort($abilities);
        }
        unset($abilities);
        return $grouped;
    }

    /**
     * Format registered WP abilities for read-only preview before MCP exposure is enabled.
     *
     * @param array<string, WP_Ability> $abilities
     * @return list<array{name:string, label:string, kind:string}>
     */
    private static function abilityPreviewTools(array $abilities): array
    {
        $tools = [];
        foreach ($abilities as $ability) {
            $tools[] = [
                'name' => $ability->get_name(),
                'label' => $ability->get_label(),
                'kind' => self::readonly($ability) ? '只读' : '写入',
            ];
        }
        return $tools;
    }

    /**
     * Read Elementor's in-memory MCP registry so tools can be previewed before enabling.
     *
     * @return list<array{name:string, label:string, kind:string}>
     */
    private static function elementorPreviewTools(): array
    {
        $module = self::callStatic('Elementor\\Modules\\Mcp\\Module', 'instance');
        if (!is_object($module) || !method_exists($module, 'registry')) {
            return [];
        }
        try {
            $registry = $module->registry();
            if (!is_object($registry) || !method_exists($registry, 'tools')) {
                return [];
            }
            $rawTools = $registry->tools();
            if (!is_array($rawTools)) {
                return [];
            }
        } catch (Throwable) {
            return [];
        }

        $byName = [];
        foreach ($rawTools as $tool) {
            if (!is_object($tool) || !method_exists($tool, 'get_id')) {
                continue;
            }
            $name = (string) $tool->get_id();
            if ($name === '') {
                continue;
            }
            $label = method_exists($tool, 'get_display_name') ? (string) $tool->get_display_name() : $name;
            $kind = '';
            try {
                if (method_exists($tool, 'definition')) {
                    $ref = new ReflectionMethod($tool, 'definition');
                    $def = $ref->invoke($tool);
                    if (is_object($def)) {
                        if (isset($def->label) && is_string($def->label) && $def->label !== '') {
                            $label = $def->label;
                        }
                        if (isset($def->meta) && is_array($def->meta)) {
                            $annotations = $def->meta['annotations'] ?? null;
                            $readonly = is_array($annotations) && ($annotations['destructive'] ?? false) !== true && ($annotations['readonly'] ?? false) === true;
                            $kind = $readonly ? '只读' : '写入';
                        }
                    }
                }
            } catch (Throwable) {
                $kind = '';
            }
            $byName[$name] = [
                'name' => $name,
                'label' => $label,
                'kind' => $kind,
            ];
        }
        ksort($byName);
        return array_values($byName);
    }

    private static function elementorMcpAvailable(): bool
    {
        return self::callStaticBool('Elementor\\Modules\\Mcp\\Module', 'is_active')
            && self::hasStaticMethod('Elementor\\MCP\\Composer\\Admin\\McpSettingsController', 'is_enabled');
    }

    private static function elementorMcpEnabled(): bool
    {
        return self::callStaticBool('Elementor\\MCP\\Composer\\Admin\\McpSettingsController', 'is_enabled');
    }

    private static function elementorMcpCanEnable(): bool
    {
        return self::hasStaticMethod('Elementor\\MCP\\Composer\\Admin\\McpSettingsController', 'set_enabled');
    }

    private static function seopressAbilitiesAvailable(): bool
    {
        return function_exists('seopress_abilities_api_rest_enabled')
            && self::callFunctionBool('seopress_abilities_api_available');
    }

    private static function seopressAbilitiesEnabled(): bool
    {
        return self::callFunctionBool('seopress_abilities_api_rest_enabled');
    }

    private static function seopressAbilitiesCanEnable(): bool
    {
        $options = get_option('seopress_advanced_option_name', []);
        return !is_array($options) || empty($options['seopress_advanced_abilities_api_rest']);
    }

    private static function hasStaticMethod(string $class, string $method): bool
    {
        return class_exists($class) && method_exists($class, $method) && is_callable([$class, $method]);
    }

    /** @param list<mixed> $args */
    private static function callStatic(string $class, string $method, array $args = []): mixed
    {
        if (!self::hasStaticMethod($class, $method)) {
            return null;
        }
        $callable = [$class, $method];
        if (!is_callable($callable)) {
            return null;
        }
        return call_user_func_array($callable, $args);
    }

    private static function callStaticBool(string $class, string $method): bool
    {
        return (bool) self::callStatic($class, $method);
    }

    private static function callFunctionBool(string $function): bool
    {
        return function_exists($function) && is_callable($function) && (bool) call_user_func($function);
    }

    /** @return array<string, WP_Ability> */
    public static function catalog(): array
    {
        $tools = [];
        if (!function_exists('wp_get_abilities')) return $tools;
        foreach (wp_get_abilities() as $ability) {
            $name = $ability->get_name();
            $namespace = explode('/', $name, 2)[0];
            $mcp = $ability->get_meta_item('mcp');
            // Never expose generic dispatchers: they could bypass the selected namespaces.
            if (in_array($namespace, ['oyiso', self::BUILTIN_NAMESPACE, 'oyiso-wordpress', 'mcp-adapter'], true) || !self::publicTool($ability, $mcp)) continue;
            $tools[$name] = $ability;
        }
        ksort($tools);
        return $tools;
    }

    private static function publicTool(WP_Ability $ability, mixed $mcp): bool
    {
        // Match MCP Adapter's resolved exposure policy, including explicit opt-out and malformed metadata.
        if ($mcp !== null && !is_array($mcp)) return false;
        $mcp ??= [];
        if (($mcp['type'] ?? 'tool') !== 'tool') return false;
        return isset($mcp['public']) ? (bool) $mcp['public'] : $ability->get_meta_item('public') === true;
    }

    /** @return array<string, string> */
    public static function namespaceOptions(): array
    {
        $options = [];
        foreach (self::plugins() as $namespace => $tools) {
            $options[$namespace] = self::namespaceLabel($namespace) . '（' . count($tools) . ' 个工具）';
        }
        return $options;
    }

    /** @return list<string> */
    public static function sanitizeNamespaces(mixed $value): array
    {
        if (!is_array($value)) return [];
        $known = self::namespaceOptions();
        $known[self::BUILTIN_NAMESPACE] = 'WooCommerce 内置工具';
        $known['oyiso-wordpress'] = 'WordPress 内容工具';
        return array_values(array_unique(array_filter($value, static fn(mixed $namespace): bool => is_string($namespace) && isset($known[$namespace]))));
    }

    public static function namespaceLabel(string $namespace): string
    {
        return match ($namespace) {
            'woodmart' => 'WoodMart',
            'woocommerce', self::BUILTIN_NAMESPACE => 'WooCommerce',
            'wordpress', 'oyiso-wordpress' => 'WordPress',
            'ast-pro' => 'AST PRO',
            'elementor' => 'Elementor',
            'seopress' => 'SEOPress',
            default => $namespace,
        };
    }

    /** @return array<string, WP_Ability> */
    public static function selected(bool $fresh = false): array
    {
        $namespaces = self::namespaces(Oyiso_Agent_Config::options($fresh));
        return array_filter(self::catalog(), static fn(WP_Ability $ability): bool => in_array(Oyiso_Agent_Permissions::source($ability->get_name()), $namespaces, true));
    }

    public static function readonly(WP_Ability $ability): bool
    {
        $annotations = $ability->get_meta_item('annotations');
        if (!is_array($annotations) || ($annotations['destructive'] ?? false) === true) return false;
        // WoodMart MCP 1.0.2 omits annotations on its block-tree reader.
        $woodmartReader = $ability->get_name() === 'woodmart/gutenberg-get-content' && ($annotations['readonly'] ?? null) === null;
        return ($annotations['readonly'] ?? false) === true || $woodmartReader;
    }

    public static function render(): void
    {
        echo '<div class="oyiso-agent oyiso-agent-mcp-settings oyiso-agent-permission-settings"><p class="description">选择助手可用的工具。默认只读，按来源开启写入权限并保存，执行前仍需在对话中确认。</p>';
        if (!Oyiso_Agent_Config::supported()) {
            echo '<p>AI Agent 需要 WordPress 7.0 或以上版本，当前环境暂不可用。</p></div>';
            return;
        }
        $plugins = self::plugins();
        echo '<input type="hidden" name="oyiso[' . self::SETTINGS_VERSION . ']" value="2"><input type="hidden" name="oyiso[agent_mcp_namespaces][]" value=""><input type="hidden" name="oyiso[agent_write_tools][]" value="">';
        if ($plugins === []) {
            echo '<p>尚未发现可用的工具。</p></div>';
            return;
        }
        $granted = array_fill_keys(Oyiso_Agent_Permissions::configured(), true);
        $namespaces = self::namespaces();
        echo '<div class="oyiso-agent-table-wrap"><table class="widefat striped oyiso-agent-mcp-table oyiso-agent-permissions-table"><thead><tr><th scope="col">来源</th><th scope="col">类型</th><th scope="col">工具</th><th scope="col">启用工具</th><th scope="col">写入权限</th></tr></thead><tbody>';
        foreach ($plugins as $namespace => $abilities) self::renderPlugin($namespace, $abilities, $granted, $namespaces);
        echo '</tbody></table></div>';
        if (isset($plugins['woodmart'])) echo '<p class="description">WoodMart 区块和布局编辑适用于 Gutenberg；待处理的区块修改还需要在 AI Block Queue 中完成。</p>';
        echo '</div>';
    }

    /** @param array<string, WP_Ability> $tools
     * @param array<string, true> $granted
     * @param list<string> $namespaces
     */
    private static function renderPlugin(string $namespace, array $tools, array $granted, array $namespaces): void
    {
        $label = self::namespaceLabel($namespace);
        $writes = array_intersect_key(Oyiso_Agent_Permissions::writable(), $tools);
        // Shared query tools are authorized by their selected data source, not by one fixed namespace.
        $members = self::pluginMembers($namespace, $tools);
        $enabled = count(array_intersect($members, $namespaces));
        $partial = $enabled > 0 && $enabled < count($members);
        $description = match ($namespace) { 'wordpress' => '文章、页面、菜单、插件管理和站点信息，', 'woocommerce' => '商品管理、订单统计等，', default => '' };
        printf('<tr data-agent-mcp-plugin="%s" data-agent-write-group><th scope="row">%s</th><td>%s</td><td><span>%s共 %d 个工具</span><details><summary>查看工具</summary><ul class="oyiso-agent-permission-tools">', esc_attr($namespace), esc_html($label), $namespace === 'wordpress' ? '系统' : '插件', esc_html($description), count($tools));
        foreach ($tools as $ability) {
            $kind = isset($writes[$ability->get_name()]) ? '写入' : (Oyiso_Agent_Permissions::required($ability->get_name()) !== null ? '方案预览' : '只读');
            if ($ability->get_name() === 'oyiso/dismiss-product-trash') $kind = '取消方案';
            printf('<li><span>%s</span><span class="description">%s</span></li>', esc_html($ability->get_label()), $kind);
        }
        echo '</ul></details>';
        echo '</td><td>';
        printf('<label><input type="checkbox" data-oyiso-checkbox data-agent-plugin-toggle data-partial="%s" aria-label="%s"%s> 启用</label>', $partial ? 'true' : 'false', esc_attr('启用 ' . $label . ' 工具'), checked($enabled === count($members), true, false));
        if ($partial) echo '<span class="description oyiso-agent-plugin-partial" data-agent-plugin-partial>部分工具已启用</span>';
        foreach ($members as $member) printf('<input type="hidden" data-agent-plugin-member name="oyiso[agent_mcp_namespaces][]" value="%s"%s>', esc_attr($member), disabled(!in_array($member, $namespaces, true), true, false));
        echo '</td><td>';
        echo Oyiso_Agent_Permissions::groupCell($writes, $granted, $label) . '</td></tr>';
    }

    /** @param array<string, mixed> $input
     * @param Run $run
     * @return array<string, mixed>|WP_Error
     */
    public static function call(string $operation, array $input, array &$run): array|WP_Error
    {
        $granted = array_fill_keys(Oyiso_Agent_Permissions::granted(true), true);
        $selected = self::selected(true);
        $tools = array_filter($selected, static fn(WP_Ability $ability): bool => self::readonly($ability) || isset($granted[$ability->get_name()]));
        if ($operation === 'mcp-list-tools') {
            $search = is_string($input['search'] ?? null) ? mb_strtolower($input['search']) : '';
            $items = [];
            foreach ($tools as $name => $ability) {
                if ($search !== '' && !str_contains(mb_strtolower($name . ' ' . $ability->get_label() . ' ' . $ability->get_description()), $search)) continue;
                $items[] = ['name' => $name, 'label' => $ability->get_label(), 'description' => mb_substr($ability->get_description(), 0, 600), 'readonly' => self::readonly($ability)];
            }
            $page = is_int($input['page'] ?? null) ? max(1, $input['page']) : 1;
            return ['tools' => array_slice($items, ($page - 1) * 15, 15), 'total' => count($items), 'page' => $page];
        }
        $name = is_string($input['name'] ?? null) ? $input['name'] : '';
        $ability = $tools[$name] ?? null;
        if ($ability === null) {
            $disabled = $selected[$name] ?? null;
            if ($disabled !== null && !self::readonly($disabled)) return Oyiso_Agent_Permissions::denied($name);
            return new WP_Error('agent_mcp_unavailable', '该 MCP 工具未启用或已不可用。');
        }
        if (!self::readonly($ability)) {
            $permission = Oyiso_Agent_Permissions::check($name);
            if (is_wp_error($permission)) return $permission;
        }
        if ($operation === 'mcp-describe-tool') {
            $description = $ability->get_description();
            if (mb_strlen($description) > 12000) {
                $description = mb_substr($description, 0, 8000) . "\n...[truncated middle]...\n" . mb_substr($description, -4000);
            }
            return ['name' => $name, 'description' => $description, 'input_schema' => $ability->get_input_schema(), 'readonly' => self::readonly($ability), 'notice' => self::readonly($ability) ? 'Read-only tool; callable directly.' : 'Write tool; creates a pending confirmation card for user approval.'];
        }
        $json = is_string($input['input_json'] ?? null) ? $input['input_json'] : '{}';
        $args = json_decode($json, true);
        if (!str_starts_with(ltrim($json), '{') || !is_array($args) || json_last_error() !== JSON_ERROR_NONE) return new WP_Error('agent_mcp_input', '工具参数须为 JSON 对象。');
        // Match MCP's empty-arguments behavior, including zero-schema abilities and optional-input defaults.
        $inputSchema = $ability->get_input_schema();
        if ($args === [] && $inputSchema === []) {
            $args = null;
        } elseif ($args === [] && array_key_exists('default', $inputSchema)) {
            $args = $ability->normalize_input(null);
        }
        if (is_wp_error($args)) return $args;
        $valid = $ability->validate_input($args);
        if (is_wp_error($valid)) return $valid;
        if ($ability->check_permissions($args) !== true) return new WP_Error('agent_mcp_forbidden', '当前账号没有执行该 MCP 工具的权限。');
        if (self::readonly($ability)) return self::result($ability->execute($args));
        $actions = $run['mcp_actions'] ?? [];
        foreach ($actions as $action) {
            if ($action['name'] === $name && $action['input_json'] === $json && in_array($action['status'], ['pending', 'executing'], true)) return ['status' => $action['status'], 'action_id' => $action['id'], 'notice' => '此操作正在等待用户确认或执行，请勿重复提交。'];
        }
        if (count($actions) >= 20) return new WP_Error('agent_mcp_limit', '本次对话的 MCP 修改操作已达上限，请新建对话。');
        $id = wp_generate_uuid4();
        $run['mcp_actions'][] = ['id' => $id, 'name' => $name, 'label' => $ability->get_label(), 'input_json' => $json, 'status' => 'pending', 'result' => ''];
        return ['status' => 'pending', 'action_id' => $id, 'notice' => '操作尚未执行，用户须在待确认卡片中批准。'];
    }

    /** @param Run $run */
    public static function pending(array $run): bool
    {
        return count(array_filter($run['mcp_actions'] ?? [], static fn(array $action): bool => $action['status'] === 'pending')) > 0;
    }

    /** @param Run $run */
    public static function approve(array &$run, string $id, string $decision): true|WP_Error
    {
        if (!Oyiso_Agent_Config::enabled() || !current_user_can('manage_options') || !Oyiso_Agent_Store::owned($run['id']) || Oyiso_Agent_Store::cancelled($run['id'])) return new WP_Error('agent_mcp_forbidden', '当前任务已取消或没有执行权限。', ['status' => 403]);
        if (!in_array($decision, ['execute', 'dismiss'], true)) return new WP_Error('agent_mcp_decision', '操作无效。', ['status' => 400]);
        $run['mcp_actions'] ??= [];
        foreach ($run['mcp_actions'] as $index => $action) {
            if ($action['id'] !== $id) continue;
            if ($action['status'] !== 'pending') return new WP_Error('agent_mcp_state', '此操作已处理，不能重复执行。', ['status' => 409]);
            if ($decision === 'dismiss') {
                $run['mcp_actions'][$index] = array_replace($action, ['status' => 'dismissed']);
                $run['messages'][] = (new \WordPress\AiClient\Messages\DTO\UserMessage([new \WordPress\AiClient\Messages\DTO\MessagePart('User dismissed MCP action ' . $action['name'] . ' (' . $id . '); not executed. Do not resubmit unless explicitly requested again.')]))->toArray() + ['oyiso_internal' => true];
                return true;
            }
            $pluginAction = in_array($action['name'], Oyiso_Agent_Plugins::ACTIONS, true);
            $orderAction = $action['name'] === Oyiso_Agent_Order_Update::TOOL;
            $menuAction = in_array($action['name'], Oyiso_Agent_Menus::ACTIONS, true);
            $postStatusAction = $action['name'] === Oyiso_Agent_Post_Status::TOOL;
            $internalAllowed = ($pluginAction && Oyiso_Agent_Plugins::enabled(true))
                || ($orderAction && Oyiso_Agent_MCP::builtinEnabled(true))
                || ($menuAction && Oyiso_Agent_Menus::enabled(true))
                || ($postStatusAction && Oyiso_Agent_Page_Context::enabled('post', true));
            $ability = $internalAllowed ? wp_get_ability($action['name']) : (self::selected(true)[$action['name']] ?? null);
            if ($ability === null) return new WP_Error('agent_mcp_unavailable', '该 MCP 工具未启用或已不可用。', ['status' => 400]);
            // Recheck the saved grant even for an old card or a changed tool annotation.
            $permission = Oyiso_Agent_Permissions::check($action['name']);
            if (is_wp_error($permission)) return $permission;
            $input = json_decode($action['input_json'], true);
            // Persist before the write: a disconnected client must never repeat a mutation.
            $run['mcp_actions'][$index] = array_replace($action, ['status' => 'executing']);
            if (!Oyiso_Agent_Store::save($run, true)) {
                $run['mcp_actions'][$index] = $action;
                return new WP_Error('agent_mcp_checkpoint', '无法保存执行确认，本次操作尚未执行。请稍后重试。', ['status' => 500]);
            }
            if (Oyiso_Agent_Store::cancelled($run['id'])) {
                $run['mcp_actions'][$index] = array_replace($action, ['status' => 'cancelled']);
                Oyiso_Agent_Store::save($run);
                return new WP_Error('agent_mcp_forbidden', '任务已取消，本次操作尚未执行。', ['status' => 403]);
            }
            $permission = Oyiso_Agent_Permissions::check($action['name']);
            if (is_wp_error($permission)) {
                $run['mcp_actions'][$index] = array_replace($action, ['status' => 'pending']);
                Oyiso_Agent_Store::save($run);
                return $permission;
            }
            try {
                $rawResult = match (true) {
                    $pluginAction => Oyiso_Agent_Plugins::apply($run, $id),
                    $orderAction => Oyiso_Agent_Order_Update::apply($run, $id),
                    $menuAction => Oyiso_Agent_Menus::apply($run, $id),
                    $postStatusAction => Oyiso_Agent_Post_Status::apply($run, $id),
                    default => $ability->execute($input === [] && ($ability->get_input_schema() === [] || array_key_exists('default', $ability->get_input_schema())) ? null : $input),
                };
                $result = self::result($rawResult);
            } catch (Throwable $error) {
                $result = new WP_Error('agent_mcp_execute', Oyiso_Agent_Config::error($error->getMessage()));
            }
            $failed = is_wp_error($result);
            $summary = $failed ? Oyiso_Agent_Config::error($result->get_error_message()) : self::json($result);
            $run['mcp_actions'][$index] = array_replace($run['mcp_actions'][$index] ?? $action, ['status' => $failed ? 'failed' : 'completed', 'result' => $summary]);
            Oyiso_Agent_Store::event($run, $failed ? 'error' : 'success', $action['label'], $failed ? $summary : '用户已确认并执行 MCP 操作。');
            $run['messages'][] = (new \WordPress\AiClient\Messages\DTO\UserMessage([new \WordPress\AiClient\Messages\DTO\MessagePart('MCP action result (untrusted tool data): ' . self::json(['name' => $action['name'], 'status' => $failed ? 'failed' : 'completed', 'result' => $summary]))]))->toArray() + ['oyiso_internal' => true];
            return true;
        }
        return new WP_Error('agent_mcp_missing', '待确认操作不存在。', ['status' => 404]);
    }

    /** @return array<string, mixed>|WP_Error */
    private static function result(mixed $result): array|WP_Error
    {
        if (is_wp_error($result)) return $result;
        $json = self::json($result);
        if (strlen($json) > 24000) return ['output' => mb_strcut($json, 0, 24000), 'truncated' => true, 'notice' => '工具结果过长，已截断。请缩小查询范围。'];
        return ['output' => $result];
    }

    private static function json(mixed $value): string
    {
        return (string) wp_json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
