<?php

defined('ABSPATH') || exit;

require_once __DIR__ . '/i18n.php';
require_once __DIR__ . '/private-files.php';
require_once __DIR__ . '/secrets.php';
Oyiso_Secrets::registerHooks();
require_once __DIR__ . '/general-settings.php';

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

if (!function_exists('oyiso_brand_icon_path')) {
    function oyiso_brand_icon_path(): string {
        return 'M14.25 9.26C15 9.92 15.72 10.51 16.12 11.47C16.31 11.92 16.4 12.43 16.41 12.91C16.49 15.7 14.02 17.56 11.44 17.89C9.23 18.17 6.8 17.52 5.14 15.98C4.82 15.69 4.54 15.37 4.27 15.04C4.02 14.76 3.74 14.37 3.53 14.17C3.66 15.28 4.02 16.4 4.59 17.37C7 21.48 12.6 22.86 16.61 20.26C18.25 19.19 19.95 17.32 20.19 15.3C20.57 11.96 17.18 9.6 14.25 9.26Z'
            . ' M9.73 16.89C9.12 16.45 8.56 15.94 8.17 15.28C7.22 13.65 7.43 11.56 8.69 10.15C9.36 9.39 10.33 8.88 11.29 8.58C13.79 7.8 16.72 8.35 18.72 10.06C19.43 10.66 19.92 11.43 20.49 12.14C20.49 9.99 20.55 7.85 20.49 5.7C20.47 5.14 20.53 4.57 20.49 4.01C20.42 3.12 19.68 2.4 18.78 2.4C18.14 2.4 17.64 2.83 17.17 3.2C16.38 3.81 15.62 4.48 14.8 5.03C12.88 4.48 11.14 4.47 9.21 5.02C8.35 4.51 7.54 3.79 6.75 3.15C6.26 2.77 5.77 2.35 5.11 2.4C3.12 2.55 3.51 4.89 3.51 6.25C3.51 6.64 3.49 7.03 3.49 7.41C3.49 8.77 3.34 10.29 3.65 11.62C4.27 14.3 6.85 16.98 9.73 16.89Z';
    }
}

if (!function_exists('oyiso_brand_icon_svg')) {
    function oyiso_brand_icon_svg(int $size = 18, string $fill = 'currentColor'): string {
        return sprintf(
            '<svg xmlns="http://www.w3.org/2000/svg" width="%1$d" height="%1$d" viewBox="1.5 1.5 21 21" fill="%2$s" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="%3$s"/></svg>',
            max(12, $size),
            esc_attr($fill),
            oyiso_brand_icon_path()
        );
    }
}

if (!function_exists('oyiso_brand_icon_data_uri')) {
    function oyiso_brand_icon_data_uri(string $bg = '#3858e9', string $fg = '#ffffff'): string {
        $svg = sprintf(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="%s"/><g transform="translate(4.8 4.8) scale(1.1)" fill="%s"><path fill-rule="evenodd" clip-rule="evenodd" d="%s"/></g></svg>',
            esc_attr($bg),
            esc_attr($fg),
            oyiso_brand_icon_path()
        );
        return 'data:image/svg+xml;base64,' . base64_encode($svg);
    }
}

if (!function_exists('oyiso_brand_icon_url')) {
    function oyiso_brand_icon_url(): string {
        $file = __DIR__ . '/admin/assets/oyiso-icon.svg';
        if (!is_readable($file)) {
            return '';
        }
        $url = plugins_url('admin/assets/oyiso-icon.svg', __FILE__);
        $ver = (string) filemtime($file);
        return $ver !== '' ? add_query_arg('ver', $ver, $url) : $url;
    }
}

