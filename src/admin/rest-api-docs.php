<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

function oyiso_render_rest_api_docs(): void
{
    $path = dirname(__DIR__, 2) . '/README.md';
    $readme = is_readable($path) ? file_get_contents($path) : false;
    if (!is_string($readme) || !preg_match('/^## 设置 REST API[ \t]*\R(.*?)(?=^##[ \t]|\z)/msu', $readme, $matches)) {
        echo '<p>找不到 REST API 说明，请检查插件目录中的 README.md。</p>';
        return;
    }

    $markdown = htmlspecialchars(trim($matches[1]), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    echo '<div class="oyiso-rest-api-docs" data-oyiso-rest-api-docs><pre>' . $markdown . '</pre></div>';
}

CSF::createSection('oyiso', [
    'id' => 'rest-api',
    'title' => 'REST API',
    'icon' => 'fas fa-book',
    'priority' => 60,
    'fields' => [
        ['type' => 'callback', 'function' => 'oyiso_render_rest_api_docs'],
    ],
]);

add_action('admin_enqueue_scripts', static function (string $hook): void {
    if (!oyiso_is_settings_page_hook($hook) || !oyiso_can_access_settings_page()) {
        return;
    }

    $pluginFile = dirname(__DIR__, 2) . '/oyiso.php';
    wp_enqueue_script('oyiso-agent-markdown-it', plugins_url('src/ai-agent/assets/lib/markdown-it.min.js', $pluginFile), [], '15.0.3', true);
    wp_enqueue_script('oyiso-rest-api-docs', plugins_url('assets/rest-api-docs.js', __FILE__), ['oyiso-agent-markdown-it'], (string) filemtime(__DIR__ . '/assets/rest-api-docs.js'), true);
});
