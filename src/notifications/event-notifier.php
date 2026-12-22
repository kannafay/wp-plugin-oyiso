<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!function_exists('oyiso_get_event_notify_channels_option')) {
    /**
     * @param array<string, mixed>|null $options
     * @return array<string, mixed>
     */
    function oyiso_get_event_notify_channels_option(?array $options = null): array
    {
        if ($options === null) {
            $stored = get_option('oyiso', []);
            $options = is_array($stored) ? $stored : [];
        }

        $channels = $options['woo_notify_channels'] ?? [];
        return is_array($channels) ? $channels : [];
    }
}

if (!function_exists('oyiso_sanitize_event_notify_chat_ids_text')) {
    function oyiso_sanitize_event_notify_chat_ids_text(mixed $value): string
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

if (!function_exists('oyiso_sanitize_event_notify_channels')) {
    /**
     * @return array{wecom_webhooks: list<array{name: string, enabled: bool, wecom_webhook_key: string}>, telegram_channels: list<array{name: string, enabled: bool, bot_token: string, chat_ids: string}>}
     */
    function oyiso_sanitize_event_notify_channels(mixed $value): array
    {
        if (!is_array($value)) {
            return [
                'wecom_webhooks'    => [],
                'telegram_channels' => [],
            ];
        }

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

                $key = function_exists('oyiso_sanitize_wecom_webhook_key')
                    ? oyiso_sanitize_wecom_webhook_key($webhook['wecom_webhook_key'] ?? '')
                    : (is_scalar($webhook['wecom_webhook_key'] ?? null)
                        ? (string) preg_replace('/[^A-Za-z0-9_-]+/', '', trim((string) $webhook['wecom_webhook_key']))
                        : '');

                $wecomRows[] = [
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

                $tgRows[] = [
                    'name'      => $name,
                    'enabled'   => !empty($channel['enabled']),
                    'bot_token' => $token,
                    'chat_ids'  => oyiso_sanitize_event_notify_chat_ids_text($channel['chat_ids'] ?? ''),
                ];
            }
        }

        return [
            'wecom_webhooks'    => $wecomRows,
            'telegram_channels' => $tgRows,
        ];
    }
}

if (!function_exists('oyiso_get_event_notify_telegram_group_default')) {
    /**
     * Preserve legacy single-bot Telegram settings until `woo_notify_channels` is saved.
     *
     * @return list<array{name: string, enabled: bool, bot_token: string, chat_ids: string}>
     */
    function oyiso_get_event_notify_telegram_group_default(): array
    {
        $options = get_option('oyiso', []);
        if (!is_array($options)) {
            return [];
        }

        if (isset($options['woo_notify_channels']) && is_array($options['woo_notify_channels']) && array_key_exists('telegram_channels', $options['woo_notify_channels'])) {
            return [];
        }

        $legacyToken = is_scalar($options['bot_token'] ?? null) ? trim((string) $options['bot_token']) : '';
        $legacyChatIds = oyiso_sanitize_event_notify_chat_ids_text($options['tg_chatids'] ?? '');

        if ($legacyToken === '' && $legacyChatIds === '') {
            return [];
        }

        return [[
            'name'      => '默认 Telegram',
            'enabled'   => true,
            'bot_token' => $legacyToken,
            'chat_ids'  => $legacyChatIds,
        ]];
    }
}

if (!function_exists('oyiso_get_enabled_event_wecom_webhook_keys')) {
    /**
     * @param array<string, mixed>|null $options
     * @return list<string>
     */
    function oyiso_get_enabled_event_wecom_webhook_keys(?array $options = null): array
    {
        $channels = oyiso_get_event_notify_channels_option($options);
        $webhooks = $channels['wecom_webhooks'] ?? [];
        if (!is_array($webhooks)) {
            return [];
        }

        $keys = [];
        foreach ($webhooks as $webhook) {
            if (!is_array($webhook) || empty($webhook['enabled'])) {
                continue;
            }
            $key = is_string($webhook['wecom_webhook_key'] ?? null) ? trim($webhook['wecom_webhook_key']) : '';
            $valid = function_exists('oyiso_is_valid_wecom_webhook_key')
                ? oyiso_is_valid_wecom_webhook_key($key)
                : ($key !== '' && strlen($key) <= 128 && 1 === preg_match('/^[A-Za-z0-9_-]+$/', $key));
            if ($valid) {
                $keys[$key] = $key;
            }
        }

        return array_values($keys);
    }
}

