<?php

defined('ABSPATH') || exit;

require_once __DIR__ . '/panel.php';

if (!function_exists('oyiso_get_plugin_update_main_file')) {
    function oyiso_get_plugin_update_main_file(): string {
        return dirname(dirname(dirname(__DIR__))) . '/oyiso.php';
    }
}

if (!function_exists('oyiso_get_plugin_update_plugin_data')) {
    function oyiso_get_plugin_update_plugin_data(): array {
        if (!function_exists('get_plugin_data')) {
            require_once ABSPATH . 'wp-admin/includes/plugin.php';
        }

        return get_plugin_data(oyiso_get_plugin_update_main_file(), false, false);
    }
}

if (!function_exists('oyiso_plugin_update_widget_data')) {
    function oyiso_plugin_update_widget_data(): array {
        $statusPayload = (new Oyiso_GitHub_Updater())->buildStatusPayload();
        $panel = new Oyiso_Plugin_Update_Panel();

        return [
            'comparison' => $statusPayload['comparison'],
            'status'     => $statusPayload['status'],
            'action'     => $statusPayload['action'],
            'history'    => $panel->getHistoryData(),
        ];
    }
}

if (!class_exists('Oyiso_GitHub_Updater')) {
    final class Oyiso_GitHub_Updater {
        public const CACHE_KEY = 'oyiso_github_release_meta';

        private const CACHE_TTL = 21600;
        private const FAILURE_CACHE_TTL = 900;
        private const REPO_URL = 'https://github.com/kannafay/wp-plugin-oyiso';
        private const API_URL = 'https://api.github.com/repos/kannafay/wp-plugin-oyiso/releases/latest';
        private const PLUGIN_SLUG = 'wp-plugin-oyiso';

        private const ALLOWED_DOWNLOAD_HOSTS = [
            'github.com',
            'objects.githubusercontent.com',
            'release-assets.githubusercontent.com',
            'codeload.github.com',
        ];

        public static function init(): void {
            $instance = new self();

            add_filter('pre_set_site_transient_update_plugins', [$instance, 'injectUpdate']);
            add_filter('site_transient_update_plugins', [$instance, 'injectStoredUpdate']);
            add_filter('plugins_api', [$instance, 'injectPluginInfo'], 20, 3);
            add_action('upgrader_process_complete', [$instance, 'purgeCache'], 10, 2);
            add_action('admin_enqueue_scripts', [$instance, 'enqueueAdminAssets'], 25);
            add_action('wp_ajax_oyiso_plugin_update_check', [$instance, 'handleAjaxCheck']);
            add_action('wp_ajax_oyiso_plugin_update_history', [new Oyiso_Plugin_Update_Panel(), 'handleAjaxHistory']);
        }

        public function enqueueAdminAssets(string $hook): void {
            if (!oyiso_is_settings_page_hook($hook)) {
                return;
            }

            $headerBadge = $this->getHeaderBadgePayload();

            wp_enqueue_style('oyiso-plugin-update-panel', plugins_url('assets/update-panel.css', __FILE__), ['oyiso-settings', 'oyiso-admin-theme'], (string) filemtime(__DIR__ . '/assets/update-panel.css'));
            wp_localize_script('oyiso-settings', 'oyisoPluginUpdate', [
                'ajaxUrl' => admin_url('admin-ajax.php'),
                'nonce'   => wp_create_nonce('oyiso_plugin_update_check'),
                'headerBadge' => $headerBadge,
                'updatePageUrl' => function_exists('oyiso_get_update_page_url') ? oyiso_get_update_page_url() : admin_url('plugins.php?page=oyiso#tab=oyiso-update'),
                'labels'  => [
                    'checking'      => '正在检查 GitHub 更新…',
                    'error'         => '检查失败，请稍后重试。',
                    'confirmUpdate' => '确定立即更新插件吗？建议先备份插件数据。',
                ],
            ]);
        }

        public function injectUpdate($transient) {
            if (!is_object($transient) || empty($transient->checked)) {
                return $transient;
            }

            if (!is_admin() && !wp_doing_cron()) {
                return $transient;
            }

            return $this->mergeReleaseIntoTransient($transient, true);
        }

        public function injectStoredUpdate($transient) {
            if (!is_object($transient)) {
                return $transient;
            }

            if (!is_admin() && !wp_doing_cron()) {
                return $transient;
            }

            return $this->mergeReleaseIntoTransient($transient, false);
        }

        public function injectPluginInfo($result, $action, $args) {
            if ($action !== 'plugin_information' || empty($args->slug) || $args->slug !== self::PLUGIN_SLUG) {
                return $result;
            }

            $pluginData = oyiso_get_plugin_update_plugin_data();
            $release = $this->getStoredRelease();

            if (!$release) {
                return $result;
            }

            $downloadLink = isset($release['download_url']) && is_string($release['download_url']) && self::isAllowedReleaseUrl($release['download_url'])
                ? $release['download_url']
                : '';

            return (object) [
                'name'           => $pluginData['Name'] ?: '橘子猫头',
                'slug'           => self::PLUGIN_SLUG,
                'version'        => $release['version'],
                'author'         => '<a href="' . esc_url(self::REPO_URL) . '" target="_blank" rel="noopener noreferrer">橘子猫头</a>',
                'author_profile' => esc_url(self::REPO_URL),
                'homepage'       => esc_url(self::REPO_URL),
                'requires'       => $release['requires'],
                'tested'         => $release['tested'],
                'requires_php'   => $release['requires_php'],
                'last_updated'   => $release['last_updated'],
                'download_link'  => $downloadLink,
                'icons'          => $this->pluginIcons(),
                'sections'       => [
                    'description' => $this->buildDescriptionSection($pluginData, $release),
                    'changelog'   => $this->buildChangelogSection($release),
                ],
            ];
        }

        public function purgeCache($upgrader, array $hookExtra): void {
            if (($hookExtra['type'] ?? '') !== 'plugin') {
                return;
            }

            delete_site_transient(self::CACHE_KEY);
            delete_site_transient(Oyiso_Plugin_Update_Panel::HISTORY_CACHE_KEY);
            delete_site_transient(Oyiso_Plugin_Update_Panel::HISTORY_ERROR_KEY);
        }

        public function handleAjaxCheck(): void {
            check_ajax_referer('oyiso_plugin_update_check', 'nonce');

            if (!current_user_can('manage_options')) {
                wp_send_json_error([
                    'message' => '无权限执行该操作',
                ], 403);
            }

            $release = $this->requestLatestRelease(true);

            if (is_wp_error($release)) {
                wp_send_json_error([
                    'message' => $release->get_error_message(),
                ], 400);
            }

            $statusPayload = $this->buildStatusPayload($release);

            wp_send_json_success([
                'statusHtml' => $statusPayload['status_html'],
                'comparison' => $statusPayload['comparison'],
                'status' => $statusPayload['status'],
                'action' => $statusPayload['action'],
                'headerBadge' => $this->getHeaderBadgePayload($release),
            ]);
        }

        public function buildStatusPayload(?array $cachedOverride = null): array {
            $pluginData = oyiso_get_plugin_update_plugin_data();
            $currentVersion = (string) ($pluginData['Version'] ?? '');
            $cached = is_array($cachedOverride) ? $cachedOverride : get_site_transient(self::CACHE_KEY);
            $successful = is_array($cached) && ($cached['_status'] ?? '') === 'success';
            $comparison = (new Oyiso_Plugin_Update_Panel())->getComparisonData(
                $currentVersion,
                $successful && is_string($cached['version'] ?? null) ? $cached['version'] : '',
                $successful && is_string($cached['last_updated'] ?? null) ? $cached['last_updated'] : '',
                is_array($cached) && ($cached['_status'] ?? '') === 'error'
            );

            $emptyAction = [
                'hasUpdate' => false,
                'upgradeUrl' => '',
                'disabledReason' => '',
            ];

            if (!is_array($cached)) {
                return [
                    'status_html' => '<p style="margin:12px 0 0;color:#6b7280;">尚未检查 GitHub 更新。</p>',
                    'comparison' => $comparison,
                    'status' => ['text' => '尚未检查 GitHub 更新。', 'tone' => 'neutral'],
                    'action' => $emptyAction,
                ];
            }

            $checkedAt = !empty($cached['checked_at'])
                ? wp_date('Y-m-d H:i:s', (int) $cached['checked_at'])
                : '';

            if (($cached['_status'] ?? '') === 'success') {
                $latestVersion = (string) ($cached['version'] ?? '');
                $hasUpdate = $latestVersion !== '' && $currentVersion !== '' && version_compare($latestVersion, $currentVersion, '>');
                $statusColor = $hasUpdate ? '#15803d' : '#6b7280';
                $isAhead = $latestVersion !== '' && $currentVersion !== '' && version_compare($currentVersion, $latestVersion, '>');
                $statusText = $hasUpdate
                    ? sprintf('已检测到新版本 %1$s，当前版本为 %2$s。', $latestVersion, $currentVersion)
                    : ($isAhead
                        ? sprintf('当前安装版本 %1$s 高于仓库最新正式版本 %2$s，无需更新。', $currentVersion, $latestVersion)
                        : sprintf('当前已是最新版本 %s。', $currentVersion));
                $statusMeta = $checkedAt !== '' ? ('上次检查时间：' . $checkedAt) : '';

                $statusHtml = '<p style="margin:12px 0 0;color:' . esc_attr($statusColor) . ';">'
                    . esc_html($statusText)
                    . ($statusMeta !== '' ? '<br><span style="color:#76829a;">' . esc_html($statusMeta) . '</span>' : '')
                    . '</p>';
                $action = $emptyAction;

                if ($hasUpdate) {
                    $upgradeUrl = $this->getUpgradeUrl();
                    $action = [
                        'hasUpdate' => true,
                        'upgradeUrl' => $upgradeUrl,
                        'disabledReason' => $upgradeUrl !== ''
                            ? ''
                            : (is_multisite() ? '仅超级管理员可操作' : '当前账号无更新权限'),
                    ];
                }

                return [
                    'status_html' => $statusHtml,
                    'comparison' => $comparison,
                    'status' => [
                        'text' => $statusText,
                        'meta' => $statusMeta,
                        'tone' => $hasUpdate ? 'success' : 'neutral',
                    ],
                    'action' => $action,
                ];
            }

            if (($cached['_status'] ?? '') === 'error') {
                $message = '上次检查未成功，可点击按钮重试。';
                $meta = $checkedAt !== '' ? ('最近一次尝试时间：' . $checkedAt) : '';

                return [
                    'status_html' => '<p style="margin:12px 0 0;color:#6b7280;">'
                        . esc_html($message)
                        . ($meta !== '' ? '<br><span style="color:#76829a;">' . esc_html($meta) . '</span>' : '')
                        . '</p>',
                    'comparison' => $comparison,
                    'status' => [
                        'text' => $message,
                        'meta' => $meta,
                        'tone' => 'neutral',
                    ],
                    'action' => $emptyAction,
                ];
            }

            return [
                'status_html' => '<p style="margin:12px 0 0;color:#6b7280;">尚未检查 GitHub 更新。</p>',
                'comparison' => $comparison,
                'status' => ['text' => '尚未检查 GitHub 更新。', 'tone' => 'neutral'],
                'action' => $emptyAction,
            ];
        }

        private function mergeReleaseIntoTransient($transient, bool $allowFetch = false, ?array $releaseOverride = null) {
            $pluginFile = plugin_basename(oyiso_get_plugin_update_main_file());
            $pluginData = oyiso_get_plugin_update_plugin_data();
            $release = $releaseOverride;

            if ($release === null) {
                $release = $allowFetch
                    ? $this->requestLatestRelease(false)
                    : $this->getStoredRelease();
            }

            if (is_wp_error($release) || !$release || empty($pluginData['Version'])) {
                return $transient;
            }

            if (!isset($transient->response) || !is_array($transient->response)) {
                $transient->response = [];
            }

            if (!isset($transient->no_update) || !is_array($transient->no_update)) {
                $transient->no_update = [];
            }

            $icons = $this->pluginIcons();

            if (version_compare($release['version'], $pluginData['Version'], '>')) {
                $packageUrl = isset($release['download_url']) && is_string($release['download_url']) && self::isAllowedReleaseUrl($release['download_url'])
                    ? $release['download_url']
                    : '';
                if ($packageUrl === '') {
                    return $transient;
                }
                $transient->response[$pluginFile] = (object) [
                    'slug'         => self::PLUGIN_SLUG,
                    'plugin'       => $pluginFile,
                    'new_version'  => $release['version'],
                    'url'          => self::REPO_URL,
                    'package'      => $packageUrl,
                    'icons'        => $icons,
                    'tested'       => $release['tested'],
                    'requires'     => $release['requires'],
                    'requires_php' => $release['requires_php'],
                ];

                unset($transient->no_update[$pluginFile]);

                return $transient;
            }

            $transient->no_update[$pluginFile] = (object) [
                'slug'         => self::PLUGIN_SLUG,
                'plugin'       => $pluginFile,
                'new_version'  => $pluginData['Version'],
                'url'          => self::REPO_URL,
                'package'      => '',
                'icons'        => $icons,
                'tested'       => $release['tested'],
                'requires'     => $release['requires'],
                'requires_php' => $release['requires_php'],
            ];

            unset($transient->response[$pluginFile]);

            return $transient;
        }

        /** @return array<string, string> */
        private function pluginIcons(): array {
            $iconUrl = function_exists('oyiso_brand_icon_url') ? oyiso_brand_icon_url() : '';
            if ($iconUrl === '') {
                return [];
            }

            return [
                'svg'     => $iconUrl,
                'default' => $iconUrl,
            ];
        }

        public function getHeaderBadgePayload(?array $releaseOverride = null): array {
            $pluginData = oyiso_get_plugin_update_plugin_data();
            $currentVersion = (string) ($pluginData['Version'] ?? '');
            $release = is_array($releaseOverride) ? $releaseOverride : $this->getStoredRelease();

            if (!$release || empty($release['version']) || $currentVersion === '') {
                return [
                    'show' => false,
                    'text' => '',
                ];
            }

            if (!version_compare((string) $release['version'], $currentVersion, '>')) {
                return [
                    'show' => false,
                    'text' => '',
                ];
            }

            return [
                'show' => true,
                'text' => '发现新版本 v' . (string) $release['version'],
            ];
        }

        private function getUpgradeUrl(): string {
            if (!current_user_can('update_plugins')) {
                return '';
            }

            $pluginFile = plugin_basename(oyiso_get_plugin_update_main_file());

            return add_query_arg([
                'action'   => 'upgrade-plugin',
                'plugin'   => $pluginFile,
                '_wpnonce' => wp_create_nonce('upgrade-plugin_' . $pluginFile),
            ], self_admin_url('update.php'));
        }

        private function getStoredRelease(): ?array {
            $cached = get_site_transient(self::CACHE_KEY);

            if (!is_array($cached) || ($cached['_status'] ?? '') !== 'success') {
                return null;
            }

            return $this->applyPluginRequirements($cached);
        }

        /**
         * Sync the cached latest release metadata from a GitHub `/releases` list payload
         * so opening/refreshing changelog history updates the top version banner in a single API call.
         *
         * @param list<mixed> $rawReleases
         * @return array<string, mixed>|null
         */
        public function syncLatestFromReleasesPayload(array $rawReleases): ?array {
            foreach ($rawReleases as $item) {
                if (!is_array($item) || !empty($item['draft']) || !empty($item['prerelease'])) {
                    continue;
                }

                $release = $this->buildReleaseFromPayload($item);
                if ($release !== null) {
                    set_site_transient(self::CACHE_KEY, $release, self::CACHE_TTL);
                    return $release;
                }
            }

            return null;
        }

        private function buildReleaseFromPayload(array $payload): ?array {
            if (empty($payload['tag_name'])) {
                return null;
            }

            $downloadUrl = $this->findReleaseZipUrl($payload);
            if ($downloadUrl === '') {
                return null;
            }

            $pluginData = oyiso_get_plugin_update_plugin_data();
            $publishedTs = !empty($payload['published_at']) ? strtotime((string) $payload['published_at']) : false;
            $lastUpdated = $publishedTs !== false
                ? (function_exists('wp_date') ? (string) wp_date('Y-m-d', $publishedTs) : gmdate('Y-m-d', $publishedTs))
                : '';

            return [
                '_status'      => 'success',
                'version'      => ltrim((string) $payload['tag_name'], "vV \t\n\r\0\x0B"),
                'download_url' => $downloadUrl,
                'requires'     => (string) ($pluginData['RequiresWP'] ?? ''),
                'requires_php' => (string) ($pluginData['RequiresPHP'] ?? ''),
                'tested'       => '',
                'last_updated' => $lastUpdated,
                'body'         => isset($payload['body']) ? (string) $payload['body'] : '',
                'name'         => isset($payload['name']) ? (string) $payload['name'] : '',
                'checked_at'   => time(),
            ];
        }

        private function requestLatestRelease(bool $forceRefresh = false) {
            if (!$forceRefresh) {
                $cached = get_site_transient(self::CACHE_KEY);

                if (is_array($cached)) {
                    if (($cached['_status'] ?? '') === 'success') {
                        return $this->applyPluginRequirements($cached);
                    }

                    if (($cached['_status'] ?? '') === 'error') {
                        return new WP_Error(
                            'oyiso_plugin_update_error',
                            (string) ($cached['message'] ?? '暂时无法检查 GitHub 更新。')
                        );
                    }
                }
            }

            $pluginData = oyiso_get_plugin_update_plugin_data();
            $response = wp_remote_get(self::API_URL, [
                'timeout' => 15,
                'headers' => [
                    'Accept'     => 'application/vnd.github+json',
                    'User-Agent' => self::PLUGIN_SLUG . '/' . ($pluginData['Version'] ?? 'unknown') . '; ' . home_url('/'),
                ],
            ]);

            if (is_wp_error($response)) {
                return $this->storeReleaseError('连接 GitHub 失败，请检查服务器外网访问能力。');
            }

            $statusCode = (int) wp_remote_retrieve_response_code($response);

            if ($statusCode !== 200) {
                if ($statusCode === 404) {
                    return $this->storeReleaseError('GitHub 仓库还没有可用的正式 Release，或 latest Release 不存在。');
                }

                if ($statusCode === 403) {
                    return $this->storeReleaseError('GitHub 更新接口暂时拒绝访问，可能是触发了访问限制。');
                }

                return $this->storeReleaseError(sprintf('GitHub 更新接口返回异常状态：HTTP %d。', $statusCode));
            }

            $payload = json_decode((string) wp_remote_retrieve_body($response), true);

            if (!is_array($payload) || empty($payload['tag_name'])) {
                return $this->storeReleaseError('GitHub Release 数据格式异常。');
            }

            $release = $this->buildReleaseFromPayload($payload);

            if ($release === null) {
                return $this->storeReleaseError('未找到可用的插件 ZIP 附件，请先在 GitHub Release 中上传打包文件。');
            }

            set_site_transient(self::CACHE_KEY, $release, self::CACHE_TTL);

            return $release;
        }

        private function applyPluginRequirements(array $release): array {
            $pluginData = oyiso_get_plugin_update_plugin_data();
            $release['requires'] = (string) ($pluginData['RequiresWP'] ?? '');
            $release['requires_php'] = (string) ($pluginData['RequiresPHP'] ?? '');

            return $release;
        }

        private function storeReleaseError(string $message): WP_Error {
            set_site_transient(self::CACHE_KEY, [
                '_status'    => 'error',
                'message'    => $message,
                'checked_at' => time(),
            ], self::FAILURE_CACHE_TTL);

            return new WP_Error('oyiso_plugin_update_error', $message);
        }

        public static function isAllowedReleaseUrl(string $url): bool {
            $parsed = wp_parse_url(trim($url));
            if (!is_array($parsed)) {
                return false;
            }
            $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
            $host = strtolower((string) ($parsed['host'] ?? ''));
            if ($scheme !== 'https' || $host === '') {
                return false;
            }
            return in_array($host, self::ALLOWED_DOWNLOAD_HOSTS, true);
        }

        private function findReleaseZipUrl(array $payload): string {
            if (empty($payload['assets']) || !is_array($payload['assets'])) {
                return '';
            }

            $fallbackUrl = '';

            foreach ($payload['assets'] as $asset) {
                if (empty($asset['name']) || empty($asset['browser_download_url'])) {
                    continue;
                }

                $assetName = (string) $asset['name'];
                $assetUrl = (string) $asset['browser_download_url'];

                if (!preg_match('/\.zip$/i', $assetName) || !self::isAllowedReleaseUrl($assetUrl)) {
                    continue;
                }

                if (preg_match('/^wp-plugin-oyiso(?:[-_].+)?\.zip$/i', $assetName)) {
                    return $assetUrl;
                }

                if ($fallbackUrl === '') {
                    $fallbackUrl = $assetUrl;
                }
            }

            return $fallbackUrl;
        }

        private function buildDescriptionSection(array $pluginData, array $release): string {
            $description = !empty($pluginData['Description']) ? $pluginData['Description'] : '橘子猫头的多功能实用插件';
            $releaseName = $release['name'] !== '' ? $release['name'] : ('v' . $release['version']);

            return wpautop(
                esc_html($description) . "\n\n" .
                sprintf('当前最新发布版本：%s', esc_html($releaseName))
            );
        }

        private function buildChangelogSection(array $release): string {
            if ($release['body'] === '') {
                return '<p>当前版本未提供更新日志。</p>';
            }

            return wpautop(esc_html($release['body']));
        }
    }
}

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'parent'   => 'oyiso-update-backup',
        'id'       => 'oyiso-update',
        'tab_id'   => 'oyiso-update',
        'title'    => '检查更新',
        'icon'     => 'fas fa-cloud-download-alt',
        'priority' => 20,
        'fields'   => [
            [
                'type'    => 'heading',
                'content' => '检查更新',
            ],
            [
                'type'        => 'widget',
                'widget'      => 'plugin-update',
                'widget_data' => 'oyiso_plugin_update_widget_data',
                'class'       => 'oyiso-update-panel-field',
            ],
        ],
    ]);
}

Oyiso_GitHub_Updater::init();
