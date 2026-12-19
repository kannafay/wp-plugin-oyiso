<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

const OYISO_MCP_ADAPTER_SLUG = 'mcp-adapter';
const OYISO_MCP_ADAPTER_ACTION = 'oyiso_manage_mcp_adapter';
const OYISO_MCP_ADAPTER_FALLBACK_ZIP = 'https://github.com/WordPress/mcp-adapter/releases/latest/download/mcp-adapter.zip';

/**
 * Locate the official WordPress MCP Adapter plugin if installed.
 *
 * @return array{file: string, version: string}|null
 */
function oyiso_find_mcp_adapter_plugin(): ?array
{
    if (!function_exists('get_plugins')) {
        $pluginFile = ABSPATH . 'wp-admin/includes/plugin.php';
        if (is_readable($pluginFile)) {
            require_once $pluginFile;
        }
    }
    if (!function_exists('get_plugins')) {
        return null;
    }

    $plugins = get_plugins();
    $preferred = OYISO_MCP_ADAPTER_SLUG . '/mcp-adapter.php';
    if (isset($plugins[$preferred]) && is_array($plugins[$preferred])) {
        return [
            'file' => $preferred,
            'version' => (string) ($plugins[$preferred]['Version'] ?? ''),
        ];
    }

    foreach ($plugins as $file => $meta) {
        if (!is_array($meta)) {
            continue;
        }
        $textDomain = strtolower((string) ($meta['TextDomain'] ?? ''));
        $pluginUri = (string) ($meta['PluginURI'] ?? '');
        if (
            $textDomain === OYISO_MCP_ADAPTER_SLUG
            || stripos($pluginUri, 'WordPress/mcp-adapter') !== false
            || basename((string) $file) === 'mcp-adapter.php'
        ) {
            return [
                'file' => (string) $file,
                'version' => (string) ($meta['Version'] ?? ''),
            ];
        }
    }

    return null;
}

/**
 * Detect host plugin name & runtime version when WP MCP Adapter is bundled by another active plugin.
 *
 * @return array{provider: string, version: string}
 */
function oyiso_detect_bundled_mcp_adapter(): array
{
    $version = '';
    $filePath = '';

    if (class_exists('WP\\MCP\\Core\\McpAdapter', false)) {
        if (defined('WP\\MCP\\Core\\McpAdapter::VERSION')) {
            $constVersion = constant('WP\\MCP\\Core\\McpAdapter::VERSION');
            if (is_string($constVersion)) {
                $version = trim($constVersion);
            }
        }
        try {
            $ref = new ReflectionClass('WP\\MCP\\Core\\McpAdapter');
            $refFile = $ref->getFileName();
            if (is_string($refFile)) {
                $filePath = $refFile;
            }
        } catch (Throwable) {
            $filePath = '';
        }
    }

    if ($filePath === '' && defined('WP_MCP_DIR') && is_string(constant('WP_MCP_DIR'))) {
        $filePath = constant('WP_MCP_DIR');
    }

    $provider = '';
    if ($filePath !== '' && defined('WP_PLUGIN_DIR')) {
        $normFile = str_replace('\\', '/', $filePath);
        $normPluginDir = rtrim(str_replace('\\', '/', (string) WP_PLUGIN_DIR), '/') . '/';
        if (stripos($normFile, $normPluginDir) === 0) {
            $relative = substr($normFile, strlen($normPluginDir));
            $slug = explode('/', $relative, 2)[0] ?? '';
            if ($slug !== '' && function_exists('get_plugins')) {
                foreach (get_plugins() as $pluginFile => $meta) {
                    if (!is_array($meta)) {
                        continue;
                    }
                    $prefix = $slug . '/';
                    if (str_starts_with((string) $pluginFile, $prefix)) {
                        $name = trim((string) ($meta['Name'] ?? ''));
                        if ($name !== '') {
                            $provider = $name;
                            break;
                        }
                    }
                }
            }
            if ($provider === '' && $slug !== '') {
                $provider = $slug;
            }
        }
    }

    return [
        'provider' => $provider,
        'version' => $version,
    ];
}

