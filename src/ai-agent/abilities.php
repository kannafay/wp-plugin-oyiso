<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Agent_Abilities
{
    public const WOOCOMMERCE = ['search-products', 'get-product', 'order-summary', 'get-orders', 'prepare-order-update', 'prepare-product-update', 'apply-product-update', 'revert-product-update', 'prepare-product-trash', 'apply-product-trash', 'revert-product-trash', 'dismiss-product-trash'];
    private static ?Oyiso_Agent_Tools $context = null;

    /** @return array<string, WP_Ability> */
    public static function woocommerce(): array
    {
        $tools = [];
        if (!function_exists('wc_get_product') || !function_exists('wp_get_ability')) return $tools;
        foreach (array_merge(array_diff(self::WOOCOMMERCE, Oyiso_Agent_Query::LEGACY), Oyiso_Agent_Query::TOOLS) as $name) {
            $ability = wp_get_ability('oyiso/' . $name);
            if ($ability !== null) $tools[$ability->get_name()] = $ability;
        }
        return $tools;
    }

    public static function bind(?Oyiso_Agent_Tools $context): void
    {
        self::$context = $context;
    }

    public static function categories(): void
    {
        wp_register_ability_category('oyiso-agent', ['label' => 'Oyiso AI Agent', 'description' => '商品内容、站内数据和已启用的 MCP 工具。']);
    }

    public static function register(): void
    {
        $id = ['type' => 'integer', 'minimum' => 1];
        $text = ['type' => 'string', 'minLength' => 1, 'maxLength' => 300];
        $fields = [];
        foreach (['description' => 60000, 'short_description' => 12000, 'seo_title' => 300, 'seo_description' => 1000, 'seo_keywords' => 1000] as $name => $max) {
            $fields[$name] = ['type' => 'string', 'maxLength' => $max];
        }
        $orderStatus = ['type' => 'string', 'minLength' => 1, 'maxLength' => 64];
        if (function_exists('wc_get_order_statuses')) {
            $registered = array_keys(wc_get_order_statuses());
            $orderStatus['enum'] = array_values(array_unique(array_merge($registered, array_map(static fn(string $status): string => str_starts_with($status, 'wc-') ? substr($status, 3) : $status, $registered))));
        }
        $definitions = [
            'list-plugins' => ['查询插件', 'List installed regular plugins (10/page) with name, file ID, and status. Must call this turn before activate/deactivate.', ['search' => ['type' => 'string', 'maxLength' => 200], 'status' => ['type' => 'string', 'enum' => ['all', 'active', 'inactive']], 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'activate-plugin' => ['准备启用插件', 'Create a confirmation card to activate a plugin using the exact file ID returned by list-plugins this turn; waits for user approval.', ['plugin_file' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 300]], ['plugin_file']],
            'deactivate-plugin' => ['准备停用插件', 'Create a confirmation card to deactivate a plugin using the exact file ID from list-plugins this turn; waits for user approval.', ['plugin_file' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 300]], ['plugin_file']],
            'read-chat-file' => ['读取当前对话附件', 'Read UTF-8 slices of a text attachment (CSV, JSON, etc.) by byte offset; use next_offset to paginate or search to match text. Unread portions cannot support full-file claims.', ['file_id' => $id, 'offset' => ['type' => 'integer', 'minimum' => 0, 'default' => 0], 'length' => ['type' => 'integer', 'minimum' => 4, 'maximum' => 16000, 'default' => 8000], 'search' => ['type' => 'string', 'maxLength' => 200]], ['file_id']],
            'get-current-page' => ['读取当前页面', 'Read the page type, title, object ID, and content captured when the latest user message was sent (admin editor includes unsaved edits; frontend has saved source).', [], []],
            'search-posts' => ['查询文章和页面', 'Search editable posts or pages (10/page) by post_type and keyword.', ['post_type' => ['type' => 'string', 'enum' => ['post', 'page']], 'search' => $text, 'page' => ['type' => 'integer', 'minimum' => 1]], []],
            'get-post' => ['读取文章或页面', 'Read post/page title, content, excerpt, and SEO fields (prefers unsaved editor content when editing). Required before prepare-post-update or prepare-post-status.', ['post_id' => $id], ['post_id']],
            'prepare-post-update' => ['准备文章或页面修改', 'Generate a pending edit preview without saving. Submit only changed fields; use HTML or preserved Gutenberg block markup for content (never raw Markdown).', ['post_id' => $id, 'fields' => ['type' => 'object', 'properties' => ['title' => $text, 'content' => ['type' => 'string', 'maxLength' => 60000], 'excerpt' => ['type' => 'string', 'maxLength' => 4000], 'seo_title' => $text, 'seo_description' => ['type' => 'string', 'maxLength' => 1000], 'seo_keywords' => ['type' => 'string', 'maxLength' => 1000]], 'additionalProperties' => false, 'minProperties' => 1]], ['post_id', 'fields']],
            'prepare-post-draft' => ['准备文章或页面写作', 'Generate a writing preview without saving or publishing. On an editor screen, auto targets the current post; use destination=new_draft only when explicitly asked to create a separate draft.', ['destination' => ['type' => 'string', 'enum' => ['auto', 'current_editor', 'new_draft'], 'default' => 'auto'], 'post_type' => ['type' => 'string', 'enum' => ['post', 'page']], 'fields' => ['type' => 'object', 'properties' => ['title' => $text, 'content' => ['type' => 'string', 'maxLength' => 60000], 'excerpt' => ['type' => 'string', 'maxLength' => 4000]], 'additionalProperties' => false, 'required' => ['title', 'content']]], ['fields']],
            'apply-post-update' => ['保存文章或页面修改', 'UI-only confirmation action to save a pending post/page update while preserving its status.', ['proposal_id' => $text], ['proposal_id']],
            'revert-post-update' => ['撤回文章或页面修改', 'UI-only action to revert a saved post/page update unless later modified manually.', ['proposal_id' => $text], ['proposal_id']],
            'create-post-draft' => ['创建文章或页面草稿', 'UI-only confirmation action to save a pending new draft without publishing.', ['proposal_id' => $text], ['proposal_id']],
            'search-products' => ['查询商品', 'List products (10/page) with name, SKU, and missing content fields; category accepts a product_cat slug.', ['search' => $text, 'category' => $text, 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'get-product' => ['读取商品', 'Read product specs, descriptions, and SEOPress fields. Required before prepare-product-update or prepare-product-trash.', ['product_id' => $id], ['product_id']],
            'order-summary' => ['订单统计', 'Count orders and sum currency totals by statuses (defaults to processing/completed; omit dates for all time; totals cover up to 500 sampled orders, no PII).', ['statuses' => ['type' => 'array', 'items' => $orderStatus, 'minItems' => 1, 'description' => 'Order statuses to aggregate, e.g. ["processing"] (with or without wc- prefix).'], 'start_date' => ['type' => 'string', 'pattern' => '^\\d{4}-\\d{2}-\\d{2}$'], 'end_date' => ['type' => 'string', 'pattern' => '^\\d{4}-\\d{2}-\\d{2}$']], []],
            'prepare-product-update' => ['准备商品修改', 'Generate a pending preview for product descriptions and SEOPress fields without saving. Submit only changed fields; SEO fields require SEOPress.', ['product_id' => $id, 'fields' => ['type' => 'object', 'properties' => $fields, 'minProperties' => 1, 'additionalProperties' => false]], ['product_id', 'fields']],
            'apply-product-update' => ['应用商品修改', 'UI-only confirmation action to save an approved product update.', ['proposal_id' => $text], ['proposal_id']],
            'revert-product-update' => ['撤回商品修改', 'UI-only action to revert a saved product update if unchanged since saving.', ['proposal_id' => $text], ['proposal_id']],
            'prepare-product-trash' => ['准备删除商品', 'After get-product verification, generate a pending card to move a product to trash without deleting immediately.', ['product_id' => $id, 'reason' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 500]], ['product_id', 'reason']],
            'apply-product-trash' => ['商品移入回收站', 'UI-only confirmation action to move a product and its variations to trash (no permanent delete or media removal).', ['proposal_id' => $text], ['proposal_id']],
            'revert-product-trash' => ['恢复已删除商品', 'UI-only action to restore a trashed product and its variations.', ['proposal_id' => $text], ['proposal_id']],
            'dismiss-product-trash' => ['取消删除商品', 'UI-only action to dismiss a pending product trash proposal.', ['proposal_id' => $text], ['proposal_id']],
            'mcp-list-tools' => ['查找 MCP 工具', 'Search enabled third-party MCP tools (15/page). Always discover tools first, then inspect schema with mcp-describe-tool.', ['search' => ['type' => 'string', 'maxLength' => 200], 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'mcp-describe-tool' => ['读取 MCP 工具说明', 'Read an MCP tool\'s description, full input schema, and readonly flag. Required before mcp-call-tool.', ['name' => $text], ['name']],
            'mcp-call-tool' => ['调用 MCP 工具', 'Execute an enabled MCP tool with a schema-valid JSON object string (`{}` if no args). Read-only tools run immediately; write tools create a pending confirmation card.', ['name' => $text, 'input_json' => ['type' => 'string', 'maxLength' => 50000]], ['name', 'input_json']],
            'request-tool-permission' => ['请求插件开启或写入授权', 'Pop a one-click admin card to enable unenabled/pending plugins (e.g. elementor, seopress, woodmart, woocommerce, ast-pro) and/or grant ungranted write tools. Pass `plugins`, `tools`, or both with a brief `reason`.', ['tools' => ['type' => 'array', 'items' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 160], 'minItems' => 1, 'maxItems' => 10], 'plugins' => ['type' => 'array', 'items' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 64], 'minItems' => 1, 'maxItems' => 6], 'reason' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 200]], ['reason']],
        ];
        $definitions = array_merge($definitions, Oyiso_Agent_Menus::definitions(), Oyiso_Agent_Post_Status::definitions(), Oyiso_Agent_Query::definitions(), Oyiso_Agent_Order_Update::definitions(), Oyiso_Agent_Questions::definitions());
        foreach ($definitions as $name => [$label, $description, $properties, $required]) {
            wp_register_ability('oyiso/' . $name, [
                'label' => $label,
                'description' => $description,
                'category' => 'oyiso-agent',
                'input_schema' => ['type' => 'object', 'properties' => $properties, 'required' => $required, 'additionalProperties' => false],
                'output_schema' => ['type' => 'object', 'additionalProperties' => true],
                'permission_callback' => static function () use ($name): bool {
                    if (!Oyiso_Agent_Config::enabled() || !current_user_can('manage_options') || self::$context === null) {
                        return false;
                    }
                    if (Oyiso_Agent_Permissions::required('oyiso/' . $name) !== null && !Oyiso_Agent_Permissions::allows('oyiso/' . $name)) return false;
                    return match ($name) {
                        'apply-product-update', 'apply-product-trash' => self::$context->approved('apply'),
                        'revert-product-update', 'revert-product-trash' => self::$context->approved('revert'),
                        'dismiss-product-trash' => self::$context->approved('dismiss'),
                        default => in_array('oyiso/' . $name, self::allowed(true), true),
                    };
                },
                'execute_callback' => static function (array $input) use ($name): array|WP_Error {
                    return self::$context?->execute($name, $input) ?? new WP_Error('agent_context_missing', '请从 AI Agent 对话或修改预览中调用此能力。');
                },
                'meta' => ['show_in_rest' => false, 'annotations' => ['readonly' => !in_array($name, ['prepare-order-update', 'activate-plugin', 'deactivate-plugin', 'prepare-menu-item-add', 'prepare-menu-item-update', 'prepare-post-status', 'prepare-post-update', 'prepare-post-draft', 'apply-post-update', 'revert-post-update', 'create-post-draft', 'prepare-product-update', 'apply-product-update', 'revert-product-update', 'prepare-product-trash', 'apply-product-trash', 'revert-product-trash', 'dismiss-product-trash', 'mcp-call-tool'], true), 'destructive' => in_array($name, ['deactivate-plugin', 'apply-product-update', 'revert-product-update', 'apply-product-trash', 'revert-product-trash'], true), 'idempotent' => !in_array($name, ['prepare-order-update', 'activate-plugin', 'deactivate-plugin', 'prepare-menu-item-add', 'prepare-menu-item-update', 'prepare-post-status', 'prepare-product-update', 'prepare-product-trash', 'mcp-call-tool'], true)]],
            ]);
        }
    }

    /** The model receives only this allowlist. Legacy reads remain callable for compatibility.
     * @return list<string>
     */
    public static function allowed(bool $includeLegacy = false): array
    {
        // Keep stable read/core tools at the prefix and append conditional writes/MCP at the tail to maximize prompt cache hits.
        $reads = ['oyiso/get-current-page', 'oyiso/read-chat-file'];
        $writes = [];
        if (Oyiso_Agent_Plugins::enabled() && current_user_can('activate_plugins')) {
            $reads[] = 'oyiso/list-plugins';
            foreach (Oyiso_Agent_Plugins::ACTIONS as $name) if (Oyiso_Agent_Permissions::allows($name)) $writes[] = $name;
        }
        if (Oyiso_Agent_Menus::enabled() && current_user_can('edit_theme_options')) {
            $reads[] = 'oyiso/list-nav-menus';
            foreach (Oyiso_Agent_Menus::ACTIONS as $name) if (Oyiso_Agent_Permissions::allows($name)) $writes[] = $name;
        }
        if (Oyiso_Agent_Page_Context::enabled('post') && current_user_can('edit_posts')) {
            $reads = array_merge($reads, ['oyiso/search-posts', 'oyiso/get-post']);
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-post-update')) $writes[] = 'oyiso/prepare-post-update';
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-post-draft')) $writes[] = 'oyiso/prepare-post-draft';
            if (Oyiso_Agent_Permissions::allows(Oyiso_Agent_Post_Status::TOOL)) $writes[] = Oyiso_Agent_Post_Status::TOOL;
        }
        if (Oyiso_Agent_MCP::builtinEnabled() && function_exists('wc_get_product') && current_user_can('edit_products')) {
            $reads = array_merge($reads, ['oyiso/search-products', 'oyiso/get-product']);
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-product-update')) $writes[] = 'oyiso/prepare-product-update';
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-product-trash') && current_user_can('delete_products')) $writes[] = 'oyiso/prepare-product-trash';
        }
        if (Oyiso_Agent_MCP::builtinEnabled() && function_exists('wc_get_orders') && current_user_can('manage_woocommerce')) {
            $reads[] = 'oyiso/order-summary';
            $reads[] = 'oyiso/get-orders';
            if (Oyiso_Agent_Permissions::allows(Oyiso_Agent_Order_Update::TOOL)) $writes[] = Oyiso_Agent_Order_Update::TOOL;
        }
        if (Oyiso_Agent_Query_Catalog::available() !== []) foreach (Oyiso_Agent_Query::TOOLS as $name) $reads[] = 'oyiso/' . $name;
        if (current_user_can('manage_options')) {
            $reads[] = Oyiso_Agent_Questions::TOOL;
        }
        if (current_user_can('manage_options') && (Oyiso_Agent_Permissions::ungranted() !== [] || Oyiso_Agent_MCP::requestablePlugins() !== [])) {
            $reads[] = Oyiso_Agent_Permissions::REQUEST_TOOL;
        }
        if (current_user_can('manage_options') && Oyiso_Agent_MCP::selected() !== []) {
            $reads = array_merge($reads, ['oyiso/mcp-list-tools', 'oyiso/mcp-describe-tool', 'oyiso/mcp-call-tool']);
        }
        $names = array_merge($reads, $writes);
        return $includeLegacy ? $names : array_values(array_filter($names, static fn(string $name): bool => !in_array(substr($name, 6), Oyiso_Agent_Query::LEGACY, true)));
    }
}
