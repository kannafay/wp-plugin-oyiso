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
            'list-plugins' => ['查询插件', '按名称、文件标识和启用状态分页查询已安装的普通插件，每页 10 个。插件启停前必须在本轮查询并核对完整 file 标识。', ['search' => ['type' => 'string', 'maxLength' => 200], 'status' => ['type' => 'string', 'enum' => ['all', 'active', 'inactive']], 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'activate-plugin' => ['准备启用插件', '生成启用插件的待确认卡片，不立即启用。必须使用本轮 list-plugins 返回的准确 file 标识，等待用户在卡片中确认后执行。', ['plugin_file' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 300]], ['plugin_file']],
            'deactivate-plugin' => ['准备停用插件', '生成停用插件的待确认卡片，不立即停用。必须使用本轮 list-plugins 返回的准确 file 标识，不能自动停用依赖插件，等待用户在卡片中确认后执行。', ['plugin_file' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 300]], ['plugin_file']],
            'read-chat-file' => ['读取当前对话附件', '按 UTF-8 字节偏移分段读取当前对话的 CSV、JSON 等文本附件。使用返回的 next_offset 继续读取；search 可按原文查找相关内容。返回的是部分内容，未读取的部分不能计入分析和统计结论。', ['file_id' => $id, 'offset' => ['type' => 'integer', 'minimum' => 0, 'default' => 0], 'length' => ['type' => 'integer', 'minimum' => 4, 'maximum' => 16000, 'default' => 8000], 'search' => ['type' => 'string', 'maxLength' => 200]], ['file_id']],
            'get-current-page' => ['读取当前页面', '读取最近一条用户消息发送时的前台或后台页面类型、标题、对象 ID 和内容。后台编辑页可含未保存编辑；前台为已保存的内容源数据。用户说当前页面、这篇文章或这个商品时先参考此信息。', [], []],
            'search-posts' => ['查询文章和页面', '按类型和关键词分页查询可编辑的文章或页面，每页 10 条。', ['post_type' => ['type' => 'string', 'enum' => ['post', 'page']], 'search' => $text, 'page' => ['type' => 'integer', 'minimum' => 1]], []],
            'get-post' => ['读取文章或页面', '读取标题、正文、摘要和 SEO 字段。当前编辑对象优先返回未保存的编辑器内容；修改前必须先读取。', ['post_id' => $id], ['post_id']],
            'prepare-post-update' => ['准备文章或页面修改', '生成修改预览，不保存。content 使用 HTML 或保留原结构的 Gutenberg 区块序列化内容，不要把 Markdown 直接写入正文。仅提交需要修改的字段。', ['post_id' => $id, 'fields' => ['type' => 'object', 'properties' => ['title' => $text, 'content' => ['type' => 'string', 'maxLength' => 60000], 'excerpt' => ['type' => 'string', 'maxLength' => 4000], 'seo_title' => $text, 'seo_description' => ['type' => 'string', 'maxLength' => 1000], 'seo_keywords' => ['type' => 'string', 'maxLength' => 1000]], 'additionalProperties' => false, 'minProperties' => 1]], ['post_id', 'fields']],
            'prepare-post-draft' => ['准备文章或页面写作', '生成写作预览，不保存或发布。编辑文章或页面时，auto 默认针对当前对象生成修改方案，确认后填入编辑器。仅当用户明确要求另外新建时指定 new_draft；非编辑页 auto 生成新草稿预览。', ['destination' => ['type' => 'string', 'enum' => ['auto', 'current_editor', 'new_draft'], 'default' => 'auto'], 'post_type' => ['type' => 'string', 'enum' => ['post', 'page']], 'fields' => ['type' => 'object', 'properties' => ['title' => $text, 'content' => ['type' => 'string', 'maxLength' => 60000], 'excerpt' => ['type' => 'string', 'maxLength' => 4000]], 'additionalProperties' => false, 'required' => ['title', 'content']]], ['fields']],
            'apply-post-update' => ['保存文章或页面修改', '仅供用户在内容预览卡片中确认保存，保持原发布状态。', ['proposal_id' => $text], ['proposal_id']],
            'revert-post-update' => ['撤回文章或页面修改', '仅供用户在内容卡片中确认撤回，拒绝覆盖后续人工修改。', ['proposal_id' => $text], ['proposal_id']],
            'create-post-draft' => ['创建文章或页面草稿', '仅供用户在新建草稿预览卡片中确认，不发布。', ['proposal_id' => $text], ['proposal_id']],
            'search-products' => ['查询商品', '分页查询商品，返回名称、SKU 和缺失的内容字段。category 为商品分类 slug，每页 10 条。', ['search' => $text, 'category' => $text, 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'get-product' => ['读取商品', '读取商品真实参数、长短描述和 SEOPress 信息。准备修改前必须先读取。', ['product_id' => $id], ['product_id']],
            'order-summary' => ['订单统计', '按 statuses 单独或合并统计订单数量及分币种总额。处理中用 ["processing"]，待付款用 ["pending"]，保留/搁置用 ["on-hold"]；也支持本站注册的其他状态。不传 statuses 时默认合计 processing/completed。起止日期须同时提供，按创建日期筛选；用户未指定时间范围时省略两项，统计全部日期。total_orders 为全部匹配订单数，金额最多汇总前 500 单，不返回客户个人信息。', ['statuses' => ['type' => 'array', 'items' => $orderStatus, 'minItems' => 1, 'description' => '要统计的订单状态列表；只统计处理中时传 ["processing"]。支持带或不带 wc- 前缀。'], 'start_date' => ['type' => 'string', 'pattern' => '^\\d{4}-\\d{2}-\\d{2}$'], 'end_date' => ['type' => 'string', 'pattern' => '^\\d{4}-\\d{2}-\\d{2}$']], []],
            'prepare-product-update' => ['准备商品修改', '生成商品长短描述和 SEO 字段的修改预览，返回待审核方案，不保存商品。仅提交需要修改的字段；SEO 字段需 SEOPress 已启用。', ['product_id' => $id, 'fields' => ['type' => 'object', 'properties' => $fields, 'minProperties' => 1, 'additionalProperties' => false]], ['product_id', 'fields']],
            'apply-product-update' => ['应用商品修改', '应用用户在后台明确批准的修改方案。仅供后台操作入口调用。', ['proposal_id' => $text], ['proposal_id']],
            'revert-product-update' => ['撤回商品修改', '将已保存的商品字段恢复到此前值，并检查是否存在后续修改。仅供后台操作入口调用。', ['proposal_id' => $text], ['proposal_id']],
            'prepare-product-trash' => ['准备删除商品', '先用 get-product 核对商品后，生成移入回收站的待确认卡片，不会删除商品。不能仅凭相似名称判定重复；返回待确认时须让用户核对具体商品。', ['product_id' => $id, 'reason' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 500]], ['product_id', 'reason']],
            'apply-product-trash' => ['商品移入回收站', '执行用户在后台确认的商品删除方案，关联变体一起移入回收站，不永久删除商品或图片。仅供后台操作入口调用。', ['proposal_id' => $text], ['proposal_id']],
            'revert-product-trash' => ['恢复已删除商品', '恢复本次操作移入回收站的商品及关联变体，检查后续修改和 SKU 冲突。仅供后台操作入口调用。', ['proposal_id' => $text], ['proposal_id']],
            'dismiss-product-trash' => ['取消删除商品', '取消尚未执行的商品删除方案，商品保持原状。仅供后台操作入口调用。', ['proposal_id' => $text], ['proposal_id']],
            'mcp-list-tools' => ['查找 MCP 工具', '查找已启用的 WoodMart 和其他插件 MCP 工具。先查找工具，再读取详细参数；每页 15 个。', ['search' => ['type' => 'string', 'maxLength' => 200], 'page' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 1000]], []],
            'mcp-describe-tool' => ['读取 MCP 工具说明', '读取指定 MCP 工具的用途、完整输入 schema 和读写属性。调用前必须先读取。', ['name' => $text], ['name']],
            'mcp-call-tool' => ['调用 MCP 工具', '调用已启用的 MCP 工具。input_json 为遵守工具 schema 的 JSON 对象字符串（无参数时为 {}）。只读工具立即执行；修改类仅生成待确认卡片，尚未保存。', ['name' => $text, 'input_json' => ['type' => 'string', 'maxLength' => 50000]], ['name', 'input_json']],
            'request-tool-permission' => ['请求插件开启或写入授权', '当任务需要开启本站已安装但未启用的外部插件（如 elementor、seopress、woodmart、woocommerce、ast-pro），或需要尚未开启写入权限的工具时调用，弹出快捷卡片供管理员一键确认，不会自行开启权限。可传入 plugins（插件 ID 列表）、tools（写入工具名列表）或两者同时传入，附简短理由，无需长篇文字解释。', ['tools' => ['type' => 'array', 'items' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 160], 'minItems' => 1, 'maxItems' => 10], 'plugins' => ['type' => 'array', 'items' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 64], 'minItems' => 1, 'maxItems' => 6], 'reason' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 200]], ['reason']],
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
        $names = ['oyiso/get-current-page', 'oyiso/read-chat-file'];
        if (Oyiso_Agent_Plugins::enabled() && current_user_can('activate_plugins')) {
            $names[] = 'oyiso/list-plugins';
            foreach (Oyiso_Agent_Plugins::ACTIONS as $name) if (Oyiso_Agent_Permissions::allows($name)) $names[] = $name;
        }
        if (Oyiso_Agent_Menus::enabled() && current_user_can('edit_theme_options')) {
            $names[] = 'oyiso/list-nav-menus';
            foreach (Oyiso_Agent_Menus::ACTIONS as $name) if (Oyiso_Agent_Permissions::allows($name)) $names[] = $name;
        }
        if (Oyiso_Agent_Page_Context::enabled('post') && current_user_can('edit_posts')) {
            $names = array_merge($names, ['oyiso/search-posts', 'oyiso/get-post']);
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-post-update')) $names[] = 'oyiso/prepare-post-update';
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-post-draft')) $names[] = 'oyiso/prepare-post-draft';
            if (Oyiso_Agent_Permissions::allows(Oyiso_Agent_Post_Status::TOOL)) $names[] = Oyiso_Agent_Post_Status::TOOL;
        }
        if (Oyiso_Agent_MCP::builtinEnabled() && function_exists('wc_get_product') && current_user_can('edit_products')) {
            $names = array_merge($names, ['oyiso/search-products', 'oyiso/get-product']);
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-product-update')) $names[] = 'oyiso/prepare-product-update';
            if (Oyiso_Agent_Permissions::allows('oyiso/prepare-product-trash') && current_user_can('delete_products')) $names[] = 'oyiso/prepare-product-trash';
        }
        if (Oyiso_Agent_MCP::builtinEnabled() && function_exists('wc_get_orders') && current_user_can('manage_woocommerce')) {
            $names[] = 'oyiso/order-summary';
            $names[] = 'oyiso/get-orders';
            if (Oyiso_Agent_Permissions::allows(Oyiso_Agent_Order_Update::TOOL)) $names[] = Oyiso_Agent_Order_Update::TOOL;
        }
        if (current_user_can('manage_options') && Oyiso_Agent_MCP::selected() !== []) {
            $names = array_merge($names, ['oyiso/mcp-list-tools', 'oyiso/mcp-describe-tool', 'oyiso/mcp-call-tool']);
        }
        if (Oyiso_Agent_Query_Catalog::available() !== []) foreach (Oyiso_Agent_Query::TOOLS as $name) $names[] = 'oyiso/' . $name;
        if (current_user_can('manage_options') && (Oyiso_Agent_Permissions::ungranted() !== [] || Oyiso_Agent_MCP::requestablePlugins() !== [])) {
            $names[] = Oyiso_Agent_Permissions::REQUEST_TOOL;
        }
        if (current_user_can('manage_options')) {
            $names[] = Oyiso_Agent_Questions::TOOL;
        }
        return $includeLegacy ? $names : array_values(array_filter($names, static fn(string $name): bool => !in_array(substr($name, 6), Oyiso_Agent_Query::LEGACY, true)));
    }
}
