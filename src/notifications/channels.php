<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!function_exists('oyiso_sanitize_notify_channel_id')) {
    function oyiso_sanitize_notify_channel_id(mixed $value, string $prefix = 'ch'): string
    {
        if (is_scalar($value)) {
            $clean = strtolower(trim((string) $value));
            if (preg_match('/^[a-z]{2}_[a-z0-9]{6,24}$/', $clean) === 1) {
                return $clean;
            }
        }
        $safePrefix = preg_match('/^[a-z]{2}$/', $prefix) === 1 ? $prefix : 'ch';
        return $safePrefix . '_' . bin2hex(random_bytes(6));
    }
}

if (!function_exists('oyiso_sanitize_selected_notify_channel_ids')) {
    /**
     * @return list<string>
     */
    function oyiso_sanitize_selected_notify_channel_ids(mixed $value): array
    {
        if (is_string($value)) {
            $trimmed = trim($value);
            if ($trimmed === '') {
                return [];
            }
            $value = preg_split('/[\r\n,]+/', $trimmed) ?: [];
        }
        if (!is_array($value)) {
            return [];
        }

        $clean = [];
        foreach ($value as $item) {
            if (!is_scalar($item)) {
                continue;
            }
            $id = strtolower(trim((string) $item));
            if (preg_match('/^[a-z]{2}_[a-z0-9]{6,24}$/', $id) === 1) {
                $clean[$id] = $id;
            }
        }
        return array_values($clean);
    }
}

if (!function_exists('oyiso_sanitize_notify_chat_ids_multiline')) {
    function oyiso_sanitize_notify_chat_ids_multiline(mixed $value): string
    {
        if (!is_scalar($value)) {
            return '';
        }
        $lines = preg_split('/\r\n|\r|\n/', (string) $value);
        if (!is_array($lines)) {
            return '';
        }
        $clean = [];
        foreach ($lines as $line) {
            $id = trim((string) $line);
            $id = (string) preg_replace('/[^A-Za-z0-9_@-]+/', '', $id);
            if ($id !== '') {
                $clean[$id] = $id;
            }
        }
        return implode("\n", array_values($clean));
    }
}

if (!function_exists('oyiso_sanitize_single_notify_chat_id')) {
    function oyiso_sanitize_single_notify_chat_id(mixed $value): string
    {
        if (!is_scalar($value)) {
            return '';
        }
        $lines = preg_split('/\r\n|\r|\n/', (string) $value);
        if (!is_array($lines)) {
            return '';
        }
        foreach ($lines as $line) {
            $id = trim((string) $line);
            $id = (string) preg_replace('/[^A-Za-z0-9_@-]+/', '', $id);
            if ($id !== '') {
                return $id;
            }
        }
        return '';
    }
}

if (!function_exists('oyiso_sanitize_wecom_webhook_keys_multiline')) {
    function oyiso_sanitize_wecom_webhook_keys_multiline(mixed $value): string
    {
        if (!is_scalar($value)) {
            return '';
        }
        $lines = preg_split('/\r\n|\r|\n/', (string) $value);
        if (!is_array($lines)) {
            return '';
        }
        $clean = [];
        foreach ($lines as $line) {
            $raw = trim((string) $line);
            if ($raw === '') {
                continue;
            }
            if (preg_match('/[?&]key=([A-Za-z0-9_-]+)/', $raw, $matches) === 1) {
                $raw = $matches[1];
            }
            $key = function_exists('oyiso_sanitize_wecom_webhook_key')
                ? oyiso_sanitize_wecom_webhook_key($raw)
                : (string) preg_replace('/[^A-Za-z0-9_-]+/', '', $raw);
            if ($key !== '') {
                $clean[$key] = $key;
            }
        }
        return implode("\n", array_values($clean));
    }
}

