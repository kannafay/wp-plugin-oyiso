<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once dirname(__DIR__, 2) . '/private-files.php';

require_once dirname(__DIR__) . '/wecom/index.php';
require_once dirname(__DIR__) . '/telegram/order-image-forwarder.php';

if (!function_exists('oyiso_is_wc_order_screenshot_forwarding_enabled')) {
    function oyiso_is_wc_order_screenshot_forwarding_enabled(): bool {
        $options = get_option('oyiso', []);

        if (!is_array($options) || empty($options['woo_new_order_email_html_archive'])) {
            return false;
        }

        return oyiso_has_enabled_wecom_webhook() || oyiso_has_enabled_telegram_screenshot_channel();
    }
}

/**
 * 订单截图转发配置字段
 *
 * @return list<array<string, mixed>>
 */
function oyiso_order_email_html_get_fields(): array
{
    return [
        [
            'id'      => 'woo_new_order_email_html_archive',
            'type'    => 'switcher',
            'title'   => '订单截图转发',
            'label'   => '新订单生成后自动渲染邮件截图并转发至已启用的渠道。',
            'default' => false,
        ],
        [
            'type'       => 'fieldset',
            'title'      => '订单截图转发配置',
            'dependency' => ['woo_new_order_email_html_archive', '==', true],
            'fields'     => [
                [
                    'id'           => 'woo_new_order_email_render_api_key',
                    'type'         => 'text',
                    'title'        => '渲染服务 API Key',
                    'class'        => 'oyiso-secret-field',
                    'attributes'   => [
                        'type'         => 'password',
                        'autocomplete' => 'new-password',
                        'spellcheck'   => 'false',
                    ],
                    'after_widget' => 'render-service-check',
                ],
                [
                    'id'         => 'woo_new_order_email_image_format',
                    'type'       => 'select',
                    'title'      => '图片格式',
                    'options'    => [
                        'png'  => 'PNG',
                        'jpeg' => 'JPEG',
                    ],
                    'attributes' => [
                        'style' => 'min-width:120px;',
                    ],
                    'default'    => 'png',
                ],
                [
                    'id'       => 'woo_new_order_email_forward_options',
                    'type'     => 'tabbed',
                    'title'    => '转发渠道',
                    'sanitize' => 'oyiso_sanitize_order_image_forward_options',
                    'tabs'     => [
                        [
                            'title'  => '企业微信',
                            'icon'   => 'fab fa-weixin',
                            'fields' => [
                                [
                                    'id'                     => 'wecom_webhooks',
                                    'type'                   => 'group',
                                    'accordion_title_prefix' => 'Webhook 配置',
                                    'button_title'           => '添加 Key',
                                    'accordion_title_number' => true,
                                    'accordion_title_auto'   => true,
                                    'accordion_title_by'     => ['name'],
                                    'min'                    => 0,
                                    'max'                    => 20,
                                    'default'                => 'oyiso_get_wecom_webhook_group_default',
                                    'desc'                   => '每个 Webhook Key 对应一个企业微信群，仅已启用的渠道会接收订单截图。',
                                    'fields'                 => [
                                        [
                                            'id'      => 'enabled',
                                            'type'    => 'switcher',
                                            'title'   => '启用',
                                            'default' => false,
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
                                            'type'         => 'text',
                                            'title'        => 'Webhook Key',
                                            'class'        => 'oyiso-secret-field',
                                            'attributes'   => [
                                                'type'         => 'password',
                                                'autocomplete' => 'new-password',
                                                'spellcheck'   => 'false',
                                            ],
                                            'after_widget' => 'wecom-test',
                                            'desc'         => '仅填写 Webhook 地址中 key= 之后的参数值。',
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
                                    'accordion_title_prefix' => 'Telegram 渠道',
                                    'button_title'           => '添加渠道',
                                    'accordion_title_number' => true,
                                    'accordion_title_auto'   => true,
                                    'accordion_title_by'     => ['name'],
                                    'min'                    => 0,
                                    'max'                    => 20,
                                    'default'                => [],
                                    'desc'                   => '每个渠道对应一个 Telegram 机器人与接收会话列表；留空 Token 将自动复用上方「事件通知」已配置的默认 Bot Token。',
                                    'fields'                 => [
                                        [
                                            'id'      => 'enabled',
                                            'type'    => 'switcher',
                                            'title'   => '启用',
                                            'default' => false,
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
                                            'class'       => 'oyiso-secret-field',
                                            'placeholder' => '留空则复用上方事件通知的默认 Bot Token',
                                            'attributes'  => [
                                                'type'         => 'password',
                                                'autocomplete' => 'new-password',
                                                'spellcheck'   => 'false',
                                            ],
                                        ],
                                        [
                                            'id'           => 'chat_id',
                                            'type'         => 'textarea',
                                            'title'        => '接收者 Chat ID',
                                            'placeholder'  => "例如 -1001234567890 或 @channel\n每行填写一个",
                                            'attributes'   => [
                                                'autocomplete' => 'off',
                                                'spellcheck'   => 'false',
                                            ],
                                            'after_widget' => 'telegram-screenshot-test',
                                            'desc'         => '每行填写一个接收者 Chat ID（支持数字 ID 或 @频道名）。',
                                        ],
                                        [
                                            'id'      => 'send_mode',
                                            'type'    => 'select',
                                            'title'   => '发送形式',
                                            'options' => [
                                                'photo'    => '图片',
                                                'document' => '原图文件',
                                            ],
                                            'default' => 'photo',
                                            'desc'    => '图片可直接预览；长图超限会自动改发原图文件，或直接选原图文件保持无损清晰度。',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                ],
                [
                    'id'         => 'woo_new_order_email_file_retention',
                    'type'       => 'select',
                    'title'      => '文件保留时间',
                    'class'      => 'oyiso-order-email-retention-field',
                    'options'    => [
                        '24'  => '24 小时',
                        '72'  => '3 天',
                        '168' => '7 天',
                        '720' => '30 天',
                        '0'   => '永久保留',
                    ],
                    'attributes' => [
                        'style' => 'min-width:120px;',
                    ],
                    'desc'       => 'WP-Cron 每小时清理；若超过 2 小时未执行，将在站点请求或新订单归档后补清理。',
                    'default'    => '24',
                ],
                [
                    'type'        => 'widget',
                    'widget'      => 'order-email-history',
                    'title'       => '历史文件',
                    'widget_data' => static function (): array {
                        return [
                            'health' => class_exists('Oyiso_New_Order_Email_File_Cleaner', false)
                                ? Oyiso_New_Order_Email_File_Cleaner::getHealthStatus()
                                : ['status' => '', 'message' => ''],
                        ];
                    },
                ],
            ],
        ],
    ];
}

require_once __DIR__ . '/multi-forwarder.php';
require_once __DIR__ . '/renderer.php';
require_once __DIR__ . '/cleaner.php';
require_once __DIR__ . '/archive-manager.php';

if (!class_exists('Oyiso_New_Order_Email_Html_Archive', false)) {
    final class Oyiso_New_Order_Email_Html_Archive {
        private const LOG_SOURCE = 'oyiso-order-email-html';

        public static function register(): void {
            if (!class_exists('WooCommerce')) {
                return;
            }

            add_filter(
                'woocommerce_mail_callback_params',
                [self::class, 'archiveMailCallbackParams'],
                10,
                2
            );
        }

        /**
         * Archive the final, CSS-inlined WooCommerce new-order email HTML.
         *
         * @param array<int, mixed> $params Parameters passed to wp_mail().
         * @param object            $email  WooCommerce email instance.
         * @return array<int, mixed>
         */
        public static function archiveMailCallbackParams(array $params, object $email): array {
            if (!self::isEnabled()) {
                return $params;
            }

            if (!($email instanceof WC_Email) || 'new_order' !== (string) $email->id) {
                return $params;
            }

            if (!($email->object instanceof WC_Order)) {
                return $params;
            }

            $html = $params[2] ?? '';

            if (!is_string($html) || '' === trim($html)) {
                return $params;
            }

            try {
                $path = self::archive($email->object, $html);

                /**
                 * Fires after a new-order email HTML file has been archived.
                 *
                 * @param string   $path  Absolute HTML file path.
                 * @param WC_Order $order WooCommerce order instance.
                 * @param WC_Email $email WooCommerce email instance.
                 */
                do_action('oyiso_new_order_email_html_archived', $path, $email->object, $email);
            } catch (Throwable $exception) {
                self::logError(
                    sprintf(
                        'Unable to archive new-order email HTML for order %d: %s',
                        $email->object->get_id(),
                        $exception->getMessage()
                    )
                );
            }

            return $params;
        }

        public static function isEnabled(): bool {
            return oyiso_is_wc_order_screenshot_forwarding_enabled();
        }

        public static function getStorageDirectory(): string {
            return trailingslashit(WP_CONTENT_DIR)
                . 'oyiso-private/order-email-html/'
                . 'site-'
                . self::getSiteId();
        }

        public static function getSiteId(): int {
            return function_exists('get_current_blog_id')
                ? max(1, (int) get_current_blog_id())
                : 1;
        }

        public static function getSiteDomain(): string {
            $host = (string) wp_parse_url(home_url('/'), PHP_URL_HOST);

            return self::sanitizeFilenamePart($host, 'site-' . self::getSiteId());
        }

        public static function buildFilename(WC_Order $order): string {
            $orderNumber = ltrim((string) $order->get_order_number(), '#');
            $orderNumber = self::sanitizeFilenamePart($orderNumber, (string) $order->get_id());
            $salt        = strtolower(wp_generate_password(6, false, false));

            return sprintf(
                '%s_#%s_%s-%s.html',
                self::getSiteDomain(),
                $orderNumber,
                self::getOrderCreatedTimestamp($order),
                $salt
            );
        }

        public static function getOrderCreatedTimestamp(WC_Order $order): string {
            $createdAt = $order->get_date_created();

            if ($createdAt instanceof WC_DateTime) {
                return $createdAt->date_i18n('Ymd-His');
            }

            return current_time('Ymd-His');
        }

        public static function archive(WC_Order $order, string $html): string {
            $directory = self::ensureStorageDirectory();
            $path      = trailingslashit($directory) . self::buildFilename($order);
            $bytes     = Oyiso_Private_Files::write($path, $html);

            if (strlen($html) !== $bytes) {
                throw new RuntimeException('无法完整写入HTML文件，请检查站点存储权限。');
            }

            return $path;
        }

        private static function ensureStorageDirectory(): string {
            $directory = self::getStorageDirectory();

            if (!is_dir($directory) && !wp_mkdir_p($directory)) {
                throw new RuntimeException('无法创建HTML归档目录，请检查站点写入权限。');
            }

            if (!is_writable($directory)) {
                throw new RuntimeException('HTML归档目录不可写。');
            }

            self::ensureProtectionFile(
                trailingslashit($directory) . 'index.php',
                "<?php\nhttp_response_code(403);\nexit;\n"
            );
            self::ensureProtectionFile(
                trailingslashit($directory) . '.htaccess',
                "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n"
            );
            self::ensureProtectionFile(
                trailingslashit($directory) . 'web.config',
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<configuration>\n  <system.webServer>\n    <authorization>\n      <deny users=\"*\" />\n    </authorization>\n  </system.webServer>\n</configuration>\n"
            );

            return $directory;
        }

        private static function ensureProtectionFile(string $path, string $contents): void {
            if (is_file($path)) {
                return;
            }

            if (false === file_put_contents($path, $contents, LOCK_EX)) {
                throw new RuntimeException('无法创建HTML归档目录保护文件。');
            }
        }

        private static function sanitizeFilenamePart(string $value, string $fallback): string {
            $value = strtolower(trim($value));
            $value = (string) preg_replace('/[^a-z0-9._-]+/i', '-', $value);
            $value = trim($value, '.-_');

            return '' !== $value ? $value : $fallback;
        }

        private static function logError(string $message): void {
            if (function_exists('wc_get_logger')) {
                wc_get_logger()->error($message, ['source' => self::LOG_SOURCE]);
                return;
            }

            error_log('[Oyiso Order Email HTML] ' . $message);
        }
    }
}

add_action('plugins_loaded', [Oyiso_New_Order_Email_Html_Archive::class, 'register'], 20);
