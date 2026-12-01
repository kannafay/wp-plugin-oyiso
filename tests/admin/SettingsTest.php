<?php

declare(strict_types=1);

if (!in_array(PHP_SAPI, ['cli', 'phpdbg'], true)) { http_response_code(404); exit; }

use PHPUnit\Framework\TestCase;

final class SettingsTest extends TestCase
{
    private mixed $original;
    private array $post;
    private array $request;

    protected function setUp(): void
    {
        wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
        $this->original = get_option('oyiso', null);
        $this->post = $_POST;
        $this->request = $_REQUEST;
    }

    protected function tearDown(): void
    {
        wp_set_current_user(OYISO_AGENT_TEST_ADMIN);
        if ($this->original === null) delete_option('oyiso');
        else update_option('oyiso', $this->original);
        $_POST = $this->post;
        $_REQUEST = $this->request;
    }

    private function ajax(array $payload, int $status): array
    {
        http_response_code(200);
        $_POST = $_REQUEST = wp_slash($payload);
        $handler = static fn(): Closure => static function (): never {
            throw new UnexpectedValueException('AJAX completed');
        };
        add_filter('wp_die_ajax_handler', $handler);
        ob_start();
        try {
            do_action('wp_ajax_' . Oyiso_Admin_Settings::SAVE_ACTION);
            self::fail('Expected a JSON response');
        } catch (UnexpectedValueException $exception) {
            self::assertSame('AJAX completed', $exception->getMessage());
            self::assertSame($status, http_response_code());
            return json_decode(ob_get_contents(), true, 64, JSON_THROW_ON_ERROR);
        } finally {
            ob_end_clean();
            remove_filter('wp_die_ajax_handler', $handler);
        }
    }

    public function testSaveAndBackupRoundTripWithLegacyOptions(): void
    {
        $checkout = 'oyiso_wc_checkout_maintenance_options';
        $rules = 'woo_new_order_email_forward_options';
        $legacy = [
            'legacy_option' => 'preserve',
            'oyiso_wc_checkout_maintenance_enabled' => '1',
            $checkout => ['template' => 'dark', 'title' => '旧标题', 'message' => '<p>旧提示</p>'],
            $rules => ['wecom_webhooks' => [['enabled' => '1', 'name' => '旧通知', 'wecom_webhook_key' => 'test-key']]],
        ];
        $backup = wp_json_encode(['plugin' => 'oyiso', 'option_name' => 'oyiso', 'data' => $legacy]);
        self::assertTrue(Oyiso_Plugin_Backup::restore($backup));
        $renderer = new Oyiso_Admin_Settings_Fields();
        $pages = Oyiso_Admin_Settings::layout()[1];
        ob_start();
        $renderer->renderList($pages['notifications/order-email-html']['fields'], get_option('oyiso'), 'oyiso');
        ob_end_clean();
        $groups = array_values(array_filter($renderer->controls(), static fn(array $control): bool => $control['type'] === 'group'));
        self::assertSame('oyiso[' . $rules . '][wecom_webhooks]', $groups[0]['name']);
        self::assertSame($legacy[$rules]['wecom_webhooks'], $groups[0]['value']);

        $next = [
            $checkout => ['template' => 'dark', 'title' => '新标题', 'message' => '<p>更新 <strong>提示</strong></p>'],
            'oyiso_custom_code_head' => '<style>.sample{color:red}</style>',
        ];
        $result = $this->ajax([
            'nonce' => wp_create_nonce(Oyiso_Admin_Settings::SAVE_ACTION),
            'operation' => 'save',
            'settings' => wp_json_encode($next),
        ], 200);
        self::assertTrue($result['success']);
        self::assertSame([], $result['data']['errors']);
        $stored = get_option('oyiso');
        self::assertSame('新标题', $stored[$checkout]['title']);
        self::assertSame($next[$checkout]['message'], $stored[$checkout]['message']);
        self::assertSame($legacy[$rules], $stored[$rules]);
        self::assertSame('preserve', $stored['legacy_option']);
        self::assertSame($next['oyiso_custom_code_head'], $stored['oyiso_custom_code_head']);
        self::assertTrue(Oyiso_Plugin_Backup::restore(Oyiso_Plugin_Backup::document()));
        self::assertSame($stored, get_option('oyiso'));
    }

    public function testPageResetAndGlobalResetUseRegisteredDefaultValues(): void
    {
        update_option('oyiso', ['agent_enabled' => '1', 'agent_reply_detail' => 'detailed', 'bot_token' => 'fixture-token', 'legacy_option' => 'preserve']);
        self::assertSame([], Oyiso_Admin_Settings::save('reset_page', 'ai-agent/agent-personalization', [])['errors']);
        self::assertSame('brief', get_option('oyiso')['agent_reply_detail']);
        self::assertSame('fixture-token', get_option('oyiso')['bot_token']);
        self::assertSame('1', get_option('oyiso')['agent_enabled']);
        self::assertSame([], Oyiso_Admin_Settings::save('reset_all', '', [])['errors']);
        self::assertFalse(Oyiso_Agent_Config::enabled());
        self::assertSame('', get_option('oyiso')['bot_token']);
        self::assertSame('preserve', get_option('oyiso')['legacy_option']);
    }

    public function testRejectsInvalidNonceAndRevokedSettingsAccess(): void
    {
        $nonce = wp_create_nonce(Oyiso_Admin_Settings::SAVE_ACTION);
        $payload = ['operation' => 'save', 'settings' => '{"agent_enabled":"1"}', 'nonce' => 'invalid'];
        self::assertFalse($this->ajax($payload, 403)['success']);
        wp_set_current_user(0);
        $payload['nonce'] = $nonce;
        self::assertFalse($this->ajax($payload, 403)['success']);
        self::assertSame($this->original, get_option('oyiso', null));
    }
}