if (!function_exists('oyiso_sanitize_unified_notify_channels')) {
    /**
     * @return array{
     *     wecom_webhooks: list<array{id: string, name: string, enabled: bool, wecom_webhook_key: string}>,
     *     telegram_channels: list<array{id: string, name: string, enabled: bool, bot_token: string, chat_ids: string}>
     * }
     */
    function oyiso_sanitize_unified_notify_channels(mixed $value): array
    {
        if (!is_array($value)) {
            return [
                'wecom_webhooks'    => [],
                'telegram_channels' => [],
            ];
        }

        $seenIds = [];
        $allocateId = static function (mixed $rawId, string $prefix) use (&$seenIds): string {
            $id = oyiso_sanitize_notify_channel_id($rawId, $prefix);
            while (isset($seenIds[$id])) {
                $id = oyiso_sanitize_notify_channel_id('', $prefix);
            }
            $seenIds[$id] = true;
            return $id;
        };

        $wecomRows = [];
        $rawWecom = $value['wecom_webhooks'] ?? [];
        if (is_array($rawWecom)) {
            foreach (array_slice($rawWecom, 0, 20) as $webhook) {
                if (!is_array($webhook)) {
                    continue;
                }
                $name = is_scalar($webhook['name'] ?? null) ? trim(sanitize_text_field((string) $webhook['name'])) : '';
                $name = $name !== '' ? $name : '企业微信群';
                $name = function_exists('mb_substr') ? mb_substr($name, 0, 50) : substr($name, 0, 150);

                $key = oyiso_sanitize_wecom_webhook_keys_multiline($webhook['wecom_webhook_key'] ?? '');

                $wecomRows[] = [
                    'id'                => $allocateId($webhook['id'] ?? '', 'wc'),
                    'name'              => $name,
                    'enabled'           => !empty($webhook['enabled']),
                    'wecom_webhook_key' => $key,
                ];
            }
        }

        $tgRows = [];
        $rawTg = $value['telegram_channels'] ?? [];
        if (is_array($rawTg)) {
            foreach (array_slice($rawTg, 0, 20) as $channel) {
                if (!is_array($channel)) {
                    continue;
                }
                $name = is_scalar($channel['name'] ?? null) ? trim(sanitize_text_field((string) $channel['name'])) : '';
                $name = $name !== '' ? $name : 'Telegram 群组';
                $name = function_exists('mb_substr') ? mb_substr($name, 0, 50) : substr($name, 0, 150);

                $token = function_exists('oyiso_sanitize_telegram_bot_token')
                    ? oyiso_sanitize_telegram_bot_token($channel['bot_token'] ?? '')
                    : (is_scalar($channel['bot_token'] ?? null)
                        ? (string) preg_replace('/[^A-Za-z0-9:_-]+/', '', trim((string) $channel['bot_token']))
                        : '');

                $rawChats = array_key_exists('chat_ids', $channel) ? $channel['chat_ids'] : ($channel['chat_id'] ?? '');
                $tgRows[] = [
                    'id'        => $allocateId($channel['id'] ?? '', 'tg'),
                    'name'      => $name,
                    'enabled'   => !empty($channel['enabled']),
                    'bot_token' => $token,
                    'chat_ids'  => oyiso_sanitize_notify_chat_ids_multiline($rawChats),
                ];
            }
        }

        return [
            'wecom_webhooks'    => $wecomRows,
            'telegram_channels' => $tgRows,
        ];
    }
}