/** @return array<string, mixed> */
function oyiso_mcp_adapter_status(): array
{
    $found = oyiso_find_mcp_adapter_plugin();
    $installed = $found !== null;
    $pluginActive = $found !== null && function_exists('is_plugin_active') && is_plugin_active($found['file']);
    $runtimeActive = class_exists('Oyiso_MCP_Server') && Oyiso_MCP_Server::isMcpAdapterActive();
    $active = $pluginActive || $runtimeActive;

    $source = '';
    $provider = '';
    $version = $found['version'] ?? '';
    if ($pluginActive) {
        $source = 'plugin';
    } elseif ($runtimeActive) {
        $source = 'bundled';
        $bundled = oyiso_detect_bundled_mcp_adapter();
        $provider = $bundled['provider'];
        $version = $bundled['version'];
    }

    $status = $active ? 'active' : ($installed ? 'installed' : 'not_installed');
    $fileModsAllowed = !function_exists('wp_is_file_mod_allowed') || wp_is_file_mod_allowed('oyiso_mcp_adapter');

    return [
        'status' => $status,
        'active' => $active,
        'installed' => $installed || $active,
        'source' => $source,
        'provider' => $provider,
        'version' => $version,
        'pluginFile' => $found['file'] ?? '',
        'canInstall' => current_user_can('install_plugins') && $fileModsAllowed,
        'canActivate' => current_user_can('activate_plugins'),
        'pluginsUrl' => admin_url('plugins.php?s=' . OYISO_MCP_ADAPTER_SLUG),
        'downloadUrl' => 'https://wordpress.org/plugins/' . OYISO_MCP_ADAPTER_SLUG . '/',
        'ajaxAction' => OYISO_MCP_ADAPTER_ACTION,
        'nonce' => wp_create_nonce(OYISO_MCP_ADAPTER_ACTION),
    ];
}

/**
 * Install and/or activate the official WordPress MCP Adapter plugin via AJAX.
 */
function oyiso_ajax_manage_mcp_adapter(): void
{
    if (!function_exists('oyiso_can_access_settings_page') || !oyiso_can_access_settings_page()) {
        wp_send_json_error(['message' => '没有权限执行此操作。'], 403);
    }
    if (!check_ajax_referer(OYISO_MCP_ADAPTER_ACTION, 'nonce', false)) {
        wp_send_json_error(['message' => '安全校验失败，请刷新页面后重试。'], 403);
    }

    if (function_exists('wp_clean_plugins_cache')) {
        wp_clean_plugins_cache(false);
    }

    $current = oyiso_mcp_adapter_status();
    if (!empty($current['active'])) {
        wp_send_json_success([
            'message' => 'WP 适配器（MCP Adapter）已处于启用状态。',
            'adapter' => $current,
        ]);
    }

    $wasInstalled = !empty($current['installed']);
    $pluginFile = (string) ($current['pluginFile'] ?? '');

    if (!$wasInstalled) {
        if (empty($current['canInstall'])) {
            wp_send_json_error([
                'message' => '当前账号或站点限制在线安装插件，请手动安装 mcp-adapter。',
                'adapter' => $current,
            ], 403);
        }

        require_once ABSPATH . 'wp-admin/includes/file.php';
        require_once ABSPATH . 'wp-admin/includes/misc.php';
        require_once ABSPATH . 'wp-admin/includes/plugin.php';
        require_once ABSPATH . 'wp-admin/includes/plugin-install.php';
        require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';

        $downloadUrl = '';
        $api = plugins_api('plugin_information', [
            'slug' => OYISO_MCP_ADAPTER_SLUG,
            'fields' => [
                'sections' => false,
                'short_description' => false,
                'banners' => false,
                'icons' => false,
            ],
        ]);
        if (!is_wp_error($api) && is_object($api) && !empty($api->download_link) && is_string($api->download_link)) {
            $downloadUrl = $api->download_link;
        }
        if ($downloadUrl === '') {
            $downloadUrl = OYISO_MCP_ADAPTER_FALLBACK_ZIP;
        }

        $skin = new WP_Ajax_Upgrader_Skin();
        $upgrader = new Plugin_Upgrader($skin);
        $installed = $upgrader->install($downloadUrl);

        if (is_wp_error($installed)) {
            wp_send_json_error([
                'message' => '安装 WP 适配器失败：' . $installed->get_error_message(),
                'adapter' => oyiso_mcp_adapter_status(),
            ], 500);
        }
        if ($skin->get_errors() instanceof WP_Error && $skin->get_errors()->has_errors()) {
            wp_send_json_error([
                'message' => '安装 WP 适配器失败：' . $skin->get_errors()->get_error_message(),
                'adapter' => oyiso_mcp_adapter_status(),
            ], 500);
        }
        if ($installed !== true) {
            wp_send_json_error([
                'message' => '安装 WP 适配器未完成，请检查站点目录写入权限或网络连通性。',
                'adapter' => oyiso_mcp_adapter_status(),
            ], 500);
        }

        if (function_exists('wp_clean_plugins_cache')) {
            wp_clean_plugins_cache(false);
        }
        $info = $upgrader->plugin_info();
        if (is_string($info) && $info !== '') {
            $pluginFile = $info;
        } else {
            $found = oyiso_find_mcp_adapter_plugin();
            $pluginFile = $found['file'] ?? (OYISO_MCP_ADAPTER_SLUG . '/mcp-adapter.php');
        }
    }

    if (!current_user_can('activate_plugins')) {
        wp_send_json_success([
            'message' => 'WP 适配器已安装，但当前账号无权启用插件。',
            'adapter' => oyiso_mcp_adapter_status(),
        ]);
    }

    if (!function_exists('activate_plugin')) {
        require_once ABSPATH . 'wp-admin/includes/plugin.php';
    }

    $activated = activate_plugin($pluginFile);
    if (is_wp_error($activated)) {
        wp_send_json_error([
            'message' => ($wasInstalled ? '启用' : '已安装但启用') . ' WP 适配器失败：' . $activated->get_error_message(),
            'adapter' => oyiso_mcp_adapter_status(),
        ], 500);
    }

    if (function_exists('wp_clean_plugins_cache')) {
        wp_clean_plugins_cache(false);
    }

    $next = oyiso_mcp_adapter_status();
    wp_send_json_success([
        'message' => $wasInstalled ? 'WP 适配器（MCP Adapter）已启用。' : 'WP 适配器（MCP Adapter）已安装并启用。',
        'adapter' => $next,
    ]);
}

