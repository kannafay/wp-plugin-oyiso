<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_New_Order_Email_Image_Renderer', false)) {
    final class Oyiso_New_Order_Email_Image_Renderer {
        private const API_URL = 'https://render.neogopay.com/api/convert/file?responseMode=json';

        private const API_ORIGIN = 'https://render.neogopay.com';

        private const ASYNC_RENDER_HOOK = 'oyiso_order_email_render_async';

        public const AJAX_DISPATCH_ACTION = 'oyiso_render_order_email_dispatch';

        private const LOOPBACK_TRANSIENT_PREFIX = 'oyiso_render_job_';

        private const LOOPBACK_CLAIM_PREFIX = 'oyiso_render_claim_';

        private const LEGACY_ASYNC_HOOK = 'oyiso_render_new_order_email_image';

        private const LEGACY_ACTIONS_REMOVED_OPTION = 'oyiso_order_email_render_actions_removed';

        private const API_KEY_OPTION = 'woo_new_order_email_render_api_key';

        private const FORMAT_OPTION = 'woo_new_order_email_image_format';

        private const LOG_SOURCE = 'oyiso-order-email-render';

        private const CHECK_NONCE_ACTION = 'oyiso_check_render_service';

        private const MAX_IMAGE_BYTES = 52428800;

        /**
         * @var array<string, int>
         */
        private static array $shutdownJobs = [];

        /** @var list<string> */
        private static array $loopbackJobIds = [];

        private static bool $shutdownHookRegistered = false;

        public static function register(): void {
            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets'], 25);
            add_action(
                'wp_ajax_oyiso_check_render_service',
                [self::class, 'handleServiceAvailabilityCheck']
            );
            add_action(
                'wp_ajax_oyiso_check_render_api_key',
                [self::class, 'handleApiKeyCheck']
            );
            if (is_admin()) {
                add_action('init', [self::class, 'removeLegacyScheduledActions'], 20);
            }

            if (!class_exists('WooCommerce')) {
                return;
            }

            add_action(self::ASYNC_RENDER_HOOK, [self::class, 'handleAsyncRender'], 10, 2);
            add_action('wp_ajax_' . self::AJAX_DISPATCH_ACTION, [self::class, 'handleAjaxDispatch']);
            add_action('wp_ajax_nopriv_' . self::AJAX_DISPATCH_ACTION, [self::class, 'handleAjaxDispatch']);
            add_action(
                'oyiso_new_order_email_html_archived',
                [self::class, 'queue'],
                10,
                2
            );
        }

        public static function enqueueAdminAssets(string $hook): void {
            if (!oyiso_is_settings_page_hook($hook)) {
                return;
            }

            $stylePath = __DIR__ . '/assets/render-service-check.css';

            wp_enqueue_style(
                'oyiso-render-service-check',
                plugins_url('assets/render-service-check.css', __FILE__),
                [],
                is_file($stylePath) ? (string) filemtime($stylePath) : null
            );
            wp_localize_script(
                'oyiso-settings',
                'oyisoRenderServiceCheck',
                [
                    'ajaxUrl' => admin_url('admin-ajax.php'),
                    'nonce'   => wp_create_nonce(self::CHECK_NONCE_ACTION),
                    'labels'  => [
                        'checking'   => '检测中…',
                        'error'      => '检测失败，请稍后重试。',
                        'keyMissing' => '请先填写渲染服务 Key。',
                    ],
                ]
            );
        }

        public static function handleServiceAvailabilityCheck(): void {
            self::verifyAdminCheckRequest();

            try {
                $result = self::requestAuthenticationProbe(null);

                if (401 !== $result['status']) {
                    throw new RuntimeException(
                        sprintf('服务认证响应异常（HTTP %d）。', $result['status'])
                    );
                }

                wp_send_json_success([
                    'message' => sprintf('渲染服务可用，响应时间 %d ms。', $result['duration_ms']),
                ]);
            } catch (Throwable $exception) {
                wp_send_json_error([
                    'message' => '渲染服务不可用：' . $exception->getMessage(),
                ], 502);
            }
        }

        public static function handleApiKeyCheck(): void {
            self::verifyAdminCheckRequest();

            $value  = $_POST['apiKey'] ?? '';
            $apiKey = is_string($value) ? trim(wp_unslash($value)) : '';
            if (class_exists('Oyiso_Secrets') && Oyiso_Secrets::isClearSentinel($apiKey)) {
                wp_send_json_error(['message' => '请先填写渲染服务 Key。'], 400);
            }
            if ('' === $apiKey) {
                $apiKey = self::getApiKey();
            }

            if ('' === $apiKey) {
                wp_send_json_error(['message' => '请先填写渲染服务 Key。'], 400);
            }

            if (strlen($apiKey) > 512 || preg_match('/[\r\n]/', $apiKey)) {
                wp_send_json_error(['message' => '渲染服务 Key 格式无效。'], 400);
            }

            try {
                $result = self::requestAuthenticationProbe($apiKey);

                if (401 === $result['status']) {
                    wp_send_json_error(['message' => '渲染服务 Key 不正确。'], 400);
                }

                if (400 !== $result['status']) {
                    throw new RuntimeException(
                        sprintf('服务认证响应异常（HTTP %d）。', $result['status'])
                    );
                }

                wp_send_json_success([
                    'message' => sprintf('密钥正确，认证已通过，响应时间 %d ms。', $result['duration_ms']),
                ]);
            } catch (Throwable $exception) {
                wp_send_json_error([
                    'message' => '密钥检测失败：' . $exception->getMessage(),
                ], 502);
            }
        }

        public static function queue(string $htmlPath, WC_Order $order): void {
            if (!self::isEnabled()) {
                return;
            }

            if ('' === self::getApiKey()) {
                self::logError(
                    sprintf(
                        '未配置渲染API Key，订单 %d 的图片渲染未执行。',
                        $order->get_id()
                    )
                );
                return;
            }

            $orderId = (int) $order->get_id();

            // Tier 1: PHP-FPM / LiteSpeed can flush the client response first, then render & forward immediately.
            $canFinishEarly = PHP_SAPI !== 'cli'
                && (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request'));
            if ($canFinishEarly && (bool) apply_filters('oyiso_order_email_use_fast_finish', true)) {
                self::$shutdownJobs[$htmlPath] = $orderId;
                self::registerShutdownHook();
                return;
            }

            // Tier 2: Non-FPM web requests fire an immediate non-blocking HMAC-signed loopback on shutdown,
            // backed by a delayed Action Scheduler safety net so checkout never waits and delivery never stalls 60s.
            $useLoopback = PHP_SAPI !== 'cli'
                && function_exists('admin_url')
                && function_exists('wp_remote_post')
                && (bool) apply_filters('oyiso_order_email_use_loopback', true);
            $useActionScheduler = function_exists('as_enqueue_async_action')
                && did_action('action_scheduler_init') > 0
                && (bool) apply_filters('oyiso_order_email_use_action_scheduler', true);

            if ($useLoopback) {
                $jobId = bin2hex(random_bytes(12));
                if (set_transient(self::LOOPBACK_TRANSIENT_PREFIX . $jobId, ['html_path' => $htmlPath, 'order_id' => $orderId], 2 * HOUR_IN_SECONDS)) {
                    self::$loopbackJobIds[] = $jobId;
                    self::registerShutdownHook();
                    if ($useActionScheduler && function_exists('as_schedule_single_action')) {
                        as_schedule_single_action(time() + 45, self::ASYNC_RENDER_HOOK, [$htmlPath, $orderId], 'oyiso');
                    }
                    return;
                }
            }

            if ($useActionScheduler) {
                $actionId = as_enqueue_async_action(self::ASYNC_RENDER_HOOK, [$htmlPath, $orderId], 'oyiso');
                if ($actionId > 0) {
                    return;
                }
            }

            self::$shutdownJobs[$htmlPath] = $orderId;
            self::registerShutdownHook();
        }

        private static function registerShutdownHook(): void {
            if (!self::$shutdownHookRegistered) {
                add_action('shutdown', [self::class, 'runShutdownJobs'], PHP_INT_MAX);
                self::$shutdownHookRegistered = true;
            }
        }

        public static function signJobId(string $jobId): string {
            $salt = function_exists('wp_salt') ? wp_salt('nonce') : (defined('NONCE_KEY') ? (string) NONCE_KEY : 'oyiso-render');
            return hash_hmac('sha256', 'oyiso_render_dispatch|' . $jobId, $salt);
        }

        public static function handleAjaxDispatch(): void {
            if (function_exists('ignore_user_abort')) {
                ignore_user_abort(true);
            }
            if (function_exists('set_time_limit')) {
                @set_time_limit(300);
            }
            if (function_exists('session_status') && PHP_SESSION_ACTIVE === session_status()) {
                session_write_close();
            }

            $jobId = isset($_POST['job_id']) && is_string($_POST['job_id']) ? trim(wp_unslash($_POST['job_id'])) : '';
            $sig   = isset($_POST['sig']) && is_string($_POST['sig']) ? trim(wp_unslash($_POST['sig'])) : '';
            if (!preg_match('/^[a-f0-9]{24}$/', $jobId) || $sig === '' || !hash_equals(self::signJobId($jobId), $sig)) {
                wp_send_json_error(['error' => 'invalid_signature'], 403);
            }

            self::runLoopbackJob($jobId);
            wp_send_json_success(['ok' => true]);
        }

        private static function runLoopbackJob(string $jobId): void {
            if (!preg_match('/^[a-f0-9]{24}$/', $jobId)) {
                return;
            }
            $claimKey = self::LOOPBACK_CLAIM_PREFIX . $jobId;
            if (!add_option($claimKey, time(), '', false)) {
                return;
            }
            try {
                $key = self::LOOPBACK_TRANSIENT_PREFIX . $jobId;
                $job = get_transient($key);
                delete_transient($key);
                if (!is_array($job)) {
                    return;
                }
                $htmlPath = is_string($job['html_path'] ?? null) ? $job['html_path'] : '';
                $orderId  = (int) ($job['order_id'] ?? 0);
                if ($htmlPath !== '' && $orderId > 0) {
                    $result = self::handle($htmlPath, $orderId);
                    if (!is_wp_error($result) && function_exists('as_unschedule_all_actions') && did_action('action_scheduler_init') > 0) {
                        as_unschedule_all_actions(self::ASYNC_RENDER_HOOK, [$htmlPath, $orderId], 'oyiso');
                    }
                }
            } finally {
                delete_option($claimKey);
            }
        }

        public static function handleAsyncRender(string $htmlPath, int $orderId): void {
            if ($htmlPath === '' || $orderId <= 0) {
                return;
            }
            self::handle($htmlPath, $orderId);
        }

        /**
         * Render queued order emails after WordPress has prepared its response.
         */
        public static function runShutdownJobs(): void {
            $jobs = self::$shutdownJobs;
            $loopbackIds = self::$loopbackJobIds;
            self::$shutdownJobs = [];
            self::$loopbackJobIds = [];

            if ([] === $jobs && [] === $loopbackIds) {
                return;
            }

            ignore_user_abort(true);

            if (function_exists('set_time_limit')) {
                set_time_limit(300);
            }

            if (
                function_exists('session_status')
                && PHP_SESSION_ACTIVE === session_status()
            ) {
                session_write_close();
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
                if (is_wp_error($response)) {
                    self::runLoopbackJob($jobId);
                }
            }

            foreach ($jobs as $htmlPath => $orderId) {
                self::handle($htmlPath, $orderId);
            }
        }

        public static function handle(string $htmlPath, int $orderId, bool $forceForward = false): string|WP_Error {
            if (!self::isEnabled()) {
                return new WP_Error('render_disabled', '请先启用订单截图转发，并保存至少一个有效的发送渠道。');
            }

            $lock = false;

            try {
                $apiKey = self::getApiKey();

                if ('' === $apiKey) {
                    throw new RuntimeException('未配置渲染API Key。');
                }

                $htmlPath = self::validateHtmlPath($htmlPath);
                $lock = fopen($htmlPath, 'rb');

                if (false === $lock) {
                    throw new RuntimeException('无法打开HTML归档文件。');
                }

                if (!flock($lock, LOCK_EX | LOCK_NB)) {
                    return new WP_Error('render_busy', '该归档正在截图或发送，请稍后刷新查看。');
                }

                // Read through the locked handle; Windows locks prevent a second handle from reading.
                $html = Oyiso_Private_Files::readStream($lock);
                if ('' === trim($html)) {
                    throw new RuntimeException('HTML归档文件为空或无法读取。');
                }

                $format   = self::getFormat();
                $result   = self::requestRender($htmlPath, $html, $format, $apiKey);
                $imageUrl = self::buildImageUrl($result['url'], $result['filename']);
                $imagePath = trailingslashit(dirname($htmlPath)) . $result['filename'];

                self::downloadImage($imageUrl, $imagePath, $format, $apiKey);

                self::logInfo(
                    sprintf(
                        '订单 %d 的邮件图片已保存：%s',
                        $orderId,
                        $imagePath
                    )
                );

                $concurrentHandled = class_exists('Oyiso_Order_Image_Multi_Forwarder', false)
                    && Oyiso_Order_Image_Multi_Forwarder::dispatch($imagePath, $htmlPath, $orderId, $forceForward);
                try {
                    /**
                     * Fires after a new-order email image has been rendered and saved.
                     *
                     * @param string $imagePath Absolute image file path.
                     * @param string $htmlPath  Absolute source HTML file path.
                     * @param int    $orderId   WooCommerce order ID.
                     * @param bool   $forceForward Whether to resend to previously successful channels.
                     */
                    do_action(
                        'oyiso_new_order_email_image_rendered',
                        $imagePath,
                        $htmlPath,
                        $orderId,
                        $forceForward
                    );
                } finally {
                    if ($concurrentHandled && class_exists('Oyiso_Order_Image_Multi_Forwarder', false)) {
                        Oyiso_Order_Image_Multi_Forwarder::clearHandled($imagePath, $orderId);
                    }
                }

                return $imagePath;
            } catch (Throwable $exception) {
                self::logError(
                    sprintf(
                        '订单 %d 的邮件图片渲染失败：%s',
                        $orderId,
                        $exception->getMessage()
                    )
                );

                return new WP_Error('render_failed', $exception->getMessage());
            } finally {
                if (is_resource($lock)) {
                    fclose($lock);
                }
            }
        }

        public static function removeLegacyScheduledActions(): void {
            if ('1' === get_option(self::LEGACY_ACTIONS_REMOVED_OPTION, '0')) {
                return;
            }

            if (function_exists('as_unschedule_all_actions')) {
                as_unschedule_all_actions(self::LEGACY_ASYNC_HOOK);
            }

            wp_clear_scheduled_hook(self::LEGACY_ASYNC_HOOK);
            update_option(self::LEGACY_ACTIONS_REMOVED_OPTION, '1', false);
        }

        private static function isEnabled(): bool {
            return oyiso_is_wc_order_screenshot_forwarding_enabled();
        }

        private static function getApiKey(): string {
            $options = self::getOptions();
            $apiKey  = $options[self::API_KEY_OPTION] ?? '';

            return is_string($apiKey) ? trim($apiKey) : '';
        }

        private static function getFormat(): string {
            $options = self::getOptions();
            $format  = $options[self::FORMAT_OPTION] ?? 'png';

            return is_string($format) && in_array($format, ['png', 'jpeg'], true)
                ? $format
                : 'png';
        }

        /**
         * @return array<string, mixed>
         */
        private static function getOptions(): array {
            $options = get_option('oyiso', []);

            return is_array($options) ? $options : [];
        }

        private static function verifyAdminCheckRequest(): void {
            check_ajax_referer(self::CHECK_NONCE_ACTION, 'nonce');

            if (!current_user_can('manage_options')) {
                wp_send_json_error(['message' => '无权限执行该操作。'], 403);
            }
        }

        /**
         * Probe the real API route without submitting an HTML file.
         *
         * A missing key must return 401. An accepted key reaches request validation
         * and returns 400 because the probe intentionally contains no files.
         *
         * @return array{status: int, duration_ms: int}
         */
        private static function requestAuthenticationProbe(?string $apiKey): array {
            $boundary = '----OyisoProbe' . wp_generate_password(16, false, false);
            $headers  = [
                'Accept'       => 'application/json',
                'Content-Type' => 'multipart/form-data; boundary=' . $boundary,
            ];

            if (is_string($apiKey) && '' !== $apiKey) {
                $headers['Authorization'] = 'Bearer ' . $apiKey;
            }

            $started  = microtime(true);
            $response = wp_remote_post(self::API_URL, [
                'timeout'             => 15,
                'redirection'         => 0,
                'headers'             => $headers,
                'body'                => '--' . $boundary . "--\r\n",
                'data_format'         => 'body',
                'limit_response_size' => 4096,
            ]);
            $duration = max(0, (int) round((microtime(true) - $started) * 1000));

            if (is_wp_error($response)) {
                throw new RuntimeException($response->get_error_message());
            }

            return [
                'status'      => (int) wp_remote_retrieve_response_code($response),
                'duration_ms' => $duration,
            ];
        }

        private static function validateHtmlPath(string $htmlPath): string {
            $realPath       = realpath($htmlPath);
            $storagePath    = realpath(Oyiso_New_Order_Email_Html_Archive::getStorageDirectory());
            $normalizedPath = false !== $realPath
                ? wp_normalize_path($realPath)
                : '';
            $normalizedStorage = false !== $storagePath
                ? trailingslashit(wp_normalize_path($storagePath))
                : '';

            if (
                '' === $normalizedPath
                || '' === $normalizedStorage
                || !str_starts_with($normalizedPath, $normalizedStorage)
                || 'html' !== strtolower((string) pathinfo($normalizedPath, PATHINFO_EXTENSION))
                || !is_readable($normalizedPath)
            ) {
                throw new RuntimeException('HTML归档文件不存在、不可读或不属于当前站点目录。');
            }

            return $normalizedPath;
        }

        /**
         * @return array{filename: string, url: string}
         */
        private static function requestRender(
            string $htmlPath,
            string $html,
            string $format,
            string $apiKey
        ): array {
            $boundary = '----OyisoBoundary' . wp_generate_password(24, false, false);
            $response = wp_remote_post(self::API_URL, [
                'timeout'     => 120,
                'redirection' => 0,
                'headers'     => [
                    'Accept'        => 'application/json',
                    'Authorization' => 'Bearer ' . $apiKey,
                    'Content-Type'  => 'multipart/form-data; boundary=' . $boundary,
                ],
                'body'        => self::buildMultipartBody($htmlPath, $html, $format, $boundary),
                'data_format' => 'body',
            ]);

            if (is_wp_error($response)) {
                throw new RuntimeException('调用渲染API失败：' . $response->get_error_message());
            }

            $statusCode = wp_remote_retrieve_response_code($response);
            $body       = wp_remote_retrieve_body($response);

            if ($statusCode < 200 || $statusCode >= 300) {
                throw new RuntimeException(
                    sprintf('渲染API返回HTTP %d：%s', $statusCode, self::summarizeResponse($body))
                );
            }

            $payload = json_decode($body, true);

            if (!is_array($payload)) {
                throw new RuntimeException('渲染API返回了无效JSON。');
            }

            return self::extractResult($payload, basename($htmlPath), $format);
        }

        private static function buildMultipartBody(
            string $htmlPath,
            string $html,
            string $format,
            string $boundary
        ): string {
            $eol      = "\r\n";
            $filename = str_replace(['\\', '"'], '', basename($htmlPath));
            $parts    = [];
            $parts[]  = '--' . $boundary;
            $parts[]  = 'Content-Disposition: form-data; name="files"; filename="' . $filename . '"';
            $parts[]  = 'Content-Type: text/html; charset=UTF-8';
            $parts[]  = '';
            $parts[]  = $html;

            foreach (
                [
                    'format'   => $format,
                    'viewport' => '{"width":720,"height":800}',
                    'fullPage' => 'true',
                ] as $name => $value
            ) {
                $parts[] = '--' . $boundary;
                $parts[] = 'Content-Disposition: form-data; name="' . $name . '"';
                $parts[] = '';
                $parts[] = $value;
            }

            $parts[] = '--' . $boundary . '--';
            $parts[] = '';

            return implode($eol, $parts);
        }

        /**
         * @param array<string, mixed> $payload
         * @return array{filename: string, url: string}
         */
        private static function extractResult(
            array $payload,
            string $sourceFilename,
            string $format
        ): array {
            if ('done' !== ($payload['type'] ?? null)) {
                $message = is_string($payload['message'] ?? null)
                    ? $payload['message']
                    : '未知错误';

                throw new RuntimeException('渲染API未完成任务：' . $message);
            }

            $results = $payload['data']['results'] ?? null;

            if (!is_array($results)) {
                throw new RuntimeException('渲染API响应中缺少图片结果。');
            }

            foreach ($results as $result) {
                if (!is_array($result) || $sourceFilename !== ($result['sourceFilename'] ?? null)) {
                    continue;
                }

                $filename = is_string($result['filename'] ?? null)
                    ? basename($result['filename'])
                    : '';
                $url = is_string($result['url'] ?? null)
                    ? $result['url']
                    : '';

                self::validateResultFilename($filename, $sourceFilename, $format);

                if ('' === $url) {
                    throw new RuntimeException('渲染API响应中缺少图片下载地址。');
                }

                return [
                    'filename' => $filename,
                    'url'      => $url,
                ];
            }

            throw new RuntimeException('渲染API未返回当前HTML文件对应的图片。');
        }

        private static function validateResultFilename(
            string $filename,
            string $sourceFilename,
            string $format
        ): void {
            $sourceStem = (string) pathinfo($sourceFilename, PATHINFO_FILENAME);
            $imageStem  = (string) pathinfo($filename, PATHINFO_FILENAME);
            $extension  = strtolower((string) pathinfo($filename, PATHINFO_EXTENSION));
            $extensions = 'jpeg' === $format ? ['jpeg', 'jpg'] : [$format];

            if (
                '' === $filename
                || $sourceStem !== $imageStem
                || !in_array($extension, $extensions, true)
            ) {
                throw new RuntimeException('渲染API返回的图片文件名或格式不匹配。');
            }
        }

        private static function buildImageUrl(string $relativeUrl, string $filename): string {
            if (
                !str_starts_with($relativeUrl, '/api/image/')
                || str_starts_with($relativeUrl, '//')
                || null !== wp_parse_url($relativeUrl, PHP_URL_HOST)
            ) {
                throw new RuntimeException('渲染API返回了不受信任的图片地址。');
            }

            $path = wp_parse_url($relativeUrl, PHP_URL_PATH);

            if (
                !is_string($path)
                || basename(rawurldecode($path)) !== $filename
            ) {
                throw new RuntimeException('图片下载地址与返回文件名不匹配。');
            }

            return self::API_ORIGIN . $relativeUrl;
        }

        private static function downloadImage(
            string $imageUrl,
            string $imagePath,
            string $format,
            string $apiKey
        ): void {
            $temporaryPath = tempnam(sys_get_temp_dir(), 'oyiso-render-');
            if (false === $temporaryPath) {
                throw new RuntimeException('无法创建截图下载临时文件。');
            }
            $encryptedPath = $imagePath . '.tmp-' . wp_generate_password(12, false, false);

            try {
                Oyiso_Private_Files::validateTemporaryPath($temporaryPath);
                $response = wp_remote_get($imageUrl, [
                    'timeout'             => 120,
                    'redirection'         => 0,
                    'headers'             => [
                        'Accept'        => 'image/' . $format,
                        'Authorization' => 'Bearer ' . $apiKey,
                    ],
                    'stream'              => true,
                    'filename'            => $temporaryPath,
                    'limit_response_size' => self::MAX_IMAGE_BYTES,
                ]);

                if (is_wp_error($response)) {
                    throw new RuntimeException('下载渲染图片失败：' . $response->get_error_message());
                }

                $statusCode = wp_remote_retrieve_response_code($response);

                if ($statusCode < 200 || $statusCode >= 300) {
                    throw new RuntimeException(
                        sprintf('图片下载接口返回HTTP %d。', $statusCode)
                    );
                }

                self::validateDownloadedImage($temporaryPath, $format);
                Oyiso_Private_Files::protect($temporaryPath, $encryptedPath);
                self::replaceFile($encryptedPath, $imagePath);
            } finally {
                if (is_file($temporaryPath)) {
                    wp_delete_file($temporaryPath);
                }
                if (is_file($encryptedPath)) {
                    wp_delete_file($encryptedPath);
                }
            }
        }

        private static function validateDownloadedImage(string $path, string $format): void {
            $size = is_file($path) ? filesize($path) : false;

            if (false === $size || 0 === $size || $size >= self::MAX_IMAGE_BYTES) {
                throw new RuntimeException('下载的图片为空或超过50MB限制。');
            }

            $handle = fopen($path, 'rb');

            if (false === $handle) {
                throw new RuntimeException('无法检查下载的图片文件。');
            }

            try {
                $header = fread($handle, 12);
            } finally {
                fclose($handle);
            }

            $isValid = match ($format) {
                'png'   => str_starts_with($header, "\x89PNG\r\n\x1a\n"),
                'jpeg'  => str_starts_with($header, "\xff\xd8\xff"),
                default => false,
            };

            if (!$isValid) {
                throw new RuntimeException('下载内容不是所选格式的有效图片。');
            }
        }

        private static function replaceFile(string $temporaryPath, string $imagePath): void {
            $backupPath = $imagePath . '.previous';
            $hasBackup  = false;

            if (is_file($imagePath)) {
                if (is_file($backupPath)) {
                    wp_delete_file($backupPath);
                }

                if (!rename($imagePath, $backupPath)) {
                    throw new RuntimeException('无法替换已有图片文件。');
                }

                $hasBackup = true;
            }

            if (!rename($temporaryPath, $imagePath)) {
                if ($hasBackup) {
                    rename($backupPath, $imagePath);
                }

                throw new RuntimeException('无法将图片保存到HTML归档目录。');
            }

            if ($hasBackup && is_file($backupPath)) {
                wp_delete_file($backupPath);
            }
        }

        private static function summarizeResponse(string $body): string {
            $body = trim(wp_strip_all_tags($body));

            if ('' === $body) {
                return '空响应';
            }

            return function_exists('mb_substr')
                ? mb_substr($body, 0, 200)
                : substr($body, 0, 200);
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

            error_log('[Oyiso Order Email Render] ' . $message);
        }
    }
}

add_action('plugins_loaded', [Oyiso_New_Order_Email_Image_Renderer::class, 'register'], 20);
