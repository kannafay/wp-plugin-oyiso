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
        if (function_exists('oyiso_get_active_wecom_keys_for_scope')) {
            return oyiso_get_active_wecom_keys_for_scope('event', $options);
        }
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
        if (function_exists('oyiso_get_active_telegram_channels_for_scope')) {
            return array_map(
                static fn(array $row): array => [
                    'name'     => $row['name'],
                    'token'    => $row['token'],
                    'chat_ids' => $row['chat_ids'],
                ],
                oyiso_get_active_telegram_channels_for_scope('event', $options)
            );
        }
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

        if (function_exists('oyiso_resolve_unified_notify_config')) {
            $resolved = oyiso_resolve_unified_notify_config($options);
            $firstAny = '';
            foreach ($resolved['channels']['telegram_channels'] as $row) {
                $token = trim((string) ($row['bot_token'] ?? ''));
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
        public const AJAX_DISPATCH_ACTION = 'oyiso_event_notify_dispatch';
        private const JOB_TRANSIENT_PREFIX = 'oyiso_evn_job_';
        private const JOB_CLAIM_PREFIX = 'oyiso_evn_claim_';

        /** @var list<array{html: string, markdown: string, context: array<string, mixed>}> */
        private static array $deferredQueue = [];
        /** @var list<string> */
        private static array $loopbackJobIds = [];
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

            // Tier 1: PHP-FPM / LiteSpeed can flush the client response first, then deliver in-process (<1s).
            $canFinishResponse = self::canFinishResponseEarly();
            if ($canFinishResponse && apply_filters('oyiso_event_notify_use_fast_finish', true)) {
                self::$deferredQueue[] = $payload;
                self::registerDeferredSender();
                return true;
            }

            // Tier 2: Non-FPM web requests (Apache mod_php, Windows php-cgi, etc.) fire an immediate
            // non-blocking HMAC-signed loopback on shutdown (avoids Action Scheduler's 60s/admin-only delay),
            // backed by a delayed Action Scheduler safety net if loopback is blocked by WAF/BasicAuth.
            $useAsyncLoopback = PHP_SAPI !== 'cli'
                && function_exists('admin_url')
                && function_exists('wp_remote_post')
                && (bool) apply_filters('oyiso_event_notify_use_loopback', true);

            $useActionScheduler = function_exists('as_enqueue_async_action')
                && did_action('action_scheduler_init') > 0
                && (bool) apply_filters('oyiso_event_notify_use_action_scheduler', apply_filters('oyiso_tg_use_action_scheduler', true))
                && !(defined('DISABLE_WP_CRON') && DISABLE_WP_CRON && PHP_SAPI === 'cli');

            if ($useAsyncLoopback || $useActionScheduler) {
                $jobId = bin2hex(random_bytes(12));
                if (set_transient(self::JOB_TRANSIENT_PREFIX . $jobId, $payload, 2 * HOUR_IN_SECONDS)) {
                    $dispatched = false;
                    if ($useAsyncLoopback) {
                        self::$loopbackJobIds[] = $jobId;
                        self::registerDeferredSender();
                        $dispatched = true;
                        // Safety-net retry after 30s in case localhost loopback is blocked; no-op once already delivered.
                        if ($useActionScheduler && function_exists('as_schedule_single_action')) {
                            as_schedule_single_action(time() + 30, self::ASYNC_HOOK, [$jobId], 'oyiso');
                        }
                    } elseif ($useActionScheduler) {
                        $actionId = as_enqueue_async_action(self::ASYNC_HOOK, [$jobId], 'oyiso');
                        $dispatched = $actionId > 0;
                    }

                    if ($dispatched) {
                        return true;
                    }
                    delete_transient(self::JOB_TRANSIENT_PREFIX . $jobId);
                }
            }

            self::$deferredQueue[] = $payload;
            self::registerDeferredSender();
            return true;
        }

        public static function signJobId(string $jobId): string
        {
            $salt = function_exists('wp_salt') ? wp_salt('nonce') : (defined('NONCE_KEY') ? (string) NONCE_KEY : 'oyiso-evn');
            return hash_hmac('sha256', 'oyiso_evn_dispatch|' . $jobId, $salt);
        }

        public static function handleAjaxDispatch(): void
        {
            if (function_exists('ignore_user_abort')) {
                ignore_user_abort(true);
            }
            if (function_exists('session_write_close')) {
                @session_write_close();
            }

            $jobId = isset($_POST['job_id']) && is_string($_POST['job_id']) ? trim(wp_unslash($_POST['job_id'])) : '';
            $sig   = isset($_POST['sig']) && is_string($_POST['sig']) ? trim(wp_unslash($_POST['sig'])) : '';
            if (!preg_match('/^[a-f0-9]{24}$/', $jobId) || $sig === '' || !hash_equals(self::signJobId($jobId), $sig)) {
                wp_send_json_error(['error' => 'invalid_signature'], 403);
            }

            self::handleAsyncAction($jobId);
            wp_send_json_success(['ok' => true]);
        }

        public static function handleAsyncAction(string $jobId): void
        {
            if (!preg_match('/^[a-f0-9]{24}$/', $jobId)) {
                return;
            }

            $claimKey = self::JOB_CLAIM_PREFIX . $jobId;
            if (!add_option($claimKey, time(), '', false)) {
                return;
            }

            try {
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
            } finally {
                delete_option($claimKey);
            }
        }

        public static function flushDeferredQueue(): void
        {
            $queue = self::$deferredQueue;
            $loopbackIds = self::$loopbackJobIds;
            self::$deferredQueue = [];
            self::$loopbackJobIds = [];
            self::$shutdownRegistered = false;

            if ($queue === [] && $loopbackIds === []) {
                return;
            }

            ignore_user_abort(true);

            if (function_exists('session_write_close')) {
                @session_write_close();
            }

            if (function_exists('fastcgi_finish_request')) {
                fastcgi_finish_request();
            } elseif (function_exists('litespeed_finish_request')) {
                litespeed_finish_request();
            }

            foreach ($loopbackIds as $jobId) {
                $url = add_query_arg('action', self::AJAX_DISPATCH_ACTION, admin_url('admin-ajax.php'));
                $response = wp_remote_post($url, [
                    'timeout'     => 0.25,
                    'blocking'    => false,
                    'redirection' => 0,
                    'sslverify'   => apply_filters('https_local_ssl_verify', false, $url),
                    'body'        => [
                        'action' => self::AJAX_DISPATCH_ACTION,
                        'job_id' => $jobId,
                        'sig'    => self::signJobId($jobId),
                    ],
                ]);
                // If loopback failed to connect immediately (e.g. DNS/localhost blocked), deliver directly now.
                if (is_wp_error($response)) {
                    self::handleAsyncAction($jobId);
                }
            }

            foreach ($queue as $payload) {
                self::deliverPayload($payload);
            }
        }

        private static function canFinishResponseEarly(): bool
        {
            return PHP_SAPI !== 'cli'
                && (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request'));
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

                $targets = self::buildDeliveryTargets($wecomKeys, $tgChannels, $markdown, $html);
                $canRunConcurrently = count($targets) > 1
                    && class_exists(\WpOrg\Requests\Requests::class)
                    && !(function_exists('has_filter') && has_filter('pre_http_request'))
                    && (bool) apply_filters('oyiso_event_notify_concurrent', true);

                if ($canRunConcurrently) {
                    [$successCount, $failureCount] = self::deliverTargetsConcurrently($targets);
                } else {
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

        /**
         * Builds normalized HTTP delivery targets for WeCom webhooks and Telegram chats.
         *
         * @param list<string> $wecomKeys
         * @param list<array{name: string, token: string, chat_ids: list<string>}> $tgChannels
         * @return list<array<string, mixed>>
         */
        private static function buildDeliveryTargets(array $wecomKeys, array $tgChannels, string $markdown, string $html): array
        {
            $targets = [];

            if ($wecomKeys !== [] && $markdown !== '') {
                $wecomBody = wp_json_encode([
                    'msgtype'  => 'markdown',
                    'markdown' => ['content' => $markdown],
                ], JSON_UNESCAPED_UNICODE);

                if (is_string($wecomBody)) {
                    foreach ($wecomKeys as $webhookKey) {
                        $targets[] = [
                            'channel' => 'wecom',
                            'secret'  => $webhookKey,
                            'url'     => 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=' . rawurlencode($webhookKey),
                            'headers' => [
                                'Accept'       => 'application/json',
                                'Content-Type' => 'application/json; charset=UTF-8',
                            ],
                            'data'    => $wecomBody,
                            'type'    => 'POST',
                        ];
                    }
                }
            }

            if ($tgChannels !== [] && $html !== '') {
                foreach ($tgChannels as $channel) {
                    $token = $channel['token'];
                    foreach ($channel['chat_ids'] as $chatId) {
                        $targets[] = [
                            'channel' => 'telegram',
                            'secret'  => $token,
                            'chat_id' => $chatId,
                            'url'     => "https://api.telegram.org/bot{$token}/sendMessage",
                            'headers' => [],
                            'data'    => [
                                'chat_id'                  => $chatId,
                                'text'                     => $html,
                                'parse_mode'               => 'HTML',
                                'disable_web_page_preview' => true,
                            ],
                            'type'    => 'POST',
                        ];
                    }
                }
            }

            return $targets;
        }

        /**
         * Sends all WeCom and Telegram targets simultaneously via WordPress Requests (curl_multi)
         * so slow/unreachable channels never delay fast channels.
         *
         * @param list<array<string, mixed>> $targets
         * @return array{0: int, 1: int} [successCount, failureCount]
         */
        private static function deliverTargetsConcurrently(array $targets): array
        {
            $verify = defined('ABSPATH') && defined('WPINC') && is_readable(ABSPATH . WPINC . '/certificates/ca-bundle.crt')
                ? ABSPATH . WPINC . '/certificates/ca-bundle.crt'
                : true;
            $baseOptions = [
                'timeout'          => 10,
                'connect_timeout'  => 10,
                'follow_redirects' => false,
                'verify'           => $verify,
            ];
            $proxy = class_exists('WP_HTTP_Proxy') ? new WP_HTTP_Proxy() : null;

            $requests = [];
            foreach ($targets as $idx => $target) {
                $reqOptions = $baseOptions;
                if ($proxy !== null && $proxy->is_enabled() && $proxy->send_through_proxy($target['url'])) {
                    $reqProxy = new \WpOrg\Requests\Proxy\Http($proxy->host() . ':' . $proxy->port());
                    if ($proxy->use_authentication()) {
                        $reqProxy->use_authentication = true;
                        $reqProxy->user = $proxy->username();
                        $reqProxy->pass = $proxy->password();
                    }
                    $reqOptions['proxy'] = $reqProxy;
                }
                $requests[$idx] = [
                    'url'     => $target['url'],
                    'headers' => $target['headers'],
                    'data'    => $target['data'],
                    'type'    => $target['type'],
                    'options' => $reqOptions,
                ];
            }

            try {
                $responses = \WpOrg\Requests\Requests::request_multiple($requests, $baseOptions);
            } catch (Throwable $exception) {
                $allSecrets = array_values(array_unique(array_filter(
                    array_map(static fn(array $t): string => (string) ($t['secret'] ?? ''), $targets),
                    static fn(string $s): bool => $s !== ''
                )));
                $safeError = class_exists('Oyiso_Secrets')
                    ? Oyiso_Secrets::redactString($exception->getMessage(), $allSecrets)
                    : $exception->getMessage();
                self::logError('Concurrent event delivery failed: ' . $safeError);
                return [0, count($targets)];
            }

            return self::evaluateConcurrentResponses($targets, $responses);
        }

        /**
         * Validates per-target responses returned by `Requests::request_multiple()`.
         *
         * @param list<array<string, mixed>> $targets
         * @param array<int|string, mixed>   $responses
         * @return array{0: int, 1: int} [successCount, failureCount]
         */
        public static function evaluateConcurrentResponses(array $targets, array $responses): array
        {
            $successCount = 0;
            $failureCount = 0;

            foreach ($targets as $idx => $target) {
                $channel = (string) ($target['channel'] ?? '');
                $secret  = (string) ($target['secret'] ?? '');
                $resp    = $responses[$idx] ?? null;

                if ($resp instanceof Throwable) {
                    ++$failureCount;
                    $safeError = class_exists('Oyiso_Secrets')
                        ? Oyiso_Secrets::redactString($resp->getMessage(), $secret !== '' ? [$secret] : [])
                        : $resp->getMessage();
                    if ($channel === 'telegram') {
                        self::logError(sprintf(
                            'Telegram event delivery failed for chat_id %s: %s',
                            (string) ($target['chat_id'] ?? '-'),
                            $safeError
                        ));
                    } else {
                        self::logError('WeCom event delivery failed: ' . $safeError);
                    }
                    continue;
                }

                $statusCode = is_object($resp) && isset($resp->status_code) ? (int) $resp->status_code : 0;
                $body       = is_object($resp) && isset($resp->body) && is_string($resp->body) ? $resp->body : '';
                $decoded    = json_decode($body, true);

                if ($channel === 'wecom') {
                    if ($statusCode >= 200 && $statusCode < 300 && is_array($decoded) && isset($decoded['errcode']) && (int) $decoded['errcode'] === 0) {
                        ++$successCount;
                    } else {
                        ++$failureCount;
                        $errMsg = is_array($decoded) && isset($decoded['errcode'])
                            ? sprintf('企业微信接口错误 %d：%s', (int) $decoded['errcode'], sanitize_text_field((string) ($decoded['errmsg'] ?? '未知错误')))
                            : ($statusCode > 0 ? sprintf('企业微信接口返回HTTP %d。', $statusCode) : '企业微信接口返回无效响应。');
                        $safeError = class_exists('Oyiso_Secrets')
                            ? Oyiso_Secrets::redactString($errMsg, $secret !== '' ? [$secret] : [])
                            : $errMsg;
                        self::logError('WeCom event delivery failed: ' . $safeError);
                    }
                    continue;
                }

                // Telegram target
                $tgOk = $statusCode >= 200
                    && $statusCode < 300
                    && (!is_array($decoded) || !array_key_exists('ok', $decoded) || !empty($decoded['ok']));

                if ($tgOk) {
                    ++$successCount;
                } else {
                    ++$failureCount;
                    $desc = is_array($decoded) && isset($decoded['description'])
                        ? (string) $decoded['description']
                        : ($statusCode > 0 ? sprintf('HTTP %d', $statusCode) : 'Unknown Telegram API error');
                    $safeError = class_exists('Oyiso_Secrets')
                        ? Oyiso_Secrets::redactString($desc, $secret !== '' ? [$secret] : [])
                        : $desc;
                    self::logError(sprintf(
                        'Telegram event delivery failed for chat_id %s: %s',
                        (string) ($target['chat_id'] ?? '-'),
                        $safeError
                    ));
                }
            }

            return [$successCount, $failureCount];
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
add_action('wp_ajax_' . Oyiso_Event_Notifier::AJAX_DISPATCH_ACTION, [Oyiso_Event_Notifier::class, 'handleAjaxDispatch']);
add_action('wp_ajax_nopriv_' . Oyiso_Event_Notifier::AJAX_DISPATCH_ACTION, [Oyiso_Event_Notifier::class, 'handleAjaxDispatch']);
