<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/** @return array{markdown: string, endpoint: string, missing: bool} */
function oyiso_rest_api_docs_widget_data(): array
{
    $path = dirname(__DIR__, 2) . '/README.md';
    $readme = is_readable($path) ? file_get_contents($path) : false;
    if (!is_string($readme) || !preg_match('/^## 设置 REST API[ \t]*\R(.*?)(?=^##[ \t]|\z)/msu', $readme, $matches)) {
        return [
            'markdown' => '',
            'endpoint' => rest_url('oyiso/v1/settings'),
            'missing' => true,
        ];
    }

    return [
        'markdown' => trim($matches[1]),
        'endpoint' => rest_url('oyiso/v1/settings'),
        'missing' => false,
    ];
}

Oyiso_Admin_Settings::register([
    'id' => 'rest-api',
    'title' => 'REST API',
    'icon' => 'fas fa-book',
    'priority' => 60,
    'fields' => [
        [
            'id' => 'oyiso_rest_api_enabled',
            'type' => 'switcher',
            'title' => 'REST API 接口',
            'label' => '开放 /wp-json/oyiso/v1/settings 端点，支持查询或更新已开放的插件设置。',
            'default' => false,
        ],
        ['type' => 'widget', 'widget' => 'rest-api-docs', 'widget_data' => 'oyiso_rest_api_docs_widget_data'],
    ],
]);

add_action('admin_enqueue_scripts', static function (string $hook): void {
    if (!oyiso_is_settings_page_hook($hook) || !oyiso_can_access_settings_page()) {
        return;
    }

    $pluginFile = dirname(__DIR__, 2) . '/oyiso.php';
    wp_enqueue_style('oyiso-rest-api-docs', plugins_url('assets/rest-api-docs.css', __FILE__), ['oyiso-admin-theme', 'oyiso-settings'], (string) filemtime(__DIR__ . '/assets/rest-api-docs.css'));
    wp_enqueue_script('oyiso-agent-markdown-it', plugins_url('src/ai-agent/assets/lib/markdown-it.min.js', $pluginFile), [], '15.0.3', true);
}, 25);
