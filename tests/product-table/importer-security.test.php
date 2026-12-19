<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;
require_once dirname(__DIR__, 2) . '/src/plugin-extensions/woocommerce-product-table/importer.php';

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
};

// 1. Price normalization handles thousand separators & locales accurately
$normPrice = new ReflectionMethod(Oyiso_WC_Product_Table_Importer::class, 'normalizePrice');
$normPrice->setAccessible(true);

$priceCases = [
    '$1,299.00' => '1299.00',
    '1,299' => '1299',
    '1,234,567.89' => '1234567.89',
    '1.299,50 €' => '1299.50',
    '1 299,00 zł' => '1299.00',
    '69,00 zł' => '69.00',
    '12.00 zł - 18.00 zł' => '12.00',
    '0,125' => '0.125',
    '29.90' => '29.90',
    '-' => '',
    '' => '',
];
foreach ($priceCases as $input => $expected) {
    $actual = $normPrice->invoke(null, $input);
    $check($actual === $expected, "normalizePrice('{$input}') expected '{$expected}', got " . var_export($actual, true));
}

// 2. SSRF target validation blocks IPv4 private/metadata/CGNAT, IPv6 loopback/ULA/mapped-IPv4, non-standard ports, inline credentials
$resolveTarget = new ReflectionMethod(Oyiso_WC_Product_Table_Importer::class, 'resolveSafeImageTarget');
$resolveTarget->setAccessible(true);

$blockedUrls = [
    'http://127.0.0.1/secret.png',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/internal.jpg',
    'http://192.168.1.1/router.png',
    'http://100.64.0.1/cgnat.png',
    'http://[::1]/loopback.png',
    'http://[fc00::1]/ula.png',
    'http://[::ffff:169.254.169.254]/mapped-meta.png',
    'https://93.184.216.34:8443/custom-port.png',
    'https://user:pass@93.184.216.34/creds.png',
    'file:///etc/passwd',
];
foreach ($blockedUrls as $badUrl) {
    $res = $resolveTarget->invoke(null, $badUrl);
    $check(is_wp_error($res), "resolveSafeImageTarget must reject {$badUrl}.");
}

$okPublicIp = $resolveTarget->invoke(null, 'https://93.184.216.34/image.webp');
$check(
    is_array($okPublicIp) && $okPublicIp['pinned_ip'] === '93.184.216.34' && $okPublicIp['port'] === 443,
    'resolveSafeImageTarget accepts public HTTPS IP on port 443.'
);

// 3. Product table bootstrap payload never exposes plaintext access_key to browser DOM
$orig = get_option('oyiso', null);
$origVault = get_option(Oyiso_Secrets::VAULT_OPTION, null);
try {
    update_option('oyiso', [
        'oyiso_wc_product_table_enabled' => true,
        'oyiso_wc_product_table_options' => [
            'slug' => 'catalog',
            'access_mode' => 'token',
            'access_key' => 'super_secret_token_9999',
        ],
    ]);
    $_COOKIE['oyiso_pt_access'] = hash_hmac('sha256', 'super_secret_token_9999', wp_salt('auth'));
    $payload = Oyiso_WC_Product_Table::getBootstrapPayload();
    $check(
        !isset($payload['ajax']['access_key'])
        && !str_contains((string) wp_json_encode($payload), 'super_secret_token_9999'),
        'getBootstrapPayload must never embed plaintext access_key in client JSON.'
    );
    unset($_COOKIE['oyiso_pt_access']);
} finally {
    if ($orig === null) {
        delete_option('oyiso');
    } else {
        update_option('oyiso', $orig);
    }
    if ($origVault === null) {
        delete_option(Oyiso_Secrets::VAULT_OPTION);
    } else {
        update_option(Oyiso_Secrets::VAULT_OPTION, $origVault, false);
    }
    Oyiso_Secrets::resetCache();
}

echo "Product Table Importer & Access Security PHP checks passed ({$checks} assertions).\n";
