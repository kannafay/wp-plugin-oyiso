<?php

declare(strict_types=1);

if (!in_array(PHP_SAPI, ['cli', 'phpdbg'], true)) {
    http_response_code(404);
    exit;
}

use PHPUnit\Framework\TestCase;
use WordPress\AiClient\Messages\DTO\MessagePart;
use WordPress\AiClient\Messages\DTO\ModelMessage;
use WordPress\AiClient\Tools\DTO\FunctionCall;

final class MCPTest extends TestCase
{
    private array $options;
    private array $tasks = [];
    private array $registered = [];
    private int $writes = 0;
    private bool $permission = true;

    protected function setUp(): void
    {
        $this->options = Oyiso_Agent_Config::options();
        update_option('oyiso', ['agent_enabled' => true, 'agent_mcp_namespaces' => ['fixture-mcp']], false);
        wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
        foreach (['read', 'write', 'unknown', 'private', 'large', 'throws', 'error'] as $kind) {
            $name = 'fixture-mcp/' . $kind;
            $args = [
                'label' => 'Fixture ' . $kind,
                'description' => 'Fixture MCP tool ' . $kind,
                'category' => 'oyiso-agent',
                'input_schema' => ['type' => 'object', 'properties' => ['value' => ['type' => 'string']], 'additionalProperties' => false, 'default' => new stdClass()],
                'output_schema' => ['type' => 'object', 'additionalProperties' => true],
                'permission_callback' => fn(): bool => $this->permission && current_user_can('manage_options'),
                'execute_callback' => function (mixed $input) use ($kind): array|WP_Error {
                    if ($kind === 'throws') throw new RuntimeException('Fixture failure');
                    if ($kind === 'error') return new WP_Error('fixture_error', 'Fixture error');
                    if (in_array($kind, ['write', 'unknown'], true)) $this->writes++;
                    return ['value' => $kind === 'large' ? str_repeat('大', 18000) : ((array) $input)['value'] ?? 'empty'];
                },
                'meta' => ['mcp' => ['public' => $kind !== 'private'], 'annotations' => $kind === 'unknown' ? [] : ['readonly' => in_array($kind, ['read', 'large'], true)]],
            ];
            self::assertInstanceOf(WP_Ability::class, WP_Abilities_Registry::get_instance()->register($name, $args));
            $this->registered[] = $name;
        }
        update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => ['fixture-mcp/write', 'fixture-mcp/unknown', 'fixture-mcp/throws', 'fixture-mcp/error']]), false);
    }

    protected function tearDown(): void
    {
        Oyiso_Agent_Abilities::bind(null);
        wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
        foreach ($this->registered as $name) wp_unregister_ability($name);
        foreach ($this->tasks as $id) {
            wp_clear_scheduled_hook(Oyiso_Agent_Runner::HOOK, [$id]);
            as_unschedule_all_actions(Oyiso_Agent_Runner::HOOK, [$id], 'oyiso-agent');
            Oyiso_Agent_Store::unlock('run_' . $id);
            delete_option('oyiso_agent_lock_run_' . $id);
            wp_delete_post($id, true);
        }
        update_option('oyiso', $this->options, false);
    }

    private function task(): array
    {
        $run = Oyiso_Agent_Store::create('MCP integration fixture');
        self::assertIsArray($run);
        $this->tasks[] = $run['id'];
        return $run;
    }

    private function call(array &$run, string $name, string $json = '{}'): array|WP_Error
    {
        Oyiso_Agent_Abilities::bind(new Oyiso_Agent_Tools($run));
        return wp_get_ability('oyiso/mcp-call-tool')->execute(['name' => $name, 'input_json' => $json]);
    }

    private function request(array $run, string $actionId, string $decision = 'execute'): WP_REST_Response
    {
        $request = new WP_REST_Request('POST', '/oyiso-agent/v1/runs/' . $run['id'] . '/mcp/' . $actionId);
        $request->set_param('action', $decision);
        return rest_do_request($request);
    }

    public function testCatalogAndDiscoveryOnlyExposePublicSelectedNamespaces(): void
    {
        $reserved = Oyiso_Agent_MCP::BUILTIN_NAMESPACE . '/read';
        WP_Abilities_Registry::get_instance()->register($reserved, [
            'label' => 'Reserved source fixture', 'description' => 'The internal enable flag is not a public plugin namespace.', 'category' => 'oyiso-agent',
            'input_schema' => ['type' => 'object'], 'output_schema' => ['type' => 'object'],
            'permission_callback' => static fn(): bool => true, 'execute_callback' => static fn(): array => [],
            'meta' => ['mcp' => ['public' => true], 'annotations' => ['readonly' => true]],
        ]);
        $this->registered[] = $reserved;
        $catalog = Oyiso_Agent_MCP::catalog();
        self::assertArrayNotHasKey($reserved, $catalog);
        self::assertArrayNotHasKey('fixture-mcp/private', $catalog);
        self::assertArrayNotHasKey('mcp-adapter/execute-ability', $catalog);
        self::assertArrayNotHasKey('oyiso/apply-product-update', $catalog);
        self::assertSame('fixture-mcp（6 个工具）', Oyiso_Agent_MCP::namespaceOptions()['fixture-mcp']);
        $run = $this->task();
        $list = Oyiso_Agent_MCP::call('mcp-list-tools', ['search' => 'read'], $run);
        self::assertSame(['fixture-mcp/read'], array_column($list['tools'], 'name'));
        self::assertSame([], Oyiso_Agent_MCP::call('mcp-list-tools', ['page' => 2], $run)['tools']);
        $info = Oyiso_Agent_MCP::call('mcp-describe-tool', ['name' => 'fixture-mcp/write'], $run);
        self::assertFalse($info['readonly']);
        self::assertArrayHasKey('value', $info['input_schema']['properties']);
        self::assertTrue(Oyiso_Agent_MCP::call('mcp-describe-tool', ['name' => 'fixture-mcp/read'], $run)['readonly']);
        update_option('oyiso', ['agent_enabled' => true, 'agent_plugin_tools_version' => '2', 'agent_mcp_namespaces' => 'invalid'], false);
        self::assertSame([], Oyiso_Agent_MCP::selected());
        self::assertNotContains('oyiso/mcp-call-tool', Oyiso_Agent_Abilities::allowed());
        update_option('oyiso', ['agent_enabled' => true, 'agent_plugin_tools_version' => '2', 'agent_mcp_namespaces' => ['mcp-adapter']], false);
        self::assertSame([], Oyiso_Agent_MCP::selected());
    }

    public function testReadsValidateArgumentsAndPermissionsAndLimitOutput(): void
    {
        $run = $this->task();
        self::assertSame(['output' => ['value' => 'hello']], $this->call($run, 'fixture-mcp/read', '{"value":"hello"}'));
        self::assertSame(['output' => ['value' => 'empty']], $this->call($run, 'fixture-mcp/read'));
        foreach (['[]', 'null', '{broken', '{"unexpected":true}', '{"value":3}'] as $json) self::assertInstanceOf(WP_Error::class, $this->call($run, 'fixture-mcp/read', $json));
        self::assertInstanceOf(WP_Error::class, $this->call($run, 'fixture-mcp/private'));
        $large = $this->call($run, 'fixture-mcp/large');
        self::assertTrue($large['truncated']);
        self::assertLessThanOrEqual(24000, strlen($large['output']));
        $this->permission = false;
        self::assertSame('agent_mcp_forbidden', $this->call($run, 'fixture-mcp/read')->get_error_code());
    }

    public function testOfficialExposurePolicyHonorsPublicFallbackOverridesAndToolType(): void
    {
        $cases = [
            'public' => [['public' => true], true],
            'null-mcp' => [['public' => true, 'mcp' => null], true],
            'null-override' => [['public' => true, 'mcp' => ['public' => null]], true],
            'opt-out' => [['public' => true, 'mcp' => ['public' => false]], false],
            'opt-in' => [['public' => false, 'mcp' => ['public' => true]], true],
            'private' => [[], false],
            'malformed' => [['public' => true, 'mcp' => 'invalid'], false],
            'resource' => [['public' => true, 'mcp' => ['type' => 'resource']], false],
            'prompt' => [['public' => true, 'mcp' => ['type' => 'prompt']], false],
        ];
        foreach ($cases as $key => [$meta, $public]) {
            $name = 'fixture-exposure/' . $key;
            self::assertInstanceOf(WP_Ability::class, WP_Abilities_Registry::get_instance()->register($name, [
                'label' => 'Exposure ' . $key, 'description' => 'Official MCP exposure regression.', 'category' => 'oyiso-agent',
                'input_schema' => ['type' => 'object'], 'output_schema' => ['type' => 'object'],
                'execute_callback' => static fn(): array => [], 'permission_callback' => static fn(): bool => true,
                'meta' => $meta,
            ]));
            $this->registered[] = $name;
        }
        $catalog = Oyiso_Agent_MCP::catalog();
        foreach ($cases as $key => [$meta, $public]) self::assertSame($public, isset($catalog['fixture-exposure/' . $key]), $key);
        foreach (['core/get-site-info', 'core/get-user-info', 'core/get-environment-info'] as $name) {
            self::assertArrayHasKey($name, $catalog);
            self::assertSame('oyiso-wordpress', Oyiso_Agent_Permissions::source($name));
            self::assertTrue(Oyiso_Agent_MCP::readonly($catalog[$name]));
        }
        update_option('oyiso', ['agent_enabled' => true, 'agent_plugin_tools_version' => '2', 'agent_mcp_namespaces' => ['oyiso-wordpress']], false);
        $run = $this->task();
        self::assertIsArray($this->call($run, 'core/get-site-info'));
        ob_start(); Oyiso_Agent_MCP::render(); $html = ob_get_clean();
        $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new DOMXPath($dom);
        self::assertStringContainsString(wp_get_ability('core/get-site-info')->get_label(), $xpath->query('//tr[@data-agent-mcp-plugin="wordpress"]')->item(0)->textContent);
        self::assertSame(0, $xpath->query('//tr[@data-agent-mcp-plugin="core"]')->length);
        update_option('oyiso', ['agent_enabled' => true, 'agent_plugin_tools_version' => '2', 'agent_mcp_namespaces' => []], false);
        self::assertArrayNotHasKey('core/get-site-info', Oyiso_Agent_MCP::selected(true));
        self::assertInstanceOf(WP_Error::class, $this->call($run, 'core/get-site-info'));
    }

    public function testWritesWaitForApprovalAndCannotExecuteTwice(): void
    {
        $run = $this->task();
        $pending = $this->call($run, 'fixture-mcp/write', '{"value":"changed"}');
        self::assertSame('pending', $pending['status']);
        self::assertSame(0, $this->writes);
        self::assertTrue(Oyiso_Agent_MCP::pending($run));
        self::assertSame($pending['action_id'], $this->call($run, 'fixture-mcp/write', '{"value":"changed"}')['action_id']);
        self::assertCount(1, $run['mcp_actions']);
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        $result = $this->request($run, $pending['action_id']);
        self::assertSame(200, $result->get_status());
        self::assertSame('queued', $result->get_data()['status']);
        self::assertSame('completed', $result->get_data()['mcp_actions'][0]['status']);
        self::assertSame(1, $this->writes);
        self::assertSame(409, $this->request($run, $pending['action_id'])->get_status());
        self::assertSame(1, $this->writes);
        $saved = Oyiso_Agent_Store::get($run['id']);
        self::assertStringContainsString('changed', wp_json_encode($saved['messages']));
        self::assertFalse(Oyiso_Agent_MCP::pending($saved));
    }

    public function testUnknownWriteAnnotationsRequireApprovalAndDismissDoesNotWrite(): void
    {
        $run = $this->task();
        $pending = $this->call($run, 'fixture-mcp/unknown');
        self::assertSame('pending', $pending['status']);
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        self::assertSame('dismissed', $this->request($run, $pending['action_id'], 'dismiss')->get_data()['mcp_actions'][0]['status']);
        self::assertSame(0, $this->writes);
        self::assertSame(404, $this->request($run, wp_generate_uuid4())->get_status());
        self::assertSame(400, $this->request($run, $pending['action_id'], 'invalid')->get_status());
    }

    public function testFailedConfirmationCheckpointNeverExecutesOrReplaysWrites(): void
    {
        foreach ([false, true] as $blocked) {
            $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/write');
            $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
            $before = $this->writes;
            $filter = static fn(mixed $check, int $id, string $key): mixed => $id === $run['id'] && $key === '_oyiso_agent_run' ? $blocked : $check;
            add_filter('update_post_metadata', $filter, 10, 3);
            try { $response = $this->request($run, $pending['action_id']); }
            finally { remove_filter('update_post_metadata', $filter, 10); }
            self::assertSame(500, $response->get_status());
            self::assertSame($before, $this->writes);
            self::assertSame('pending', Oyiso_Agent_Store::get($run['id'])['mcp_actions'][0]['status']);
            self::assertSame(200, $this->request($run, $pending['action_id'])->get_status());
            self::assertSame($before + 1, $this->writes);
            self::assertSame(409, $this->request($run, $pending['action_id'])->get_status());
        }
    }

    public function testFailedResultCheckpointCannotRepeatAnExecutedWrite(): void
    {
        $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/write');
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        $filter = static fn(mixed $check, int $id, string $key, mixed $value): mixed => $id === $run['id'] && $key === '_oyiso_agent_run' && is_array($value) && ($value['mcp_actions'][0]['status'] ?? '') === 'completed' ? false : $check;
        add_filter('update_post_metadata', $filter, 10, 4);
        try { $response = $this->request($run, $pending['action_id']); }
        finally { remove_filter('update_post_metadata', $filter, 10); }
        self::assertSame(500, $response->get_status());
        self::assertSame(1, $this->writes);
        self::assertSame('executing', Oyiso_Agent_Store::get($run['id'])['mcp_actions'][0]['status']);
        self::assertSame(409, $this->request($run, $pending['action_id'])->get_status());
        self::assertSame(1, $this->writes);
    }

    public function testCancellationDuringConfirmationCheckpointPreventsExecution(): void
    {
        $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/write');
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        $filter = static function (mixed $check, int $id, string $key) use ($run): mixed {
            if ($id === $run['id'] && $key === '_oyiso_agent_run') update_post_meta($id, '_oyiso_agent_cancelled', true);
            return $check;
        };
        add_filter('update_post_metadata', $filter, 10, 3);
        try { $response = $this->request($run, $pending['action_id']); }
        finally { remove_filter('update_post_metadata', $filter, 10); }
        self::assertSame(403, $response->get_status());
        self::assertSame(0, $this->writes);
    }

    public function testRevokedToolsPermissionsBusyOrCancelledRunsCannotWrite(): void
    {
        $run = $this->task();
        $pending = $this->call($run, 'fixture-mcp/write');
        Oyiso_Agent_Store::save($run);
        self::assertSame(409, $this->request($run, $pending['action_id'])->get_status());
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        update_option('oyiso', ['agent_enabled' => true, 'agent_mcp_namespaces' => []], false);
        self::assertSame(400, $this->request($run, $pending['action_id'])->get_status());
        update_option('oyiso', ['agent_enabled' => true, 'agent_mcp_namespaces' => ['fixture-mcp'], 'agent_write_tools' => ['fixture-mcp/write']], false);
        $this->permission = false;
        self::assertSame('failed', $this->request($run, $pending['action_id'])->get_data()['mcp_actions'][0]['status']);
        self::assertSame(0, $this->writes);
        $run = $this->task(); $this->permission = true;
        $pending = $this->call($run, 'fixture-mcp/write');
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        wp_set_current_user(0);
        self::assertSame(401, $this->request($run, $pending['action_id'])->get_status());
        wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
        Oyiso_Agent_Store::cancel($run['id']);
        self::assertSame('cancelled', Oyiso_Agent_Store::get($run['id'])['mcp_actions'][0]['status']);
        self::assertSame(403, $this->request($run, $pending['action_id'])->get_status());
        self::assertSame(0, $this->writes);
    }

    public function testErrorsAndInterruptedWritesStayVisibleWithoutAutomaticRetry(): void
    {
        foreach (['throws', 'error'] as $tool) {
            $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/' . $tool);
            $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
            $result = $this->request($run, $pending['action_id'])->get_data();
            self::assertSame('failed', $result['mcp_actions'][0]['status']);
            self::assertStringContainsString('Fixture', $result['mcp_actions'][0]['result']);
        }
        $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/write');
        $run['mcp_actions'][0]['status'] = 'executing'; $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        self::assertSame(409, $this->request($run, $pending['action_id'])->get_status());
        self::assertSame(0, $this->writes);
    }

    public function testRunnerPausesAfterMcpWriteProposalAndRetainsACompleteToolHistory(): void
    {
        $run = $this->task();
        $call = new FunctionCall('fixture-call', WP_AI_Client_Ability_Function_Resolver::ability_name_to_function_name('oyiso/mcp-call-tool'), ['name' => 'fixture-mcp/write', 'input_json' => '{}']);
        $turn = new Oyiso_Agent_Turn(new ModelMessage([new MessagePart($call)]), 25, 'fixture-model');
        $gateway = new class($turn) implements Oyiso_Agent_Model_Gateway {
            public function __construct(private Oyiso_Agent_Turn $turn) {}
            public function generate(array $history, array $abilities, ?string $selection = null, ?Closure $onText = null): Oyiso_Agent_Turn|WP_Error { return $this->turn; }
        };
        (new Oyiso_Agent_Runner($gateway))->step($run['id']);
        $saved = Oyiso_Agent_Store::get($run['id']);
        self::assertSame('waiting', $saved['status']);
        self::assertSame('pending', $saved['mcp_actions'][0]['status']);
        self::assertSame(0, $this->writes);
        self::assertCount(2, $saved['messages']);
        self::assertStringContainsString('尚未执行', $saved['conversation'][0]['text']);
    }

    public function testWoodMartActualRegistrationAndSettingsUseTheCurrentSiteWithoutCredentials(): void
    {
        $catalog = Oyiso_Agent_MCP::catalog();
        if (!isset($catalog['woodmart/list-theme-settings'])) self::markTestSkipped('WoodMart MCP is not installed.');
        update_option('oyiso', ['agent_enabled' => true], false);
        self::assertArrayHasKey('woodmart/list-theme-settings', Oyiso_Agent_MCP::selected());
        self::assertTrue(Oyiso_Agent_MCP::readonly($catalog['woodmart/list-theme-settings']));
        self::assertTrue(Oyiso_Agent_MCP::readonly($catalog['woodmart/gutenberg-get-content']));
        self::assertFalse(Oyiso_Agent_MCP::readonly($catalog['woodmart/update-theme-setting']));
        $run = $this->task();
        $result = $this->call($run, 'woodmart/list-theme-settings', '{"search":"primary","per_page":1}');
        self::assertIsArray($result);
        self::assertNotEmpty($result['output']);
        $section = Oyiso_Admin_Settings::layout()[1]['ai-agent/agent-tools'];
        $field = array_values(array_filter($section['fields'], static fn(array $item): bool => ($item['id'] ?? '') === 'agent_mcp_namespaces'))[0];
        ob_start(); (new Oyiso_Admin_Settings_Fields())->renderList([$field], ['agent_mcp_namespaces' => ['woodmart']], 'oyiso'); $html = ob_get_clean();
        $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
        self::assertSame(1, (new DOMXPath($dom))->query('//input[@data-agent-plugin-member][@value="woodmart"][not(@disabled)]')->length);
        self::assertStringContainsString('woodmart/update-theme-setting', $html);
        self::assertStringNotContainsString('type="password"', $html);
        self::assertStringContainsString('选择助手可用的工具', $html);
    }

    public function testReadOnlyDefaultHidesAndBlocksEveryUnapprovedMcpWriteIncludingUnknownAnnotations(): void
    {
        update_option('oyiso', ['agent_enabled' => true, 'agent_mcp_namespaces' => ['fixture-mcp'], 'agent_allow_product_trash' => true], false);
        $run = $this->task();
        self::assertSame(['fixture-mcp/large', 'fixture-mcp/read'], array_column(Oyiso_Agent_MCP::call('mcp-list-tools', ['search' => 'fixture-mcp/'], $run)['tools'], 'name'));
        self::assertIsArray($this->call($run, 'fixture-mcp/read'));
        foreach (['write', 'unknown', 'throws', 'error'] as $kind) {
            $name = 'fixture-mcp/' . $kind;
            self::assertSame('agent_write_disabled', $this->call($run, $name)->get_error_code());
            self::assertSame('agent_write_disabled', Oyiso_Agent_MCP::call('mcp-call-tool', ['name' => $name, 'input_json' => '{}'], $run)->get_error_code());
            self::assertInstanceOf(WP_Error::class, Oyiso_Agent_MCP::call('mcp-describe-tool', ['name' => $name], $run));
        }
        self::assertSame(0, $this->writes);
        self::assertSame([], $run['mcp_actions'] ?? []);
    }

    public function testEachMcpWriteNeedsItsOwnGrantAndOldCardsCannotBypassRevocation(): void
    {
        update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => ['fixture-mcp/write']]), false);
        $run = $this->task();
        self::assertSame('agent_write_disabled', $this->call($run, 'fixture-mcp/unknown')->get_error_code());
        $pending = $this->call($run, 'fixture-mcp/write');
        $run['status'] = 'waiting'; Oyiso_Agent_Store::save($run);
        update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => ['fixture-mcp/unknown']]), false);
        self::assertSame(403, $this->request($run, $pending['action_id'])->get_status());
        self::assertSame('agent_write_disabled', Oyiso_Agent_MCP::approve($run, $pending['action_id'], 'execute')->get_error_code());
        self::assertSame('pending', Oyiso_Agent_Store::get($run['id'])['mcp_actions'][0]['status']);
        self::assertSame(0, $this->writes);
        self::assertSame('dismissed', $this->request($run, $pending['action_id'], 'dismiss')->get_data()['mcp_actions'][0]['status']);
    }

    public function testMcpWriteRechecksSavedGrantAfterAnotherRequestRevokesIt(): void
    {
        global $wpdb;
        $run = $this->task(); $pending = $this->call($run, 'fixture-mcp/write');
        $options = Oyiso_Agent_Config::options();
        try {
            foreach ([['agent_write_tools' => []], ['agent_mcp_namespaces' => []]] as $revoked) {
                $wpdb->update($wpdb->options, ['option_value' => maybe_serialize(array_replace($options, $revoked))], ['option_name' => 'oyiso']);
                self::assertTrue(Oyiso_Agent_Permissions::allows('fixture-mcp/write'), 'The old request still has a cached grant.');
                $expected = array_key_exists('agent_mcp_namespaces', $revoked) ? 'agent_mcp_unavailable' : 'agent_write_disabled';
                self::assertSame($expected, $this->call($run, 'fixture-mcp/write')->get_error_code());
                self::assertSame($expected, Oyiso_Agent_MCP::approve($run, $pending['action_id'], 'execute')->get_error_code());
                self::assertSame('pending', $run['mcp_actions'][0]['status']);
                self::assertSame(0, $this->writes);
            }
        } finally {
            $wpdb->update($wpdb->options, ['option_value' => maybe_serialize($options)], ['option_name' => 'oyiso']);
            wp_cache_delete('oyiso', 'options'); wp_cache_delete('alloptions', 'options');
        }
    }

    public function testModelCannotInvokeRawMcpAbilitiesOrUseDispatcherToBypassReadOnly(): void
    {
        update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => []]), false);
        $run = $this->task();
        $parts = [];
        foreach ([['fixture-mcp/write', ['value' => 'raw']], ['oyiso/mcp-call-tool', ['name' => 'fixture-mcp/write', 'input_json' => '{}']]] as [$name, $args]) {
            $parts[] = new MessagePart(new FunctionCall(wp_generate_uuid4(), WP_AI_Client_Ability_Function_Resolver::ability_name_to_function_name($name), $args));
        }
        $turn = new Oyiso_Agent_Turn(new ModelMessage($parts), 10, 'fixture-model');
        $gateway = new class($turn) implements Oyiso_Agent_Model_Gateway {
            public function __construct(private Oyiso_Agent_Turn $turn) {}
            public function generate(array $history, array $abilities, ?string $selection = null, ?Closure $onText = null): Oyiso_Agent_Turn|WP_Error { return $this->turn; }
        };
        (new Oyiso_Agent_Runner($gateway))->step($run['id']);
        $saved = Oyiso_Agent_Store::get($run['id']);
        self::assertSame(0, $this->writes);
        self::assertSame([], $saved['mcp_actions'] ?? []);
        self::assertStringContainsString('agent_tool_unavailable', wp_json_encode($saved['messages']));
        self::assertStringContainsString('agent_write_disabled', wp_json_encode($saved['messages']));
    }

    public function testMcpWritesAreGroupedByPluginAndReadOnlyToolsCannotBeGranted(): void
    {
        update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => []]), false);
        ob_start(); Oyiso_Agent_MCP::render(); $html = ob_get_clean();
        $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new DOMXPath($dom);
        self::assertSame(0, $xpath->query('//input[@data-agent-write-toggle][@checked]')->length);
        $wordpress = '//tr[@data-agent-mcp-plugin="wordpress"]';
        self::assertSame('wordpress', $xpath->query('//tbody/tr')->item(0)->getAttribute('data-agent-mcp-plugin'));
        self::assertSame('类型', $xpath->query('//thead/tr/th')->item(1)->textContent);
        foreach (['wordpress' => '系统', 'woocommerce' => '插件', 'fixture-mcp' => '插件'] as $source => $type) {
            self::assertSame($type, $xpath->query('//tr[@data-agent-mcp-plugin="' . $source . '"]/td')->item(0)->textContent);
        }
        self::assertSame(1, $xpath->query($wordpress . '//input[@data-agent-plugin-member][@value="oyiso-wordpress"][not(@disabled)]')->length);
        self::assertSame(1, $xpath->query($wordpress . '//input[@data-agent-plugin-toggle][@checked]')->length);
        self::assertSame(1, $xpath->query($wordpress . '//input[@data-agent-write-toggle][not(@disabled)][not(@checked)]')->length);
        self::assertSame(5, $xpath->query($wordpress . '//input[@data-agent-write-grant][@disabled]')->length);
        self::assertStringContainsString('文章、页面、插件管理和站点信息', $html);
        foreach (Oyiso_Agent_Plugins::ACTIONS as $name) self::assertSame(1, $xpath->query($wordpress . '//input[@data-agent-write-grant][@value="' . $name . '"]')->length);
        foreach (Oyiso_Agent_Permissions::writable() as $name => $ability) {
            self::assertSame(1, $xpath->query('//tr//input[@type="hidden"][@name="oyiso[agent_write_tools][]"][@value="' . $name . '"]')->length, $name);
        }
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="fixture-mcp"]//input[@data-agent-write-toggle]')->length);
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="fixture-mcp"]//input[@data-agent-plugin-toggle][@checked]')->length);
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="fixture-mcp"]//input[@data-agent-plugin-member][@value="fixture-mcp"][not(@disabled)]')->length);
        self::assertSame(4, $xpath->query('//tr[@data-agent-mcp-plugin="fixture-mcp"]//input[@data-agent-write-grant][@disabled]')->length);
        self::assertSame(0, $xpath->query('//tr[@data-agent-tool-group]')->length);
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="woocommerce"]')->length);
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="woocommerce"]//input[@data-agent-write-toggle]')->length);
        self::assertSame(1, $xpath->query('//tr[@data-agent-mcp-plugin="woocommerce"]//input[@data-agent-plugin-toggle]')->length);
        self::assertStringContainsString('商品管理、订单统计', $html);
        self::assertStringNotContainsString('站内工具', $html);
        self::assertSame(0, $xpath->query('//tr[@data-agent-mcp-plugin]//details[@open]')->length);
        self::assertSame(0, $xpath->query('//input[@value="fixture-mcp/read"]')->length);
        self::assertStringNotContainsString('oyiso[agent_allow_product_trash]', $html);
        self::assertSame([], Oyiso_Agent_Permissions::sanitize(['*', 'fixture-mcp/read', 'unknown/write', ['fixture-mcp/write']]));
        self::assertFalse(Oyiso_Agent_Permissions::allows('fixture-mcp/write'));
        self::assertInstanceOf(WP_Error::class, Oyiso_Agent_Permissions::check('fixture-mcp/write'));
    }

    public function testPluginSwitchPreservesCompleteAndPartialLegacyWriteGrants(): void
    {
        $all = ['fixture-mcp/error', 'fixture-mcp/throws', 'fixture-mcp/unknown', 'fixture-mcp/write'];
        foreach ([[], ['fixture-mcp/write'], $all] as $grants) {
            update_option('oyiso', array_replace(Oyiso_Agent_Config::options(), ['agent_write_tools' => $grants]), false);
            ob_start(); Oyiso_Agent_MCP::render(); $html = ob_get_clean();
            $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
            $xpath = new DOMXPath($dom);
            $row = '//tr[@data-agent-mcp-plugin="fixture-mcp"]';
            self::assertSame($grants !== [] ? 1 : 0, $xpath->query($row . '//input[@data-agent-write-toggle][@checked]')->length);
            self::assertSame($grants !== [] && $grants !== $all ? 1 : 0, $xpath->query($row . '//input[@data-agent-write-toggle][@data-partial="true"]')->length);
            if ($grants !== [] && $grants !== $all) self::assertStringContainsString('已授权 1 / 4 个写入工具', $html);
            $submitted = [];
            foreach ($xpath->query($row . '//input[@data-agent-write-grant][not(@disabled)]') as $input) $submitted[] = $input->getAttribute('value');
            self::assertSame($grants, $submitted);
            self::assertSame($grants, Oyiso_Agent_Permissions::sanitize($submitted));
        }
    }

    public function testPluginTableSelectionsRoundTripThroughNativeSettingsAndCanDisableAllPlugins(): void
    {
        $toolSection = Oyiso_Admin_Settings::layout()[1]['ai-agent/agent-tools'];
        foreach ([['fixture-mcp'], [], ['woodmart'], ['oyiso-woocommerce', 'woocommerce']] as $namespaces) {
            update_option('oyiso', ['agent_enabled' => true, 'agent_plugin_tools_version' => '2', 'agent_mcp_namespaces' => $namespaces, 'agent_write_tools' => ['oyiso/apply-product-update', 'fixture-mcp/write']], false);
            ob_start();
            (new Oyiso_Admin_Settings_Fields())->renderList($toolSection['fields'], Oyiso_Agent_Config::options(), 'oyiso');
            $html = ob_get_clean();
            $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
            $xpath = new DOMXPath($dom);
            $fields = ['agent_enabled' => '1', 'agent_plugin_tools_version' => '2'];
            foreach (['agent_mcp_namespaces', 'agent_write_tools'] as $field) {
                $fields[$field] = [];
                foreach ($xpath->query('//input[@name="oyiso[' . $field . '][]"][not(@disabled)][@type="hidden" or @checked]') as $input) $fields[$field][] = $input->getAttribute('value');
            }
            self::assertSame([], Oyiso_Admin_Settings::save('save', 'ai-agent/agent-tools', $fields)['errors']);
            self::assertEqualsCanonicalizing($namespaces, Oyiso_Agent_Config::options()['agent_mcp_namespaces']);
            self::assertEqualsCanonicalizing(['oyiso/apply-product-update', 'fixture-mcp/write'], Oyiso_Agent_Permissions::configured());
            self::assertSame(in_array('oyiso-woocommerce', $namespaces, true), in_array('oyiso/get-product', Oyiso_Agent_Abilities::allowed(), true));
            self::assertSame(in_array('fixture-mcp', $namespaces, true), isset(Oyiso_Agent_MCP::selected()['fixture-mcp/read']));
            self::assertSame(in_array('fixture-mcp', $namespaces, true), in_array('fixture-mcp/write', Oyiso_Agent_Permissions::granted(true), true));
        }
        self::assertSame(['fixture-mcp'], Oyiso_Agent_MCP::sanitizeNamespaces(['', 'fixture-mcp', 'fixture-mcp', 'unknown', ['fixture-mcp']]));
        self::assertSame([], Oyiso_Agent_MCP::sanitizeNamespaces('fixture-mcp'));
    }

    public function testPluginPermissionAssetsWorkBeforeTheAgentIsEnabled(): void
    {
        update_option('oyiso', ['agent_enabled' => false], false);
        wp_dequeue_style('oyiso-mcp-settings'); wp_deregister_style('oyiso-mcp-settings');
        try {
            Oyiso_Agent_MCP::assets('index.php');
            self::assertFalse(wp_style_is('oyiso-mcp-settings', 'enqueued'));
            wp_set_current_user(0);
            Oyiso_Agent_MCP::assets('plugins_page_oyiso');
            self::assertFalse(wp_style_is('oyiso-mcp-settings', 'enqueued'));
            wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
            Oyiso_Agent_MCP::assets('plugins_page_oyiso');
            self::assertTrue(wp_style_is('oyiso-mcp-settings', 'enqueued'));
            self::assertFalse(Oyiso_Agent_Config::enabled());
        } finally {
            wp_dequeue_style('oyiso-mcp-settings'); wp_deregister_style('oyiso-mcp-settings');
        }
    }

    public function testLegacySourceAndWriteSelectionsMigrateWithoutEnablingAdditionalTools(): void
    {
        $legacy = ['agent_enabled' => true, 'agent_mcp_namespaces' => ['fixture-mcp'], 'agent_write_tools' => ['oyiso/apply-product-update', 'fixture-mcp/write']];
        update_option('oyiso', $legacy, false);
        ob_start(); Oyiso_Agent_MCP::render(); $html = ob_get_clean();
        $dom = new DOMDocument(); $dom->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new DOMXPath($dom);
        $row = '//tr[@data-agent-mcp-plugin="woocommerce"]';
        self::assertSame(1, $xpath->query($row . '//input[@data-agent-plugin-toggle][@data-partial="true"]')->length);
        self::assertSame(1, $xpath->query($row . '//input[@data-agent-plugin-member][@value="oyiso-woocommerce"][not(@disabled)]')->length);
        self::assertSame(1, $xpath->query($row . '//input[@data-agent-plugin-member][@value="woocommerce"][@disabled]')->length);
        self::assertSame(1, $xpath->query($row . '//input[@data-agent-write-toggle][@data-partial="true"]')->length);
        $saved = Oyiso_Agent_Config::saveOptions($legacy);
        self::assertSame('2', $saved['agent_plugin_tools_version']);
        self::assertEqualsCanonicalizing(['fixture-mcp', 'oyiso-woocommerce', 'oyiso-wordpress'], $saved['agent_mcp_namespaces']);
        self::assertSame($legacy['agent_write_tools'], $saved['agent_write_tools']);
        update_option('oyiso', $saved, false);
        self::assertContains('oyiso/get-product', Oyiso_Agent_Abilities::allowed());
        foreach (Oyiso_Agent_MCP::selected() as $name => $ability) self::assertFalse(str_starts_with($name, 'woocommerce/'));
        $staleForm = array_replace($legacy, ['agent_mcp_namespaces' => []]);
        update_option('oyiso', array_replace($saved, ['agent_mcp_namespaces' => []]), false);
        $resaved = Oyiso_Agent_Config::saveOptions($staleForm);
        self::assertSame([], $resaved['agent_mcp_namespaces']);
        self::assertSame($legacy['agent_write_tools'], $resaved['agent_write_tools']);
    }

    public function testWooCommerceEnableSwitchAlsoBlocksNativePluginCallsAndOldMcpCards(): void
    {
        foreach (['read', 'write'] as $kind) {
            $name = 'woocommerce/oyiso-fixture-' . $kind;
            WP_Abilities_Registry::get_instance()->register($name, [
                'label' => 'WooCommerce fixture ' . $kind, 'description' => 'WooCommerce enable test.', 'category' => 'oyiso-agent',
                'input_schema' => ['type' => 'object', 'additionalProperties' => false, 'default' => new stdClass()],
                'output_schema' => ['type' => 'object', 'additionalProperties' => true],
                'permission_callback' => static fn(): bool => current_user_can('manage_options'),
                'execute_callback' => function () use ($kind): array { if ($kind === 'write') $this->writes++; return ['ok' => true]; },
                'meta' => ['mcp' => ['public' => true], 'annotations' => ['readonly' => $kind === 'read']],
            ]);
            $this->registered[] = $name;
        }
        $options = ['agent_enabled' => true, 'agent_plugin_tools_version' => '1', 'agent_mcp_namespaces' => ['oyiso-woocommerce', 'woocommerce'], 'agent_write_tools' => ['woocommerce/oyiso-fixture-write']];
        update_option('oyiso', $options, false);
        $run = $this->task();
        self::assertIsArray($this->call($run, 'woocommerce/oyiso-fixture-read'));
        $pending = $this->call($run, 'woocommerce/oyiso-fixture-write');
        self::assertSame('pending', $pending['status']);
        self::assertSame(0, $this->writes);
        update_option('oyiso', array_replace($options, ['agent_mcp_namespaces' => []]), false);
        self::assertNotContains('oyiso/get-product', Oyiso_Agent_Abilities::allowed());
        self::assertInstanceOf(WP_Error::class, $this->call($run, 'woocommerce/oyiso-fixture-read'));
        self::assertInstanceOf(WP_Error::class, $this->call($run, 'woocommerce/oyiso-fixture-write'));
        self::assertInstanceOf(WP_Error::class, Oyiso_Agent_MCP::approve($run, $pending['action_id'], 'execute'));
        self::assertSame(0, $this->writes);
        update_option('oyiso', $options, false);
        self::assertTrue(Oyiso_Agent_MCP::approve($run, $pending['action_id'], 'execute'));
        self::assertSame(1, $this->writes);
    }

    public function testPendingPluginsScansHiddenMcpToolsAndIgnoresInternalOrActiveNamespaces(): void
    {
        foreach ([
            'fixture-hidden/one' => ['mcp' => ['public' => false, 'type' => 'tool']],
            'fixture-hidden/two' => ['mcp' => ['public' => false]],
            'fixture-hidden/resource' => ['mcp' => ['public' => false, 'type' => 'resource']],
            'fixture-internal/only' => ['webmcp' => true],
        ] as $name => $meta) {
            self::assertInstanceOf(WP_Ability::class, WP_Abilities_Registry::get_instance()->register($name, [
                'label' => $name,
                'description' => 'Pending discovery fixture.',
                'category' => 'oyiso-agent',
                'input_schema' => ['type' => 'object'],
                'output_schema' => ['type' => 'object'],
                'permission_callback' => static fn(): bool => true,
                'execute_callback' => static fn(): array => [],
                'meta' => $meta,
            ]));
            $this->registered[] = $name;
        }

        $pending = Oyiso_Agent_MCP::pendingPlugins();
        $byId = [];
        foreach ($pending as $item) {
            $byId[$item['id']] = $item;
        }

        self::assertArrayHasKey('fixture-hidden', $byId);
        self::assertSame(2, $byId['fixture-hidden']['toolCount']);
        self::assertCount(2, $byId['fixture-hidden']['tools']);
        self::assertSame(['fixture-hidden/one', 'fixture-hidden/two'], array_column($byId['fixture-hidden']['tools'], 'name'));
        self::assertFalse($byId['fixture-hidden']['canEnable']);
        self::assertSame('', $byId['fixture-hidden']['settingsUrl']);
        self::assertArrayNotHasKey('fixture-internal', $byId, 'non-MCP internal abilities must not trigger pending entries');
        self::assertArrayNotHasKey('fixture-mcp', $byId, 'namespaces with active public tools must not appear in pending');
        self::assertArrayNotHasKey('oyiso', $byId);
        self::assertArrayNotHasKey('mcp-adapter', $byId);

        $widget = Oyiso_Agent_MCP::widgetData();
        self::assertArrayHasKey('pendingPlugins', $widget);
        self::assertStringContainsString('/oyiso-agent/v1/mcp/enable', $widget['enableUrl']);
        self::assertNotSame('', $widget['restNonce']);
    }

    public function testEnablePendingPluginRouteEnforcesPermissionsAndEnablesKnownAdapters(): void
    {
        $unsupported = new WP_REST_Request('POST', '/oyiso-agent/v1/mcp/enable');
        $unsupported->set_param('plugin', 'unknown-plugin');
        $unsupportedResponse = rest_do_request($unsupported);
        self::assertSame(400, $unsupportedResponse->get_status());

        $subscriber = wp_insert_user(['user_login' => 'oyiso_mcp_sub_' . wp_generate_password(6, false), 'user_pass' => wp_generate_password(16), 'role' => 'subscriber']);
        self::assertIsInt($subscriber);
        try {
            wp_set_current_user($subscriber);
            $forbidden = new WP_REST_Request('POST', '/oyiso-agent/v1/mcp/enable');
            $forbidden->set_param('plugin', 'elementor');
            self::assertSame(403, rest_do_request($forbidden)->get_status());
        } finally {
            wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
            require_once ABSPATH . 'wp-admin/includes/user.php';
            wp_delete_user($subscriber);
        }

        if (class_exists('Elementor\\Modules\\Mcp\\Module') && class_exists('Elementor\\MCP\\Composer\\Admin\\McpSettingsController')) {
            $missing = '__missing__';
            $originalElementor = get_option('elementor_mcp_enabled', $missing);
            try {
                update_option('elementor_mcp_enabled', false);
                $pendingIds = array_column(Oyiso_Agent_MCP::pendingPlugins(), 'id');
                self::assertContains('elementor', $pendingIds);

                $req = new WP_REST_Request('POST', '/oyiso-agent/v1/mcp/enable');
                $req->set_param('plugin', 'elementor');
                $res = rest_do_request($req);
                self::assertSame(200, $res->get_status());
                self::assertTrue($res->get_data()['enabled']);
                self::assertTrue((bool) get_option('elementor_mcp_enabled'));
                self::assertNotContains('elementor', array_column(Oyiso_Agent_MCP::pendingPlugins(), 'id'));
            } finally {
                if ($originalElementor === $missing) {
                    delete_option('elementor_mcp_enabled');
                } else {
                    update_option('elementor_mcp_enabled', $originalElementor);
                }
            }
        }

        if (function_exists('seopress_abilities_api_available') && seopress_abilities_api_available()) {
            $missing = '__missing__';
            $originalSeopress = get_option('seopress_advanced_option_name', $missing);
            try {
                $opts = is_array($originalSeopress) ? $originalSeopress : [];
                unset($opts['seopress_advanced_abilities_api_rest']);
                update_option('seopress_advanced_option_name', $opts);
                $pendingById = array_column(Oyiso_Agent_MCP::pendingPlugins(), null, 'id');
                self::assertArrayHasKey('seopress', $pendingById);
                self::assertTrue($pendingById['seopress']['canEnable']);

                $req = new WP_REST_Request('POST', '/oyiso-agent/v1/mcp/enable');
                $req->set_param('plugin', 'seopress');
                $res = rest_do_request($req);
                self::assertSame(200, $res->get_status());
                self::assertTrue($res->get_data()['enabled']);
                self::assertTrue(seopress_abilities_api_rest_enabled());
                self::assertNotContains('seopress', array_column(Oyiso_Agent_MCP::pendingPlugins(), 'id'));
            } finally {
                if ($originalSeopress === $missing) {
                    delete_option('seopress_advanced_option_name');
                } else {
                    update_option('seopress_advanced_option_name', $originalSeopress);
                }
            }
        }
    }

    public function testNavMenuToolsRequireSnapshotAndManageMenuItemsSafely(): void
    {
        update_option('oyiso', [
            'agent_enabled' => true,
            'agent_plugin_tools_version' => '2',
            'agent_mcp_namespaces' => ['oyiso-wordpress'],
            'agent_write_tools' => ['oyiso/prepare-menu-item-add', 'oyiso/prepare-menu-item-update'],
        ], false);

        $menuId = wp_create_nav_menu('Oyiso Agent Test Menu ' . wp_generate_password(6, false));
        self::assertIsInt($menuId);
        $pageId = wp_insert_post(['post_type' => 'page', 'post_status' => 'draft', 'post_title' => 'Agent Menu Page']);
        self::assertIsInt($pageId);

        try {
            $run = $this->task();
            $tools = new Oyiso_Agent_Tools($run);

            $noSnapshot = $tools->execute('prepare-menu-item-add', ['menu_id' => $menuId, 'item_type' => 'page', 'object_id' => $pageId]);
            self::assertInstanceOf(WP_Error::class, $noSnapshot);
            self::assertSame('agent_menu_read_required', $noSnapshot->get_error_code());

            $listed = $tools->execute('list-nav-menus', ['menu_id' => $menuId]);
            self::assertIsArray($listed);
            self::assertSame(1, $listed['total']);

            $addPending = $tools->execute('prepare-menu-item-add', ['menu_id' => $menuId, 'item_type' => 'page', 'object_id' => $pageId, 'title' => '测试菜单页']);
            self::assertIsArray($addPending);
            self::assertSame('pending', $addPending['status']);
            $view = Oyiso_Agent_Store::view($run);
            self::assertArrayNotHasKey('menu_fingerprint', $view['mcp_actions'][0]);
            self::assertSame('draft', $view['mcp_actions'][0]['menu_action']['object_status']);

            $run['status'] = 'waiting';
            Oyiso_Agent_Store::save($run);
            self::assertSame(200, $this->request($run, $addPending['action_id'])->get_status());

            $items = wp_get_nav_menu_items($menuId);
            self::assertIsArray($items);
            self::assertCount(1, $items);
            $itemId = (int) $items[0]->ID;
            update_post_meta($itemId, '_menu_item_classes', ['keep-me-class']);

            $run = Oyiso_Agent_Store::get($run['id']);
            $tools = new Oyiso_Agent_Tools($run);
            $tools->execute('list-nav-menus', ['menu_id' => $menuId]);

            $cycle = $tools->execute('prepare-menu-item-update', ['menu_id' => $menuId, 'item_id' => $itemId, 'action' => 'update', 'parent_id' => $itemId]);
            self::assertInstanceOf(WP_Error::class, $cycle);
            self::assertSame('agent_menu_parent_cycle', $cycle->get_error_code());

            $updPending = $tools->execute('prepare-menu-item-update', ['menu_id' => $menuId, 'item_id' => $itemId, 'action' => 'update', 'title' => '新菜单标题']);
            self::assertIsArray($updPending);
            $run['status'] = 'waiting';
            Oyiso_Agent_Store::save($run);
            self::assertSame(200, $this->request($run, $updPending['action_id'])->get_status());

            $updatedItems = wp_get_nav_menu_items($menuId);
            self::assertSame('新菜单标题', $updatedItems[0]->title);
            self::assertContains('keep-me-class', (array) $updatedItems[0]->classes);

            $run = Oyiso_Agent_Store::get($run['id']);
            $tools = new Oyiso_Agent_Tools($run);
            $tools->execute('list-nav-menus', ['menu_id' => $menuId]);
            $rmPending = $tools->execute('prepare-menu-item-update', ['menu_id' => $menuId, 'item_id' => $itemId, 'action' => 'remove']);
            self::assertIsArray($rmPending);
            $run['status'] = 'waiting';
            Oyiso_Agent_Store::save($run);
            self::assertSame(200, $this->request($run, $rmPending['action_id'])->get_status());

            self::assertEmpty(wp_get_nav_menu_items($menuId));
            self::assertInstanceOf(WP_Post::class, get_post($pageId));
        } finally {
            wp_delete_nav_menu($menuId);
            wp_delete_post($pageId, true);
        }
    }

    public function testPostStatusToolPublishesAndSwitchesStatusWithGuardrails(): void
    {
        update_option('oyiso', [
            'agent_enabled' => true,
            'agent_plugin_tools_version' => '2',
            'agent_mcp_namespaces' => ['oyiso-wordpress'],
            'agent_write_tools' => ['oyiso/prepare-post-status'],
        ], false);

        $pageId = wp_insert_post(['post_type' => 'page', 'post_status' => 'draft', 'post_title' => 'Agent Status Page']);
        self::assertIsInt($pageId);

        try {
            $run = $this->task();
            $tools = new Oyiso_Agent_Tools($run);

            $unread = $tools->execute('prepare-post-status', ['post_id' => $pageId, 'status' => 'publish']);
            self::assertInstanceOf(WP_Error::class, $unread);
            self::assertSame('agent_post_status_read_required', $unread->get_error_code());

            $read = $tools->execute('get-post', ['post_id' => $pageId]);
            self::assertIsArray($read);

            $pending = $tools->execute('prepare-post-status', ['post_id' => $pageId, 'status' => 'publish']);
            self::assertIsArray($pending);
            self::assertSame('pending', $pending['status']);
            $view = Oyiso_Agent_Store::view($run);
            self::assertArrayNotHasKey('post_status_fingerprint', $view['mcp_actions'][0]);
            self::assertSame('draft', $view['mcp_actions'][0]['post_status']['before']);
            self::assertSame('publish', $view['mcp_actions'][0]['post_status']['after']);

            $run['status'] = 'waiting';
            Oyiso_Agent_Store::save($run);
            self::assertSame(200, $this->request($run, $pending['action_id'])->get_status());
            self::assertSame('publish', get_post_status($pageId));
        } finally {
            wp_delete_post($pageId, true);
        }
    }

    public function testPermissionRequestEnablesPluginsAndWriteToolsFromChat(): void
    {
        update_option('oyiso', [
            'agent_enabled' => true,
            'agent_plugin_tools_version' => '2',
            'agent_mcp_namespaces' => ['oyiso-wordpress'],
            'agent_write_tools' => [],
        ], false);

        $requestable = Oyiso_Agent_MCP::requestablePlugins(true);
        self::assertArrayHasKey('fixture-mcp', $requestable);
        self::assertSame('disabled', $requestable['fixture-mcp']['kind']);
        self::assertStringContainsString('fixture-mcp', Oyiso_Agent_MCP::instructions());

        $run = $this->task();
        $tools = new Oyiso_Agent_Tools($run);
        $queued = $tools->execute('request-tool-permission', [
            'plugins' => ['fixture-mcp'],
            'tools' => ['fixture-mcp/write'],
            'reason' => '开启测试插件并授权写入',
        ]);
        self::assertIsArray($queued);
        self::assertSame('awaiting_user_authorization', $queued['status']);
        self::assertSame(['fixture-mcp'], $queued['plugins']);
        self::assertSame(['fixture-mcp/write'], $queued['tools']);

        $run['status'] = 'waiting';
        Oyiso_Agent_Store::save($run);

        $req = new WP_REST_Request('POST', '/oyiso-agent/v1/runs/' . $run['id'] . '/permissions/' . $queued['request_id']);
        $req->set_param('action', 'approve');
        $res = rest_do_request($req);
        self::assertSame(200, $res->get_status());
        self::assertSame('queued', $res->get_data()['status']);
        self::assertContains('fixture-mcp', Oyiso_Agent_MCP::namespaces(Oyiso_Agent_Config::options(true)));
        self::assertContains('fixture-mcp/write', Oyiso_Agent_Permissions::granted(true));
    }
}
