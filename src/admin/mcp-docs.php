<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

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
    $adapterActive = class_exists('Oyiso_MCP_Server') && Oyiso_MCP_Server::isMcpAdapterActive();
    $protocol = class_exists('Oyiso_MCP_Server') ? Oyiso_MCP_Server::DEFAULT_PROTOCOL : '2025-03-26';

    return [
        'endpoint' => $endpoint,
        'protocol' => $protocol,
        'mcpAdapterActive' => $adapterActive,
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
