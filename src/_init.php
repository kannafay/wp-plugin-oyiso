<?php

require_once __DIR__ . '/i18n.php';
require_once __DIR__ . '/private-files.php';

// 统一获取选项，子模块共享此变量
$options = get_option('oyiso', []);

if (!function_exists('oyiso_is_settings_page_hook')) {
    function oyiso_is_settings_page_hook(string $hook): bool {
        return (bool) preg_match('/(?:^|_)page_oyiso$/', $hook);
    }
}

if (!function_exists('oyiso_get_settings_page_url')) {
    function oyiso_get_settings_page_url(): string {
        return admin_url('plugins.php?page=oyiso');
    }
}

if (!function_exists('oyiso_get_update_page_url')) {
    function oyiso_get_update_page_url(): string {
        return admin_url('plugins.php?page=oyiso#tab=oyiso-update');
    }
}

if (!function_exists('oyiso_can_access_settings_page')) {
    function oyiso_can_access_settings_page(): bool {
        return current_user_can('manage_options');
    }
}

if (!function_exists('oyiso_register_admin_bar_menu')) {
    function oyiso_register_admin_bar_menu(WP_Admin_Bar $admin_bar): void {
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page()) {
            return;
        }

        $title = '橘子猫头';
        
        // 检查是否有更新，如果有，添加小红点
        if (class_exists('Oyiso_GitHub_Updater')) {
            $updater = new Oyiso_GitHub_Updater();
            $badge = $updater->getHeaderBadgePayload();
            if (!empty($badge['show'])) {
                $title .= ' <span class="oyiso-admin-bar-update-dot"></span>';
            }
        }

        $admin_bar->add_node([
            'id'    => 'oyiso',
            'title' => $title,
            'href'  => oyiso_get_settings_page_url(),
            'meta'  => [
                'title' => '橘子猫头',
            ],
        ]);

        // 子菜单：产品信息表（仅在启用时显示）
        if (class_exists('Oyiso_WC_Product_Table')) {
            $pt_settings = Oyiso_WC_Product_Table::getSettings();
            if (!empty($pt_settings['enabled'])) {
                $admin_bar->add_node([
                    'id'     => 'oyiso-product-table',
                    'parent' => 'oyiso',
                    'title'  => '产品信息表',
                    'href'   => Oyiso_WC_Product_Table::getRouteUrl(),
                    'meta'   => [
                        'target' => '_blank',
                    ],
                ]);
            }
        }

        $admin_bar->add_node([
            'id'     => 'oyiso-check-update',
            'parent' => 'oyiso',
            'title'  => '检查更新',
            'href'   => '#oyiso-check-update',
            'meta'   => [
                'class' => 'oyiso-admin-bar-check-update',
                'title' => '检查橘子猫头更新',
            ],
        ]);
    }
}

add_action('admin_bar_menu', 'oyiso_register_admin_bar_menu', 90);

if (!function_exists('oyiso_admin_bar_update_dot_css')) {
    function oyiso_admin_bar_update_dot_css(): void {
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page()) {
            return;
        }
        echo '<style>
        @keyframes oyiso-pulse-dot {
            0% { transform: scale(1); opacity: 0.8; }
            100% { transform: scale(3); opacity: 0; }
        }
        #wpadminbar #wp-admin-bar-oyiso > a {
            position: relative;
        }
        #wpadminbar .oyiso-admin-bar-update-dot {
            display: inline-block !important;
            width: 6px !important;
            height: 6px !important;
            background-color: var(--oyiso-color-accent, #3858e9) !important;
            border-radius: 50% !important;
            position: absolute !important;
            top: 10px !important;
            right: 3px !important;
            margin: 0 !important;
            padding: 0 !important;
            min-width: 0 !important;
            line-height: 1 !important;
            box-sizing: border-box !important;
        }
        #wpadminbar .oyiso-admin-bar-update-dot::after {
            content: "" !important;
            position: absolute !important;
            top: 0 !important;
            left: 0 !important;
            width: 100% !important;
            height: 100% !important;
            background-color: var(--oyiso-color-accent, #3858e9) !important;
            border-radius: 50% !important;
            animation: oyiso-pulse-dot 1.5s cubic-bezier(0.24, 0, 0.38, 1) infinite !important;
            box-sizing: border-box !important;
            display: block !important;
        }
        </style>';
    }
    add_action('admin_head', 'oyiso_admin_bar_update_dot_css');
    add_action('wp_head', 'oyiso_admin_bar_update_dot_css');
}

