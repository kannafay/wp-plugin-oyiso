<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/order-image-delivery.php';

if (!function_exists('oyiso_sanitize_telegram_bot_token')) {
    function oyiso_sanitize_telegram_bot_token(mixed $value): string {
        if (!is_scalar($value)) {
            return '';
        }

        $token = trim((string) $value);

        return (string) preg_replace('/[^A-Za-z0-9:_-]+/', '', $token);
    }
}

if (!function_exists('oyiso_is_valid_telegram_bot_token')) {
    function oyiso_is_valid_telegram_bot_token(string $token): bool {
        return strlen($token) <= 128
            && 1 === preg_match('/^\d+:[A-Za-z0-9_-]{20,}$/', $token);
    }
}

if (!function_exists('oyiso_sanitize_telegram_chat_id')) {
    function oyiso_sanitize_telegram_chat_id(mixed $value): string {
        if (!is_scalar($value)) {
            return '';
        }

        $chatId = trim((string) $value);

        return (string) preg_replace('/[^A-Za-z0-9_@-]+/', '', $chatId);
    }
}

if (!function_exists('oyiso_is_valid_telegram_chat_id')) {
    function oyiso_is_valid_telegram_chat_id(string $chatId): bool {
        return strlen($chatId) <= 64
            && 1 === preg_match('/^(?:@[A-Za-z][A-Za-z0-9_]{3,}|-?\d{5,32})$/', $chatId);
    }
}

if (!function_exists('oyiso_parse_telegram_chat_ids')) {
    /**
     * Parses a single or multi-line Chat ID field into a deduplicated list of sanitized Chat IDs.
     *
     * @return list<string>
     */
    function oyiso_parse_telegram_chat_ids(mixed $value): array {
        if (!is_scalar($value)) {
            return [];
        }

        $lines = preg_split('/\r\n|\r|\n/', (string) $value);
        if (!is_array($lines)) {
            return [];
        }

        $ids = [];
        foreach ($lines as $line) {
            $clean = oyiso_sanitize_telegram_chat_id($line);
            if ('' !== $clean) {
                $ids[$clean] = $clean;
            }
        }

        return array_values($ids);
    }
}

if (!function_exists('oyiso_sanitize_telegram_chat_ids_text')) {
    function oyiso_sanitize_telegram_chat_ids_text(mixed $value): string {
        return implode("\n", oyiso_parse_telegram_chat_ids($value));
    }
}

if (!function_exists('oyiso_get_enabled_telegram_screenshot_channels')) {
    /**
     * @return list<array{name: string, token: string, chat_id: string, send_mode: 'photo'|'document', channel_id: string}>
     */
    function oyiso_get_enabled_telegram_screenshot_channels(): array {
        if (function_exists('oyiso_get_active_telegram_channels_for_scope')) {
            $activeRows = oyiso_get_active_telegram_channels_for_scope('screenshot');
            $channels = [];
            foreach ($activeRows as $row) {
                $token = oyiso_sanitize_telegram_bot_token($row['token']);
                if (!oyiso_is_valid_telegram_bot_token($token)) {
                    continue;
                }
                $chatIds = array_values(array_filter($row['chat_ids'], 'oyiso_is_valid_telegram_chat_id'));
                if ([] === $chatIds) {
                    continue;
                }
                $baseName = '' !== $row['name'] ? $row['name'] : 'Telegram 群组';
                $multi = count($chatIds) > 1;
                foreach ($chatIds as $chatId) {
                    $channelId = Oyiso_Telegram_Order_Image_Forwarder::getChannelId($token, $chatId);
                    $channels[$channelId] = [
                        'name'       => $multi ? sprintf('%s (%s)', $baseName, $chatId) : $baseName,
                        'token'      => $token,
                        'chat_id'    => $chatId,
                        'send_mode'  => $row['send_mode'],
                        'channel_id' => $channelId,
                    ];
                }
            }
            return array_values($channels);
        }

        $options = get_option('oyiso', []);
        if (!is_array($options)) {
            return [];
        }

        $forwardOptions = $options['woo_new_order_email_forward_options'] ?? [];
        $rawChannels    = is_array($forwardOptions) ? ($forwardOptions['telegram_channels'] ?? []) : [];
        if (!is_array($rawChannels)) {
            return [];
        }

        $fallbackToken = oyiso_sanitize_telegram_bot_token(
            function_exists('oyiso_get_default_event_telegram_bot_token')
                ? oyiso_get_default_event_telegram_bot_token($options)
                : ($options['bot_token'] ?? '')
        );
        $channels      = [];

        foreach ($rawChannels as $row) {
            if (!is_array($row) || empty($row['enabled'])) {
                continue;
            }

            $token   = oyiso_sanitize_telegram_bot_token($row['bot_token'] ?? '');
            $token   = '' !== $token ? $token : $fallbackToken;
            if (!oyiso_is_valid_telegram_bot_token($token)) {
                continue;
            }

            $chatIds = array_values(array_filter(
                oyiso_parse_telegram_chat_ids($row['chat_id'] ?? ''),
                'oyiso_is_valid_telegram_chat_id'
            ));
            if ([] === $chatIds) {
                continue;
            }

            $sendMode = ($row['send_mode'] ?? 'photo') === 'document' ? 'document' : 'photo';
            $name     = is_scalar($row['name'] ?? null) ? trim(sanitize_text_field((string) $row['name'])) : '';
            $baseName = '' !== $name ? $name : 'Telegram 群组';
            $multi    = count($chatIds) > 1;

            foreach ($chatIds as $chatId) {
                $channelId = Oyiso_Telegram_Order_Image_Forwarder::getChannelId($token, $chatId);
                $channels[$channelId] = [
                    'name'       => $multi ? sprintf('%s (%s)', $baseName, $chatId) : $baseName,
                    'token'      => $token,
                    'chat_id'    => $chatId,
                    'send_mode'  => $sendMode,
                    'channel_id' => $channelId,
                ];
            }
        }

        return array_values($channels);
    }
}