if (!function_exists('oyiso_register_admin_bar_menu')) {
    function oyiso_register_admin_bar_menu(WP_Admin_Bar $admin_bar): void {
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page() || !Oyiso_General_Settings::showAdminBarMenu()) {
            return;
        }

        $baseUrl = oyiso_get_settings_page_url();
        $icon = '<span class="oyiso-ab-icon" aria-hidden="true">' . oyiso_brand_icon_svg(18) . '</span>';
        $title = $icon . '<span class="oyiso-ab-label">橘子猫头</span>';
        $hasUpdate = false;
        $updateBadgeLabel = '';

        // 检查是否有更新，如果有，添加角标提示
        if (class_exists('Oyiso_GitHub_Updater')) {
            $updater = new Oyiso_GitHub_Updater();
            $badge = $updater->getHeaderBadgePayload();
            if (!empty($badge['show'])) {
                $hasUpdate = true;
                $title .= ' <span class="oyiso-admin-bar-update-dot"></span>';
                $rawText = is_string($badge['text'] ?? null) ? trim($badge['text']) : '';
                if (preg_match('/v?\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?/', $rawText, $m)) {
                    $updateBadgeLabel = str_starts_with(strtolower($m[0]), 'v') ? $m[0] : 'v' . $m[0];
                } else {
                    $updateBadgeLabel = '有更新';
                }
            }
        }

        $admin_bar->add_node([
            'id'    => 'oyiso',
            'title' => $title,
            'href'  => $baseUrl,
            'meta'  => [
                'title' => '橘子猫头',
            ],
        ]);

        // 主导航：概览与全部分组
        $admin_bar->add_node([
            'id'     => 'oyiso-overview',
            'parent' => 'oyiso',
            'title'  => '概览',
            'href'   => $baseUrl . '#tab=overview',
        ]);

        foreach (Oyiso_General_Settings::adminBarMenuGroups() as $group) {
            $pages = $group['pages'] ?? [];
            if ($pages === []) {
                continue;
            }
            $groupNodeId = 'oyiso-nav-' . $group['id'];
            $firstTab = $pages[0]['id'];
            $admin_bar->add_node([
                'id'     => $groupNodeId,
                'parent' => 'oyiso',
                'title'  => $group['title'],
                'href'   => $baseUrl . '#tab=' . $firstTab,
            ]);
            foreach ($pages as $page) {
                $slugKey = preg_replace('/[^a-z0-9_-]+/i', '-', (string) $page['id']);
                $admin_bar->add_node([
                    'id'     => 'oyiso-page-' . trim((string) $slugKey, '-'),
                    'parent' => $groupNodeId,
                    'title'  => $page['title'],
                    'href'   => $baseUrl . '#tab=' . $page['id'],
                ]);
            }
        }

        // 次级快捷操作分组（自带分隔样式）
        $admin_bar->add_group([
            'id'     => 'oyiso-actions',
            'parent' => 'oyiso',
            'meta'   => [
                'class' => 'ab-sub-secondary',
            ],
        ]);

        // 快捷项：商品目录（仅在 WooCommerce 与商品目录同时启用时显示）
        if (class_exists('WooCommerce') && class_exists('Oyiso_WC_Product_Table')) {
            $pt_settings = Oyiso_WC_Product_Table::getSettings();
            if (!empty($pt_settings['enabled'])) {
                $admin_bar->add_node([
                    'id'     => 'oyiso-product-table',
                    'parent' => 'oyiso-actions',
                    'title'  => '商品目录',
                    'href'   => Oyiso_WC_Product_Table::getRouteUrl(),
                    'meta'   => [
                        'target' => '_blank',
                    ],
                ]);
            }
        }

        $isStandaloneProductTable = class_exists('WooCommerce')
            && class_exists('Oyiso_WC_Product_Table')
            && Oyiso_WC_Product_Table::isCurrentRequest();

        // 快捷项：清除插件缓存
        $admin_bar->add_node([
            'id'     => 'oyiso-clear-cache',
            'parent' => 'oyiso-actions',
            'title'  => '清除插件缓存',
            'href'   => $isStandaloneProductTable ? $baseUrl . '#tab=oyiso-general' : '#oyiso-clear-cache',
            'meta'   => [
                'class' => 'oyiso-admin-bar-clear-cache',
                'title' => '清除概览统计、商品目录与更新检查缓存',
            ],
        ]);

        // 快捷项：检查更新
        $updateTitle = '检查更新';
        if ($hasUpdate && $updateBadgeLabel !== '') {
            $updateTitle .= ' <span class="oyiso-ab-badge">' . esc_html($updateBadgeLabel) . '</span>';
        }
        $admin_bar->add_node([
            'id'     => 'oyiso-check-update',
            'parent' => 'oyiso-actions',
            'title'  => $updateTitle,
            'href'   => $isStandaloneProductTable ? oyiso_get_update_page_url() : '#oyiso-check-update',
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
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page() || !Oyiso_General_Settings::showAdminBarMenu()) {
            return;
        }
        $customAccentCss = !is_admin() ? Oyiso_General_Settings::buildAdminAccentCss() : '';
        echo '<style>' . $customAccentCss . '
        @keyframes oyiso-pulse-dot {
            0% { transform: scale(1); opacity: 0.8; }
            100% { transform: scale(3); opacity: 0; }
        }
        #wpadminbar #wp-admin-bar-oyiso > a {
            position: relative;
            display: flex !important;
            align-items: center !important;
            gap: 5px !important;
        }
        #wpadminbar #wp-admin-bar-oyiso > a .oyiso-ab-icon {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 18px !important;
            height: 18px !important;
            color: currentColor !important;
            flex-shrink: 0 !important;
        }
        #wpadminbar #wp-admin-bar-oyiso > a .oyiso-ab-icon svg {
            display: block !important;
            width: 18px !important;
            height: 18px !important;
        }
        #wpadminbar .oyiso-admin-bar-update-dot {
            display: inline-block !important;
            width: 6px !important;
            height: 6px !important;
            background-color: var(--oyiso-custom-primary, var(--oyiso-color-accent, #3858e9)) !important;
            border-radius: 50% !important;
            position: absolute !important;
            top: 9px !important;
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
            background-color: var(--oyiso-custom-primary, var(--oyiso-color-accent, #3858e9)) !important;
            border-radius: 50% !important;
            animation: oyiso-pulse-dot 1.5s cubic-bezier(0.24, 0, 0.38, 1) infinite !important;
            box-sizing: border-box !important;
            display: block !important;
        }
        #wpadminbar #wp-admin-bar-oyiso-check-update > a {
            display: flex !important;
            align-items: center !important;
            justify-content: space-between !important;
            gap: 8px !important;
        }
        #wpadminbar .oyiso-ab-badge {
            display: inline-flex !important;
            align-items: center !important;
            height: 17px !important;
            padding: 0 6px !important;
            border-radius: 999px !important;
            background: var(--oyiso-custom-primary, var(--oyiso-color-accent, #3858e9)) !important;
            color: #ffffff !important;
            font-size: 11px !important;
            font-weight: 600 !important;
            line-height: 1 !important;
            letter-spacing: 0.01em !important;
        }
        #wpadminbar #wp-admin-bar-oyiso-clear-cache > a[aria-busy="true"] {
            opacity: 0.65 !important;
            pointer-events: none !important;
        }
        .oyiso-ab-toast {
            position: fixed;
            right: 20px;
            bottom: 20px;
            z-index: 100100;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            max-width: min(380px, calc(100vw - 32px));
            padding: 10px 14px;
            border-radius: 10px;
            background: #18181b;
            color: #fafafa;
            font-size: 13px;
            line-height: 1.45;
            box-shadow: 0 12px 28px rgba(15, 23, 42, 0.28);
            opacity: 0;
            transform: translateY(8px);
            transition: opacity 180ms ease, transform 180ms ease;
            pointer-events: none;
        }
        .oyiso-ab-toast.is-open {
            opacity: 1;
            transform: translateY(0);
        }
        .oyiso-ab-toast.is-error {
            background: #991b1b;
        }
        </style>';
    }
    add_action('admin_head', 'oyiso_admin_bar_update_dot_css');
    add_action('wp_head', 'oyiso_admin_bar_update_dot_css');
}

