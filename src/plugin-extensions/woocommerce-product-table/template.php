<?php

defined('ABSPATH') || exit;

$payload = Oyiso_WC_Product_Table::getBootstrapPayload();
$site_name = trim((string) ($payload['summary']['site_name'] ?? get_bloginfo('name')));
$document_title = $site_name !== '' ? '商品目录 - ' . $site_name : '商品目录';
?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
    <meta charset="<?php bloginfo('charset'); ?>">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <meta name="referrer" content="no-referrer">
    <title><?php echo esc_html($document_title); ?></title>
    <?php Oyiso_WC_Product_Table::printHeadAssets(); ?>
</head>
<body <?php body_class('oyiso-wc-product-table-body'); ?>>
<div id="oyiso-product-table-root"></div>
<script type="application/json" id="oyiso-product-table-data"><?php echo wp_json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP); ?></script>
<?php Oyiso_WC_Product_Table::printFooterAssets(); ?>
</body>
</html>
