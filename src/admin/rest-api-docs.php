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
    $endpoint = rest_url('oyiso/v1/settings');
    ?>
    <div class="oyiso-rest-api-docs" data-oyiso-rest-api-docs data-endpoint="<?php echo esc_url($endpoint); ?>">
        <header class="oyiso-rest-api-header">
            <h2>REST API</h2>
            <button class="button button-primary oyiso-rest-api-copy" type="button" data-copy-prompt hidden>
                <span class="oyiso-rest-api-copy-icon" aria-hidden="true"></span>
                <span data-copy-label>复制给 AI</span>
            </button>
            <span class="screen-reader-text" role="status" data-copy-status></span>
        </header>
        <div class="oyiso-rest-api-manual" data-copy-manual hidden>
            <label for="oyiso-rest-api-prompt">请手动复制给 AI</label>
            <textarea id="oyiso-rest-api-prompt" rows="5" readonly></textarea>
        </div>
        <div data-rest-api-content><pre class="oyiso-rest-api-source"><?php echo $markdown; ?></pre></div>
    </div>
    <?php
}

Oyiso_Admin_Settings::register([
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
    wp_enqueue_style('oyiso-rest-api-docs', plugins_url('assets/rest-api-docs.css', __FILE__), ['oyiso-admin-theme'], (string) filemtime(__DIR__ . '/assets/rest-api-docs.css'));
    wp_enqueue_script('oyiso-agent-markdown-it', plugins_url('src/ai-agent/assets/lib/markdown-it.min.js', $pluginFile), [], '15.0.3', true);
    wp_enqueue_script('oyiso-rest-api-docs', plugins_url('assets/rest-api-docs.js', __FILE__), ['oyiso-agent-markdown-it'], (string) filemtime(__DIR__ . '/assets/rest-api-docs.js'), true);
});
