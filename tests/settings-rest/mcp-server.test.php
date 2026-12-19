<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('DISABLE_WP_CRON', true);
$wordpressRoot = getenv('OYISO_WP_ROOT') ?: dirname(__DIR__, 5);
require_once $wordpressRoot . '/wp-includes/plugin.php';
add_filter('pre_http_request', static fn(): WP_Error => new WP_Error('oyiso_test_http_blocked', 'Outbound HTTP is disabled during this check.'));
add_filter('action_scheduler_allow_async_request_runner', '__return_false');
require $wordpressRoot . '/wp-load.php';

if (!class_exists(Oyiso_MCP_Server::class) || wp_using_ext_object_cache()) {
    throw new RuntimeException('Run this check on local WordPress with Oyiso_MCP_Server and default object cache.');
}

$adminId = (int) (get_users(['role' => 'administrator', 'fields' => 'ID', 'number' => 1])[0] ?? 0);
if (!$adminId) {
    throw new RuntimeException('The check requires an existing local administrator.');
}

$checks = 0;
$check = static function (bool $passed, string $message) use (&$checks): void {
    ++$checks;
    if (!$passed) {
        throw new RuntimeException($message);
    }
};

$route = '/oyiso/v1/mcp';
$postRaw = static function (string $body, string $method = 'POST', array $headers = []) use ($route): WP_REST_Response {
    $req = new WP_REST_Request($method, $route);
    $req->set_header('Content-Type', 'application/json');
    foreach ($headers as $k => $v) {
        $req->set_header($k, $v);
    }
    $req->set_body($body);
    return rest_do_request($req);
};
$rpc = static fn(string $method, array $params = [], mixed $id = 1): WP_REST_Response => $postRaw(
    json_encode(['jsonrpc' => '2.0', 'id' => $id, 'method' => $method, 'params' => $params], JSON_THROW_ON_ERROR)
);

$originalTable = $wpdb->options;
$testTable = 'oyiso_mcp_test_' . bin2hex(random_bytes(8));
$check($wpdb->query($wpdb->prepare('CREATE TEMPORARY TABLE %i LIKE %i', $testTable, $originalTable)) !== false, 'Could not create temporary options table.');
$wpdb->options = $testTable;
wp_cache_flush();

