<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/** @phpstan-type OyisoHistoryRelease array{version: string, tag: string, date: string, body: string} */
final class Oyiso_Plugin_Update_Panel {
    public const HISTORY_CACHE_KEY = 'oyiso_github_release_history';
    public const HISTORY_ERROR_KEY = 'oyiso_github_release_history_error';
    private const RELEASES_URL = 'https://github.com/kannafay/wp-plugin-oyiso/releases';
    private const HISTORY_API_URL = 'https://api.github.com/repos/kannafay/wp-plugin-oyiso/releases?per_page=10';

    /** @return array{state: string, label: string, current: string, latest: string, published: string, failed: bool} */
    public function getComparisonData(string $current, string $latest, string $published, bool $failed = false): array {
        $state = 'unknown';
        $label = $failed ? '检查失败' : '等待检查';

        if ($current !== '' && $latest !== '') {
            $comparison = version_compare($latest, $current);
            $state = $comparison > 0 ? 'available' : ($comparison < 0 ? 'ahead' : 'current');
            $label = $comparison > 0 ? '有新版本可更新' : ($comparison < 0 ? '当前版本领先' : '已是最新版本');
        }

        return [
            'state' => $state,
            'label' => $label,
            'current' => $current,
            'latest' => $latest,
            'published' => $published,
            'failed' => $failed,
        ];
    }

    public function handleAjaxHistory(): void {
        check_ajax_referer('oyiso_plugin_update_check', 'nonce');

        if (!current_user_can('manage_options')) {
            wp_send_json_error(['message' => '无权限执行该操作'], 403);
        }

        $syncedRelease = $this->fetchHistory();
        $payload = ['history' => $this->getHistoryData()];

        if (is_array($syncedRelease) && class_exists('Oyiso_GitHub_Updater')) {
            $updater = new Oyiso_GitHub_Updater();
            $statusPayload = $updater->buildStatusPayload($syncedRelease);
            $payload['comparison'] = $statusPayload['comparison'];
            $payload['status'] = $statusPayload['status'];
            $payload['action'] = $statusPayload['action'];
            $payload['headerBadge'] = $updater->getHeaderBadgePayload($syncedRelease);
        }

        wp_send_json_success($payload);
    }

    /** @return array{releases: list<array{version: string, tag: string, date: string, body: string, url: string, isLatest: bool, isCurrent: bool}>|null, error: string, needsLoad: bool} */
    public function getHistoryData(): array {
        $releases = $this->normalizeReleases(get_site_transient(self::HISTORY_CACHE_KEY));
        $error = get_site_transient(self::HISTORY_ERROR_KEY);
        $error = is_string($error) ? $error : '';

        if ($releases === null) {
            return [
                'releases' => null,
                'error' => $error,
                'needsLoad' => $error === '',
            ];
        }

        $pluginData = oyiso_get_plugin_update_plugin_data();
        $current = (string) ($pluginData['Version'] ?? '');
        $latest = get_site_transient(Oyiso_GitHub_Updater::CACHE_KEY);
        $latest = is_array($latest) && ($latest['_status'] ?? '') === 'success' && is_string($latest['version'] ?? null)
            ? $latest['version'] : '';

        $items = [];
        foreach ($releases as $release) {
            $items[] = [
                'version' => $release['version'],
                'tag' => $release['tag'],
                'date' => $release['date'],
                'body' => $release['body'],
                'url' => self::RELEASES_URL . '/tag/' . rawurlencode($release['tag']),
                'isLatest' => $latest !== '' && version_compare($release['version'], $latest, '=='),
                'isCurrent' => $current !== '' && version_compare($release['version'], $current, '=='),
            ];
        }

        return [
            'releases' => $items,
            'error' => $error,
            'needsLoad' => false,
        ];
    }

    /** @return array<string, mixed>|null */
    public function fetchHistory(): ?array {
        $response = wp_remote_get(self::HISTORY_API_URL, [
            'timeout' => 15,
            'limit_response_size' => 524288,
            'headers' => [
                'Accept' => 'application/vnd.github+json',
                'User-Agent' => 'wp-plugin-oyiso',
            ],
        ]);

        if (is_wp_error($response)) {
            $this->storeHistoryError('连接 GitHub 失败，暂时无法获取更新记录。');
            return null;
        }

        $status = wp_remote_retrieve_response_code($response);

        if ($status !== 200) {
            $this->storeHistoryError(in_array($status, [403, 429], true)
                ? 'GitHub 接口访问受限，请稍后重新获取更新记录。'
                : '未能获取更新记录，请稍后重试。');
            return null;
        }

        $body = wp_remote_retrieve_body($response);
        $payload = json_decode($body, true);

        if (!str_starts_with(ltrim($body), '[') || $this->normalizeReleases($payload) === null) {
            $this->storeHistoryError('GitHub 更新记录格式异常，请稍后重试。');
            return null;
        }

        set_site_transient(self::HISTORY_CACHE_KEY, $payload, 6 * HOUR_IN_SECONDS);
        delete_site_transient(self::HISTORY_ERROR_KEY);

        if (class_exists('Oyiso_GitHub_Updater')) {
            return (new Oyiso_GitHub_Updater())->syncLatestFromReleasesPayload($payload);
        }

        return null;
    }

    private function storeHistoryError(string $message): void {
        set_site_transient(self::HISTORY_ERROR_KEY, $message, 15 * MINUTE_IN_SECONDS);
    }

    /** @return list<OyisoHistoryRelease>|null */
    private function normalizeReleases(mixed $payload): ?array {
        if (!is_array($payload) || !array_is_list($payload)) {
            return null;
        }

        $releases = [];

        foreach ($payload as $item) {
            if (!is_array($item) || !is_string($item['tag_name'] ?? null)) {
                return null;
            }

            if (!empty($item['draft']) || !empty($item['prerelease'])) {
                continue;
            }

            $tag = $item['tag_name'];
            $version = ltrim($tag, "vV \t\n\r\0\x0B");

            if (!preg_match('/^\d+(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?$/D', $version)) {
                continue;
            }

            $published = is_string($item['published_at'] ?? null) ? strtotime($item['published_at']) : false;
            $date = $published !== false ? wp_date('Y-m-d', $published) : '';
            $releases[] = [
                'version' => $version,
                'tag' => $tag,
                'date' => is_string($date) ? $date : '',
                'body' => is_string($item['body'] ?? null) ? $item['body'] : '',
            ];

            if (count($releases) === 10) {
                break;
            }
        }

        return $releases;
    }
}