if (!function_exists('oyiso_get_enabled_event_telegram_channels')) {
    /**
     * @param array<string, mixed>|null $options
     * @return list<array{name: string, token: string, chat_ids: list<string>}>
     */
    function oyiso_get_enabled_event_telegram_channels(?array $options = null): array
    {
        if ($options === null) {
            $stored = get_option('oyiso', []);
            $options = is_array($stored) ? $stored : [];
        }

        $channelsOpt = oyiso_get_event_notify_channels_option($options);
        $channels = [];

        if (array_key_exists('telegram_channels', $channelsOpt)) {
            $rawList = $channelsOpt['telegram_channels'];
            if (!is_array($rawList)) {
                return [];
            }

            foreach ($rawList as $row) {
                if (!is_array($row) || empty($row['enabled'])) {
                    continue;
                }
                $token = is_string($row['bot_token'] ?? null) ? trim($row['bot_token']) : '';
                $chatIdsText = oyiso_sanitize_event_notify_chat_ids_text($row['chat_ids'] ?? '');
                $chatIds = $chatIdsText !== '' ? explode("\n", $chatIdsText) : [];
                if ($token === '' || $chatIds === []) {
                    continue;
                }
                $name = is_scalar($row['name'] ?? null) ? trim(sanitize_text_field((string) $row['name'])) : '';
                $channels[] = [
                    'name'     => $name !== '' ? $name : 'Telegram 群组',
                    'token'    => $token,
                    'chat_ids' => $chatIds,
                ];
            }

            return $channels;
        }

        // Backward compatibility for sites that have not saved the new multi-channel config yet.
        $legacyToken = is_string($options['bot_token'] ?? null) ? trim($options['bot_token']) : '';
        $legacyChatText = oyiso_sanitize_event_notify_chat_ids_text($options['tg_chatids'] ?? '');
        $legacyChatIds = $legacyChatText !== '' ? explode("\n", $legacyChatText) : [];
        if ($legacyToken !== '' && $legacyChatIds !== []) {
            $channels[] = [
                'name'     => '默认 Telegram',
                'token'    => $legacyToken,
                'chat_ids' => $legacyChatIds,
            ];
        }

        return $channels;
    }
}

if (!function_exists('oyiso_get_default_event_telegram_bot_token')) {
    /**
     * Resolves a default Telegram Bot Token from event notification channels (or legacy `bot_token`)
     * so Order Screenshot Forwarding can reuse it when left blank.
     *
     * @param array<string, mixed>|null $options
     */
    function oyiso_get_default_event_telegram_bot_token(?array $options = null): string
    {
        if ($options === null) {
            $stored = get_option('oyiso', []);
            $options = is_array($stored) ? $stored : [];
        }

        $channelsOpt = oyiso_get_event_notify_channels_option($options);
        if (isset($channelsOpt['telegram_channels']) && is_array($channelsOpt['telegram_channels'])) {
            $firstAny = '';
            foreach ($channelsOpt['telegram_channels'] as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $token = is_string($row['bot_token'] ?? null) ? trim($row['bot_token']) : '';
                if ($token === '') {
                    continue;
                }
                if (!empty($row['enabled'])) {
                    return $token;
                }
                if ($firstAny === '') {
                    $firstAny = $token;
                }
            }
            if ($firstAny !== '') {
                return $firstAny;
            }
        }

        return is_string($options['bot_token'] ?? null) ? trim($options['bot_token']) : '';
    }
}

