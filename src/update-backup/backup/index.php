<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Plugin_Backup
{
    public const MAX_BYTES = 2097152;

    /** @return list<array<string, mixed>> */
    private static function exportAgentConnections(): array
    {
        if (!class_exists('Oyiso_Agent_Connections') || !class_exists('Oyiso_Agent_Config')) {
            return [];
        }
        $rows = [];
        foreach (Oyiso_Agent_Connections::all() as $row) {
            if (!is_array($row) || !is_string($row['id'] ?? null) || $row['id'] === '') {
                continue;
            }
            $entry = [
                'id' => $row['id'],
                'name' => (string) ($row['name'] ?? ''),
                'preset' => (string) ($row['preset'] ?? 'custom'),
                'url' => (string) ($row['url'] ?? ''),
                'protocol' => (string) ($row['protocol'] ?? 'openai_chat'),
                'models' => is_array($row['models'] ?? null) ? array_values($row['models']) : [],
                'key' => Oyiso_Agent_Config::secret(Oyiso_Agent_Connections::secretName($row['id'])),
            ];
            if (isset($row['context_windows']) && is_array($row['context_windows']) && $row['context_windows'] !== []) {
                $entry['context_windows'] = $row['context_windows'];
            }
            $rows[] = $entry;
        }
        return $rows;
    }

    /**
     * Validates an imported `agent_connections` array before mutating options.
     *
     * @return list<array{row: array<string, mixed>, key: string}>|WP_Error
     */
    private static function validateAgentConnections(mixed $raw): array|WP_Error
    {
        if (!is_array($raw) || ($raw !== [] && !array_is_list($raw))) {
            return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型连接格式无效。', ['status' => 400]);
        }
        if (count($raw) > 30) {
            return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型连接数量超出上限（最多 30 个）。', ['status' => 400]);
        }
        if (!class_exists('Oyiso_Agent_Connectors')) {
            return [];
        }

        $allowedPresets = [...array_keys(Oyiso_Agent_Connectors::connectionPresets()), 'custom'];
        $allowedProtocols = Oyiso_Agent_Connectors::protocols();
        $seenIds = [];
        $validated = [];

        foreach ($raw as $item) {
            if (!is_array($item)) {
                return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型连接项格式无效。', ['status' => 400]);
            }
            $id = is_string($item['id'] ?? null) ? trim($item['id']) : '';
            if ($id === '' || strlen($id) > 64 || !preg_match('/^[a-zA-Z0-9_-]+$/', $id) || isset($seenIds[$id])) {
                return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型连接标识无效或重复。', ['status' => 400]);
            }
            $seenIds[$id] = true;

            $name = is_string($item['name'] ?? null) ? trim(wp_strip_all_tags($item['name'])) : '';
            $url = is_string($item['url'] ?? null) ? rtrim(trim($item['url']), '/') : '';
            $preset = is_string($item['preset'] ?? null) ? trim($item['preset']) : '';
            $protocol = is_string($item['protocol'] ?? null) ? trim($item['protocol']) : '';
            $key = is_string($item['key'] ?? null) ? trim($item['key']) : '';
            $models = $item['models'] ?? [];

            if (
                $name === ''
                || mb_strlen($name) > 80
                || $url === ''
                || Oyiso_Agent_Connectors::validateUrl($url) !== null
                || !in_array($preset, $allowedPresets, true)
                || !isset($allowedProtocols[$protocol])
                || Oyiso_Agent_Connectors::validateKey($key) !== null
                || !is_array($models)
                || count($models) > 30
            ) {
                return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型连接包含无效地址、协议、密钥或模型列表。', ['status' => 400]);
            }

            $cleanModels = [];
            foreach ($models as $model) {
                if (!is_string($model) || $model === '' || strlen($model) > 200 || preg_match('/[\x00-\x20\x7f|]/', $model)) {
                    return new WP_Error('oyiso_backup_connections', '备份中的 AI 模型 ID 格式无效。', ['status' => 400]);
                }
                $cleanModels[] = $model;
            }
            $cleanModels = array_values(array_unique($cleanModels));

            $row = [
                'id' => $id,
                'name' => $name,
                'preset' => $preset,
                'url' => $url,
                'protocol' => $protocol,
                'models' => $cleanModels,
            ];

            if (isset($item['context_windows']) && is_array($item['context_windows'])) {
                if (count($item['context_windows']) > 30) {
                    return new WP_Error('oyiso_backup_connections', '备份中的模型上下文容量配置超出上限。', ['status' => 400]);
                }
                $validContexts = [];
                foreach ($item['context_windows'] as $modelId => $limit) {
                    if (
                        !is_string($modelId)
                        || !in_array($modelId, $cleanModels, true)
                        || (class_exists('Oyiso_Agent_Context') && !Oyiso_Agent_Context::validLimit($limit))
                    ) {
                        return new WP_Error('oyiso_backup_connections', '备份中的模型上下文容量值无效。', ['status' => 400]);
                    }
                    $validContexts[$modelId] = (int) $limit;
                }
                if ($validContexts !== []) {
                    $row['context_windows'] = $validContexts;
                }
            }

            $validated[] = ['row' => $row, 'key' => $key];
        }

        return $validated;
    }

    /**
     * Persists validated AI model connections and re-encrypts their API keys on the target site.
     *
     * @param list<array{row: array<string, mixed>, key: string}> $validated
     */
    private static function applyAgentConnections(array $validated): true|WP_Error
    {
        if (!class_exists('Oyiso_Agent_Connections') || !class_exists('Oyiso_Agent_Config')) {
            return true;
        }
        $locked = class_exists('Oyiso_Agent_Store') ? Oyiso_Agent_Store::lock('connections') : true;
        if (!$locked) {
            return new WP_Error('oyiso_backup_connections_busy', 'AI 模型配置正在保存，请稍后重试。', ['status' => 409]);
        }
        try {
            $existingRows = Oyiso_Agent_Connections::all();
            $nextIds = [];
            $nextRows = [];
            foreach ($validated as $entry) {
                $row = $entry['row'];
                $id = (string) $row['id'];
                $nextIds[$id] = true;
                $nextRows[] = $row;
                if (!Oyiso_Agent_Config::setSecret(Oyiso_Agent_Connections::secretName($id), $entry['key'])) {
                    return new WP_Error('oyiso_backup_connections_encrypt', 'AI 模型 API Key 加密保存失败，请重试。', ['status' => 500]);
                }
            }
            foreach ($existingRows as $oldRow) {
                $oldId = is_string($oldRow['id'] ?? null) ? $oldRow['id'] : '';
                if ($oldId !== '' && !isset($nextIds[$oldId])) {
                    Oyiso_Agent_Config::setSecret(Oyiso_Agent_Connections::secretName($oldId), '');
                }
            }
            update_option('oyiso_agent_connections', $nextRows, false);
            return true;
        } finally {
            if (class_exists('Oyiso_Agent_Store')) {
                Oyiso_Agent_Store::unlock('connections');
            }
        }
    }

    /** @return string|WP_Error JSON attachment contents, without creating a file. */
    public static function document(bool $includeSecrets = false): string|WP_Error
    {
        if (!function_exists('get_plugin_data')) {
            require_once ABSPATH . 'wp-admin/includes/plugin.php';
        }
        $plugin = get_plugin_data(dirname(__DIR__, 3) . '/oyiso.php', false, false);
        $options = get_option('oyiso', []);
        if (!is_array($options)) {
            return new WP_Error('oyiso_backup_data', '当前插件配置格式无效，无法导出。', ['status' => 500]);
        }
        if ($includeSecrets) {
            $exportData = class_exists('Oyiso_Secrets')
                ? Oyiso_Secrets::stripUnresolvedReferences($options)
                : $options;
        } else {
            $exportData = class_exists('Oyiso_Secrets')
                ? Oyiso_Secrets::redactOptionsForBackup($options)
                : $options;
        }

        $payload = [
            'plugin' => 'oyiso',
            'option_name' => 'oyiso',
            'blog_id' => get_current_blog_id(),
            'version' => (string) $plugin['Version'],
            'exported_at' => current_time('mysql'),
            'site_url' => home_url('/'),
            'secrets_redacted' => !$includeSecrets,
            'data' => $exportData,
        ];
        if ($includeSecrets && class_exists('Oyiso_Agent_Connections')) {
            $payload['agent_connections'] = self::exportAgentConnections();
        }

        $json = wp_json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT, 64);

        if (!is_string($json)) {
            return new WP_Error('oyiso_backup_encode', '备份数据生成失败，请稍后重试。', ['status' => 500]);
        }
        if (strlen($json) > self::MAX_BYTES) {
            return new WP_Error('oyiso_backup_size', '配置超过 2 MB，无法生成可恢复的备份。', ['status' => 413]);
        }
        return $json;
    }

    public static function restore(string $json): true|WP_Error
    {
        if (strlen($json) > self::MAX_BYTES) {
            return new WP_Error('oyiso_backup_size', '备份内容不得超过 2 MB。', ['status' => 413]);
        }
        // Accept JSON files saved with a UTF-8 byte order mark by desktop editors.
        if (str_starts_with($json, "\xEF\xBB\xBF")) {
            $json = substr($json, 3);
        }
        try {
            $payload = json_decode($json, true, 64, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return new WP_Error('oyiso_backup_json', '备份内容不是有效的 JSON，或嵌套层级过深。', ['status' => 400]);
        }
        if (!is_array($payload) || ($payload['plugin'] ?? null) !== 'oyiso' || ($payload['option_name'] ?? null) !== 'oyiso') {
            return new WP_Error('oyiso_backup_plugin', '该备份不属于当前插件，无法恢复。', ['status' => 400]);
        }
        if (is_multisite() && ($payload['blog_id'] ?? null) !== get_current_blog_id()) {
            return new WP_Error('oyiso_backup_site', '备份的站点标识缺失或与当前站点不一致。', ['status' => 400]);
        }
        $data = $payload['data'] ?? null;
        if (!is_array($data)) {
            return new WP_Error('oyiso_backup_data', '备份中未找到有效的配置数据。', ['status' => 400]);
        }
        foreach (array_keys($data) as $key) {
            if (!is_string($key) || $key === '') {
                return new WP_Error('oyiso_backup_data', '备份配置字段格式无效。', ['status' => 400]);
            }
        }
        $hasConnections = array_key_exists('agent_connections', $payload);
        $validatedConnections = null;
        if ($hasConnections) {
            $validatedConnections = self::validateAgentConnections($payload['agent_connections']);
            if (is_wp_error($validatedConnections)) {
                return $validatedConnections;
            }
        }
        $secretsRedacted = !empty($payload['secrets_redacted']);

        $write = static function () use ($data, $secretsRedacted, $validatedConnections): true|WP_Error {
            $previous = function_exists('get_option') ? get_option('oyiso', []) : [];
            $previous = is_array($previous) ? $previous : [];

            if (class_exists('Oyiso_Secrets')) {
                $data = Oyiso_Secrets::mergeSubmittedSecrets($data, $previous, $secretsRedacted);
            }
            if (class_exists('Oyiso_Admin_Settings') && method_exists('Oyiso_Admin_Settings', 'sanitizeRestoredOptions')) {
                $data = Oyiso_Admin_Settings::sanitizeRestoredOptions($data);
            }
            if (function_exists('apply_filters')) {
                $filtered = apply_filters('oyiso_settings_save', $data);
                if (is_array($filtered)) {
                    $data = $filtered;
                }
            }
            if (function_exists('oyiso_protect_custom_code_option')) {
                $data = oyiso_protect_custom_code_option($data, $previous);
            }
            if ($validatedConnections !== null) {
                $connResult = self::applyAgentConnections($validatedConnections);
                if (is_wp_error($connResult)) {
                    return $connResult;
                }
            }
            if (!update_option('oyiso', $data) && (!function_exists('get_option') || get_option('oyiso') !== $data)) {
                return new WP_Error('oyiso_backup_save', '配置保存失败，请稍后重试。', ['status' => 500]);
            }
            return true;
        };

        if (function_exists('oyiso_with_settings_lock')) {
            $lockedResult = oyiso_with_settings_lock($write);
            return $lockedResult instanceof WP_Error ? $lockedResult : true;
        }
        return $write();
    }

    public static function export(): void
    {
        if (!current_user_can('manage_options')) {
            wp_die('无权限下载配置备份。', '', ['response' => 403]);
        }
        $includeSecrets = isset($_GET['include_secrets']) && (string) $_GET['include_secrets'] === '1';
        check_admin_referer($includeSecrets ? 'oyiso_plugin_backup_export_secrets' : 'oyiso_plugin_backup_export');
        $json = self::document($includeSecrets);
        if (is_wp_error($json)) {
            wp_die(esc_html($json->get_error_message()), '', ['response' => $json->get_error_code() === 'oyiso_backup_size' ? 413 : 500]);
        }

        $host = wp_parse_url(home_url('/'), PHP_URL_HOST);
        $site = is_string($host) ? sanitize_file_name($host) : '';
        $suffix = $includeSecrets ? '-full-' : '-';
        $filename = ($site !== '' ? $site : 'site') . '-oyiso-backup' . $suffix . wp_date('Ymd-His') . '.json';
        nocache_headers();
        header('Cache-Control: private, no-store, no-cache, must-revalidate, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('Content-Type: application/json; charset=UTF-8');
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        header('Content-Length: ' . strlen($json));
        echo $json;
        exit;
    }

    public static function import(): void
    {
        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '无权限恢复配置。'], 403);
        }
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            wp_send_json_error(['message' => '请使用 POST 请求恢复配置。'], 405);
        }
        check_ajax_referer('oyiso_plugin_backup_import', 'nonce');
        $json = isset($_POST['backup']) && is_string($_POST['backup']) ? wp_unslash($_POST['backup']) : '';
        $result = self::restore($json);
        if (is_wp_error($result)) {
            $data = $result->get_error_data();
            $status = is_array($data) && isset($data['status']) && is_int($data['status']) ? $data['status'] : 400;
            wp_send_json_error(['message' => $result->get_error_message()], $status);
        }
        wp_send_json_success(['message' => '插件配置已恢复，正在刷新页面。']);
    }

    public static function assets(string $hook): void
    {
        if (!oyiso_is_settings_page_hook($hook)) {
            return;
        }
        wp_enqueue_style('oyiso-plugin-backup', plugins_url('assets/backup.css', __FILE__), ['oyiso-admin-theme'], (string) filemtime(__DIR__ . '/assets/backup.css'));
        wp_localize_script('oyiso-settings', 'oyisoPluginBackup', [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce('oyiso_plugin_backup_import'),
            'maxBytes' => self::MAX_BYTES,
        ]);
    }

    /** @return array{exportUrl: string, exportWithSecretsUrl: string, isMultisite: bool, blogId: int} */
    public static function widgetData(): array
    {
        return [
            'exportUrl' => add_query_arg([
                'action'   => 'oyiso_plugin_backup_export',
                '_wpnonce' => wp_create_nonce('oyiso_plugin_backup_export'),
            ], admin_url('admin-post.php')),
            'exportWithSecretsUrl' => add_query_arg([
                'action'          => 'oyiso_plugin_backup_export',
                'include_secrets' => '1',
                '_wpnonce'        => wp_create_nonce('oyiso_plugin_backup_export_secrets'),
            ], admin_url('admin-post.php')),
            'isMultisite' => is_multisite(),
            'blogId' => function_exists('get_current_blog_id') ? (int) get_current_blog_id() : 1,
        ];
    }
}

add_action('admin_enqueue_scripts', [Oyiso_Plugin_Backup::class, 'assets'], 25);
add_action('admin_post_oyiso_plugin_backup_export', [Oyiso_Plugin_Backup::class, 'export']);
add_action('wp_ajax_oyiso_plugin_backup_import', [Oyiso_Plugin_Backup::class, 'import']);

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'parent' => 'oyiso-update-backup',
        'id' => 'oyiso-backup',
        'tab_id' => 'oyiso-backup',
        'title' => '备份与恢复',
        'icon' => 'fas fa-database',
        'priority' => 10,
        'fields' => [
            ['type' => 'heading', 'content' => '备份与恢复'],
            ['type' => 'widget', 'widget' => 'plugin-backup', 'widget_data' => [Oyiso_Plugin_Backup::class, 'widgetData']],
        ],
    ]);
}
