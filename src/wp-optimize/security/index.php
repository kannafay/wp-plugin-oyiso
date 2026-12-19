<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/login-protection.php';
require_once __DIR__ . '/registration-captcha.php';
require_once __DIR__ . '/xmlrpc-protection.php';
require_once __DIR__ . '/comments-protection.php';

/**
 * 安全防护
 */
if (class_exists(Oyiso_Admin_Settings::class)) {
Oyiso_Admin_Settings::register([
    'parent'   => 'wp-optimize',
    'id'       => 'security',
    'title'    => '安全防护',
    'icon'     => 'fas fa-shield-alt',
    'priority' => 20,
    'fields' => array_merge([
        [
            'type' => 'heading',
            'content' => '安全防护',
        ],
        [
            'id' => 'opt-limit-login',
            'type' => 'switcher',
            'title' => '登录尝试限制',
            'label' => '同一 IP 连续登录失败达到阈值后，自动触发临时登录锁定。',
            'desc' => '保护 WordPress 与 WooCommerce 网页登录入口。如站点前置 CDN 或反向代理，请先在服务器正确透传真实访客 IP。',
            'default' => false,
        ],
        [
            'type' => 'fieldset',
            'title' => '登录限制配置',
            'dependency' => ['opt-limit-login', '==', true],
            'fields' => [
                [
                    'id' => 'opt-login-max-attempts',
                    'type' => 'number',
                    'title' => '失败次数上限',
                    'unit' => '次',
                    'min' => 3,
                    'max' => 20,
                    'step' => 1,
                    'default' => 5,
                    'sanitize' => [Oyiso_Login_Protection::class, 'sanitizeAttempts'],
                ],
                [
                    'id' => 'opt-login-window-minutes',
                    'type' => 'number',
                    'title' => '失败统计时段',
                    'unit' => '分钟',
                    'min' => 1,
                    'max' => 60,
                    'step' => 1,
                    'default' => 15,
                    'sanitize' => [Oyiso_Login_Protection::class, 'sanitizeWindow'],
                ],
                [
                    'id' => 'opt-login-lock-minutes',
                    'type' => 'number',
                    'title' => '锁定时长',
                    'unit' => '分钟',
                    'min' => 1,
                    'max' => 1440,
                    'step' => 1,
                    'default' => 15,
                    'sanitize' => [Oyiso_Login_Protection::class, 'sanitizeLock'],
                    'desc' => '到期自动解除；锁定期间的重复请求不会延长时长。',
                ],
                [
                    'type' => 'widget',
                    'widget' => 'login-unlock',
                    'title' => '拦截管理',
                ],
            ],
        ],
    ], Oyiso_Registration_Captcha::getSettingsFields(), [
        [
            'id' => 'opt-checkout-input-protection',
            'type' => 'switcher',
            'title' => '结账恶意输入拦截',
            'label' => '拦截结账表单中的路径遍历、HTML/脚本注入、空字节及异常超长输入。',
            'desc' => '兼容 WooCommerce 经典与区块结账；姓名、地址及订单备注仅允许纯文本，拒绝 HTML 标签、事件属性与脚本协议。',
            'default' => false,
        ],
        [
            'id' => 'opt-disable-file-edit',
            'type' => 'switcher',
            'title' => '后台文件编辑防护',
            'label' => '禁用后台主题与插件在线代码编辑器，不影响正常安装与更新。',
            'default' => false,
        ],
        [
            'id' => 'opt-disable-xmlrpc',
            'type' => 'switcher',
            'title' => 'XML-RPC 防护',
            'label' => '禁用 XML-RPC 访问入口，阻止通过该协议进行暴力登录与远程调用。',
            'desc' => '启用后会拦截所有 XML-RPC 请求，可能影响 Jetpack、WordPress 移动端及远程发布；REST API 不受影响。',
            'default' => false,
        ],
        [
            'id' => 'opt-disable-pingback',
            'type' => 'switcher',
            'title' => 'Pingback 防护',
            'label' => '禁用全站 Pingback 与 Trackback 引用通知，防止垃圾引用与反射攻击。',
            'default' => false,
        ],
    ]),
]);
}

if (!empty($options['opt-disable-file-edit'])) {
    add_filter('map_meta_cap', static function (array $caps, string $cap): array {
        if (in_array($cap, ['edit_themes', 'edit_plugins', 'edit_files'], true)) {
            $caps[] = 'do_not_allow';
        }
        return $caps;
    }, PHP_INT_MAX, 2);
}

Oyiso_Login_Protection::register(is_array($options) ? $options : []);
Oyiso_Registration_Captcha::register(is_array($options) ? $options : []);
Oyiso_Xmlrpc_Protection::register(!empty($options['opt-disable-xmlrpc']));
Oyiso_Comments_Protection::register(is_array($options) ? $options : []);

if (!empty($options['opt-disable-pingback'])) {
    add_filter('pings_open', '__return_false');

    // 移除 WP 核心输出的 pingback 相关 head 标签
    remove_action('wp_head', 'rsd_link');
    remove_action('wp_head', 'wlwmanifest_link');

    // 移除 X-Pingback 响应头
    add_action('send_headers', function () {
        header_remove('X-Pingback');
    });

    // 兜底：用输出缓冲移除主题硬编码的 <link rel="pingback">
    add_action('template_redirect', function () {
        ob_start(function ($html) {
            if (!is_string($html) || stripos($html, 'pingback') === false) {
                return $html;
            }
            $replaced = preg_replace('/\s*<link\s+rel=[\'"]pingback[\'"][^>]*>\s*/i', '', $html);
            return $replaced !== null ? $replaced : $html;
        });
    }, 1);

    // 移除 XML-RPC pingback 接口
    add_filter('xmlrpc_methods', function ($methods) {
        unset($methods['pingback.ping']);
        unset($methods['pingback.extensions.getPingbacks']);
        return $methods;
    });
}