try {
    // 1. Auth and default-disabled checks
    wp_set_current_user(0);
    $check($rpc('ping')->get_status() === 401, 'Anonymous MCP request must be rejected with 401.');

    wp_set_current_user($adminId);
    $deny = static fn(array $caps, string $cap): array => $cap === 'manage_options' ? ['do_not_allow'] : $caps;
    add_filter('map_meta_cap', $deny, 10, 2);
    $check($rpc('ping')->get_status() === 403, 'MCP requires manage_options.');
    remove_filter('map_meta_cap', $deny, 10);

    update_option('oyiso', ['oyiso_rest_api_enabled' => '1', 'oyiso_mcp_enabled' => '0']);
    $check($rpc('ping')->get_status() === 403, 'MCP must stay disabled independently of REST API.');
    if (function_exists('wp_get_ability')) {
        $ability = wp_get_ability('oyiso/get-settings');
        $check($ability !== null, 'oyiso/get-settings ability must be registered.');
        $check($ability->check_permissions([]) !== true, 'Ability permission must be denied when oyiso_mcp_enabled is off.');
    }

    // 2. Enable MCP ONLY (REST API off) - verifies independence
    update_option('oyiso', [
        'oyiso_rest_api_enabled' => '0',
        'oyiso_mcp_enabled' => '1',
        'bot_token' => 'secret-bot-token',
        'oyiso_custom_code_head' => '<script>secret()</script>',
    ]);

    // GET returns 405, DELETE returns 200
    $check($postRaw('', 'GET')->get_status() === 405, 'GET /oyiso/v1/mcp must return 405.');
    $check($postRaw('', 'DELETE')->get_status() === 200, 'DELETE /oyiso/v1/mcp must acknowledge cleanly.');

    // Malformed JSON -> HTTP 400; invalid JSON-RPC payload -> -32600; unknown method -> -32601
    $badJson = $postRaw('{');
    $check($badJson->get_status() === 400, 'Malformed JSON must return HTTP 400.');
    $invalidRpc = $postRaw('{"hello":"world"}');
    $check($invalidRpc->get_status() === 200 && ($invalidRpc->get_data()['error']['code'] ?? 0) === -32600, 'Non-JSON-RPC payload must return -32600.');
    $unknownMethod = $rpc('unknown/method', [], 99);
    $check($unknownMethod->get_status() === 200 && ($unknownMethod->get_data()['error']['code'] ?? 0) === -32601, 'Unknown method must return -32601.');

    // Initialize + protocol negotiation (2025-11-25 & 2025-06-18)
    $initLatest = $rpc('initialize', ['protocolVersion' => '2025-11-25', 'capabilities' => [], 'clientInfo' => ['name' => 'test', 'version' => '1.0']], 100);
    $check($initLatest->get_status() === 200, 'initialize with 2025-11-25 must succeed.');
    $check(($initLatest->get_data()['result']['protocolVersion'] ?? '') === '2025-11-25', 'initialize must echo 2025-11-25.');
    $check(($initLatest->get_headers()['MCP-Protocol-Version'] ?? '') === '2025-11-25', 'MCP-Protocol-Version header must match 2025-11-25.');

    $init = $rpc('initialize', ['protocolVersion' => '2025-06-18', 'capabilities' => [], 'clientInfo' => ['name' => 'test', 'version' => '1.0']], 1);
    $check($init->get_status() === 200, 'initialize must succeed.');
    $initData = $init->get_data();
    $check($initData['result']['protocolVersion'] === '2025-06-18', 'initialize must echo supported protocol version.');
    $check(($init->get_headers()['MCP-Protocol-Version'] ?? '') === '2025-06-18', 'MCP-Protocol-Version response header must match.');
    $check($initData['result']['serverInfo']['name'] === 'oyiso-plugin', 'serverInfo name must be oyiso-plugin.');

    // Notification without id -> 202 Accepted
    $notif = $postRaw(json_encode(['jsonrpc' => '2.0', 'method' => 'notifications/initialized'], JSON_THROW_ON_ERROR));
    $check($notif->get_status() === 202, 'JSON-RPC notifications must return HTTP 202.');

    // Ping
    $ping = $rpc('ping', [], 2);
    $check($ping->get_status() === 200 && isset($ping->get_data()['result']), 'ping must succeed.');

    // tools/list
    $list = $rpc('tools/list', [], 3);
    $tools = $list->get_data()['result']['tools'] ?? [];
    $toolNames = array_column($tools, 'name');
    $check(count($tools) === 7, 'tools/list must expose all 7 Oyiso MCP tools.');
    $check(in_array('oyiso-get-settings', $toolNames, true) && in_array('oyiso-update-settings', $toolNames, true), 'Core settings tools must be listed.');

    // tools/call: overview + schema + dynamic options
    $overviewCall = $rpc('tools/call', ['name' => 'oyiso-get-overview', 'arguments' => []], 4)->get_data();
    $check($overviewCall['result']['isError'] === false && $overviewCall['result']['structuredContent']['modules']['api']['mcp_enabled'] === true, 'oyiso-get-overview must return live MCP state.');

    $schemaCall = $rpc('tools/call', ['name' => 'oyiso-get-settings-schema', 'arguments' => ['group' => 'security']], 5)->get_data();
    $check($schemaCall['result']['isError'] === false && isset($schemaCall['result']['structuredContent']['fields']['opt-disable-pingback']), 'oyiso-get-settings-schema must filter by group.');

    $dynCall = $rpc('tools/call', ['name' => 'oyiso-list-dynamic-options', 'arguments' => []], 6)->get_data();
    $check($dynCall['result']['isError'] === false && isset($dynCall['result']['structuredContent']['comment_post_types']), 'oyiso-list-dynamic-options must return live site options.');

    // tools/call: update settings & verify secrets rejected
    $badPatch = $rpc('tools/call', ['name' => 'oyiso-update-settings', 'arguments' => ['settings' => ['bot_token' => 'hijack']]], 7)->get_data();
    $check($badPatch['result']['isError'] === true, 'Updating secret field via MCP must fail with isError: true.');

    $goodPatch = $rpc('tools/call', [
        'name' => 'oyiso/update-settings',
        'arguments' => [
            'settings' => [
                'opt-disable-pingback' => true,
                'opt-login-max-attempts' => 6,
            ],
        ],
    ], 8)->get_data();
    $check($goodPatch['result']['isError'] === false
        && $goodPatch['result']['structuredContent']['settings']['opt-disable-pingback'] === true
        && $goodPatch['result']['structuredContent']['settings']['opt-login-max-attempts'] === 6, 'oyiso-update-settings (and slash alias) must save valid settings.');

    $readBack = $rpc('tools/call', ['name' => 'oyiso-get-settings', 'arguments' => ['group' => 'security']], 9)->get_data();
    $secSettings = $readBack['result']['structuredContent']['settings'] ?? [];
    $check($secSettings['opt-disable-pingback'] === true && !isset($secSettings['bot_token']) && !isset($secSettings['oyiso_custom_code_head']), 'oyiso-get-settings must return saved values and omit secrets/code.');

    // Shortcut tool: checkout maintenance
    if (class_exists('Oyiso_WC_Checkout_Maintenance')) {
        $maintSet = $rpc('tools/call', [
            'name' => 'oyiso-set-checkout-maintenance',
            'arguments' => ['enabled' => true, 'template' => 'soft', 'theme' => 'dark', 'title' => 'Paused'],
        ], 10)->get_data();
        $check($maintSet['result']['isError'] === false
            && $maintSet['result']['structuredContent']['enabled'] === true
            && $maintSet['result']['structuredContent']['options']['template'] === 'soft'
            && $maintSet['result']['structuredContent']['options']['theme'] === 'dark', 'oyiso-set-checkout-maintenance must update checkout maintenance.');

        $maintStatus = $rpc('tools/call', ['name' => 'oyiso-get-maintenance-status', 'arguments' => []], 11)->get_data();
        $check($maintStatus['result']['isError'] === false
            && $maintStatus['result']['structuredContent']['checkout_maintenance']['enabled'] === true, 'oyiso-get-maintenance-status must reflect enabled maintenance.');
    }

    if (class_exists('Oyiso_WC_Post_Product_Cards')) {
        $cardsSchema = $rpc('tools/call', ['name' => 'oyiso-get-settings-schema', 'arguments' => ['group' => 'wc_post_cards']], 15)->get_data();
        $check($cardsSchema['result']['isError'] === false
            && isset($cardsSchema['result']['structuredContent']['fields']['oyiso_wc_post_product_cards_enabled'])
            && isset($cardsSchema['result']['structuredContent']['fields']['oyiso_wc_post_product_cards_options']), 'MCP schema must expose wc_post_cards group.');

        $cardsPatch = $rpc('tools/call', [
            'name' => 'oyiso-update-settings',
            'arguments' => [
                'settings' => [
                    'oyiso_wc_post_product_cards_enabled' => true,
                    'oyiso_wc_post_product_cards_options' => ['template' => 'glass', 'placement' => 'after_content'],
                ],
            ],
        ], 16)->get_data();
        $check($cardsPatch['result']['isError'] === false
            && $cardsPatch['result']['structuredContent']['settings']['oyiso_wc_post_product_cards_enabled'] === true
            && $cardsPatch['result']['structuredContent']['settings']['oyiso_wc_post_product_cards_options']['template'] === 'glass', 'MCP update-settings must save post product cards settings.');

        $cardsOverview = $rpc('tools/call', ['name' => 'oyiso-get-overview', 'arguments' => []], 17)->get_data();
        $check(($cardsOverview['result']['structuredContent']['modules']['woocommerce']['post_product_cards_enabled'] ?? false) === true, 'MCP get-overview must report post_product_cards_enabled.');

        $cardsDyn = $rpc('tools/call', ['name' => 'oyiso-list-dynamic-options', 'arguments' => []], 18)->get_data();
        $check(!empty($cardsDyn['result']['structuredContent']['post_product_cards_templates'])
            && !empty($cardsDyn['result']['structuredContent']['post_product_cards_placements']), 'MCP list-dynamic-options must expose post product cards templates and placements.');
    }

    // Resources list & read
    $resList = $rpc('resources/list', [], 12)->get_data();
    $check(count($resList['result']['resources'] ?? []) === 3, 'resources/list must return 3 resources.');
    $resRead = $rpc('resources/read', ['uri' => 'oyiso://settings'], 13)->get_data();
    $decodedRes = json_decode($resRead['result']['contents'][0]['text'] ?? '', true);
    $check(is_array($decodedRes) && $decodedRes['opt-disable-pingback'] === true && !isset($decodedRes['bot_token']), 'resources/read oyiso://settings must return sanitized settings JSON.');

    $resMissing = $rpc('resources/read', ['uri' => 'oyiso://unknown'], 14)->get_data();
    $check(($resMissing['error']['code'] ?? 0) === -32002, 'Unknown resource URI must return -32002.');

    // WordPress Abilities API & mcp-adapter exposure + internal agent non-recursion check
    if (function_exists('wp_get_ability')) {
        $ability = wp_get_ability('oyiso/get-settings');
        $meta = $ability->get_meta();
        $check(($meta['mcp']['public'] ?? false) === true, 'Public MCP ability must declare meta.mcp.public = true for mcp-adapter.');
        $check($ability->check_permissions([]) === true, 'Ability permission must pass when admin + oyiso_mcp_enabled.');
        $exec = $ability->execute(['group' => 'security']);
        $check(!is_wp_error($exec) && ($exec['settings']['opt-disable-pingback'] ?? false) === true, 'Ability execution must return live settings.');
    }
    if (class_exists('Oyiso_Agent_MCP')) {
        $agentCatalog = Oyiso_Agent_MCP::catalog();
        $check(!isset($agentCatalog['oyiso/get-settings']), 'Internal AI Agent MCP catalog must not ingest oyiso/* server abilities.');
    }
} finally {
    $wpdb->options = $originalTable;
    wp_cache_flush();
    wp_set_current_user(0);
}

echo "MCP server checks passed ({$checks} assertions).\n";
