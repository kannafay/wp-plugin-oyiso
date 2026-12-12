<?php

defined('ABSPATH') || exit;

$payload = Oyiso_WC_Product_Table::getBootstrapPayload();
$document_title = '产品资料总览 - ' . (string) ($payload['summary']['site_name'] ?? get_bloginfo('name'));
?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
    <meta charset="<?php bloginfo('charset'); ?>">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow">
    <title><?php echo esc_html($document_title); ?></title>
    <?php wp_head(); ?>
</head>
<body <?php body_class('oyiso-wc-product-table-body'); ?>>
<?php
if (function_exists('wp_body_open')) {
    wp_body_open();
}
?>
<div id="oyiso-product-table-root"></div>
<script type="application/json" id="oyiso-product-table-data"><?php echo wp_json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP); ?></script>
<?php wp_footer(); ?>
</body>
</html>