if (!function_exists('oyiso_resolve_unified_notify_config')) {
    /**
     * Resolves the unified notification channel library and per-module channel selections,
     * transparently merging legacy 1.x & 2.0.0 configurations without data loss.
     *
     * @param array<string, mixed>|null $options
     * @return array{
     *     channels: array{
     *         wecom_webhooks: list<array{id: string, name: string, enabled: bool, wecom_webhook_key: string}>,
     *         telegram_channels: list<array{id: string, name: string, enabled: bool, bot_token: string, chat_ids: string}>
     *     },
     *     event_selected: list<string>,
     *     screenshot_selected: list<string>,
     *     tg_send_mode: 'photo'|'document',
     *     is_migrated: bool
     * }
     */
    function oyiso_resolve_unified_notify_config(?array $options = null): array
    {
        if ($options === null) {
            $stored = get_option('oyiso', []);
            $options = is_array($stored) ? $stored : [];
        }

        // Already persisted in unified schema (`oyiso_notify_channels`).
        if (array_key_exists('oyiso_notify_channels', $options) && is_array($options['oyiso_notify_channels'])) {
            $channels = oyiso_sanitize_unified_notify_channels($options['oyiso_notify_channels']);
            $sendMode = ($options['woo_new_order_email_tg_send_mode'] ?? 'photo') === 'document' ? 'document' : 'photo';

            return [
                'channels'            => $channels,
                'event_selected'      => oyiso_sanitize_selected_notify_channel_ids($options['woo_notify_selected_channels'] ?? []),
                'screenshot_selected' => oyiso_sanitize_selected_notify_channel_ids($options['woo_new_order_email_selected_channels'] ?? []),
                'tg_send_mode'        => $sendMode,
                'is_migrated'         => true,
            ];
        }

        // Legacy 1.x / 2.0.0 deterministic merge & deduplication.
        $wecomRows = [];
        $wecomKeyToId = [];
        $tgRows = [];
        $tgSigToId = [];
        $eventSelected = [];
        $screenshotSelected = [];
        $tgSendMode = 'photo';

        $deterministicId = static function (string $prefix, string $seed) use (&$wecomRows, &$tgRows): string {
            $existing = array_merge(
                array_column($wecomRows, 'id'),
                array_column($tgRows, 'id')
            );
            $attempt = 0;
            do {
                $id = $prefix . '_' . substr(hash('sha256', $prefix . '|' . $seed . ($attempt > 0 ? '|' . $attempt : '')), 0, 12);
                $attempt++;
            } while (in_array($id, $existing, true));
            return $id;
        };

        $addWecom = static function (string $name, bool $enabled, string $key, string $scope) use (
            &$wecomRows,
            &$wecomKeyToId,
            &$eventSelected,
            &$screenshotSelected,
            $deterministicId
        ): void {
            $cleanKey = oyiso_sanitize_wecom_webhook_keys_multiline($key);
            $cleanName = trim(sanitize_text_field($name));
            $cleanName = $cleanName !== '' ? $cleanName : '企业微信群';

            $sortedKeys = $cleanKey !== '' ? explode("\n", $cleanKey) : [];
            sort($sortedKeys);
            $sig = $sortedKeys !== [] ? implode(',', $sortedKeys) : '';

            if ($sig !== '' && isset($wecomKeyToId[$sig])) {
                $id = $wecomKeyToId[$sig];
                foreach ($wecomRows as $idx => $row) {
                    if ($row['id'] === $id) {
                        if ($enabled) {
                            $wecomRows[$idx]['enabled'] = true;
                        }
                        break;
                    }
                }
            } else {
                $seed = $sig !== '' ? 'key:' . $sig : 'row:' . $scope . ':' . $cleanName . ':' . count($wecomRows);
                $id = $deterministicId('wc', $seed);
                if ($sig !== '') {
                    $wecomKeyToId[$sig] = $id;
                }
                $wecomRows[] = [
                    'id'                => $id,
                    'name'              => $cleanName,
                    'enabled'           => $enabled,
                    'wecom_webhook_key' => $cleanKey,
                ];
            }

            if ($enabled) {
                if ($scope === 'event') {
                    $eventSelected[$id] = $id;
                } elseif ($scope === 'screenshot') {
                    $screenshotSelected[$id] = $id;
                }
            }
        };

        $addTelegram = static function (string $name, bool $enabled, string $token, string $chatIdsRaw, string $scope) use (
            &$tgRows,
            &$tgSigToId,
            &$eventSelected,
            &$screenshotSelected,
            $deterministicId
        ): void {
            $cleanToken = function_exists('oyiso_sanitize_telegram_bot_token')
                ? oyiso_sanitize_telegram_bot_token($token)
                : (string) preg_replace('/[^A-Za-z0-9:_-]+/', '', trim($token));
            $cleanChats = oyiso_sanitize_notify_chat_ids_multiline($chatIdsRaw);
            $cleanName = trim(sanitize_text_field($name));
            $cleanName = $cleanName !== '' ? $cleanName : 'Telegram 群组';

            $sortedChats = $cleanChats !== '' ? explode("\n", $cleanChats) : [];
            sort($sortedChats);
            $sig = ($cleanToken !== '' && $sortedChats !== [])
                ? $cleanToken . '|' . implode(',', $sortedChats)
                : '';

            if ($sig !== '' && isset($tgSigToId[$sig])) {
                $id = $tgSigToId[$sig];
                foreach ($tgRows as $rowIdx => $row) {
                    if ($row['id'] === $id) {
                        if ($enabled) {
                            $tgRows[$rowIdx]['enabled'] = true;
                        }
                        break;
                    }
                }
            } else {
                $seed = $sig !== '' ? 'sig:' . $sig : 'row:' . $scope . ':' . $cleanName . ':' . count($tgRows);
                $id = $deterministicId('tg', $seed);
                if ($sig !== '') {
                    $tgSigToId[$sig] = $id;
                }
                $tgRows[] = [
                    'id'        => $id,
                    'name'      => $cleanName,
                    'enabled'   => $enabled,
                    'bot_token' => $cleanToken,
                    'chat_ids'  => $cleanChats,
                ];
            }

            if ($enabled) {
                if ($scope === 'event') {
                    $eventSelected[$id] = $id;
                } elseif ($scope === 'screenshot') {
                    $screenshotSelected[$id] = $id;
                }
            }
        };

        // 1. Legacy event channels (`woo_notify_channels` in 2.0.0, or `bot_token`/`tg_chatids` in 1.x)
        $legacyEventOpt = is_array($options['woo_notify_channels'] ?? null) ? $options['woo_notify_channels'] : [];
        if (isset($legacyEventOpt['wecom_webhooks']) && is_array($legacyEventOpt['wecom_webhooks'])) {
            foreach ($legacyEventOpt['wecom_webhooks'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $addWecom(
                    is_scalar($row['name'] ?? null) ? (string) $row['name'] : '企业微信群',
                    !empty($row['enabled']),
                    is_scalar($row['wecom_webhook_key'] ?? null) ? (string) $row['wecom_webhook_key'] : '',
                    'event'
                );
            }
        }

        $fallbackEventToken = '';
        if (array_key_exists('telegram_channels', $legacyEventOpt) && is_array($legacyEventOpt['telegram_channels'])) {
            foreach ($legacyEventOpt['telegram_channels'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $tok = is_scalar($row['bot_token'] ?? null) ? trim((string) $row['bot_token']) : '';
                if ($tok !== '' && ($fallbackEventToken === '' || !empty($row['enabled']))) {
                    $fallbackEventToken = $tok;
                }
                $addTelegram(
                    is_scalar($row['name'] ?? null) ? (string) $row['name'] : 'Telegram 群组',
                    !empty($row['enabled']),
                    $tok,
                    is_scalar($row['chat_ids'] ?? null) ? (string) $row['chat_ids'] : '',
                    'event'
                );
            }
        } else {
            $legacyToken = is_scalar($options['bot_token'] ?? null) ? trim((string) $options['bot_token']) : '';
            $legacyChats = oyiso_sanitize_notify_chat_ids_multiline($options['tg_chatids'] ?? '');
            if ($legacyToken !== '') {
                $fallbackEventToken = $legacyToken;
            }
            if ($legacyToken !== '' || $legacyChats !== '') {
                $addTelegram('默认 Telegram', true, $legacyToken, $legacyChats, 'event');
            }
        }

        // 2. Legacy screenshot forward channels (`woo_new_order_email_forward_options` in 1.x & 2.0.0)
        $legacyFwdOpt = is_array($options['woo_new_order_email_forward_options'] ?? null) ? $options['woo_new_order_email_forward_options'] : [];
        if (array_key_exists('wecom_webhooks', $legacyFwdOpt) && is_array($legacyFwdOpt['wecom_webhooks'])) {
            foreach ($legacyFwdOpt['wecom_webhooks'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $addWecom(
                    is_scalar($row['name'] ?? null) ? (string) $row['name'] : '企业微信群',
                    !empty($row['enabled']),
                    is_scalar($row['wecom_webhook_key'] ?? null) ? (string) $row['wecom_webhook_key'] : '',
                    'screenshot'
                );
            }
        } elseif (!empty($legacyFwdOpt['wecom_webhook_key']) && is_string($legacyFwdOpt['wecom_webhook_key'])) {
            $addWecom(
                '企业微信群',
                !empty($legacyFwdOpt['wecom_order_image_forward']),
                $legacyFwdOpt['wecom_webhook_key'],
                'screenshot'
            );
        }

        if (isset($legacyFwdOpt['telegram_channels']) && is_array($legacyFwdOpt['telegram_channels'])) {
            foreach ($legacyFwdOpt['telegram_channels'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $tok = is_scalar($row['bot_token'] ?? null) ? trim((string) $row['bot_token']) : '';
                if ($tok === '') {
                    $tok = $fallbackEventToken;
                }
                if (!empty($row['enabled']) && ($row['send_mode'] ?? 'photo') === 'document') {
                    $tgSendMode = 'document';
                }
                $rawChats = array_key_exists('chat_ids', $row) ? $row['chat_ids'] : ($row['chat_id'] ?? '');
                $addTelegram(
                    is_scalar($row['name'] ?? null) ? (string) $row['name'] : 'Telegram 群组',
                    !empty($row['enabled']),
                    $tok,
                    is_scalar($rawChats) ? (string) $rawChats : '',
                    'screenshot'
                );
            }
        }

        return [
            'channels'            => [
                'wecom_webhooks'    => $wecomRows,
                'telegram_channels' => $tgRows,
            ],
            'event_selected'      => array_values($eventSelected),
            'screenshot_selected' => array_values($screenshotSelected),
            'tg_send_mode'        => $tgSendMode,
            'is_migrated'         => false,
        ];
    }
}

if (!function_exists('oyiso_get_active_wecom_keys_for_scope')) {
    /**
     * @param 'event'|'screenshot'      $scope
     * @param array<string, mixed>|null $options
     * @return list<string>
     */
    function oyiso_get_active_wecom_keys_for_scope(string $scope, ?array $options = null): array
    {
        $resolved = oyiso_resolve_unified_notify_config($options);
        $selectedIds = $scope === 'screenshot' ? $resolved['screenshot_selected'] : $resolved['event_selected'];
        if ($selectedIds === []) {
            return [];
        }
        $selectedSet = array_flip($selectedIds);
        $keys = [];
        foreach ($resolved['channels']['wecom_webhooks'] as $row) {
            if (empty($row['enabled']) || !isset($selectedSet[$row['id']])) {
                continue;
            }
            $rawBlock = oyiso_sanitize_wecom_webhook_keys_multiline($row['wecom_webhook_key'] ?? '');
            if ($rawBlock === '') {
                continue;
            }
            foreach (explode("\n", $rawBlock) as $key) {
                $valid = function_exists('oyiso_is_valid_wecom_webhook_key')
                    ? oyiso_is_valid_wecom_webhook_key($key)
                    : ($key !== '' && strlen($key) <= 128 && 1 === preg_match('/^[A-Za-z0-9_-]+$/', $key));
                if ($valid) {
                    $keys[$key] = $key;
                }
            }
        }
        return array_values($keys);
    }
}

if (!function_exists('oyiso_get_active_telegram_channels_for_scope')) {
    /**
     * @param 'event'|'screenshot'      $scope
     * @param array<string, mixed>|null $options
     * @return list<array{id: string, name: string, token: string, chat_ids: list<string>, send_mode: 'photo'|'document'}>
     */
    function oyiso_get_active_telegram_channels_for_scope(string $scope, ?array $options = null): array
    {
        $resolved = oyiso_resolve_unified_notify_config($options);
        $selectedIds = $scope === 'screenshot' ? $resolved['screenshot_selected'] : $resolved['event_selected'];
        if ($selectedIds === []) {
            return [];
        }
        $selectedSet = array_flip($selectedIds);
        $fallbackToken = '';
        foreach ($resolved['channels']['telegram_channels'] as $row) {
            $candidate = trim((string) ($row['bot_token'] ?? ''));
            if ($candidate !== '') {
                $fallbackToken = $candidate;
                break;
            }
        }
        $channels = [];
        foreach ($resolved['channels']['telegram_channels'] as $row) {
            if (empty($row['enabled']) || !isset($selectedSet[$row['id']])) {
                continue;
            }
            $token = trim((string) ($row['bot_token'] ?? ''));
            if ($token === '') {
                $token = $fallbackToken;
            }
            $chatText = oyiso_sanitize_notify_chat_ids_multiline($row['chat_ids'] ?? ($row['chat_id'] ?? ''));
            $chatIds = $chatText !== '' ? explode("\n", $chatText) : [];
            if ($token === '' || $chatIds === []) {
                continue;
            }
            $channels[] = [
                'id'        => $row['id'],
                'name'      => $row['name'] !== '' ? $row['name'] : 'Telegram 群组',
                'token'     => $token,
                'chat_ids'  => $chatIds,
                'send_mode' => $resolved['tg_send_mode'],
            ];
        }
        return $channels;
    }
}

if (!function_exists('oyiso_get_unified_wecom_group_default')) {
    /** @return list<array{id: string, name: string, enabled: bool, wecom_webhook_key: string}> */
    function oyiso_get_unified_wecom_group_default(): array
    {
        $options = get_option('oyiso', []);
        if (is_array($options) && array_key_exists('oyiso_notify_channels', $options)) {
            return [];
        }
        return oyiso_resolve_unified_notify_config(is_array($options) ? $options : [])['channels']['wecom_webhooks'];
    }
}

if (!function_exists('oyiso_get_unified_telegram_group_default')) {
    /** @return list<array{id: string, name: string, enabled: bool, bot_token: string, chat_ids: string}> */
    function oyiso_get_unified_telegram_group_default(): array
    {
        $options = get_option('oyiso', []);
        if (is_array($options) && array_key_exists('oyiso_notify_channels', $options)) {
            return [];
        }
        return oyiso_resolve_unified_notify_config(is_array($options) ? $options : [])['channels']['telegram_channels'];
    }
}

if (!function_exists('oyiso_get_event_selected_channels_default')) {
    /** @return list<string> */
    function oyiso_get_event_selected_channels_default(): array
    {
        return oyiso_resolve_unified_notify_config()['event_selected'];
    }
}

if (!function_exists('oyiso_get_screenshot_selected_channels_default')) {
    /** @return list<string> */
    function oyiso_get_screenshot_selected_channels_default(): array
    {
        return oyiso_resolve_unified_notify_config()['screenshot_selected'];
    }
}

if (!function_exists('oyiso_get_screenshot_tg_send_mode_default')) {
    function oyiso_get_screenshot_tg_send_mode_default(): string
    {
        return oyiso_resolve_unified_notify_config()['tg_send_mode'];
    }
}

if (!function_exists('oyiso_get_notify_channel_picker_widget_data')) {
    /**
     * Non-secret summary of available channels for initial rendering of the channel picker widget.
     *
     * @return array{channels: list<array{id: string, platform: 'wecom'|'telegram', name: string, enabled: bool}>}
     */
    function oyiso_get_notify_channel_picker_widget_data(): array
    {
        $resolved = oyiso_resolve_unified_notify_config();
        $list = [];
        foreach ($resolved['channels']['wecom_webhooks'] as $row) {
            $list[] = [
                'id'       => $row['id'],
                'platform' => 'wecom',
                'name'     => $row['name'],
                'enabled'  => !empty($row['enabled']),
            ];
        }
        foreach ($resolved['channels']['telegram_channels'] as $row) {
            $list[] = [
                'id'       => $row['id'],
                'platform' => 'telegram',
                'name'     => $row['name'],
                'enabled'  => !empty($row['enabled']),
            ];
        }
        return ['channels' => $list];
    }
}

if (!function_exists('oyiso_notify_channels_get_fields')) {
    /**
     * Unified Notification Channel Library fields displayed at the top of `消息通知`.
     *
     * @return list<array<string, mixed>>
     */
    function oyiso_notify_channels_get_fields(): array
    {
        return [
            [
                'id'       => 'oyiso_notify_channels',
                'type'     => 'tabbed',
                'title'    => '通知渠道',
                'sanitize' => 'oyiso_sanitize_unified_notify_channels',
                'tabs'     => [
                    [
                        'title'  => '企业微信',
                        'icon'   => 'fab fa-weixin',
                        'fields' => [
                            [
                                'id'                     => 'wecom_webhooks',
                                'type'                   => 'group',
                                'accordion_title_prefix' => '企业微信群',
                                'button_title'           => '添加渠道',
                                'accordion_title_number' => true,
                                'accordion_title_auto'   => true,
                                'accordion_title_by'     => ['name'],
                                'min'                    => 0,
                                'max'                    => 20,
                                'default'                => 'oyiso_get_unified_wecom_group_default',
                                'desc'                   => '每个渠道支持填写单个或多个企业微信 Webhook Key，下方事件通知与订单截图转发均可直接勾选复用。',
                                'fields'                 => [
                                    [
                                        'id'                => 'id',
                                        'type'              => 'hidden',
                                        'default_id_prefix' => 'wc',
                                    ],
                                    [
                                        'id'      => 'enabled',
                                        'type'    => 'switcher',
                                        'title'   => '启用',
                                        'default' => true,
                                    ],
                                    [
                                        'id'         => 'name',
                                        'type'       => 'text',
                                        'title'      => '名称',
                                        'default'    => '企业微信群',
                                        'attributes' => [
                                            'maxlength' => 50,
                                        ],
                                        'desc'       => '用于区分不同的接收群。',
                                    ],
                                    [
                                        'id'           => 'wecom_webhook_key',
                                        'type'         => 'textarea',
                                        'title'        => 'Webhook Key',
                                        'placeholder'  => "每行填写一个 Webhook Key\n支持填写单个或多个，仅需 key= 后参数值",
                                        'class'        => 'oyiso-secret-field',
                                        'attributes'   => [
                                            'rows'         => 3,
                                            'autocomplete' => 'off',
                                            'spellcheck'   => 'false',
                                        ],
                                        'after_widget' => 'wecom-test',
                                        'desc'         => '每行填写一个企业微信群机器人 Webhook Key（单个或多个均可，也支持直接粘贴完整 Webhook 地址）。',
                                    ],
                                ],
                            ],
                        ],
                    ],
                    [
                        'title'  => 'Telegram',
                        'icon'   => 'fab fa-telegram-plane',
                        'fields' => [
                            [
                                'id'                     => 'telegram_channels',
                                'type'                   => 'group',
                                'accordion_title_prefix' => 'Telegram 群组',
                                'button_title'           => '添加渠道',
                                'accordion_title_number' => true,
                                'accordion_title_auto'   => true,
                                'accordion_title_by'     => ['name'],
                                'min'                    => 0,
                                'max'                    => 20,
                                'default'                => 'oyiso_get_unified_telegram_group_default',
                                'desc'                   => '每个渠道支持填写单个或多个 Telegram 会话，下方事件通知与订单截图转发均可直接勾选复用。',
                                'fields'                 => [
                                    [
                                        'id'                => 'id',
                                        'type'              => 'hidden',
                                        'default_id_prefix' => 'tg',
                                    ],
                                    [
                                        'id'      => 'enabled',
                                        'type'    => 'switcher',
                                        'title'   => '启用',
                                        'default' => true,
                                    ],
                                    [
                                        'id'         => 'name',
                                        'type'       => 'text',
                                        'title'      => '名称',
                                        'default'    => 'Telegram 群组',
                                        'attributes' => [
                                            'maxlength' => 50,
                                        ],
                                        'desc'       => '用于区分不同的接收群组或会话。',
                                    ],
                                    [
                                        'id'          => 'bot_token',
                                        'type'        => 'text',
                                        'title'       => 'Bot Token',
                                        'placeholder' => '留空则默认复用首条已填的 Bot Token',
                                        'class'       => 'oyiso-secret-field',
                                        'attributes'  => [
                                            'type'         => 'password',
                                            'autocomplete' => 'new-password',
                                            'spellcheck'   => 'false',
                                        ],
                                        'desc'        => '填写从 BotFather 获取的 Bot Token；同机器人添加多条渠道时可留空复用首条。',
                                    ],
                                    [
                                        'id'           => 'chat_ids',
                                        'type'         => 'textarea',
                                        'title'        => 'Chat ID',
                                        'placeholder'  => "例如 -1001234567890 或 @channel\n支持填写单个或多个，每行一个",
                                        'attributes'   => [
                                            'rows'       => 3,
                                            'spellcheck' => 'false',
                                        ],
                                        'after_widget' => 'telegram-notify-channel-test',
                                        'desc'         => '每行填写一个群组、频道或个人 Chat ID（单个或多个均可）。',
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }
}
