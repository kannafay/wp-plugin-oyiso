<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_Order_Image_Multi_Forwarder', false)) {
    final class Oyiso_Order_Image_Multi_Forwarder
    {
        private const WECOM_WEBHOOK_URL = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=';
        private const TG_API_BASE = 'https://api.telegram.org/bot';
        private const WECOM_MAX_BYTES = 2097152;
        private const TG_MAX_PHOTO_BYTES = 10485760;
        private const TG_MAX_DOCUMENT_BYTES = 20971520;

        /** @var array<string, bool> */
        private static array $handledKeys = [];

        public static function isHandled(string $imagePath, int $orderId): bool
        {
            return !empty(self::$handledKeys[self::handleKey($imagePath, $orderId)]);
        }

        public static function clearHandled(string $imagePath, int $orderId): void
        {
            unset(self::$handledKeys[self::handleKey($imagePath, $orderId)]);
        }

        private static function handleKey(string $imagePath, int $orderId): string
        {
            $real = realpath($imagePath);
            $norm = false !== $real ? wp_normalize_path($real) : wp_normalize_path($imagePath);
            return $orderId . '|' . $norm;
        }

        /**
         * Concurrently delivers a rendered order screenshot across all enabled WeCom webhooks
         * and Telegram screenshot channels using WordPress Requests (`curl_multi`).
         *
         * Returns `true` when concurrent dispatch handled delivery (callers should skip serial runs),
         * or `false` when single-channel / mocked-HTTP fallback should handle delivery instead.
         */
        public static function dispatch(string $imagePath, string $htmlPath, int $orderId, bool $force = false): bool
        {
            unset($htmlPath);

            if (
                $orderId <= 0
                || !oyiso_is_wc_order_screenshot_forwarding_enabled()
                || !class_exists(\WpOrg\Requests\Requests::class)
                || (function_exists('has_filter') && has_filter('pre_http_request'))
                || !(bool) apply_filters('oyiso_order_image_concurrent', true)
            ) {
                return false;
            }

            $wecomKeys = function_exists('oyiso_get_enabled_wecom_webhook_keys')
                ? oyiso_get_enabled_wecom_webhook_keys()
                : [];
            $tgChannels = function_exists('oyiso_get_enabled_telegram_screenshot_channels')
                ? oyiso_get_enabled_telegram_screenshot_channels()
                : [];

            // Only engage concurrent multi-transport when 2+ channels are enabled.
            if (count($wecomKeys) + count($tgChannels) <= 1) {
                return false;
            }

            $realPath = realpath($imagePath);
            $storagePath = realpath(Oyiso_New_Order_Email_Html_Archive::getStorageDirectory());
            $normalizedPath = false !== $realPath ? wp_normalize_path($realPath) : '';
            $normalizedStorage = false !== $storagePath ? trailingslashit(wp_normalize_path($storagePath)) : '';
            if (
                '' === $normalizedPath
                || '' === $normalizedStorage
                || !str_starts_with($normalizedPath, $normalizedStorage)
                || !is_readable($normalizedPath)
            ) {
                return false;
            }

            $order = wc_get_order($orderId);
            if (!$order instanceof WC_Order) {
                return false;
            }

            try {
                $contents = Oyiso_Private_Files::read($normalizedPath);
            } catch (Throwable $exception) {
                return false;
            }

            $mime = self::detectImageMime($contents);
            if ('' === $contents || '' === $mime) {
                return false;
            }

            $fileHash = md5($contents);
            $filename = basename($normalizedPath);
            $siteId = function_exists('get_current_blog_id') ? (int) get_current_blog_id() : 1;

            $wecomResult = ['sent' => 0, 'skipped' => 0, 'failed' => 0, 'errors' => [], 'retryable' => false];
            $tgResult    = ['sent' => 0, 'skipped' => 0, 'failed' => 0, 'errors' => [], 'retryable' => false];

            $wecomSentHashes = class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)
                ? Oyiso_WeCom_Order_Image_Forwarder::getStoredSentHashes($order, $fileHash)
                : [];
            $tgSentHashes = class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)
                ? Oyiso_Telegram_Order_Image_Forwarder::getStoredSentHashes($order)
                : [];

            $caption = sprintf(
                '订单 #%s 截图 · %s',
                $order->get_order_number(),
                wp_specialchars_decode((string) get_bloginfo('name'), ENT_QUOTES)
            );

            $targets = [];

            // 1. Prepare WeCom image upload targets
            if ($wecomKeys !== [] && class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)) {
                $wecomTooLarge = strlen($contents) > self::WECOM_MAX_BYTES;
                $wecomJson = $wecomTooLarge ? false : wp_json_encode([
                    'msgtype' => 'image',
                    'image'   => [
                        'base64' => base64_encode($contents),
                        'md5'    => $fileHash,
                    ],
                ], JSON_UNESCAPED_UNICODE);

                foreach ($wecomKeys as $index => $key) {
                    $channelId = Oyiso_WeCom_Order_Image_Forwarder::getChannelId($key);
                    if (!$force && isset($wecomSentHashes[$channelId]) && hash_equals($wecomSentHashes[$channelId], $fileHash)) {
                        ++$wecomResult['skipped'];
                        continue;
                    }
                    if ($wecomTooLarge || !is_string($wecomJson)) {
                        $err = $wecomTooLarge ? '订单截图超过企业微信2MB限制。' : '无法生成企业微信请求内容。';
                        Oyiso_WeCom_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'failed', $err);
                        ++$wecomResult['failed'];
                        $wecomResult['errors'][] = sprintf('渠道 %d：%s', $index + 1, $err);
                        continue;
                    }

                    $recoveryArgs = [$siteId, $orderId, $filename, $fileHash, $channelId, 2];
                    $recoverySaved = false;
                    if (!$force && class_exists('Oyiso_WeCom_Order_Image_Delivery', false)) {
                        $recoverySaved = Oyiso_WeCom_Order_Image_Delivery::scheduleRecovery($recoveryArgs);
                    }
                    Oyiso_WeCom_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sending');

                    $targets[] = [
                        'provider'       => 'wecom',
                        'index'          => $index,
                        'name'           => sprintf('渠道 %d', $index + 1),
                        'channel_id'     => $channelId,
                        'secret'         => $key,
                        'recovery_args'  => $recoveryArgs,
                        'recovery_saved' => $recoverySaved,
                        'url'            => self::WECOM_WEBHOOK_URL . rawurlencode($key),
                        'headers'        => [
                            'Accept'       => 'application/json',
                            'Content-Type' => 'application/json; charset=UTF-8',
                        ],
                        'data'           => $wecomJson,
                        'timeout'        => 30,
                    ];
                }
            }

            // 2. Prepare Telegram screenshot upload targets
            if ($tgChannels !== [] && class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)) {
                $tgTooLarge = strlen($contents) > self::TG_MAX_DOCUMENT_BYTES;
                foreach ($tgChannels as $index => $channel) {
                    $channelId = $channel['channel_id'];
                    if (!$force && isset($tgSentHashes[$channelId]) && hash_equals($tgSentHashes[$channelId], $fileHash)) {
                        ++$tgResult['skipped'];
                        continue;
                    }
                    if ($tgTooLarge) {
                        $err = '订单截图超过 Telegram 大小限制。';
                        Oyiso_Telegram_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'failed', $err);
                        ++$tgResult['failed'];
                        $tgResult['errors'][] = sprintf('Telegram 渠道 %d：%s', $index + 1, $err);
                        continue;
                    }

                    $mode = $channel['send_mode'];
                    if ('photo' === $mode && strlen($contents) > self::TG_MAX_PHOTO_BYTES) {
                        $mode = 'document';
                    }
                    $method = 'document' === $mode ? 'sendDocument' : 'sendPhoto';
                    $fileField = 'document' === $mode ? 'document' : 'photo';
                    $multipart = self::buildTelegramMultipart($fileField, $contents, $mime, $filename, $caption, $channel['chat_id']);

                    $recoveryArgs = [$siteId, $orderId, $filename, $fileHash, $channelId, 2];
                    $recoverySaved = false;
                    if (!$force && class_exists('Oyiso_Telegram_Order_Image_Delivery', false)) {
                        $recoverySaved = Oyiso_Telegram_Order_Image_Delivery::scheduleRecovery($recoveryArgs);
                    }
                    Oyiso_Telegram_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sending');

                    $targets[] = [
                        'provider'       => 'telegram',
                        'index'          => $index,
                        'name'           => $channel['name'],
                        'channel_id'     => $channelId,
                        'secret'         => $channel['token'],
                        'chat_id'        => $channel['chat_id'],
                        'mode'           => $mode,
                        'recovery_args'  => $recoveryArgs,
                        'recovery_saved' => $recoverySaved,
                        'url'            => self::TG_API_BASE . rawurlencode($channel['token']) . '/' . $method,
                        'headers'        => [
                            'Accept'       => 'application/json',
                            'Content-Type' => 'multipart/form-data; boundary=' . $multipart['boundary'],
                        ],
                        'data'           => $multipart['body'],
                        'timeout'        => 45,
                    ];
                }
            }

            if ($targets === []) {
                if (class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)) {
                    Oyiso_WeCom_Order_Image_Forwarder::setLastResult($wecomResult);
                }
                if (class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)) {
                    Oyiso_Telegram_Order_Image_Forwarder::setLastResult($tgResult);
                }
                self::$handledKeys[self::handleKey($normalizedPath, $orderId)] = true;
                return true;
            }

            // 3. Fire all WeCom & Telegram screenshot uploads in parallel!
            $verify = defined('ABSPATH') && defined('WPINC') && is_readable(ABSPATH . WPINC . '/certificates/ca-bundle.crt')
                ? ABSPATH . WPINC . '/certificates/ca-bundle.crt'
                : true;
            $baseOptions = [
                'timeout'          => 45,
                'connect_timeout'  => 10,
                'follow_redirects' => false,
                'verify'           => $verify,
            ];
            $proxy = class_exists('WP_HTTP_Proxy') ? new WP_HTTP_Proxy() : null;

            $requests = [];
            foreach ($targets as $idx => $target) {
                $reqOptions = $baseOptions;
                $reqOptions['timeout'] = $target['timeout'];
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
                    'type'    => 'POST',
                    'options' => $reqOptions,
                ];
            }

            try {
                $responses = \WpOrg\Requests\Requests::request_multiple($requests, $baseOptions);
            } catch (Throwable $exception) {
                $responses = array_fill(0, count($targets), $exception);
            }

            $evaluated = self::evaluateResponses($targets, $responses);

            // 4. Handle Telegram sendPhoto dimension fallback as lossless sendDocument (concurrently if multiple)
            $docFallbackIndices = [];
            $docRequests = [];
            foreach ($evaluated as $idx => $outcome) {
                $target = $targets[$idx];
                if (
                    !$outcome['ok']
                    && $target['provider'] === 'telegram'
                    && ($target['mode'] ?? '') === 'photo'
                    && !$outcome['retryable']
                    && self::isTelegramPhotoDimensionError($outcome['error'])
                ) {
                    $multipart = self::buildTelegramMultipart('document', $contents, $mime, $filename, $caption, $target['chat_id']);
                    $docUrl = self::TG_API_BASE . rawurlencode($target['secret']) . '/sendDocument';
                    $reqOptions = $baseOptions;
                    if ($proxy !== null && $proxy->is_enabled() && $proxy->send_through_proxy($docUrl)) {
                        $reqProxy = new \WpOrg\Requests\Proxy\Http($proxy->host() . ':' . $proxy->port());
                        if ($proxy->use_authentication()) {
                            $reqProxy->use_authentication = true;
                            $reqProxy->user = $proxy->username();
                            $reqProxy->pass = $proxy->password();
                        }
                        $reqOptions['proxy'] = $reqProxy;
                    }
                    $docFallbackIndices[] = $idx;
                    $docRequests[$idx] = [
                        'url'     => $docUrl,
                        'headers' => [
                            'Accept'       => 'application/json',
                            'Content-Type' => 'multipart/form-data; boundary=' . $multipart['boundary'],
                        ],
                        'data'    => $multipart['body'],
                        'type'    => 'POST',
                        'options' => $reqOptions,
                    ];
                }
            }
            if ($docRequests !== []) {
                try {
                    $docResponses = \WpOrg\Requests\Requests::request_multiple($docRequests, $baseOptions);
                } catch (Throwable $exception) {
                    $docResponses = [];
                    foreach ($docFallbackIndices as $idx) {
                        $docResponses[$idx] = $exception;
                    }
                }
                $docTargets = [];
                foreach ($docFallbackIndices as $idx) {
                    $docTargets[$idx] = $targets[$idx];
                }
                $docEvaluated = self::evaluateResponses($docTargets, $docResponses);
                foreach ($docEvaluated as $idx => $outcome) {
                    $evaluated[$idx] = $outcome;
                }
            }

            // 5. Persist receipts, states, logs, and cancel/retain recovery jobs per channel
            $wecomSentDirty = false;
            $tgSentDirty = false;
            foreach ($evaluated as $idx => $outcome) {
                $target = $targets[$idx];
                $channelId = $target['channel_id'];
                if ($target['provider'] === 'wecom') {
                    if ($outcome['ok']) {
                        ++$wecomResult['sent'];
                        $wecomSentHashes[$channelId] = $fileHash;
                        $wecomSentDirty = true;
                        Oyiso_WeCom_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sent');
                        if ($target['recovery_saved'] && class_exists('Oyiso_WeCom_Order_Image_Delivery', false)) {
                            Oyiso_WeCom_Order_Image_Delivery::cancelRecovery($target['recovery_args']);
                        }
                        self::log('info', 'oyiso-wecom', sprintf('订单 %d 的邮件截图已发送到企业微信渠道 %d。', $orderId, $target['index'] + 1));
                    } else {
                        ++$wecomResult['failed'];
                        $wecomResult['retryable'] = $wecomResult['retryable'] || $outcome['retryable'];
                        $wecomResult['errors'][] = sprintf('渠道 %d：%s', $target['index'] + 1, $outcome['error']);
                        $state = ($outcome['retryable'] && $target['recovery_saved']) ? 'retrying' : 'failed';
                        Oyiso_WeCom_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, $state, $outcome['error']);
                        if (!$outcome['retryable'] && $target['recovery_saved'] && class_exists('Oyiso_WeCom_Order_Image_Delivery', false)) {
                            Oyiso_WeCom_Order_Image_Delivery::cancelRecovery($target['recovery_args']);
                        }
                        self::log('error', 'oyiso-wecom', sprintf('订单 %d 的邮件截图发送到企业微信渠道 %d 失败：%s', $orderId, $target['index'] + 1, $outcome['error']));
                    }
                } else {
                    if ($outcome['ok']) {
                        ++$tgResult['sent'];
                        $tgSentHashes[$channelId] = $fileHash;
                        $tgSentDirty = true;
                        Oyiso_Telegram_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, 'sent');
                        if ($target['recovery_saved'] && class_exists('Oyiso_Telegram_Order_Image_Delivery', false)) {
                            Oyiso_Telegram_Order_Image_Delivery::cancelRecovery($target['recovery_args']);
                        }
                        self::log('info', 'oyiso-telegram-screenshot', sprintf('订单 %d 的邮件截图已发送到 Telegram 渠道 %d（%s）。', $orderId, $target['index'] + 1, $target['name']));
                    } else {
                        ++$tgResult['failed'];
                        $tgResult['retryable'] = $tgResult['retryable'] || $outcome['retryable'];
                        $tgResult['errors'][] = sprintf('Telegram 渠道 %d：%s', $target['index'] + 1, $outcome['error']);
                        $state = ($outcome['retryable'] && $target['recovery_saved']) ? 'retrying' : 'failed';
                        Oyiso_Telegram_Order_Image_Forwarder::recordDeliveryState($orderId, $filename, $fileHash, $channelId, $state, $outcome['error']);
                        if (!$outcome['retryable'] && $target['recovery_saved'] && class_exists('Oyiso_Telegram_Order_Image_Delivery', false)) {
                            Oyiso_Telegram_Order_Image_Delivery::cancelRecovery($target['recovery_args']);
                        }
                        self::log('error', 'oyiso-telegram-screenshot', sprintf('订单 %d 的邮件截图发送到 Telegram 渠道 %d 失败：%s', $orderId, $target['index'] + 1, $outcome['error']));
                    }
                }
            }

            if ($wecomSentDirty || $tgSentDirty) {
                try {
                    $order->read_meta_data(true);
                    if ($wecomSentDirty && class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)) {
                        Oyiso_WeCom_Order_Image_Forwarder::saveStoredSentHashes($order, $wecomSentHashes);
                    }
                    if ($tgSentDirty && class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)) {
                        Oyiso_Telegram_Order_Image_Forwarder::saveStoredSentHashes($order, $tgSentHashes);
                    }
                } catch (Throwable $exception) {
                    self::log('error', 'oyiso-wecom', sprintf('订单 %d 的并发截图发送状态保存失败：%s', $orderId, $exception->getMessage()));
                }
            }

            if (class_exists('Oyiso_WeCom_Order_Image_Forwarder', false)) {
                Oyiso_WeCom_Order_Image_Forwarder::setLastResult($wecomResult);
            }
            if (class_exists('Oyiso_Telegram_Order_Image_Forwarder', false)) {
                Oyiso_Telegram_Order_Image_Forwarder::setLastResult($tgResult);
            }

            self::$handledKeys[self::handleKey($normalizedPath, $orderId)] = true;
            return true;
        }

        /**
         * Evaluates per-target responses from `Requests::request_multiple()` for WeCom & Telegram screenshot uploads.
         *
         * @param array<int|string, array<string, mixed>> $targets
         * @param array<int|string, mixed>                $responses
         * @return array<int|string, array{ok: bool, retryable: bool, error: string}>
         */
        public static function evaluateResponses(array $targets, array $responses): array
        {
            $outcomes = [];
            foreach ($targets as $idx => $target) {
                $provider = (string) ($target['provider'] ?? '');
                $secret = (string) ($target['secret'] ?? '');
                $resp = $responses[$idx] ?? null;

                if ($resp instanceof Throwable) {
                    $rawErr = ($provider === 'telegram' ? '调用 Telegram 接口失败：' : '调用企业微信接口失败：') . $resp->getMessage();
                    $outcomes[$idx] = [
                        'ok'        => false,
                        'retryable' => true,
                        'error'     => self::redact($rawErr, $secret),
                    ];
                    continue;
                }

                $statusCode = is_object($resp) && isset($resp->status_code) ? (int) $resp->status_code : 0;
                $body = is_object($resp) && isset($resp->body) && is_string($resp->body) ? $resp->body : '';
                $decoded = json_decode($body, true);

                if ($provider === 'wecom') {
                    if ($statusCode < 200 || $statusCode >= 300) {
                        $outcomes[$idx] = [
                            'ok'        => false,
                            'retryable' => 429 === $statusCode || $statusCode >= 500 || 0 === $statusCode,
                            'error'     => sprintf('企业微信接口返回HTTP %d。', $statusCode),
                        ];
                        continue;
                    }
                    if (!is_array($decoded) || !isset($decoded['errcode']) || !is_int($decoded['errcode'])) {
                        $outcomes[$idx] = [
                            'ok'        => false,
                            'retryable' => true,
                            'error'     => '企业微信接口未返回有效的发送状态。',
                        ];
                        continue;
                    }
                    $code = $decoded['errcode'];
                    if (0 === $code) {
                        $outcomes[$idx] = ['ok' => true, 'retryable' => false, 'error' => ''];
                        continue;
                    }
                    $errMsg = isset($decoded['errmsg']) && is_string($decoded['errmsg'])
                        ? sanitize_text_field($decoded['errmsg'])
                        : '未知错误';
                    $outcomes[$idx] = [
                        'ok'        => false,
                        'retryable' => in_array($code, [-1, 45009], true),
                        'error'     => self::redact(sprintf('企业微信接口错误 %d：%s', $code, $errMsg), $secret),
                    ];
                    continue;
                }

                // Telegram target
                $description = is_array($decoded) && is_string($decoded['description'] ?? null)
                    ? sanitize_text_field($decoded['description'])
                    : '';
                if ($statusCode < 200 || $statusCode >= 300) {
                    $detail = '' !== $description ? $description : sprintf('HTTP %d', $statusCode);
                    $outcomes[$idx] = [
                        'ok'        => false,
                        'retryable' => 429 === $statusCode || $statusCode >= 500 || 0 === $statusCode,
                        'error'     => self::redact('Telegram 接口返回 ' . $detail, $secret),
                    ];
                    continue;
                }
                if (!is_array($decoded) || !array_key_exists('ok', $decoded)) {
                    $outcomes[$idx] = [
                        'ok'        => false,
                        'retryable' => true,
                        'error'     => 'Telegram 接口返回了无效响应。',
                    ];
                    continue;
                }
                if (!empty($decoded['ok'])) {
                    $outcomes[$idx] = ['ok' => true, 'retryable' => false, 'error' => ''];
                    continue;
                }
                $errorCode = is_int($decoded['error_code'] ?? null) ? $decoded['error_code'] : 0;
                $detail = '' !== $description ? $description : '未知错误';
                $outcomes[$idx] = [
                    'ok'        => false,
                    'retryable' => 429 === $errorCode || $errorCode >= 500,
                    'error'     => self::redact('Telegram 错误：' . $detail, $secret),
                ];
            }

            return $outcomes;
        }

        public static function isTelegramPhotoDimensionError(string $message): bool
        {
            $lower = strtolower($message);
            return str_contains($lower, 'photo_invalid_dimensions')
                || str_contains($lower, 'photo_save_file_invalid')
                || str_contains($lower, 'image_process_failed');
        }

        private static function detectImageMime(string $contents): string
        {
            if (str_starts_with($contents, "\x89PNG\r\n\x1a\n")) {
                return 'image/png';
            }
            if (str_starts_with($contents, "\xff\xd8\xff")) {
                return 'image/jpeg';
            }
            return '';
        }

        /** @return array{boundary: string, body: string} */
        private static function buildTelegramMultipart(
            string $fileField,
            string $contents,
            string $mime,
            string $filename,
            string $caption,
            string $chatId
        ): array {
            $boundary = 'OyisoTgBoundary' . bin2hex(random_bytes(12));
            $safeName = (string) preg_replace('/[^A-Za-z0-9._#-]+/', '-', basename($filename));
            if ('' === $safeName) {
                $safeName = 'image/png' === $mime ? 'order-screenshot.png' : 'order-screenshot.jpg';
            }

            $body = '';
            foreach (['chat_id' => $chatId, 'caption' => $caption] as $name => $value) {
                $body .= "--{$boundary}\r\n";
                $body .= "Content-Disposition: form-data; name=\"{$name}\"\r\n\r\n";
                $body .= "{$value}\r\n";
            }
            $body .= "--{$boundary}\r\n";
            $body .= "Content-Disposition: form-data; name=\"{$fileField}\"; filename=\"{$safeName}\"\r\n";
            $body .= "Content-Type: {$mime}\r\n\r\n";
            $body .= $contents . "\r\n";
            $body .= "--{$boundary}--\r\n";

            return ['boundary' => $boundary, 'body' => $body];
        }

        private static function redact(string $message, string $secret): string
        {
            if (class_exists('Oyiso_Secrets')) {
                return Oyiso_Secrets::redactString($message, $secret !== '' ? [$secret] : []);
            }
            return $secret !== '' ? str_replace([$secret, rawurlencode($secret)], '[已隐藏]', $message) : $message;
        }

        private static function log(string $level, string $source, string $message): void
        {
            if (function_exists('wc_get_logger')) {
                wc_get_logger()->log($level, $message, ['source' => $source]);
                return;
            }
            error_log("[{$source}] {$message}");
        }
    }
}
