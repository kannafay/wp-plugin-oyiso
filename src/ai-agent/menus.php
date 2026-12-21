<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * @phpstan-import-type Run from Oyiso_Agent_Store
 * @phpstan-type MenuActionPreview array{
 *     operation:string,
 *     menu_id:int,
 *     menu_name:string,
 *     item_id?:int,
 *     item_type:string,
 *     object_id?:int,
 *     taxonomy?:string,
 *     object_status?:string,
 *     title:string,
 *     before_title?:string,
 *     url:string,
 *     before_url?:string,
 *     parent_id:int,
 *     parent_title?:string,
 *     position:int
 * }
 */
final class Oyiso_Agent_Menus
{
    public const TOOLS = ['list-nav-menus', 'prepare-menu-item-add', 'prepare-menu-item-update'];
    public const ACTIONS = ['oyiso/prepare-menu-item-add', 'oyiso/prepare-menu-item-update'];
    private const ITEM_LIMIT = 100;

    public static function enabled(bool $fresh = false): bool
    {
        return in_array('oyiso-wordpress', Oyiso_Agent_MCP::namespaces(Oyiso_Agent_Config::options($fresh)), true);
    }

    /** @return array<string, array{string, string, array<string, mixed>, list<string>}> */
    public static function definitions(): array
    {
        $id = ['type' => 'integer', 'minimum' => 1];
        return [
            'list-nav-menus' => [
                '查询导航菜单',
                'List WordPress nav menus, theme menu locations, and menu items (ID, title, type, URL, parent, position). Must call this turn before adding/updating/removing items.',
                ['menu_id' => $id],
                [],
            ],
            'prepare-menu-item-add' => [
                '准备添加菜单项',
                'Create a confirmation card to add an item to a menu read this turn. item_type: page, post, taxonomy (requires taxonomy + object_id), or custom (requires title + url). Waits for user approval.',
                [
                    'menu_id' => $id,
                    'item_type' => ['type' => 'string', 'enum' => ['page', 'post', 'taxonomy', 'custom']],
                    'object_id' => $id,
                    'taxonomy' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 64],
                    'title' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 200],
                    'url' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 1000],
                    'parent_id' => ['type' => 'integer', 'minimum' => 0],
                    'position' => ['type' => 'integer', 'minimum' => 0, 'maximum' => 500],
                ],
                ['menu_id', 'item_type'],
            ],
            'prepare-menu-item-update' => [
                '准备修改或移除菜单项',
                'Create a confirmation card to update (title/url/parent_id/position) or remove (action=remove) an item in a menu read this turn. Removing does not delete the target post/page. Waits for user approval.',
                [
                    'menu_id' => $id,
                    'item_id' => $id,
                    'action' => ['type' => 'string', 'enum' => ['update', 'remove']],
                    'title' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 200],
                    'url' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 1000],
                    'parent_id' => ['type' => 'integer', 'minimum' => 0],
                    'position' => ['type' => 'integer', 'minimum' => 0, 'maximum' => 500],
                ],
                ['menu_id', 'item_id', 'action'],
            ],
        ];
    }

    /** @param Run $run
     * @param array<string, mixed> $input
     * @return array<string, mixed>|WP_Error
     */
    public static function call(array &$run, string $name, array $input): array|WP_Error
    {
        $access = self::access($run);
        if (is_wp_error($access)) return $access;

        if ($name === 'list-nav-menus') {
            return self::query($run, is_int($input['menu_id'] ?? null) ? $input['menu_id'] : 0);
        }
        if ($name === 'prepare-menu-item-add') {
            return self::prepareAdd($run, $input);
        }
        if ($name === 'prepare-menu-item-update') {
            return self::prepareUpdate($run, $input);
        }
        return new WP_Error('agent_unknown_tool', '导航菜单工具不存在。');
    }

    /** @param Run $run
     * @return array<string, mixed>|WP_Error
     */
    public static function apply(array $run, string $id): array|WP_Error
    {
        $access = self::access($run);
        if (is_wp_error($access)) return $access;

        $stored = Oyiso_Agent_Store::get($run['id']);
        if (is_wp_error($stored)) return $stored;
        $action = null;
        foreach ($stored['mcp_actions'] ?? [] as $candidate) {
            if ($candidate['id'] === $id) {
                $action = $candidate;
                break;
            }
        }
        if (
            $action === null
            || $action['status'] !== 'executing'
            || !in_array($action['name'], self::ACTIONS, true)
            || !isset($action['menu_action'], $action['menu_fingerprint'])
        ) {
            return new WP_Error('agent_menu_confirmation_required', '导航菜单操作尚未得到有效确认。', ['status' => 403]);
        }
        $permission = Oyiso_Agent_Permissions::check($action['name']);
        if (is_wp_error($permission)) return $permission;

        $preview = $action['menu_action'];
        $menuId = $preview['menu_id'];
        $lock = 'menu_' . $menuId;
        if (!Oyiso_Agent_Store::lock($lock)) {
            return new WP_Error('agent_menu_busy', '该导航菜单正在由另一项操作处理，请稍后重试。', ['status' => 409]);
        }
        try {
            $menu = wp_get_nav_menu_object($menuId);
            if (!$menu instanceof WP_Term) {
                return new WP_Error('agent_menu_missing', '目标导航菜单不存在或已被删除。', ['status' => 404]);
            }
            $items = self::menuItems($menuId);
            if (!hash_equals($action['menu_fingerprint'], self::fingerprint($menu, $items))) {
                return new WP_Error('agent_menu_changed', '导航菜单已发生变化，旧方案已失效。请重新查询菜单后生成方案。', ['status' => 409]);
            }

            if ($preview['operation'] === 'add') {
                $args = self::buildAddArgs($preview, $items);
                if (is_wp_error($args)) return $args;
                $created = wp_update_nav_menu_item($menuId, 0, $args);
                if (is_wp_error($created)) return $created;
                $itemId = (int) $created;
                return [
                    'operation' => 'add',
                    'menu_id' => $menuId,
                    'menu_name' => $menu->name,
                    'item_id' => $itemId,
                    'title' => $preview['title'],
                    'url' => $preview['url'],
                    'notice' => '已将菜单项添加到导航菜单。',
                ];
            }

            $itemId = $preview['item_id'] ?? 0;
            $existing = self::findItem($items, $itemId);
            if ($existing === null) {
                return new WP_Error('agent_menu_item_missing', '目标菜单项已不存在。', ['status' => 404]);
            }

            if ($preview['operation'] === 'remove') {
                $deleted = wp_delete_post($itemId, true);
                if (!$deleted) {
                    return new WP_Error('agent_menu_delete_failed', '未能移除该菜单项，请稍后重试。');
                }
                return [
                    'operation' => 'remove',
                    'menu_id' => $menuId,
                    'menu_name' => $menu->name,
                    'item_id' => $itemId,
                    'title' => $preview['title'],
                    'notice' => '已从导航菜单移除该菜单项，原页面或文章未受影响。',
                ];
            }

            $rawPost = get_post($itemId);
            $setup = $rawPost instanceof WP_Post ? wp_setup_nav_menu_item($rawPost) : null;
            $classes = is_object($setup) && isset($setup->classes) && is_array($setup->classes)
                ? implode(' ', array_filter(array_map('strval', $setup->classes)))
                : '';
            $updateArgs = [
                'menu-item-db-id' => $itemId,
                'menu-item-object-id' => $existing['object_id'],
                'menu-item-object' => $existing['object'],
                'menu-item-type' => $existing['type'],
                'menu-item-title' => $preview['title'],
                'menu-item-url' => $existing['type'] === 'custom' ? $preview['url'] : $existing['url'],
                'menu-item-description' => is_object($setup) && isset($setup->description) ? (string) $setup->description : '',
                'menu-item-attr-title' => is_object($setup) && isset($setup->attr_title) ? (string) $setup->attr_title : '',
                'menu-item-target' => is_object($setup) && isset($setup->target) ? (string) $setup->target : '',
                'menu-item-classes' => $classes,
                'menu-item-xfn' => is_object($setup) && isset($setup->xfn) ? (string) $setup->xfn : '',
                'menu-item-parent-id' => $preview['parent_id'],
                'menu-item-position' => $preview['position'],
                'menu-item-status' => 'publish',
            ];
            $updated = wp_update_nav_menu_item($menuId, $itemId, $updateArgs);
            if (is_wp_error($updated)) return $updated;
            return [
                'operation' => 'update',
                'menu_id' => $menuId,
                'menu_name' => $menu->name,
                'item_id' => (int) $updated,
                'title' => $preview['title'],
                'url' => $preview['url'],
                'parent_id' => $preview['parent_id'],
                'position' => $preview['position'],
                'notice' => '菜单项已更新。',
            ];
        } finally {
            Oyiso_Agent_Store::unlock($lock);
        }
    }

    /** @param Run $run
     * @return array<string, mixed>|WP_Error
     */
    private static function query(array &$run, int $menuId): array|WP_Error
    {
        $registeredLocations = get_registered_nav_menus();
        $assignedLocations = get_nav_menu_locations();
        $locationsByMenu = [];
        foreach ($assignedLocations as $slug => $assignedId) {
            $assignedId = (int) $assignedId;
            if ($assignedId > 0) {
                $locationsByMenu[$assignedId][] = [
                    'slug' => (string) $slug,
                    'label' => is_string($registeredLocations[$slug] ?? null) ? $registeredLocations[$slug] : (string) $slug,
                ];
            }
        }

        if ($menuId > 0) {
            $menu = wp_get_nav_menu_object($menuId);
            if (!$menu instanceof WP_Term) {
                return new WP_Error('agent_menu_missing', '未找到编号为 ' . $menuId . ' 的导航菜单。', ['status' => 404]);
            }
            $menus = [$menu];
        } else {
            $menus = wp_get_nav_menus();
        }

        $result = [];
        foreach ($menus as $menu) {
            if (!$menu instanceof WP_Term) continue;
            $items = self::menuItems((int) $menu->term_id);
            $run['menu_snapshots'][(int) $menu->term_id] = self::fingerprint($menu, $items);
            $truncated = count($items) > self::ITEM_LIMIT;
            $result[] = [
                'menu_id' => (int) $menu->term_id,
                'name' => $menu->name,
                'slug' => $menu->slug,
                'locations' => $locationsByMenu[(int) $menu->term_id] ?? [],
                'item_count' => count($items),
                'items' => array_slice($items, 0, self::ITEM_LIMIT),
                'truncated' => $truncated,
            ];
        }

        $locations = [];
        foreach ($registeredLocations as $slug => $label) {
            $locations[] = [
                'slug' => (string) $slug,
                'label' => (string) $label,
                'menu_id' => (int) ($assignedLocations[$slug] ?? 0),
            ];
        }

        return [
            'menus' => $result,
            'locations' => $locations,
            'total' => count($result),
            'can_add' => Oyiso_Agent_Permissions::allows('oyiso/prepare-menu-item-add'),
            'can_update' => Oyiso_Agent_Permissions::allows('oyiso/prepare-menu-item-update'),
            'notice' => $result === []
                ? '站点当前还没有创建导航菜单，请先在「外观 → 菜单」创建一个菜单。'
                : '以上为最新导航菜单及菜单项。添加或修改菜单项需要 WordPress 写入权限并在卡片中确认。',
        ];
    }

    /** @param Run $run
     * @param array<string, mixed> $input
     * @return array<string, mixed>|WP_Error
     */
    private static function prepareAdd(array &$run, array $input): array|WP_Error
    {
        $permission = Oyiso_Agent_Permissions::check('oyiso/prepare-menu-item-add');
        if (is_wp_error($permission)) return $permission;

        $menuId = is_int($input['menu_id'] ?? null) ? $input['menu_id'] : 0;
        $menu = wp_get_nav_menu_object($menuId);
        if (!$menu instanceof WP_Term) {
            return new WP_Error('agent_menu_missing', '导航菜单不存在，请先调用 list-nav-menus 核对菜单 ID。', ['status' => 404]);
        }
        $items = self::menuItems($menuId);
        $fingerprint = self::fingerprint($menu, $items);
        if (($run['menu_snapshots'][$menuId] ?? '') !== $fingerprint) {
            return new WP_Error('agent_menu_read_required', '请先在本轮调用 list-nav-menus 查询最新菜单，再生成添加方案。');
        }

        $itemType = is_string($input['item_type'] ?? null) ? $input['item_type'] : '';
        if (!in_array($itemType, ['page', 'post', 'taxonomy', 'custom'], true)) {
            return new WP_Error('agent_menu_item_type', '菜单项类型无效。');
        }

        $parentId = is_int($input['parent_id'] ?? null) ? max(0, $input['parent_id']) : 0;
        $parentTitle = '';
        if ($parentId > 0) {
            $parent = self::findItem($items, $parentId);
            if ($parent === null) {
                return new WP_Error('agent_menu_parent_missing', '指定的父级菜单项不存在于该菜单中。');
            }
            $parentTitle = $parent['title'];
        }
        $position = is_int($input['position'] ?? null) ? max(0, min(500, $input['position'])) : 0;
        $customTitle = is_string($input['title'] ?? null) ? sanitize_text_field(trim($input['title'])) : '';

        $preview = [
            'operation' => 'add',
            'menu_id' => $menuId,
            'menu_name' => $menu->name,
            'item_type' => $itemType,
            'title' => '',
            'url' => '',
            'parent_id' => $parentId,
            'position' => $position,
        ];
        if ($parentTitle !== '') $preview['parent_title'] = $parentTitle;

        if ($itemType === 'page' || $itemType === 'post') {
            $objectId = is_int($input['object_id'] ?? null) ? $input['object_id'] : 0;
            $post = get_post($objectId);
            if (!$post instanceof WP_Post || $post->post_type !== $itemType || $post->post_status === 'trash') {
                return new WP_Error('agent_menu_object_missing', '目标' . ($itemType === 'page' ? '页面' : '文章') . ' #' . $objectId . ' 不存在或已移入回收站。');
            }
            $preview['object_id'] = $objectId;
            $preview['object_status'] = $post->post_status;
            $preview['title'] = $customTitle !== '' ? $customTitle : ($post->post_title !== '' ? $post->post_title : ('#' . $objectId));
            $preview['url'] = (string) get_permalink($objectId);
        } elseif ($itemType === 'taxonomy') {
            $objectId = is_int($input['object_id'] ?? null) ? $input['object_id'] : 0;
            $taxonomy = is_string($input['taxonomy'] ?? null) ? sanitize_key($input['taxonomy']) : '';
            if ($taxonomy === '' || !taxonomy_exists($taxonomy)) {
                return new WP_Error('agent_menu_taxonomy_invalid', '请提供有效的分类法名称，例如 category 或 product_cat。');
            }
            $term = get_term($objectId, $taxonomy);
            if (!$term instanceof WP_Term) {
                return new WP_Error('agent_menu_term_missing', '目标分类项 #' . $objectId . ' 不存在。');
            }
            $link = get_term_link($term);
            $preview['object_id'] = $objectId;
            $preview['taxonomy'] = $taxonomy;
            $preview['title'] = $customTitle !== '' ? $customTitle : $term->name;
            $preview['url'] = is_string($link) ? $link : '';
        } else {
            $url = self::sanitizeUrl(is_string($input['url'] ?? null) ? $input['url'] : '');
            if ($url === '') {
                return new WP_Error('agent_menu_url_invalid', '自定义菜单链接必须为 http(s) 网址、以 / 开头的站内路径或 # 锚点。');
            }
            if ($customTitle === '') {
                return new WP_Error('agent_menu_title_required', '自定义链接菜单项必须提供标题。');
            }
            $preview['title'] = $customTitle;
            $preview['url'] = $url;
        }

        $json = (string) wp_json_encode($preview, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        foreach ($run['mcp_actions'] ?? [] as $action) {
            if (
                $action['name'] === 'oyiso/prepare-menu-item-add'
                && $action['input_json'] === $json
                && ($action['menu_fingerprint'] ?? '') === $fingerprint
                && in_array($action['status'], ['pending', 'executing'], true)
            ) {
                return ['status' => $action['status'], 'action_id' => $action['id'], 'notice' => '此菜单添加方案已在等待确认，请勿重复提交。'];
            }
        }
        if (count($run['mcp_actions'] ?? []) >= 20) {
            return new WP_Error('agent_menu_action_limit', '本次对话的操作方案已达上限，请新建对话。');
        }

        $id = wp_generate_uuid4();
        $run['mcp_actions'][] = [
            'id' => $id,
            'name' => 'oyiso/prepare-menu-item-add',
            'label' => '添加菜单项到「' . $menu->name . '」',
            'input_json' => $json,
            'status' => 'pending',
            'result' => '',
            'menu_action' => $preview,
            'menu_fingerprint' => $fingerprint,
        ];
        $draftHint = ($preview['object_status'] ?? '') === 'draft' ? ' 注意：目标内容当前仍是草稿状态，前台访客在发布前将看不到该链接。' : '';
        return [
            'status' => 'pending',
            'action_id' => $id,
            'menu_id' => $menuId,
            'title' => $preview['title'],
            'notice' => '菜单尚未修改，须等待用户在卡片中确认后执行。' . $draftHint,
        ];
    }

    /** @param Run $run
     * @param array<string, mixed> $input
     * @return array<string, mixed>|WP_Error
     */
    private static function prepareUpdate(array &$run, array $input): array|WP_Error
    {
        $permission = Oyiso_Agent_Permissions::check('oyiso/prepare-menu-item-update');
        if (is_wp_error($permission)) return $permission;

        $menuId = is_int($input['menu_id'] ?? null) ? $input['menu_id'] : 0;
        $itemId = is_int($input['item_id'] ?? null) ? $input['item_id'] : 0;
        $op = is_string($input['action'] ?? null) ? $input['action'] : '';
        if (!in_array($op, ['update', 'remove'], true)) {
            return new WP_Error('agent_menu_operation', '菜单项操作类型必须为 update 或 remove。');
        }
        $menu = wp_get_nav_menu_object($menuId);
        if (!$menu instanceof WP_Term) {
            return new WP_Error('agent_menu_missing', '导航菜单不存在。', ['status' => 404]);
        }
        $items = self::menuItems($menuId);
        $fingerprint = self::fingerprint($menu, $items);
        if (($run['menu_snapshots'][$menuId] ?? '') !== $fingerprint) {
            return new WP_Error('agent_menu_read_required', '请先在本轮调用 list-nav-menus 查询最新菜单，再生成修改方案。');
        }
        $existing = self::findItem($items, $itemId);
        if ($existing === null) {
            return new WP_Error('agent_menu_item_missing', '未在该菜单中找到编号为 ' . $itemId . ' 的菜单项。', ['status' => 404]);
        }

        if ($op === 'remove') {
            $preview = [
                'operation' => 'remove',
                'menu_id' => $menuId,
                'menu_name' => $menu->name,
                'item_id' => $itemId,
                'item_type' => $existing['object'] !== '' ? $existing['object'] : $existing['type'],
                'title' => $existing['title'],
                'url' => $existing['url'],
                'parent_id' => $existing['parent_id'],
                'position' => $existing['position'],
            ];
            $label = '从「' . $menu->name . '」移除菜单项';
        } else {
            $title = array_key_exists('title', $input) && is_string($input['title'])
                ? sanitize_text_field(trim($input['title']))
                : $existing['title'];
            if ($title === '') {
                return new WP_Error('agent_menu_title_required', '菜单项标题不能为空。');
            }
            $url = $existing['url'];
            if (array_key_exists('url', $input) && is_string($input['url'])) {
                if ($existing['type'] !== 'custom') {
                    return new WP_Error('agent_menu_url_readonly', '只有自定义链接类型的菜单项可以修改 URL。');
                }
                $url = self::sanitizeUrl($input['url']);
                if ($url === '') {
                    return new WP_Error('agent_menu_url_invalid', '自定义菜单链接格式无效。');
                }
            }
            $parentId = array_key_exists('parent_id', $input) && is_int($input['parent_id'])
                ? max(0, $input['parent_id'])
                : $existing['parent_id'];
            $parentTitle = '';
            if ($parentId > 0) {
                if ($parentId === $itemId || self::isDescendant($items, $itemId, $parentId)) {
                    return new WP_Error('agent_menu_parent_cycle', '不能将菜单项或其子项设为自己的父级。');
                }
                $parent = self::findItem($items, $parentId);
                if ($parent === null) {
                    return new WP_Error('agent_menu_parent_missing', '目标父级菜单项不存在于该菜单中。');
                }
                $parentTitle = $parent['title'];
            }
            $position = array_key_exists('position', $input) && is_int($input['position'])
                ? max(0, min(500, $input['position']))
                : $existing['position'];

            if (
                $title === $existing['title']
                && $url === $existing['url']
                && $parentId === $existing['parent_id']
                && $position === $existing['position']
            ) {
                return ['status' => 'unchanged', 'item_id' => $itemId, 'notice' => '菜单项没有变化。'];
            }

            $preview = [
                'operation' => 'update',
                'menu_id' => $menuId,
                'menu_name' => $menu->name,
                'item_id' => $itemId,
                'item_type' => $existing['object'] !== '' ? $existing['object'] : $existing['type'],
                'title' => $title,
                'before_title' => $existing['title'],
                'url' => $url,
                'before_url' => $existing['url'],
                'parent_id' => $parentId,
                'position' => $position,
            ];
            if ($parentTitle !== '') $preview['parent_title'] = $parentTitle;
            $label = '修改「' . $menu->name . '」中的菜单项';
        }

        $json = (string) wp_json_encode($preview, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        foreach ($run['mcp_actions'] ?? [] as $action) {
            if (
                $action['name'] === 'oyiso/prepare-menu-item-update'
                && $action['input_json'] === $json
                && ($action['menu_fingerprint'] ?? '') === $fingerprint
                && in_array($action['status'], ['pending', 'executing'], true)
            ) {
                return ['status' => $action['status'], 'action_id' => $action['id'], 'notice' => '此菜单修改方案已在等待确认，请勿重复提交。'];
            }
        }
        if (count($run['mcp_actions'] ?? []) >= 20) {
            return new WP_Error('agent_menu_action_limit', '本次对话的操作方案已达上限，请新建对话。');
        }

        $id = wp_generate_uuid4();
        $run['mcp_actions'][] = [
            'id' => $id,
            'name' => 'oyiso/prepare-menu-item-update',
            'label' => $label,
            'input_json' => $json,
            'status' => 'pending',
            'result' => '',
            'menu_action' => $preview,
            'menu_fingerprint' => $fingerprint,
        ];
        return [
            'status' => 'pending',
            'action_id' => $id,
            'menu_id' => $menuId,
            'item_id' => $itemId,
            'notice' => '菜单尚未修改，须等待用户在卡片中确认后执行。',
        ];
    }

    /** @param MenuActionPreview $preview
     * @param list<array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}> $items
     * @return array<string, mixed>|WP_Error
     */
    private static function buildAddArgs(array $preview, array $items): array|WP_Error
    {
        if ($preview['parent_id'] > 0 && self::findItem($items, $preview['parent_id']) === null) {
            return new WP_Error('agent_menu_parent_missing', '指定的父级菜单项已不存在。');
        }
        $base = [
            'menu-item-title' => $preview['title'],
            'menu-item-parent-id' => $preview['parent_id'],
            'menu-item-position' => $preview['position'],
            'menu-item-status' => 'publish',
        ];
        if ($preview['item_type'] === 'page' || $preview['item_type'] === 'post') {
            $objectId = $preview['object_id'] ?? 0;
            $post = get_post($objectId);
            if (!$post instanceof WP_Post || $post->post_type !== $preview['item_type'] || $post->post_status === 'trash') {
                return new WP_Error('agent_menu_object_missing', '目标内容已不存在或被移入回收站。');
            }
            return $base + [
                'menu-item-type' => 'post_type',
                'menu-item-object' => $preview['item_type'],
                'menu-item-object-id' => $objectId,
            ];
        }
        if ($preview['item_type'] === 'taxonomy') {
            $objectId = $preview['object_id'] ?? 0;
            $taxonomy = $preview['taxonomy'] ?? '';
            $term = $taxonomy !== '' ? get_term($objectId, $taxonomy) : null;
            if (!$term instanceof WP_Term) {
                return new WP_Error('agent_menu_term_missing', '目标分类项已不存在。');
            }
            return $base + [
                'menu-item-type' => 'taxonomy',
                'menu-item-object' => $taxonomy,
                'menu-item-object-id' => $objectId,
            ];
        }
        return $base + [
            'menu-item-type' => 'custom',
            'menu-item-url' => $preview['url'],
        ];
    }

    /** @return list<array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}> */
    private static function menuItems(int $menuId): array
    {
        $raw = wp_get_nav_menu_items($menuId, ['update_post_term_cache' => false]);
        if (!is_array($raw)) return [];
        $items = [];
        foreach ($raw as $item) {
            if (!is_object($item) || !isset($item->ID)) continue;
            $items[] = [
                'item_id' => (int) $item->ID,
                'title' => (string) ($item->title ?? ''),
                'type' => (string) ($item->type ?? ''),
                'object' => (string) ($item->object ?? ''),
                'object_id' => (int) ($item->object_id ?? 0),
                'url' => (string) ($item->url ?? ''),
                'parent_id' => (int) ($item->menu_item_parent ?? 0),
                'position' => (int) ($item->menu_order ?? 0),
            ];
        }
        return $items;
    }

    /** @param list<array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}> $items
     * @return array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}|null
     */
    private static function findItem(array $items, int $itemId): ?array
    {
        foreach ($items as $item) {
            if ($item['item_id'] === $itemId) return $item;
        }
        return null;
    }

    /** @param list<array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}> $items */
    private static function isDescendant(array $items, int $ancestorId, int $candidateId): bool
    {
        $byId = [];
        foreach ($items as $item) $byId[$item['item_id']] = $item['parent_id'];
        $cursor = $candidateId;
        $seen = [];
        while ($cursor > 0 && !isset($seen[$cursor])) {
            $seen[$cursor] = true;
            $parent = $byId[$cursor] ?? 0;
            if ($parent === $ancestorId) return true;
            $cursor = $parent;
        }
        return false;
    }

    /** @param list<array{item_id:int,title:string,type:string,object:string,object_id:int,url:string,parent_id:int,position:int}> $items */
    private static function fingerprint(WP_Term $menu, array $items): string
    {
        return hash('sha256', (string) wp_json_encode(['id' => (int) $menu->term_id, 'name' => $menu->name, 'items' => $items], JSON_INVALID_UTF8_SUBSTITUTE));
    }

    private static function sanitizeUrl(string $raw): string
    {
        $url = trim($raw);
        if ($url === '') return '';
        if (str_starts_with($url, '#')) {
            return preg_match('/^#[A-Za-z0-9\-_.:\/]*$/', $url) === 1 ? $url : '';
        }
        if (str_starts_with($url, '/') && !str_starts_with($url, '//')) {
            return esc_url_raw($url);
        }
        $clean = esc_url_raw($url, ['http', 'https']);
        return $clean !== '' && (str_starts_with($clean, 'http://') || str_starts_with($clean, 'https://')) ? $clean : '';
    }

    /** @param Run $run */
    private static function access(array $run): true|WP_Error
    {
        return Oyiso_Agent_Config::enabled()
            && self::enabled(true)
            && current_user_can('manage_options')
            && current_user_can('edit_theme_options')
            && Oyiso_Agent_Store::owned($run['id'])
            && !Oyiso_Agent_Store::cancelled($run['id'])
            ? true
            : new WP_Error('agent_menu_forbidden', '请启用 WordPress 工具，并确认当前账号有导航菜单管理权限。', ['status' => 403]);
    }
}