if (!function_exists('oyiso_render_admin_bar_update_check_modal')) {
    function oyiso_render_admin_bar_update_check_modal(): void {
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page()) {
            return;
        }

        $config = [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce('oyiso_plugin_update_check'),
            'updatePageUrl' => oyiso_get_update_page_url(),
            'labels' => [
                'checking' => '正在检查更新...',
                'error' => '检查失败，请稍后重试。',
                'openUpdatePage' => '前往更新页',
            ],
        ];
        ?>
        <style>
        .oyiso-admin-update-modal-backdrop {
            position: fixed;
            inset: 0;
            z-index: 100000;
            display: none;
            align-items: center;
            justify-content: center;
            padding: 20px;
            background: var(--oyiso-modal-backdrop, rgba(0, 0, 0, 0.36));
            box-sizing: border-box;
        }
        .oyiso-admin-update-modal-backdrop.is-open {
            display: flex;
        }
        .oyiso-admin-update-modal {
            width: min(440px, 100%);
            background: #fff;
            border: 1px solid #e5ebf4;
            border-radius: var(--oyiso-radius-xl, 12px);
            box-shadow: 0 20px 50px rgba(20, 25, 38, 0.18);
            color: #141926;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", sans-serif;
            font-size: 13.5px;
            line-height: 1.5;
            text-align: left;
            overflow: hidden;
            -webkit-font-smoothing: antialiased;
        }
        .oyiso-admin-update-modal__header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 18px 22px 12px;
        }
        .oyiso-admin-update-modal__title {
            margin: 0;
            font-size: 15.5px;
            line-height: 1.35;
            font-weight: 600;
            color: #141926;
        }
        .oyiso-admin-update-modal__close {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 30px;
            height: 30px;
            min-width: 30px;
            margin: -4px -6px -4px 0;
            padding: 0;
            border: 0;
            border-radius: var(--oyiso-radius-sm, 6px);
            background: transparent;
            color: #76829a;
            cursor: pointer;
            font-size: 20px;
            line-height: 1;
            box-shadow: inset 0 0 0 999px rgba(240, 244, 250, 0);
            transition: color 150ms ease, box-shadow 150ms ease;
        }
        .oyiso-admin-update-modal__close:hover {
            color: #141926;
            box-shadow: inset 0 0 0 999px rgba(240, 244, 250, 1);
        }
        .oyiso-admin-update-modal__body {
            padding: 0 22px 18px;
        }
        .oyiso-admin-update-modal__status p {
            margin: 0 !important;
            color: #4c576e;
            font-size: 13.5px !important;
            line-height: 1.6 !important;
        }
        .oyiso-admin-update-modal__loading {
            display: none;
            align-items: center;
            gap: 10px;
            margin-bottom: 12px;
            color: #4c576e;
            font-size: 13.5px;
            line-height: 1.55;
        }
        .oyiso-admin-update-modal-backdrop.is-loading .oyiso-admin-update-modal__loading {
            display: flex;
        }
        .oyiso-admin-update-modal__spinner {
            width: 18px;
            height: 18px;
            border: 2px solid #d4deec;
            border-top-color: var(--oyiso-color-primary, #3858e9);
            border-radius: 50%;
            animation: oyiso-admin-update-spin 0.8s linear infinite;
            box-sizing: border-box;
        }
        .oyiso-admin-update-modal__footer {
            display: flex;
            justify-content: flex-end;
            gap: 8px;
            padding: 12px 20px;
            border-top: 1px solid #e5ebf4;
            background: #fafbfd;
        }
        .oyiso-admin-update-modal__footer .button,
        .oyiso-admin-update-modal__footer .button-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 34px;
            height: 34px;
            margin: 0;
            padding: 0 14px;
            border: 1px solid #d4deec;
            border-radius: var(--oyiso-radius-md, 8px);
            box-sizing: border-box;
            cursor: pointer;
            font-family: inherit;
            font-size: 13px;
            font-weight: 500;
            line-height: 1;
            text-decoration: none;
            box-shadow: inset 0 0 0 999px rgba(240, 244, 250, 0), 0 1px 2px rgba(20, 25, 38, 0.05);
            transition: border-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
        }
        @media (max-width: 782px) {
            .oyiso-admin-update-modal-backdrop {
                align-items: flex-end;
                padding: 0;
            }
            .oyiso-admin-update-modal {
                width: 100%;
                max-width: 100vw;
                border-inline: 0;
                border-bottom: 0;
                border-radius: 20px 20px 0 0;
                box-shadow: none;
            }
            .oyiso-admin-update-modal__footer {
                padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
            }
            .oyiso-admin-update-modal__footer .button,
            .oyiso-admin-update-modal__footer .button-primary {
                min-height: 36px;
                height: 36px;
                font-size: 13.5px;
            }
        }
        .oyiso-admin-update-modal__footer .button {
            background: #fff;
            color: #141926;
        }
        .oyiso-admin-update-modal__footer .button:hover,
        .oyiso-admin-update-modal__footer .button:focus {
            border-color: #bdc9de;
            background: #fff;
            color: #141926;
            box-shadow: inset 0 0 0 999px rgba(240, 244, 250, 0.72), 0 1px 3px rgba(20, 25, 38, 0.08);
            outline: none;
        }
        .oyiso-admin-update-modal__footer .button-primary {
            border-color: transparent;
            background: var(--oyiso-color-primary, #3858e9);
            color: #fff;
            box-shadow: inset 0 0 0 999px rgba(15, 23, 42, 0), 0 1px 2px rgba(56, 88, 233, 0.25);
        }
        .oyiso-admin-update-modal__footer .button-primary:hover,
        .oyiso-admin-update-modal__footer .button-primary:focus {
            border-color: transparent;
            background: var(--oyiso-color-primary, #3858e9);
            color: #fff;
            box-shadow: inset 0 0 0 999px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(56, 88, 233, 0.28);
            outline: none;
        }
        @keyframes oyiso-admin-update-spin {
            to { transform: rotate(360deg); }
        }
        </style>
        <div class="oyiso-admin-update-modal-backdrop" id="oyiso-admin-update-modal" aria-hidden="true">
            <div class="oyiso-admin-update-modal" role="dialog" aria-modal="true" aria-labelledby="oyiso-admin-update-modal-title">
                <div class="oyiso-admin-update-modal__header">
                    <h2 class="oyiso-admin-update-modal__title" id="oyiso-admin-update-modal-title">检查更新</h2>
                    <button type="button" class="oyiso-admin-update-modal__close" data-oyiso-update-close aria-label="关闭">×</button>
                </div>
                <div class="oyiso-admin-update-modal__body">
                    <div class="oyiso-admin-update-modal__loading">
                        <span class="oyiso-admin-update-modal__spinner" aria-hidden="true"></span>
                        <span data-oyiso-update-loading-text>正在检查更新...</span>
                    </div>
                    <div class="oyiso-admin-update-modal__status" data-oyiso-update-status></div>
                </div>
                <div class="oyiso-admin-update-modal__footer">
                    <button type="button" class="button" data-oyiso-update-close>关闭</button>
                    <a class="button button-primary" href="<?php echo esc_url(oyiso_get_update_page_url()); ?>" data-oyiso-update-page data-oyiso-force-update-page>前往更新页</a>
                </div>
            </div>
        </div>
        <script>
        (function () {
            var config = <?php echo wp_json_encode($config); ?>;
            var modal = document.getElementById('oyiso-admin-update-modal');
            var trigger = document.querySelector('#wp-admin-bar-oyiso-check-update > a');
            var status = modal ? modal.querySelector('[data-oyiso-update-status]') : null;
            var updatePageLink = modal ? modal.querySelector('[data-oyiso-update-page]') : null;

            if (!modal || !trigger || !status) {
                return;
            }

            function setOpen(open) {
                var surface = modal.querySelector('.oyiso-admin-update-modal');
                if (window.oyisoModalMotion) {
                    if (open) window.oyisoModalMotion.show(modal, surface);
                    else window.oyisoModalMotion.hide(modal, function () {}, surface);
                } else {
                    modal.hidden = !open;
                }
            }

            function setLoading(loading) {
                modal.classList.toggle('is-loading', loading);
            }

            function setStatus(html) {
                status.innerHTML = html || '';
            }

            function escapeHtml(text) {
                var div = document.createElement('div');
                div.textContent = text || '';
                return div.innerHTML;
            }

            function syncAdminBarDot(payload) {
                var link = document.querySelector('#wp-admin-bar-oyiso > a');
                if (!link) {
                    return;
                }

                link.querySelectorAll('.oyiso-admin-bar-update-dot').forEach(function (dot) {
                    dot.remove();
                });

                if (payload && payload.show) {
                    var dot = document.createElement('span');
                    dot.className = 'oyiso-admin-bar-update-dot';
                    link.appendChild(dot);
                }
            }

            function syncSettingsUpdatePanel(data) {
                if (!data) {
                    return;
                }

                document.dispatchEvent(new CustomEvent('oyiso-plugin-update-synced', { detail: data }));
            }

            function openUpdatePage() {
                var target = new URL(config.updatePageUrl, window.location.href);
                var win = window.top || window;
                var current = new URL(win.location.href);
                var samePage = current.origin === target.origin
                    && current.pathname === target.pathname
                    && current.search === target.search;

                if (samePage) {
                    win.history.replaceState(null, '', target.toString());
                    win.location.reload();
                    return;
                }

                win.location.href = target.toString();
            }

            function checkUpdate() {
                setOpen(true);
                setLoading(true);
                setStatus('');
                syncSettingsUpdatePanel({ checking: true });

                var body = new URLSearchParams();
                body.append('action', 'oyiso_plugin_update_check');
                body.append('nonce', config.nonce);

                fetch(config.ajaxUrl, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'
                    },
                    body: body.toString()
                }).then(function (response) {
                    return response.json();
                }).then(function (response) {
                    if (response && response.success && response.data) {
                        setStatus(response.data.statusHtml || '');
                        syncSettingsUpdatePanel(Object.assign({ reloadHistory: true }, response.data));
                        syncAdminBarDot(response.data.headerBadge || null);
                        return;
                    }

                    var message = response && response.data && response.data.message
                        ? response.data.message
                        : config.labels.error;
                    setStatus('<p style="color:#b91c1c;">' + escapeHtml(message) + '</p>');
                    syncSettingsUpdatePanel({
                        status: { text: message, tone: 'error' },
                        action: { hasUpdate: false, upgradeUrl: '', disabledReason: '' }
                    });
                }).catch(function () {
                    setStatus('<p style="color:#b91c1c;">' + escapeHtml(config.labels.error) + '</p>');
                    syncSettingsUpdatePanel({
                        status: { text: config.labels.error, tone: 'error' },
                        action: { hasUpdate: false, upgradeUrl: '', disabledReason: '' }
                    });
                }).finally(function () {
                    setLoading(false);
                });
            }

            if (updatePageLink) {
                updatePageLink.textContent = config.labels.openUpdatePage;
                updatePageLink.setAttribute('href', config.updatePageUrl);
            }

            document.addEventListener('click', function (event) {
                var link = event.target && event.target.closest
                    ? event.target.closest('[data-oyiso-force-update-page]')
                    : null;

                if (!link) {
                    return;
                }

                event.preventDefault();
                event.stopPropagation();
                if (event.stopImmediatePropagation) {
                    event.stopImmediatePropagation();
                }
                openUpdatePage();
            }, true);

            trigger.addEventListener('click', function (event) {
                event.preventDefault();
                checkUpdate();
            });

            modal.addEventListener('click', function (event) {
                if (event.target === modal || event.target.hasAttribute('data-oyiso-update-close')) {
                    setOpen(false);
                }
            });

            document.addEventListener('keydown', function (event) {
                if (event.key === 'Escape' && modal.classList.contains('is-open')) {
                    setOpen(false);
                }
            });
        })();
        </script>
        <?php
    }

    add_action('admin_footer', 'oyiso_render_admin_bar_update_check_modal');
    add_action('wp_footer', 'oyiso_render_admin_bar_update_check_modal');
}

if (is_admin()) {
    require_once __DIR__ . '/admin/admin-theme.php';
    require_once __DIR__ . '/admin/settings.php';
    require_once __DIR__ . '/admin/rest-api-docs.php';
    require_once __DIR__ . '/admin/mcp-docs.php';
}

$dir = plugin_dir_path(__FILE__);
require_once $dir . 'wp-optimize/index.php';
require_once $dir . 'code-analytics/index.php';
require_once $dir . 'notifications/index.php';
require_once $dir . 'plugin-extensions/index.php';
require_once $dir . 'settings-rest.php';
require_once $dir . 'mcp-server.php';
require_once $dir . 'ai-agent/index.php';
require_once $dir . 'update-backup/index.php';
