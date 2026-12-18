<?php

defined('ABSPATH') || exit;

if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'id'       => 'plugin-extensions',
        'title'    => '插件扩展',
        'icon'     => 'fas fa-puzzle-piece',
        'priority' => 20,
    ]);
}

require_once __DIR__ . '/elementor-widgets/settings.php';
require_once __DIR__ . '/elementor-widgets/index.php';
require_once __DIR__ . '/seopress/index.php';
require_once __DIR__ . '/seopress/settings.php';
require_once __DIR__ . '/compliance-popup/index.php';
require_once __DIR__ . '/compliance-popup/settings.php';

if (class_exists(Oyiso_Admin_Settings::class)) {
    $third_party_fields = [];
    if (function_exists('oyiso_elementor_widgets_get_fields')) {
        $third_party_fields = array_merge($third_party_fields, oyiso_elementor_widgets_get_fields());
    }
    if (function_exists('oyiso_seopress_get_fields')) {
        $third_party_fields = array_merge($third_party_fields, oyiso_seopress_get_fields());
    }
    Oyiso_Admin_Settings::register([
        'parent'   => 'plugin-extensions',
        'id'       => 'third-party',
        'tab_id'   => 'content/third-party',
        'title'    => '插件扩展',
        'icon'     => 'fas fa-puzzle-piece',
        'priority' => 20,
        'fields'   => $third_party_fields,
    ]);
}

// WooCommerce 插件扩展（设置页始终可见，运行时 Hook 在各模块内按 WooCommerce 启用状态按需挂载）
add_action('plugins_loaded', function () {
    require_once __DIR__ . '/woocommerce-checkout-form/checkout-protection.php';
    if (class_exists('WooCommerce')) {
        $securityOptions = get_option('oyiso', []);
        Oyiso_WC_Checkout_Protection::register(is_array($securityOptions) && !empty($securityOptions['opt-checkout-input-protection']));
    }
    require_once __DIR__ . '/wc-admin-modals/index.php';
    require_once __DIR__ . '/woocommerce-product-table/index.php';
    require_once __DIR__ . '/woocommerce-quick-attributes/settings.php';
    require_once __DIR__ . '/woocommerce-variation-split/settings.php';
    require_once __DIR__ . '/woocommerce-variation-split/index.php';
    require_once __DIR__ . '/woocommerce-variation-inline/settings.php';
    require_once __DIR__ . '/woocommerce-variation-inline/index.php';
    require_once __DIR__ . '/woocommerce-variation-swatches/index.php';
    require_once __DIR__ . '/woocommerce-variation-swatches/settings.php';
    require_once __DIR__ . '/woocommerce-post-product-cards/index.php';
    require_once __DIR__ . '/woocommerce-post-product-cards/settings.php';
    require_once __DIR__ . '/woocommerce-shipping-maintenance/index.php';
    require_once __DIR__ . '/woocommerce-shipping-maintenance/settings.php';
    require_once __DIR__ . '/woocommerce-checkout-maintenance/index.php';
    require_once __DIR__ . '/woocommerce-checkout-maintenance/settings.php';
    require_once __DIR__ . '/woocommerce-checkout-form/index.php';
    require_once __DIR__ . '/woocommerce-poland-checkout/index.php';
    require_once __DIR__ . '/woocommerce-checkout-form/settings.php';
    require_once __DIR__ . '/woocommerce-product-table/settings.php';
    require_once __DIR__ . '/woocommerce-quick-attributes/index.php';
});

add_action('plugins_loaded', static function (): void {
    if (!class_exists(Oyiso_Admin_Settings::class)) {
        return;
    }

    $storefront_fields = [];
    if (function_exists('oyiso_wc_variation_swatches_get_fields')) {
        $storefront_fields = array_merge($storefront_fields, oyiso_wc_variation_swatches_get_fields());
    }
    if (function_exists('oyiso_wc_post_product_cards_get_fields')) {
        $storefront_fields = array_merge($storefront_fields, oyiso_wc_post_product_cards_get_fields());
    }
    if (function_exists('oyiso_compliance_popup_get_fields')) {
        $storefront_fields = array_merge($storefront_fields, oyiso_compliance_popup_get_fields());
    }

    if ($storefront_fields !== []) {
        Oyiso_Admin_Settings::register([
            'parent' => 'plugin-extensions',
            'id' => 'wc-storefront-display',
            'tab_id' => 'shop/storefront-display',
            'title' => '前台展示',
            'icon' => 'fas fa-store',
            'priority' => 9,
            'fields' => $storefront_fields,
        ]);
    }
}, 20);