if (!function_exists('oyiso_render_admin_bar_update_check_modal')) {
    function oyiso_render_admin_bar_update_check_modal(): void {
        if (!is_admin_bar_showing() || !oyiso_can_access_settings_page() || !Oyiso_General_Settings::showAdminBarMenu()) {
            return;
        }

        $config = [
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce('oyiso_plugin_update_check'),
            'clearCacheAction' => Oyiso_General_Settings::CACHE_CLEAR_ACTION,
            'clearCacheNonce' => wp_create_nonce(Oyiso_General_Settings::CACHE_CLEAR_NONCE),
            'updatePageUrl' => oyiso_get_update_page_url(),
            'labels' => [
                'checking' => '正在检查 GitHub 更新…',
                'error' => '检查失败，请稍后重试。',
                'openUpdatePage' => '前往更新页',
                'recheck' => '重新检查',
                'clearingCache' => '正在清除缓存…',
                'clearCacheLabel' => '清除插件缓存',
                'clearCacheSuccess' => '插件缓存已清除',
                'clearCacheError' => '清除缓存失败，请重试。',
            ],
        ];
        ?>
        <style>
        .oyiso-admin-update-modal-backdrop {
            --oyiso-upd-primary: var(--oyiso-custom-primary, var(--oyiso-color-primary, #3858e9));
            --oyiso-upd-primary-hover: var(--oyiso-custom-primary-hover, var(--oyiso-color-primary-hover, #2444d6));
            --oyiso-upd-ring: var(--oyiso-custom-ring, var(--oyiso-ring, rgba(56, 88, 233, 0.22)));
            position: fixed;
            inset: 0;
            z-index: 170030;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            background: var(--oyiso-modal-backdrop, rgba(0, 0, 0, 0.36));
            box-sizing: border-box;
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transition: opacity 180ms ease, visibility 0s linear 220ms;
        }
        .oyiso-admin-update-modal-backdrop.is-open {
            opacity: 1;
            visibility: visible;
            pointer-events: auto;
            transition: opacity 180ms ease, visibility 0s linear 0s;
        }
        .oyiso-admin-update-modal-backdrop *,
        .oyiso-admin-update-modal-backdrop *::before,
        .oyiso-admin-update-modal-backdrop *::after {
            box-sizing: border-box;
        }
        .oyiso-admin-update-modal {
            width: min(448px, 100%);
            max-height: calc(100dvh - 40px);
            display: flex;
            flex-direction: column;
            background: #ffffff;
            border: 1px solid #e4e4e7;
            border-radius: var(--oyiso-radius-xl, 12px);
            box-shadow: 0 20px 50px rgba(15, 23, 42, 0.16), 0 4px 12px rgba(15, 23, 42, 0.06);
            color: #18181b;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", sans-serif;
            font-size: 13.5px;
            line-height: 1.5;
            text-align: left;
            overflow: hidden;
            opacity: 0;
            transform: translate3d(0, 8px, 0) scale(0.97);
            transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
            -webkit-font-smoothing: antialiased;
        }
        .oyiso-admin-update-modal-backdrop.is-open .oyiso-admin-update-modal {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
        }
        .oyiso-admin-update-modal__handle {
            display: none;
            width: 36px;
            height: 4px;
            margin: 9px auto 0;
            border-radius: 999px;
            background: #cbd5e1;
            flex: none;
        }
        .oyiso-admin-update-modal__header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 15px 20px;
            border-bottom: 1px solid #e4e4e7;
            flex: none;
        }
        .oyiso-admin-update-modal__title {
            margin: 0 !important;
            padding: 0 !important;
            font-size: 15.5px !important;
            line-height: 1.35 !important;
            font-weight: 600 !important;
            color: #18181b !important;
            letter-spacing: -0.01em;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-modal__close {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 30px;
            height: 30px;
            min-width: 30px;
            margin: -4px -6px -4px 0;
            padding: 0;
            border: 0 !important;
            border-radius: 7px;
            background: transparent !important;
            color: #71717a !important;
            box-shadow: none;
            cursor: pointer;
            outline: none;
            transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-modal__close:hover:not(:disabled) {
            background: #f4f4f5 !important;
            color: #18181b !important;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-modal__close:focus-visible {
            box-shadow: 0 0 0 3px var(--oyiso-upd-ring);
            color: #18181b !important;
        }
        .oyiso-admin-update-modal__body {
            padding: 18px 20px;
            overflow-y: auto;
            min-height: 96px;
        }
        .oyiso-admin-update-modal__loading {
            display: none;
            align-items: center;
            justify-content: center;
            gap: 10px;
            padding: 18px 4px;
            color: #52525b;
            font-size: 13px;
            font-weight: 500;
            line-height: 1.5;
        }
        .oyiso-admin-update-modal-backdrop.is-loading .oyiso-admin-update-modal__loading {
            display: flex;
        }
        .oyiso-admin-update-modal-backdrop.is-loading .oyiso-admin-update-modal__status {
            display: none;
        }
        .oyiso-admin-update-modal__spinner {
            width: 17px;
            height: 17px;
            flex: none;
            border: 2px solid #d4d4d8;
            border-top-color: var(--oyiso-upd-primary);
            border-radius: 50%;
            animation: oyiso-admin-update-spin 0.75s linear infinite;
        }
        .oyiso-admin-update-modal__card {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding: 0;
            border: 0;
            background: transparent;
        }
        .oyiso-admin-update-modal__card-head {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .oyiso-admin-update-modal__card-icon {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 20px;
            height: 20px;
            flex: none;
            color: var(--oyiso-upd-primary);
        }
        .oyiso-admin-update-modal__card.is-available .oyiso-admin-update-modal__card-icon {
            color: #16a34a;
        }
        .oyiso-admin-update-modal__card.is-error .oyiso-admin-update-modal__card-icon {
            color: #dc2626;
        }
        .oyiso-admin-update-modal__card-label {
            font-size: 14.5px;
            font-weight: 600;
            color: #18181b;
            line-height: 1.35;
        }
        .oyiso-admin-update-modal__card.is-available .oyiso-admin-update-modal__card-label {
            color: #15803d;
        }
        .oyiso-admin-update-modal__card.is-error .oyiso-admin-update-modal__card-label {
            color: #b91c1c;
        }
        .oyiso-admin-update-modal__versions {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
        }
        .oyiso-admin-update-modal__ver {
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding: 10px 12px;
            border: 1px solid #e4e4e7;
            border-radius: 8px;
            background: #fafafa;
        }
        .oyiso-admin-update-modal__ver-k {
            font-size: 11.5px;
            color: #71717a;
            line-height: 1.3;
        }
        .oyiso-admin-update-modal__ver-v {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 13.5px;
            font-weight: 600;
            color: #18181b;
            font-variant-numeric: tabular-nums;
            line-height: 1.35;
        }
        .oyiso-admin-update-modal__card.is-available .oyiso-admin-update-modal__ver--latest {
            border-color: #bbf7d0;
            background: #f0fdf4;
        }
        .oyiso-admin-update-modal__card.is-available .oyiso-admin-update-modal__ver--latest .oyiso-admin-update-modal__ver-v {
            color: #15803d;
        }
        .oyiso-admin-update-modal__desc-group {
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .oyiso-admin-update-modal__card-desc {
            margin: 0 !important;
            color: #52525b;
            font-size: 12.5px !important;
            line-height: 1.55 !important;
        }
        .oyiso-admin-update-modal__card-meta {
            margin: 0 !important;
            color: #71717a;
            font-size: 12px !important;
            line-height: 1.5 !important;
            font-variant-numeric: tabular-nums;
        }
        .oyiso-admin-update-modal__card.is-error .oyiso-admin-update-modal__card-desc {
            color: #b91c1c;
        }
        .oyiso-admin-update-modal__status > p {
            margin: 0 !important;
            color: #52525b;
            font-size: 13px !important;
            line-height: 1.6 !important;
        }
        .oyiso-admin-update-modal__footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 12px 20px;
            border-top: 1px solid #e4e4e7;
            background: #fafafa;
            flex: none;
        }
        .oyiso-admin-update-modal__footer-actions {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            margin-left: auto;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn,
        #oyiso-admin-update-modal a.oyiso-admin-update-btn:link,
        #oyiso-admin-update-modal a.oyiso-admin-update-btn:visited {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            min-height: 34px;
            height: 34px;
            margin: 0;
            padding: 0 14px;
            border: 1px solid #d4d4d8 !important;
            border-radius: 8px;
            background: #ffffff !important;
            color: #18181b !important;
            font-family: inherit;
            font-size: 13px;
            font-weight: 500;
            line-height: 1;
            text-decoration: none !important;
            white-space: nowrap;
            cursor: pointer;
            outline: none;
            box-shadow: 0 1px 2px rgba(20, 25, 38, 0.04);
            transition: border-color 150ms ease, background-color 150ms ease, color 150ms ease, box-shadow 150ms ease, opacity 150ms ease;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn:hover:not(:disabled),
        #oyiso-admin-update-modal a.oyiso-admin-update-btn:hover:not(:disabled) {
            border-color: #b4b4bc !important;
            background: #fafafa !important;
            color: #18181b !important;
            text-decoration: none !important;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn:focus-visible:not(:disabled) {
            border-color: var(--oyiso-upd-primary) !important;
            box-shadow: 0 0 0 3px var(--oyiso-upd-ring);
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn:disabled {
            opacity: 0.55;
            cursor: not-allowed;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--ghost {
            padding: 0 10px;
            border-color: transparent !important;
            background: transparent !important;
            color: #52525b !important;
            box-shadow: none;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--ghost:hover:not(:disabled) {
            border-color: transparent !important;
            background: #f0f0f2 !important;
            color: #18181b !important;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--ghost svg {
            width: 14px;
            height: 14px;
            flex: none;
        }
        .oyiso-admin-update-modal-backdrop.is-loading .oyiso-admin-update-btn--ghost svg {
            animation: oyiso-admin-update-spin 0.8s linear infinite;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--primary,
        #oyiso-admin-update-modal a.oyiso-admin-update-btn--primary:link,
        #oyiso-admin-update-modal a.oyiso-admin-update-btn--primary:visited,
        #oyiso-admin-update-modal a.oyiso-admin-update-btn--primary:active {
            border-color: transparent !important;
            background: var(--oyiso-upd-primary) !important;
            color: #ffffff !important;
            text-decoration: none !important;
            box-shadow: 0 1px 2px color-mix(in srgb, var(--oyiso-upd-primary) 26%, transparent);
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--primary:hover:not(:disabled),
        #oyiso-admin-update-modal a.oyiso-admin-update-btn--primary:hover:not(:disabled) {
            border-color: transparent !important;
            background: var(--oyiso-upd-primary-hover) !important;
            color: #ffffff !important;
            text-decoration: none !important;
        }
        #oyiso-admin-update-modal .oyiso-admin-update-btn--primary:focus-visible:not(:disabled),
        #oyiso-admin-update-modal a.oyiso-admin-update-btn--primary:focus-visible:not(:disabled) {
            border-color: var(--oyiso-upd-primary) !important;
            background: var(--oyiso-upd-primary) !important;
            color: #ffffff !important;
            box-shadow: 0 0 0 3px var(--oyiso-upd-ring);
        }
        @media (max-width: 782px) {
            .oyiso-admin-update-modal-backdrop {
                align-items: flex-end;
                padding: 0;
            }
            .oyiso-admin-update-modal {
                width: 100%;
                max-width: 100vw;
                max-height: 88dvh;
                border-inline: 0;
                border-bottom: 0;
                border-radius: 12px 12px 0 0;
                box-shadow: 0 -10px 32px rgba(15, 23, 42, 0.14);
                opacity: 1;
                transform: translate3d(0, 100%, 0);
                transition: transform 280ms cubic-bezier(0.32, 0.72, 0, 1);
            }
            .oyiso-admin-update-modal-backdrop.is-open .oyiso-admin-update-modal {
                transform: translate3d(0, 0, 0);
            }
            .oyiso-admin-update-modal__handle {
                display: block;
            }
            .oyiso-admin-update-modal__header {
                padding: 12px 16px 13px;
            }
            .oyiso-admin-update-modal__body {
                padding: 16px;
            }
            .oyiso-admin-update-modal__footer {
                padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
            }
            .oyiso-admin-update-btn {
                min-height: 36px;
                height: 36px;
                font-size: 13.5px;
            }
        }
        @media (prefers-reduced-motion: reduce) {
            .oyiso-admin-update-modal-backdrop,
            .oyiso-admin-update-modal,
            .oyiso-admin-update-btn,
            .oyiso-admin-update-modal__close {
                transition: none !important;
            }
            .oyiso-admin-update-modal__spinner,
            .oyiso-admin-update-modal-backdrop.is-loading .oyiso-admin-update-btn--ghost svg {
                animation: none !important;
            }
        }
        @keyframes oyiso-admin-update-spin {
            to { transform: rotate(360deg); }
        }
        </style>
        <div class="oyiso-admin-update-modal-backdrop" id="oyiso-admin-update-modal" aria-hidden="true" inert>
            <div class="oyiso-admin-update-modal" role="dialog" aria-modal="true" aria-labelledby="oyiso-admin-update-modal-title" tabindex="-1">
                <div class="oyiso-admin-update-modal__handle" aria-hidden="true"></div>
                <div class="oyiso-admin-update-modal__header">
                    <h2 class="oyiso-admin-update-modal__title" id="oyiso-admin-update-modal-title">检查更新</h2>
                    <button type="button" class="oyiso-admin-update-modal__close" data-oyiso-update-close aria-label="关闭">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                    </button>
                </div>
                <div class="oyiso-admin-update-modal__body">
                    <div class="oyiso-admin-update-modal__loading">
                        <span class="oyiso-admin-update-modal__spinner" aria-hidden="true"></span>
                        <span data-oyiso-update-loading-text>正在检查 GitHub 更新…</span>
                    </div>
                    <div class="oyiso-admin-update-modal__status" data-oyiso-update-status></div>
                </div>
                <div class="oyiso-admin-update-modal__footer">
                    <button type="button" class="oyiso-admin-update-btn oyiso-admin-update-btn--ghost" data-oyiso-update-recheck>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
                        <span>重新检查</span>
                    </button>
                    <div class="oyiso-admin-update-modal__footer-actions">
                        <button type="button" class="oyiso-admin-update-btn" data-oyiso-update-close>关闭</button>
                        <a class="oyiso-admin-update-btn oyiso-admin-update-btn--primary" href="<?php echo esc_url(oyiso_get_update_page_url()); ?>" data-oyiso-update-page data-oyiso-force-update-page>前往更新页</a>
                    </div>
                </div>
            </div>
        </div>
        <script>
        (function () {
            var config = <?php echo wp_json_encode($config); ?>;
            var modal = document.getElementById('oyiso-admin-update-modal');
            var surface = modal ? modal.querySelector('.oyiso-admin-update-modal') : null;
            var trigger = document.querySelector('#wp-admin-bar-oyiso-check-update > a');
            var status = modal ? modal.querySelector('[data-oyiso-update-status]') : null;
            var updatePageLink = modal ? modal.querySelector('[data-oyiso-update-page]') : null;
            var recheckBtn = modal ? modal.querySelector('[data-oyiso-update-recheck]') : null;
            var loadingText = modal ? modal.querySelector('[data-oyiso-update-loading-text]') : null;

            if (!modal || !surface || !trigger || !status) {
                return;
            }

            var requestSeq = 0;
            var isChecking = false;
            var lastFocused = null;

            var ICON_CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>';
            var ICON_UPDATE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4"/><path d="M12 16V8"/></svg>';
            var ICON_ERROR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>';

            function setOpen(open) {
                if (open) {
                    if (!modal.classList.contains('is-open')) {
                        lastFocused = document.activeElement;
                    }
                    modal.removeAttribute('inert');
                    modal.setAttribute('aria-hidden', 'false');
                    modal.offsetHeight;
                    modal.classList.add('is-open');
                    window.requestAnimationFrame(function () {
                        if (!modal.classList.contains('is-open')) return;
                        try {
                            surface.focus({ preventScroll: true });
                        } catch (e) {}
                    });
                } else {
                    modal.classList.remove('is-open');
                    modal.setAttribute('aria-hidden', 'true');
                    modal.setAttribute('inert', '');
                    if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
                        try {
                            lastFocused.focus({ preventScroll: true });
                        } catch (e) {}
                    }
                    lastFocused = null;
                }
            }

            function setLoading(loading) {
                isChecking = !!loading;
                modal.classList.toggle('is-loading', isChecking);
                if (recheckBtn) {
                    recheckBtn.disabled = isChecking;
                }
            }

            function setStatus(html) {
                status.innerHTML = html || '';
            }

            function escapeHtml(text) {
                var div = document.createElement('div');
                div.textContent = text || '';
                return div.innerHTML;
            }

            function formatVersion(ver) {
                var v = String(ver || '').trim();
                if (!v) return '-';
                return /^v/i.test(v) ? v : ('v' + v);
            }

            function renderResultCard(data) {
                var comparison = data && data.comparison ? data.comparison : null;
                var statusObj = data && data.status ? data.status : null;

                if (!comparison && !statusObj) {
                    setStatus(data && data.statusHtml ? data.statusHtml : '');
                    return;
                }

                var state = comparison && comparison.state ? comparison.state : 'unknown';
                var isAvailable = state === 'available';
                var isError = !!(comparison && comparison.failed) || (statusObj && statusObj.tone === 'error');
                var cardClass = 'oyiso-admin-update-modal__card' + (isAvailable ? ' is-available' : (isError ? ' is-error' : ''));
                var icon = isError ? ICON_ERROR : (isAvailable ? ICON_UPDATE : ICON_CHECK);
                var label = (comparison && comparison.label) ? comparison.label : (isError ? '检查失败' : '检查完成');
                var desc = (statusObj && statusObj.text) ? statusObj.text : '';
                var meta = (statusObj && statusObj.meta) ? statusObj.meta : '';

                var versionsHtml = '';
                if (comparison && (comparison.current || comparison.latest)) {
                    versionsHtml = '<div class="oyiso-admin-update-modal__versions">' +
                        '<div class="oyiso-admin-update-modal__ver">' +
                            '<span class="oyiso-admin-update-modal__ver-k">当前版本</span>' +
                            '<span class="oyiso-admin-update-modal__ver-v">' + escapeHtml(formatVersion(comparison.current)) + '</span>' +
                        '</div>' +
                        '<div class="oyiso-admin-update-modal__ver oyiso-admin-update-modal__ver--latest">' +
                            '<span class="oyiso-admin-update-modal__ver-k">最新版本</span>' +
                            '<span class="oyiso-admin-update-modal__ver-v">' + escapeHtml(formatVersion(comparison.latest)) + '</span>' +
                        '</div>' +
                    '</div>';
                }

                var descHtml = (desc || meta)
                    ? '<div class="oyiso-admin-update-modal__desc-group">'
                        + (desc ? '<p class="oyiso-admin-update-modal__card-desc">' + escapeHtml(desc) + '</p>' : '')
                        + (meta ? '<p class="oyiso-admin-update-modal__card-meta">' + escapeHtml(meta) + '</p>' : '')
                    + '</div>'
                    : '';

                setStatus(
                    '<div class="' + cardClass + '">' +
                        '<div class="oyiso-admin-update-modal__card-head">' +
                            '<span class="oyiso-admin-update-modal__card-icon">' + icon + '</span>' +
                            '<span class="oyiso-admin-update-modal__card-label">' + escapeHtml(label) + '</span>' +
                        '</div>' +
                        versionsHtml +
                        descHtml +
                    '</div>'
                );
            }

            function renderErrorCard(message) {
                setStatus(
                    '<div class="oyiso-admin-update-modal__card is-error">' +
                        '<div class="oyiso-admin-update-modal__card-head">' +
                            '<span class="oyiso-admin-update-modal__card-icon">' + ICON_ERROR + '</span>' +
                            '<span class="oyiso-admin-update-modal__card-label">检查失败</span>' +
                        '</div>' +
                        '<p class="oyiso-admin-update-modal__card-desc">' + escapeHtml(message || config.labels.error) + '</p>' +
                    '</div>'
                );
            }

            function syncAdminBarDot(payload) {
                var link = document.querySelector('#wp-admin-bar-oyiso > a');
                if (link) {
                    link.querySelectorAll('.oyiso-admin-bar-update-dot').forEach(function (dot) {
                        dot.remove();
                    });
                    if (payload && payload.show) {
                        var dot = document.createElement('span');
                        dot.className = 'oyiso-admin-bar-update-dot';
                        link.appendChild(dot);
                    }
                }
                if (trigger) {
                    trigger.querySelectorAll('.oyiso-ab-badge').forEach(function (b) {
                        b.remove();
                    });
                    if (payload && payload.show) {
                        var rawText = String(payload.text || '').trim();
                        var match = rawText.match(/v?\d+\.\d+(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?/);
                        var badgeText = match ? (/^v/i.test(match[0]) ? match[0] : 'v' + match[0]) : '有更新';
                        var badge = document.createElement('span');
                        badge.className = 'oyiso-ab-badge';
                        badge.textContent = badgeText;
                        trigger.appendChild(badge);
                    }
                }
            }

            var abToastEl = null;
            var abToastTimer = 0;
            function showAdminBarToast(message, isError) {
                if (!isError && document.querySelector('.oyiso-settings')) {
                    document.dispatchEvent(new CustomEvent('oyiso-settings-notice', { detail: message }));
                    return;
                }
                if (!abToastEl) {
                    abToastEl = document.createElement('div');
                    abToastEl.className = 'oyiso-ab-toast';
                    abToastEl.setAttribute('role', 'status');
                    abToastEl.setAttribute('aria-live', 'polite');
                    document.body.appendChild(abToastEl);
                }
                abToastEl.textContent = message;
                abToastEl.classList.toggle('is-error', !!isError);
                abToastEl.offsetHeight;
                abToastEl.classList.add('is-open');
                if (abToastTimer) window.clearTimeout(abToastTimer);
                abToastTimer = window.setTimeout(function () {
                    if (abToastEl) abToastEl.classList.remove('is-open');
                }, isError ? 4200 : 2800);
            }

            var clearCacheTrigger = document.querySelector('#wp-admin-bar-oyiso-clear-cache > a');
            var isClearingCache = false;
            if (clearCacheTrigger && clearCacheTrigger.getAttribute('href') === '#oyiso-clear-cache') {
                clearCacheTrigger.addEventListener('click', function (event) {
                    event.preventDefault();
                    if (isClearingCache) return;
                    isClearingCache = true;
                    clearCacheTrigger.setAttribute('aria-busy', 'true');
                    clearCacheTrigger.textContent = config.labels.clearingCache;

                    var body = new URLSearchParams();
                    body.append('action', config.clearCacheAction);
                    body.append('nonce', config.clearCacheNonce);

                    fetch(config.ajaxUrl, {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                        body: body.toString()
                    }).then(function (response) {
                        return response.json();
                    }).then(function (response) {
                        if (response && response.success) {
                            showAdminBarToast((response.data && response.data.message) || config.labels.clearCacheSuccess, false);
                        } else {
                            showAdminBarToast((response && response.data && (response.data.message || response.data.error)) || config.labels.clearCacheError, true);
                        }
                    }).catch(function () {
                        showAdminBarToast(config.labels.clearCacheError, true);
                    }).finally(function () {
                        isClearingCache = false;
                        clearCacheTrigger.removeAttribute('aria-busy');
                        clearCacheTrigger.textContent = config.labels.clearCacheLabel;
                    });
                });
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
                if (isChecking) {
                    return;
                }
                var seq = ++requestSeq;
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
                    if (seq !== requestSeq) return;
                    if (response && response.success && response.data) {
                        renderResultCard(response.data);
                        syncSettingsUpdatePanel(Object.assign({ reloadHistory: true }, response.data));
                        syncAdminBarDot(response.data.headerBadge || null);
                        return;
                    }

                    var message = response && response.data && response.data.message
                        ? response.data.message
                        : config.labels.error;
                    renderErrorCard(message);
                    syncSettingsUpdatePanel({
                        status: { text: message, tone: 'error' },
                        action: { hasUpdate: false, upgradeUrl: '', disabledReason: '' }
                    });
                }).catch(function () {
                    if (seq !== requestSeq) return;
                    renderErrorCard(config.labels.error);
                    syncSettingsUpdatePanel({
                        status: { text: config.labels.error, tone: 'error' },
                        action: { hasUpdate: false, upgradeUrl: '', disabledReason: '' }
                    });
                }).finally(function () {
                    if (seq === requestSeq) {
                        setLoading(false);
                    }
                });
            }

            if (loadingText && config.labels.checking) {
                loadingText.textContent = config.labels.checking;
            }
            if (updatePageLink) {
                updatePageLink.textContent = config.labels.openUpdatePage;
                updatePageLink.setAttribute('href', config.updatePageUrl);
            }
            if (recheckBtn) {
                recheckBtn.addEventListener('click', function (event) {
                    event.preventDefault();
                    checkUpdate();
                });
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
                var closeTrigger = event.target && event.target.closest
                    ? event.target.closest('[data-oyiso-update-close]')
                    : null;
                if (event.target === modal || closeTrigger) {
                    setOpen(false);
                }
            });

            document.addEventListener('keydown', function (event) {
                if (!modal.classList.contains('is-open')) {
                    return;
                }
                if (event.key === 'Escape') {
                    setOpen(false);
                    return;
                }
                if (event.key === 'Tab') {
                    var focusables = Array.prototype.slice.call(
                        surface.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
                    ).filter(function (el) {
                        return !el.hidden && el.offsetParent !== null;
                    });
                    if (!focusables.length) {
                        event.preventDefault();
                        surface.focus({ preventScroll: true });
                        return;
                    }
                    var first = focusables[0];
                    var last = focusables[focusables.length - 1];
                    if (event.shiftKey) {
                        if (document.activeElement === first || !surface.contains(document.activeElement)) {
                            event.preventDefault();
                            last.focus({ preventScroll: true });
                        }
                    } else if (document.activeElement === last || !surface.contains(document.activeElement)) {
                        event.preventDefault();
                        first.focus({ preventScroll: true });
                    }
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
Oyiso_General_Settings::register();

$dir = plugin_dir_path(__FILE__);
require_once $dir . 'wp-optimize/index.php';
require_once $dir . 'code-analytics/index.php';
require_once $dir . 'notifications/index.php';
require_once $dir . 'plugin-extensions/index.php';
require_once $dir . 'settings-rest.php';
require_once $dir . 'mcp-server.php';
require_once $dir . 'ai-agent/index.php';
require_once $dir . 'update-backup/index.php';
