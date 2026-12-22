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

    private function ajax(array $payload, int $status, string $action = Oyiso_Admin_Settings::SAVE_ACTION): array
    {
        http_response_code(200);
        $_POST = $_REQUEST = wp_slash($payload);
        $handler = static fn(): Closure => static function (): never {
            throw new UnexpectedValueException('AJAX completed');
        };
        add_filter('wp_die_ajax_handler', $handler);
        ob_start();
        try {
            do_action('wp_ajax_' . $action);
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
        $renderer->renderList($pages['shop/order-notifications']['fields'], get_option('oyiso'), 'oyiso');
        ob_end_clean();
        $groupsByName = [];
        foreach ($renderer->controls() as $control) {
            if ($control['type'] === 'group') {
                $groupsByName[$control['name']] = $control;
            }
        }
        self::assertArrayHasKey('oyiso[oyiso_notify_channels][wecom_webhooks]', $groupsByName);
        self::assertArrayHasKey('oyiso[oyiso_notify_channels][telegram_channels]', $groupsByName);
        $migratedWecom = $groupsByName['oyiso[oyiso_notify_channels][wecom_webhooks]']['value'];
        self::assertCount(1, $migratedWecom);
        self::assertSame('旧通知', $migratedWecom[0]['name']);
        self::assertTrue((bool) ($migratedWecom[0]['enabled'] ?? false));
        self::assertTrue((bool) ($migratedWecom[0]['__has_secret_wecom_webhook_key'] ?? false));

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

    public function testCascadingDependentFieldsNestInsideParentBodyAndUseSelectForSingleChoice(): void
    {
        $pages = Oyiso_Admin_Settings::layout()[1];
        $renderer = new Oyiso_Admin_Settings_Fields();
        ob_start();
        foreach (['shop/storefront-display', 'shop/order-notifications', 'wp-optimize/gutenberg-editor', 'shop/checkout-shipping'] as $slug) {
            if (isset($pages[$slug])) {
                $renderer->renderPage($pages[$slug]['fields'], get_option('oyiso', []), 'oyiso');
            }
        }
        $html = (string) ob_get_clean();

        $controlTypes = [];
        $groupSubTypes = [];
        foreach ($renderer->controls() as $control) {
            self::assertNotSame('button_set', $control['type'], 'Single-choice fields must not use button_set');
            if (!empty($control['id'])) {
                $controlTypes[$control['id']] = $control['type'];
            }
            if ($control['type'] === 'group' && !empty($control['fields'])) {
                foreach ($control['fields'] as $sub) {
                    if (!empty($sub['id'])) {
                        $groupSubTypes[$control['id'] . '.' . $sub['id']] = $sub['type'] ?? null;
                    }
                }
            }
        }

        // Content-switching selectors use value-bound segmented tabs; pure single-choice fields use select dropdowns.
        self::assertSame('tabbed_select', $controlTypes['opt-disable-comments-scope'] ?? null);
        $scopeControl = null;
        $postTypesControl = null;
        foreach ($renderer->controls() as $control) {
            if (($control['id'] ?? '') === 'opt-disable-comments-scope') {
                $scopeControl = $control;
            }
            if (($control['id'] ?? '') === 'opt-disable-comments-post-types') {
                $postTypesControl = $control;
            }
        }
        self::assertIsArray($scopeControl);
        self::assertSame(['selected', 'all'], $scopeControl['tab_values'] ?? null);
        self::assertSame(['指定内容类型', '全站禁用'], $scopeControl['tab_titles'] ?? null);
        self::assertIsArray($postTypesControl);
        self::assertSame('select', $postTypesControl['type'] ?? null);
        self::assertTrue((bool) ($postTypesControl['multiple'] ?? false));
        self::assertTrue((bool) ($postTypesControl['refreshable'] ?? false));
        if (isset($pages['shop/storefront-display'])) {
            self::assertSame('tabbed_select', $controlTypes['card_mode'] ?? null);
            self::assertSame('tabbed_select', $controlTypes['accent_text_mode'] ?? null);
            self::assertSame('select', $controlTypes['after_add_to_cart'] ?? null);
            self::assertSame('select', $controlTypes['default_style'] ?? null);
            self::assertSame('select', $controlTypes['oos_behavior'] ?? null);
        }
        if (isset($pages['shop/order-notifications'])) {
            self::assertSame('tabbed_select', $controlTypes['woo_order_shipped_channel'] ?? null);
            if (isset($groupSubTypes['telegram_channels.send_mode'])) {
                self::assertSame('select', $groupSubTypes['telegram_channels.send_mode']);
            }
        }

        $dom = new DOMDocument();
        libxml_use_internal_errors(true);
        $dom->loadHTML('<?xml encoding="utf-8" ?>' . $html);
        libxml_clear_errors();
        $xpath = new DOMXPath($dom);

        $assertInChildren = static function (string $parentId, string $childId) use ($xpath): void {
            $query = sprintf(
                '//div[@data-setting-id="%s"]/div[contains(@class,"oyiso-setting-body")]/div[contains(@class,"oyiso-setting-children")]/div[@data-setting-id="%s"]',
                $parentId,
                $childId
            );
            self::assertGreaterThan(0, $xpath->query($query)->length, "Expected {$childId} in .oyiso-setting-children of {$parentId}");
        };

        $assertInTabPanel = static function (string $parentId, string $childId) use ($xpath): void {
            $query = sprintf(
                '//div[@data-setting-id="%s"]/div[contains(@class,"oyiso-setting-body")]//div[contains(@class,"oyiso-settings-nested-panel")]/div[@data-setting-id="%s"]',
                $parentId,
                $childId
            );
            self::assertGreaterThan(0, $xpath->query($query)->length, "Expected {$childId} in tab nested panel of {$parentId}");
        };

        $assertInTabPanel('opt-disable-comments-scope', 'opt-disable-comments-post-types');

        if (isset($pages['shop/storefront-display'])) {
            $assertInChildren('single_enabled', 'single_show_selected');
            $assertInTabPanel('card_mode', 'card_max_swatches');
            $assertInTabPanel('card_mode', 'card_primary_attribute');
            $assertInTabPanel('card_mode', 'card_update_image');
            $assertInChildren('card_mode', 'modal_show_sku');
            $assertInChildren('show_tooltip', 'tooltip_font_size');
            $assertInTabPanel('accent_text_mode', 'accent_text_color');
        }

        if (isset($pages['shop/order-notifications'])) {
            $assertInChildren('woo_order_shipped', 'woo_order_shipped_channel');
            $assertInTabPanel('woo_order_shipped_channel', 'woo_order_shipped_status');
        }
    }

    public function testAjaxRefreshFieldOptionsReturnsFreshDynamicChoicesAndRejectsUnauthorizedOrStaticFields(): void
    {
        $nonce = wp_create_nonce(Oyiso_Admin_Settings::SAVE_ACTION);

        $ok = $this->ajax([
            'nonce' => $nonce,
            'field_id' => 'opt-disable-comments-post-types',
        ], 200, Oyiso_Admin_Settings::REFRESH_OPTIONS_ACTION);
        self::assertTrue($ok['success']);
        self::assertIsArray($ok['data']['options'] ?? null);
        self::assertArrayHasKey('post', $ok['data']['options']);

        $tools = $this->ajax([
            'nonce' => $nonce,
            'field_id' => 'agent_mcp_namespaces',
        ], 200, Oyiso_Admin_Settings::REFRESH_OPTIONS_ACTION);
        self::assertTrue($tools['success']);
        self::assertIsArray($tools['data']['widget_data'] ?? null);
        self::assertArrayHasKey('plugins', $tools['data']['widget_data']);

        $nonRefreshable = $this->ajax([
            'nonce' => $nonce,
            'field_id' => 'opt-gutenberg-post',
        ], 400, Oyiso_Admin_Settings::REFRESH_OPTIONS_ACTION);
        self::assertFalse($nonRefreshable['success']);

        $badNonce = $this->ajax([
            'nonce' => 'invalid',
            'field_id' => 'opt-disable-comments-post-types',
        ], 403, Oyiso_Admin_Settings::REFRESH_OPTIONS_ACTION);
        self::assertFalse($badNonce['success']);
    }
}