if (!function_exists('oyiso_has_enabled_telegram_screenshot_channel')) {
    function oyiso_has_enabled_telegram_screenshot_channel(): bool {
        return [] !== oyiso_get_enabled_telegram_screenshot_channels();
    }
}

if (!class_exists('Oyiso_Telegram_Retryable_Exception', false)) {
    final class Oyiso_Telegram_Retryable_Exception extends RuntimeException {}
}

if (!class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)) {
    final class Oyiso_Telegram_Order_Image_Forwarder {
        private const API_BASE = 'https://api.telegram.org/bot';

        private const LOG_SOURCE = 'oyiso-telegram-screenshot';

        private const TEST_NONCE_ACTION = 'oyiso_test_telegram_screenshot_channel';

        private const MAX_PHOTO_BYTES = 10485760;

        private const MAX_DOCUMENT_BYTES = 20971520;

        private const SENT_META_KEY = '_oyiso_telegram_order_image_sent_channels';

        private const DELIVERY_META_KEY = '_oyiso_telegram_order_image_delivery';

        /** @var array{sent: int, skipped: int, failed: int, errors: list<string>, retryable: bool}|null */
        private static ?array $lastResult = null;

        /** @return array{sent: int, skipped: int, failed: int, errors: list<string>, retryable: bool}|null */
        public static function getLastResult(): ?array {
            return self::$lastResult;
        }

        /** @param array{sent: int, skipped: int, failed: int, errors: list<string>, retryable: bool} $result */
        public static function setLastResult(array $result): void {
            self::$lastResult = $result;
        }

        /** @return array<string, string> */
        public static function getStoredSentHashes(WC_Order $order): array {
            return self::getSentHashes($order);
        }

        /** @param array<string, string> $hashes */
        public static function saveStoredSentHashes(WC_Order $order, array $hashes): void {
            $order->update_meta_data(self::SENT_META_KEY, $hashes);
            $order->save();
        }

        public static function register(): void {
            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets'], 25);
            add_action(
                'wp_ajax_oyiso_test_telegram_screenshot_channel',
                [self::class, 'handleChannelTest']
            );

            if (!class_exists('WooCommerce')) {
                return;
            }

            Oyiso_Telegram_Order_Image_Delivery::register();
        }

        public static function enqueueAdminAssets(string $hook): void {
            if (!oyiso_is_settings_page_hook($hook)) {
                return;
            }

            wp_localize_script(
                'oyiso-settings',
                'oyisoTelegramScreenshotTest',
                [
                    'ajaxUrl' => admin_url('admin-ajax.php'),
                    'nonce'   => wp_create_nonce(self::TEST_NONCE_ACTION),
                ]
            );
        }

        public static function handleChannelTest(): void {
            check_ajax_referer(self::TEST_NONCE_ACTION, 'nonce');

            if (!current_user_can('manage_options')) {
                wp_send_json_error(['message' => '无权限执行该操作。'], 403);
            }

            $rawToken  = $_POST['token'] ?? '';
            $rawChatId = $_POST['chat_id'] ?? '';
            $token     = oyiso_sanitize_telegram_bot_token(is_string($rawToken) ? wp_unslash($rawToken) : '');
            $chatIds   = oyiso_parse_telegram_chat_ids(is_string($rawChatId) ? wp_unslash($rawChatId) : '');

            if ('' === $token) {
                $options = get_option('oyiso', []);
                $secretRef = isset($_POST['secret_ref']) && is_string($_POST['secret_ref']) ? trim(wp_unslash($_POST['secret_ref'])) : '';
                if ('' !== $secretRef && is_array($options) && class_exists('Oyiso_Secrets')) {
                    $token = oyiso_sanitize_telegram_bot_token(Oyiso_Secrets::resolveGroupSecretRef(
                        $options,
                        'woo_new_order_email_forward_options',
                        'telegram_channels',
                        'bot_token',
                        $secretRef
                    ));
                }
                if ('' === $token && is_array($options)) {
                    $token = oyiso_sanitize_telegram_bot_token(
                        function_exists('oyiso_get_default_event_telegram_bot_token')
                            ? oyiso_get_default_event_telegram_bot_token($options)
                            : ($options['bot_token'] ?? '')
                    );
                }
            }

            if ('' === $token) {
                wp_send_json_error(['message' => '请先填写机器人 Token，或在上方「事件通知」的 Telegram 渠道中配置默认 Token。'], 400);
            }

            if (!oyiso_is_valid_telegram_bot_token($token)) {
                wp_send_json_error(['message' => '机器人 Token 格式无效。'], 400);
            }

            if ([] === $chatIds) {
                wp_send_json_error(['message' => '请先填写至少一个 Chat ID。'], 400);
            }

            foreach ($chatIds as $candidateId) {
                if (!oyiso_is_valid_telegram_chat_id($candidateId)) {
                    wp_send_json_error([
                        'message' => sprintf('Chat ID 格式无效（%s，请输入数字 ID 或 @频道名）。', $candidateId),
                    ], 400);
                }
            }

            $testText = sprintf(
                "Oyiso Telegram 订单截图测试消息\n站点：%s\n地址：%s\n时间：%s",
                wp_specialchars_decode((string) get_bloginfo('name'), ENT_QUOTES),
                home_url('/'),
                current_time('Y-m-d H:i:s')
            );

            if (1 === count($chatIds)) {
                try {
                    self::sendText($testText, $token, $chatIds[0]);
                    wp_send_json_success(['message' => '测试消息已发送到 Telegram。']);
                } catch (Throwable $exception) {
                    wp_send_json_error([
                        'message' => '测试发送失败：' . self::redactMessage($exception->getMessage(), [$token]),
                    ], 502);
                }
            }

            $results = [];
            foreach ($chatIds as $chatId) {
                try {
                    self::sendText($testText, $token, $chatId);
                    $results[] = ['chat_id' => $chatId, 'success' => true, 'message' => '发送成功'];
                } catch (Throwable $exception) {
                    $results[] = [
                        'chat_id' => $chatId,
                        'success' => false,
                        'message' => self::redactMessage($exception->getMessage(), [$token]),
                    ];
                }
            }

            if (function_exists('oyiso_summarize_tg_test_results')) {
                wp_send_json_success(oyiso_summarize_tg_test_results($results));
            }
            $okCount = count(array_filter($results, static fn(array $r): bool => !empty($r['success'])));
            wp_send_json_success([
                'status'  => $okCount === count($results) ? 'success' : ($okCount > 0 ? 'partial' : 'failed'),
                'message' => sprintf('测试完成：%d/%d 个接收者发送成功', $okCount, count($results)),
                'results' => $results,
            ]);
        }

        public static function forward(
            string $imagePath,
            string $htmlPath,
            int $orderId,
            bool $force = false,
            string $onlyChannel = '',
            string $expectedHash = ''
        ): void {
            unset($htmlPath);

            $channels = array_values(array_filter(
                oyiso_get_enabled_telegram_screenshot_channels(),
                static fn(array $channel): bool => '' === $onlyChannel || hash_equals($onlyChannel, $channel['channel_id'])
            ));
            $result = ['sent' => 0, 'skipped' => 0, 'failed' => 0, 'errors' => [], 'retryable' => false];
            self::$lastResult = $result;

            if ([] === $channels) {
                return;
            }

            $tokens   = array_values(array_unique(array_column($channels, 'token')));
            $lock     = false;
            $fileHash = $expectedHash;
            try {
                $imagePath = self::validateImagePath($imagePath);
                $lock = fopen(dirname($imagePath) . '/.telegram-forward.lock', 'c');
                if (false === $lock) {
                    throw new RuntimeException('无法创建 Telegram 发送锁，请检查归档目录写入权限。');
                }
                if (!flock($lock, LOCK_EX | LOCK_NB)) {
                    throw new Oyiso_Telegram_Retryable_Exception('当前站点有 Telegram 截图正在发送，请稍后补发。');
                }

                $order = wc_get_order($orderId);
                if (!$order instanceof WC_Order) {
                    throw new RuntimeException('订单已不存在，取消截图发送。');
                }

                $contents = Oyiso_Private_Files::read($imagePath);
                if ('' === $contents || strlen($contents) > self::MAX_DOCUMENT_BYTES) {
                    throw new RuntimeException('无法读取待发送的订单截图或文件过大。');
                }
                $mime = self::detectImageMime($contents);
                if ('' === $mime) {
                    throw new RuntimeException('Telegram 订单截图仅支持 PNG 或 JPEG 格式。');
                }

                $fileHash = md5($contents);
                if ('' !== $expectedHash && !hash_equals($expectedHash, $fileHash)) {
                    ++$result['skipped'];
                    self::logInfo(sprintf('订单 %d 的截图已更新，跳过旧 Telegram 图片发送任务。', $orderId));
                    return;
                }

                $sentHashes = self::getSentHashes($order);
                $filename   = basename($imagePath);
                $caption    = sprintf(
                    '订单 #%s 截图 · %s',
                    $order->get_order_number(),
                    wp_specialchars_decode((string) get_bloginfo('name'), ENT_QUOTES)
                );

                foreach ($channels as $index => $channel) {
                    $channelId = $channel['channel_id'];
                    if (
                        !$force
                        && isset($sentHashes[$channelId])
                        && hash_equals($sentHashes[$channelId], $fileHash)
                    ) {
                        ++$result['skipped'];
                        continue;
                    }

                    try {
                        self::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sending');
                        $mode = $channel['send_mode'];
                        if ('photo' === $mode && strlen($contents) > self::MAX_PHOTO_BYTES) {
                            $mode = 'document';
                        }
                        self::sendImage($contents, $mime, $filename, $caption, $channel['token'], $channel['chat_id'], $mode);
                        ++$result['sent'];
                        $sentHashes[$channelId] = $fileHash;
                        try {
                            $order->update_meta_data(self::SENT_META_KEY, $sentHashes);
                            $order->save();
                        } catch (Throwable $exception) {
                            $result['errors'][] = 'Telegram 发送状态保存失败，下次重试可能重复发送。';
                            self::logError(sprintf('订单 %d 的 Telegram 发送状态保存失败：%s', $orderId, $exception->getMessage()));
                        }
                        self::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sent');
                        self::logInfo(sprintf('订单 %d 的邮件截图已发送到 Telegram 渠道 %d（%s）。', $orderId, $index + 1, $channel['name']));
                    } catch (Throwable $exception) {
                        $safeMessage = self::redactMessage($exception->getMessage(), $tokens);
                        self::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'failed', $safeMessage);
                        ++$result['failed'];
                        $result['retryable'] = $result['retryable'] || $exception instanceof Oyiso_Telegram_Retryable_Exception;
                        $result['errors'][]  = sprintf('Telegram 渠道 %d：%s', $index + 1, $safeMessage);
                        self::logError(sprintf('订单 %d 的邮件截图发送到 Telegram 渠道 %d 失败：%s', $orderId, $index + 1, $safeMessage));
                    }
                }
            } catch (Throwable $exception) {
                $safeMessage = self::redactMessage($exception->getMessage(), $tokens);
                foreach ($channels as $channel) {
                    self::recordDeliveryState($orderId, basename($imagePath), $fileHash, $channel['channel_id'], 'failed', $safeMessage);
                }
                $result['failed']    = count($channels);
                $result['retryable'] = $exception instanceof Oyiso_Telegram_Retryable_Exception;
                $result['errors'][]  = $safeMessage;
                self::logError(sprintf('订单 %d 的 Telegram 转发准备失败：%s', $orderId, $safeMessage));
            } finally {
                self::$lastResult = $result;
                if (is_resource($lock)) {
                    fclose($lock);
                }
            }
        }

        public static function getChannelId(string $token, string $chatId): string {
            return hash_hmac('sha256', 'tg|' . $token . '|' . $chatId, wp_salt('auth'));
        }

        public static function recordDeliveryState(
            int $orderId,
            string $filename,
            string $hash,
            string $channelId,
            string $state,
            string $message = ''
        ): void {
            if (1 !== preg_match('/^[a-f0-9]{32}$/', $hash) || 1 !== preg_match('/^[a-f0-9]{64}$/', $channelId)) {
                return;
            }
            try {
                $order = wc_get_order($orderId);
                if (!$order instanceof WC_Order) {
                    return;
                }
                $order->read_meta_data(true);
                $stored   = $order->get_meta(self::DELIVERY_META_KEY, true);
                $stored   = is_array($stored) ? $stored : [];
                $filename = basename($filename);
                $channels = $stored[$filename] ?? [];
                $channels = is_array($channels) ? $channels : [];
                $tokens   = array_column(oyiso_get_enabled_telegram_screenshot_channels(), 'token');
                $channels[$channelId] = [
                    'hash'    => $hash,
                    'state'   => $state,
                    'updated' => time(),
                    'message' => sanitize_text_field(self::redactMessage($message, $tokens)),
                ];
                $stored[$filename] = $channels;
                $order->update_meta_data(self::DELIVERY_META_KEY, $stored);
                $order->save_meta_data();
            } catch (Throwable $exception) {
                self::logError(sprintf('订单 %d 的 Telegram 通知状态保存失败：%s', $orderId, $exception->getMessage()));
            }
        }

        /**
         * @return array{counts: array<string, int>, total: int, details: list<string>}
         */
        public static function getArchiveChannelSummary(WC_Order $order, string $imagePath, string $hash): array {
            $sentHashes = self::getSentHashes($order);
            $stored     = $order->get_meta(self::DELIVERY_META_KEY, true);
            $stored     = is_array($stored) ? $stored : [];
            $stored     = $stored[basename($imagePath)] ?? [];
            $stored     = is_array($stored) ? $stored : [];

            $enabledChannels = oyiso_get_enabled_telegram_screenshot_channels();
            $channelList     = [];
            foreach ($enabledChannels as $index => $channel) {
                $channelList[$channel['channel_id']] = $channel['name'] ?: sprintf('Telegram 渠道 %d', $index + 1);
            }
            if ([] === $channelList) {
                $historicalIds = array_keys(array_filter($sentHashes, static fn(string $value): bool => hash_equals($hash, $value)));
                foreach ($stored as $channelId => $delivery) {
                    if (is_string($channelId) && is_array($delivery) && ($delivery['hash'] ?? '') === $hash && ($delivery['state'] ?? '') === 'sent') {
                        $historicalIds[] = $channelId;
                    }
                }
                foreach (array_values(array_unique($historicalIds)) as $index => $channelId) {
                    $channelList[$channelId] = sprintf('Telegram 渠道 %d', $index + 1);
                }
            }

            $counts  = ['sent' => 0, 'failed' => 0, 'queued' => 0, 'sending' => 0, 'retrying' => 0, 'unknown' => 0];
            $details = [];
            $labels  = ['sent' => '已通知', 'failed' => '通知失败', 'queued' => '待通知', 'sending' => '通知中', 'retrying' => '重试中', 'unknown' => '状态未知'];
            foreach ($channelList as $channelId => $channelName) {
                $delivery = $stored[$channelId] ?? null;
                $delivery = is_array($delivery) ? $delivery : [];
                $matches  = ($delivery['hash'] ?? '') === $hash;
                $state    = $matches && is_string($delivery['state'] ?? null) ? $delivery['state'] : 'unknown';
                if ('sending' === $state && (!is_int($delivery['updated'] ?? null) || $delivery['updated'] < time() - 300)) {
                    $state = 'unknown';
                }
                if (isset($sentHashes[$channelId]) && hash_equals($hash, $sentHashes[$channelId])) {
                    $state = 'sent';
                } elseif (!isset($counts[$state])) {
                    $state = 'unknown';
                }
                ++$counts[$state];
                $error     = $matches && is_string($delivery['message'] ?? null) ? $delivery['message'] : '';
                $details[] = sprintf('Telegram（%s）：%s%s', $channelName, $labels[$state], '' !== $error ? '（' . $error . '）' : '');
            }

            return [
                'counts'  => $counts,
                'total'   => count($channelList),
                'details' => $details,
            ];
        }

        /**
         * @return array<string, string>
         */
        private static function getSentHashes(WC_Order $order): array {
            $stored = $order->get_meta(self::SENT_META_KEY, true);
            $hashes = [];
            if (is_array($stored)) {
                foreach ($stored as $channelId => $sentHash) {
                    if (is_string($channelId) && is_string($sentHash)) {
                        $hashes[$channelId] = $sentHash;
                    }
                }
            }
            return $hashes;
        }

        private static function validateImagePath(string $imagePath): string {
            $realPath          = realpath($imagePath);
            $storagePath       = realpath(Oyiso_New_Order_Email_Html_Archive::getStorageDirectory());
            $normalizedPath    = false !== $realPath ? wp_normalize_path($realPath) : '';
            $normalizedStorage = false !== $storagePath ? trailingslashit(wp_normalize_path($storagePath)) : '';

            if (
                '' === $normalizedPath
                || '' === $normalizedStorage
                || !str_starts_with($normalizedPath, $normalizedStorage)
                || !is_readable($normalizedPath)
            ) {
                throw new RuntimeException('订单截图不存在、不可读或不属于当前站点目录。');
            }

            $size = filesize($normalizedPath);
            if (false === $size || $size <= 0 || $size > self::MAX_DOCUMENT_BYTES + 65536) {
                throw new RuntimeException('订单截图为空或超过 Telegram 大小限制。');
            }

            return $normalizedPath;
        }

        private static function detectImageMime(string $contents): string {
            if (str_starts_with($contents, "\x89PNG\r\n\x1a\n")) {
                return 'image/png';
            }
            if (str_starts_with($contents, "\xff\xd8\xff")) {
                return 'image/jpeg';
            }
            return '';
        }

        private static function sendImage(
            string $contents,
            string $mime,
            string $filename,
            string $caption,
            string $token,
            string $chatId,
            string $mode
        ): void {
            try {
                self::postMultipartFile(
                    'document' === $mode ? 'sendDocument' : 'sendPhoto',
                    'document' === $mode ? 'document' : 'photo',
                    $contents,
                    $mime,
                    $filename,
                    $caption,
                    $token,
                    $chatId
                );
            } catch (RuntimeException $exception) {
                if (
                    'photo' === $mode
                    && !($exception instanceof Oyiso_Telegram_Retryable_Exception)
                    && self::isPhotoDimensionError($exception->getMessage())
                ) {
                    // Long order screenshots can exceed Telegram sendPhoto aspect/dimension caps; fall back to lossless document.
                    self::postMultipartFile('sendDocument', 'document', $contents, $mime, $filename, $caption, $token, $chatId);
                    return;
                }
                throw $exception;
            }
        }

        private static function isPhotoDimensionError(string $message): bool {
            $lower = strtolower($message);
            return str_contains($lower, 'photo_invalid_dimensions')
                || str_contains($lower, 'photo_save_file_invalid')
                || str_contains($lower, 'image_process_failed');
        }

        private static function postMultipartFile(
            string $method,
            string $fileField,
            string $contents,
            string $mime,
            string $filename,
            string $caption,
            string $token,
            string $chatId
        ): void {
            $boundary = 'OyisoTgBoundary' . bin2hex(random_bytes(12));
            $safeName = (string) preg_replace('/[^A-Za-z0-9._#-]+/', '-', basename($filename));
            if ('' === $safeName) {
                $safeName = 'image/png' === $mime ? 'order-screenshot.png' : 'order-screenshot.jpg';
            }

            $fields = [
                'chat_id' => $chatId,
                'caption' => $caption,
            ];

            $body = '';
            foreach ($fields as $name => $value) {
                $body .= "--{$boundary}\r\n";
                $body .= "Content-Disposition: form-data; name=\"{$name}\"\r\n\r\n";
                $body .= "{$value}\r\n";
            }
            $body .= "--{$boundary}\r\n";
            $body .= "Content-Disposition: form-data; name=\"{$fileField}\"; filename=\"{$safeName}\"\r\n";
            $body .= "Content-Type: {$mime}\r\n\r\n";
            $body .= $contents . "\r\n";
            $body .= "--{$boundary}--\r\n";

            $response = wp_remote_post(self::API_BASE . rawurlencode($token) . '/' . $method, [
                'timeout'     => 45,
                'redirection' => 0,
                'headers'     => [
                    'Accept'       => 'application/json',
                    'Content-Type' => 'multipart/form-data; boundary=' . $boundary,
                ],
                'body'        => $body,
                'data_format' => 'body',
            ]);

            self::assertTelegramResponse($response);
        }

        private static function sendText(string $message, string $token, string $chatId): void {
            $response = wp_remote_post(self::API_BASE . rawurlencode($token) . '/sendMessage', [
                'timeout'     => 15,
                'redirection' => 0,
                'body'        => [
                    'chat_id'                  => $chatId,
                    'text'                     => $message,
                    'disable_web_page_preview' => true,
                ],
            ]);

            self::assertTelegramResponse($response);
        }

        /** @param array<string, mixed>|WP_Error $response */
        private static function assertTelegramResponse(array|WP_Error $response): void {
            if (is_wp_error($response)) {
                throw new Oyiso_Telegram_Retryable_Exception('调用 Telegram 接口失败：' . $response->get_error_message());
            }

            $statusCode  = (int) wp_remote_retrieve_response_code($response);
            $rawBody     = wp_remote_retrieve_body($response);
            $decoded     = json_decode($rawBody, true);
            $description = is_array($decoded) && is_string($decoded['description'] ?? null)
                ? sanitize_text_field($decoded['description'])
                : '';

            if ($statusCode < 200 || $statusCode >= 300) {
                $detail = '' !== $description ? $description : sprintf('HTTP %d', $statusCode);
                if (429 === $statusCode || $statusCode >= 500) {
                    throw new Oyiso_Telegram_Retryable_Exception('Telegram 接口返回 ' . $detail);
                }
                throw new RuntimeException('Telegram 接口返回 ' . $detail);
            }

            if (!is_array($decoded) || !array_key_exists('ok', $decoded)) {
                throw new Oyiso_Telegram_Retryable_Exception('Telegram 接口返回了无效响应。');
            }

            if (empty($decoded['ok'])) {
                $errorCode = is_int($decoded['error_code'] ?? null) ? $decoded['error_code'] : 0;
                $detail    = '' !== $description ? $description : '未知错误';
                if (429 === $errorCode || $errorCode >= 500) {
                    throw new Oyiso_Telegram_Retryable_Exception('Telegram 错误：' . $detail);
                }
                throw new RuntimeException('Telegram 错误：' . $detail);
            }
        }

        /** @param list<string> $secrets */
        private static function redactMessage(string $message, array $secrets): string {
            $clean = array_values(array_filter($secrets, static fn(string $secret): bool => '' !== $secret));
            if (class_exists('Oyiso_Secrets')) {
                return Oyiso_Secrets::redactString($message, $clean);
            }
            if ([] === $clean) {
                return $message;
            }
            $needles = [];
            foreach ($clean as $secret) {
                $needles[] = $secret;
                $encoded = rawurlencode($secret);
                if ($encoded !== $secret) {
                    $needles[] = $encoded;
                }
            }
            return str_replace($needles, '[已隐藏]', $message);
        }

        private static function logInfo(string $message): void {
            if (function_exists('wc_get_logger')) {
                wc_get_logger()->info($message, ['source' => self::LOG_SOURCE]);
            }
        }

        private static function logError(string $message): void {
            if (function_exists('wc_get_logger')) {
                wc_get_logger()->error($message, ['source' => self::LOG_SOURCE]);
                return;
            }
            error_log('[Oyiso Telegram Screenshot] ' . $message);
        }
    }
}

add_action('plugins_loaded', [Oyiso_Telegram_Order_Image_Forwarder::class, 'register'], 20);