if (!function_exists('oyiso_has_enabled_event_notify_channel')) {
    /**
     * @param array<string, mixed>|null $options
     */
    function oyiso_has_enabled_event_notify_channel(?array $options = null): bool
    {
        return [] !== oyiso_get_enabled_event_wecom_webhook_keys($options)
            || [] !== oyiso_get_enabled_event_telegram_channels($options);
    }
}

if (!function_exists('oyiso_format_event_message_for_wecom')) {
    /**
     * Converts Telegram HTML event notifications into clean WeCom Markdown (<= 4096 UTF-8 bytes).
     */
    function oyiso_format_event_message_for_wecom(string $htmlMessage): string
    {
        // Strip zero-width space entity used only to prevent Telegram from auto-linking emails.
        $text = str_replace(["&#8203;", "\u{200B}"], '', $htmlMessage);

        // Convert <b>...</b> into CommonMark/WeCom bold, adding a trailing space before non-whitespace
        // so CJK punctuation (e.g. `：`) inside bold tags always forms a valid right-flanking run.
        $text = (string) preg_replace_callback(
            '/<b>(.*?)<\/b>([^\r\n]?)/su',
            static function (array $matches): string {
                $inner = trim(html_entity_decode(strip_tags($matches[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                $next = $matches[2];
                if ($inner === '') {
                    return $next;
                }
                $spacer = ($next !== '' && !preg_match('/\s/u', $next)) ? ' ' : '';
                return '**' . $inner . '**' . $spacer . $next;
            },
            $text
        );

        $text = html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = trim((string) preg_replace("/\n{3,}/", "\n\n", str_replace(["\r\n", "\r"], "\n", $text)));

        // WeCom group robot markdown limit is 4096 bytes (UTF-8).
        if (strlen($text) > 4090) {
            $text = function_exists('mb_strcut')
                ? rtrim(mb_strcut($text, 0, 4080, 'UTF-8')) . "\n…"
                : rtrim(substr($text, 0, 4080)) . "\n…";
        }

        return $text;
    }
}

if (!class_exists('Oyiso_Event_Notifier', false)) {
    final class Oyiso_Event_Notifier
    {
        public const ASYNC_HOOK = 'oyiso_event_notify_async_deliver';
        private const JOB_TRANSIENT_PREFIX = 'oyiso_evn_job_';

        /** @var list<array{html: string, markdown: string, context: array<string, mixed>}> */
        private static array $deferredQueue = [];
        private static bool $shutdownRegistered = false;

        /**
         * Dispatches an event notification to all enabled channels (WeCom & Telegram).
         *
         * @param array<string, mixed> $context
         */
        public static function send(string $htmlMessage, array $context = []): bool
        {
            $htmlMessage = trim($htmlMessage);
            if ($htmlMessage === '') {
                return false;
            }

            if (!oyiso_has_enabled_event_notify_channel()) {
                return false;
            }

            if (!isset($context['blog_id']) && function_exists('get_current_blog_id')) {
                $context['blog_id'] = (int) get_current_blog_id();
            }

            $payload = [
                'html'     => $htmlMessage,
                'markdown' => oyiso_format_event_message_for_wecom($htmlMessage),
                'context'  => $context,
            ];

            // On PHP-FPM (`fastcgi_finish_request`), deliver right after flushing the HTTP response so
            // frontend orders/cart events notify immediately without waiting on WP-Cron or admin loopback.
            // Otherwise use WooCommerce Action Scheduler when initialized and WP-Cron is active.
            $preferActionScheduler = !function_exists('fastcgi_finish_request')
                && !(defined('DISABLE_WP_CRON') && DISABLE_WP_CRON);
            if (
                function_exists('as_enqueue_async_action')
                && did_action('action_scheduler_init') > 0
                && apply_filters('oyiso_event_notify_use_action_scheduler', apply_filters('oyiso_tg_use_action_scheduler', $preferActionScheduler))
                && !(defined('DISABLE_WP_CRON') && DISABLE_WP_CRON && PHP_SAPI === 'cli')
            ) {
                $jobId = bin2hex(random_bytes(12));
                if (set_transient(self::JOB_TRANSIENT_PREFIX . $jobId, $payload, 2 * HOUR_IN_SECONDS)) {
                    $actionId = as_enqueue_async_action(self::ASYNC_HOOK, [$jobId], 'oyiso');
                    if ($actionId > 0) {
                        return true;
                    }
                    delete_transient(self::JOB_TRANSIENT_PREFIX . $jobId);
                }
            }

            self::$deferredQueue[] = $payload;
            self::registerDeferredSender();
            return true;
        }

        public static function handleAsyncAction(string $jobId): void
        {
            if (!preg_match('/^[a-f0-9]{24}$/', $jobId)) {
                return;
            }

            $key = self::JOB_TRANSIENT_PREFIX . $jobId;
            $payload = get_transient($key);
            delete_transient($key);
            if (!is_array($payload)) {
                return;
            }

            self::deliverPayload([
                'html'     => (string) ($payload['html'] ?? ''),
                'markdown' => (string) ($payload['markdown'] ?? ''),
                'context'  => is_array($payload['context'] ?? null) ? $payload['context'] : [],
            ]);
        }

        public static function flushDeferredQueue(): void
        {
            if (self::$deferredQueue === []) {
                return;
            }

            $queue = self::$deferredQueue;
            self::$deferredQueue = [];
            self::$shutdownRegistered = false;

            ignore_user_abort(true);

            if (function_exists('session_write_close')) {
                @session_write_close();
            }

            if (function_exists('fastcgi_finish_request')) {
                fastcgi_finish_request();
            }

            foreach ($queue as $payload) {
                self::deliverPayload($payload);
            }
        }

        /**
         * Delivers synchronously (also used by tests and async workers).
         *
         * @param array{html: string, markdown?: string, context?: array<string, mixed>} $payload
         */
        public static function deliverPayload(array $payload): bool
        {
            $context = is_array($payload['context'] ?? null) ? $payload['context'] : [];
            return self::runInBlogContext($context, static function () use ($payload, $context): bool {
                $html = trim((string) ($payload['html'] ?? ''));
                $markdown = trim((string) ($payload['markdown'] ?? ''));
                if ($markdown === '' && $html !== '') {
                    $markdown = oyiso_format_event_message_for_wecom($html);
                }

                $options = get_option('oyiso', []);
                $options = is_array($options) ? $options : [];
                $wecomKeys = oyiso_get_enabled_event_wecom_webhook_keys($options);
                $tgChannels = oyiso_get_enabled_event_telegram_channels($options);

                $successCount = 0;
                $failureCount = 0;

                if ($wecomKeys !== [] && $markdown !== '') {
                    if (!class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)) {
                        require_once __DIR__ . '/wecom/index.php';
                    }
                    foreach ($wecomKeys as $webhookKey) {
                        try {
                            Oyiso_WeCom_Order_Image_Forwarder::sendMarkdown($markdown, $webhookKey);
                            ++$successCount;
                        } catch (Throwable $exception) {
                            ++$failureCount;
                            $safeError = class_exists('Oyiso_Secrets')
                                ? Oyiso_Secrets::redactString($exception->getMessage(), [$webhookKey])
                                : $exception->getMessage();
                            self::logError('WeCom event delivery failed: ' . $safeError);
                        }
                    }
                }

                if ($tgChannels !== [] && $html !== '') {
                    if (!class_exists('OyisoTGBot', false)) {
                        require_once __DIR__ . '/telegram/tg-bot-class.php';
                    }
                    foreach ($tgChannels as $channel) {
                        try {
                            $bot = new OyisoTGBot($channel['token'], $channel['chat_ids']);
                            $result = $bot->sendMessageNow($html);
                            foreach ($result['results'] as $item) {
                                if (!empty($item['success'])) {
                                    ++$successCount;
                                } else {
                                    ++$failureCount;
                                    self::logError(sprintf(
                                        'Telegram event delivery failed for chat_id %s: %s',
                                        (string) ($item['chat_id'] ?? '-'),
                                        (string) ($item['message'] ?? 'unknown error')
                                    ));
                                }
                            }
                        } catch (Throwable $exception) {
                            ++$failureCount;
                            $safeError = class_exists('Oyiso_Secrets')
                                ? Oyiso_Secrets::redactString($exception->getMessage(), [$channel['token']])
                                : $exception->getMessage();
                            self::logError('Telegram event delivery failed: ' . $safeError);
                        }
                    }
                }

                // Mark order notified whenever at least one configured channel succeeded so we never spam duplicate order alerts.
                if ($successCount > 0) {
                    self::handleSuccess($context);
                    return $failureCount === 0;
                }

                self::handleFailure($context);
                return false;
            });
        }

        private static function registerDeferredSender(): void
        {
            if (self::$shutdownRegistered) {
                return;
            }
            self::$shutdownRegistered = true;
            register_shutdown_function([self::class, 'flushDeferredQueue']);
        }

        /** @param array<string, mixed> $context */
        private static function handleSuccess(array $context): void
        {
            $pendingLockKey = isset($context['pending_lock_key']) ? (string) $context['pending_lock_key'] : '';
            try {
                if (!function_exists('wc_get_order')) {
                    return;
                }
                $orderId = (int) ($context['order_id'] ?? 0);
                if ($orderId <= 0) {
                    return;
                }
                $order = wc_get_order($orderId);
                if (!$order) {
                    return;
                }
                $successMetaKey = isset($context['success_meta_key']) ? (string) $context['success_meta_key'] : '';
                $failureMetaKey = isset($context['failure_meta_key']) ? (string) $context['failure_meta_key'] : '';
                if ($successMetaKey !== '') {
                    $order->update_meta_data($successMetaKey, 1);
                }
                if ($failureMetaKey !== '') {
                    $order->delete_meta_data($failureMetaKey);
                }
                $order->save();
            } finally {
                if ($pendingLockKey !== '') {
                    delete_option($pendingLockKey);
                }
            }
        }

        /** @param array<string, mixed> $context */
        private static function handleFailure(array $context): void
        {
            $pendingLockKey = isset($context['pending_lock_key']) ? (string) $context['pending_lock_key'] : '';
            try {
                if (!function_exists('wc_get_order')) {
                    return;
                }
                $orderId = (int) ($context['order_id'] ?? 0);
                $failureMetaKey = isset($context['failure_meta_key']) ? (string) $context['failure_meta_key'] : '';
                if ($orderId <= 0 || $failureMetaKey === '') {
                    return;
                }
                $order = wc_get_order($orderId);
                if (!$order) {
                    return;
                }
                $order->update_meta_data($failureMetaKey, current_time('mysql'));
                $order->save();
            } finally {
                if ($pendingLockKey !== '') {
                    delete_option($pendingLockKey);
                }
            }
        }

        private static function logError(string $message): void
        {
            if (function_exists('wc_get_logger')) {
                wc_get_logger()->error($message, ['source' => 'oyiso-event-notify']);
                return;
            }
            error_log('[Oyiso EventNotify] ' . $message);
        }

        /**
         * @param array<string, mixed> $context
         * @return mixed
         */
        private static function runInBlogContext(array $context, callable $callback)
        {
            $blogId = (int) ($context['blog_id'] ?? 0);
            if (!is_multisite() || $blogId <= 0 || !function_exists('get_current_blog_id') || !function_exists('switch_to_blog')) {
                return $callback();
            }
            $currentBlogId = (int) get_current_blog_id();
            if ($currentBlogId === $blogId) {
                return $callback();
            }
            switch_to_blog($blogId);
            try {
                return $callback();
            } finally {
                restore_current_blog();
            }
        }
    }
}

add_action(Oyiso_Event_Notifier::ASYNC_HOOK, [Oyiso_Event_Notifier::class, 'handleAsyncAction'], 10, 1);