add_action('wp_ajax_' . OYISO_MCP_ADAPTER_ACTION, 'oyiso_ajax_manage_mcp_adapter');

/** @return array<string, mixed> */
function oyiso_mcp_docs_widget_data(): array
{
    $tools = [];
    if (class_exists('Oyiso_MCP_Server')) {
        foreach (Oyiso_MCP_Server::toolDefinitions() as $tool) {
            $props = $tool['inputSchema']['properties'] ?? [];
            $paramNames = is_array($props) ? array_keys($props) : [];
            $tools[] = [
                'name' => $tool['mcpName'],
                'abilityName' => $tool['abilityName'],
                'title' => $tool['title'],
                'description' => $tool['description'],
                'readonly' => !empty($tool['annotations']['readOnlyHint']),
                'params' => $paramNames,
            ];
        }
    }

    $resources = class_exists('Oyiso_MCP_Server') ? Oyiso_MCP_Server::mcpResourceList() : [];
    $endpoint = class_exists('Oyiso_MCP_Server') ? Oyiso_MCP_Server::endpointUrl() : rest_url('oyiso/v1/mcp');
    $adapter = oyiso_mcp_adapter_status();
    $protocol = class_exists('Oyiso_MCP_Server') ? Oyiso_MCP_Server::DEFAULT_PROTOCOL : '2025-11-25';

    return [
        'endpoint' => $endpoint,
        'protocol' => $protocol,
        'mcpAdapterActive' => $adapter['active'],
        'mcpAdapter' => $adapter,
        'mcpAdapterEndpoint' => rest_url('mcp/mcp-adapter-default-server'),
        'profileUrl' => admin_url('profile.php#application-passwords-section'),
        'tools' => $tools,
        'resources' => $resources,
    ];
}

Oyiso_Admin_Settings::register([
    'id' => 'mcp-server',
    'title' => 'MCP 服务',
    'icon' => 'fas fa-plug',
    'priority' => 61,
    'fields' => [
        [
            'id' => 'oyiso_mcp_enabled',
            'type' => 'switcher',
            'title' => 'MCP 服务接口',
            'label' => '开放独立 Streamable HTTP MCP 端点（/wp-json/oyiso/v1/mcp），并通过 WordPress Abilities API 向 mcp-adapter 暴露插件管理工具。',
            'default' => false,
        ],
        ['type' => 'widget', 'widget' => 'mcp-server-docs', 'widget_data' => 'oyiso_mcp_docs_widget_data'],
    ],
]);
