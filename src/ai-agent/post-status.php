<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * @phpstan-import-type Run from Oyiso_Agent_Store
 * @phpstan-type PostStatusPreview array{
 *     post_id:int,
 *     post_type:string,
 *     title:string,
 *     before:string,
 *     before_label:string,
 *     after:string,
 *     after_label:string,
 *     url:string
 * }
 */
final class Oyiso_Agent_Post_Status
{
    public const TOOL = 'oyiso/prepare-post-status';
    public const STATUSES = [
        'publish' => '已发布',
        'draft' => '草稿',
        'pending' => '待审',
        'private' => '私密',
    ];

    /** @return array<string, array{string, string, array<string, mixed>, list<string>}> */
    public static function definitions(): array
    {
        return [
            'prepare-post-status' => [
                '准备变更文章或页面状态',
                'Create a confirmation card to change a post/page status (publish/draft/pending/private) after get-post or newly created draft this turn. Waits for user approval.',
                [
                    'post_id' => ['type' => 'integer', 'minimum' => 1],
                    'status' => ['type' => 'string', 'enum' => array_keys(self::STATUSES)],
                ],
                ['post_id', 'status'],
            ],
        ];
    }

    /** @param Run $run
     * @param array<string, mixed> $input
     * @return array<string, mixed>|WP_Error
     */
    public static function call(array &$run, array $input): array|WP_Error
    {
        $access = self::access($run);
        if (is_wp_error($access)) return $access;

        $permission = Oyiso_Agent_Permissions::check(self::TOOL);
        if (is_wp_error($permission)) return $permission;

        $postId = is_int($input['post_id'] ?? null) ? $input['post_id'] : 0;
        $target = is_string($input['status'] ?? null) ? $input['status'] : '';
        if (!isset(self::STATUSES[$target])) {
            return new WP_Error('agent_post_status_invalid', '目标状态无效，仅支持 publish、draft、pending 或 private。');
        }

        $post = self::read($postId);
        if (is_wp_error($post)) return $post;

        if (!self::knownInTurn($run, $postId)) {
            return new WP_Error('agent_post_status_read_required', '请先在本轮使用 get-post 读取该内容并核对当前状态，再生成状态变更方案。');
        }

        $cap = self::publishCapability($post, $target);
        if (is_wp_error($cap)) return $cap;

        if ($post->post_status === $target) {
            return [
                'status' => 'unchanged',
                'post_id' => $postId,
                'current_status' => $post->post_status,
                'url' => (string) get_permalink($postId),
                'notice' => '当前内容已处于目标状态，无需重复修改。',
            ];
        }

        $fingerprint = self::fingerprint($post);
        $preview = [
            'post_id' => $postId,
            'post_type' => $post->post_type,
            'title' => $post->post_title !== '' ? $post->post_title : ('#' . $postId),
            'before' => $post->post_status,
            'before_label' => self::statusLabel($post->post_status),
            'after' => $target,
            'after_label' => self::STATUSES[$target],
            'url' => (string) get_permalink($postId),
        ];
        $json = (string) wp_json_encode(['post_id' => $postId, 'status' => $target]);
        foreach ($run['mcp_actions'] ?? [] as $action) {
            if (
                $action['name'] === self::TOOL
                && $action['input_json'] === $json
                && ($action['post_status_fingerprint'] ?? '') === $fingerprint
                && in_array($action['status'], ['pending', 'executing'], true)
            ) {
                return ['status' => $action['status'], 'action_id' => $action['id'], 'notice' => '该内容已有相同的状态变更方案等待确认。'];
            }
        }
        if (count($run['mcp_actions'] ?? []) >= 20) {
            return new WP_Error('agent_post_status_limit', '本次对话的操作方案已达上限，请新建对话。');
        }

        $typeLabel = $post->post_type === 'page' ? '页面' : '文章';
        $verb = $target === 'publish' ? '发布' : '修改状态';
        $id = wp_generate_uuid4();
        $run['mcp_actions'][] = [
            'id' => $id,
            'name' => self::TOOL,
            'label' => $verb . $typeLabel . '：' . $preview['title'],
            'input_json' => $json,
            'status' => 'pending',
            'result' => '',
            'post_status' => $preview,
            'post_status_fingerprint' => $fingerprint,
        ];
        return [
            'status' => 'pending',
            'action_id' => $id,
            'post_id' => $postId,
            'before' => $post->post_status,
            'after' => $target,
            'notice' => '内容状态尚未改变。须等待用户在卡片中确认后执行。',
        ];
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
            || $action['name'] !== self::TOOL
            || !isset($action['post_status'], $action['post_status_fingerprint'])
        ) {
            return new WP_Error('agent_post_status_confirmation_required', '状态变更尚未得到有效确认。', ['status' => 403]);
        }
        $permission = Oyiso_Agent_Permissions::check(self::TOOL);
        if (is_wp_error($permission)) return $permission;

        $preview = $action['post_status'];
        $postId = $preview['post_id'];
        $target = $preview['after'];
        if (!isset(self::STATUSES[$target])) {
            return new WP_Error('agent_post_status_invalid', '目标状态无效。');
        }

        $lock = 'post_status_' . $postId;
        if (!Oyiso_Agent_Store::lock($lock)) {
            return new WP_Error('agent_post_status_busy', '该内容正在由另一项操作处理，请稍后重试。', ['status' => 409]);
        }
        try {
            $post = self::read($postId);
            if (is_wp_error($post)) return $post;
            if (!hash_equals($action['post_status_fingerprint'], self::fingerprint($post))) {
                return new WP_Error('agent_post_status_changed', '内容标题或状态已发生变化，旧方案已失效。请重新读取后再生成方案。', ['status' => 409]);
            }
            $cap = self::publishCapability($post, $target);
            if (is_wp_error($cap)) return $cap;

            $updated = wp_update_post(['ID' => $postId, 'post_status' => $target], true);
            if (is_wp_error($updated)) return $updated;

            $fresh = get_post($postId);
            if (!$fresh instanceof WP_Post || $fresh->post_status !== $target) {
                return new WP_Error('agent_post_status_mismatch', '内容未能切换到预期状态，请核对后重试。');
            }
            return [
                'post_id' => $postId,
                'post_type' => $fresh->post_type,
                'title' => $fresh->post_title,
                'status' => $fresh->post_status,
                'status_label' => self::statusLabel($fresh->post_status),
                'url' => (string) get_permalink($postId),
                'notice' => $target === 'publish' ? '内容已发布。' : '内容状态已更新。',
            ];
        } finally {
            Oyiso_Agent_Store::unlock($lock);
        }
    }

    /** @param Run $run */
    private static function knownInTurn(array $run, int $postId): bool
    {
        if (isset($run['post_snapshots'][$postId])) return true;
        foreach ($run['content_changes'] ?? [] as $change) {
            if ($change['post_id'] === $postId && ($change['kind'] ?? '') === 'draft' && ($change['status'] ?? '') === 'applied') {
                return true;
            }
        }
        return false;
    }

    private static function read(int $postId): WP_Post|WP_Error
    {
        $post = get_post($postId);
        if (
            !$post instanceof WP_Post
            || !in_array($post->post_type, ['post', 'page'], true)
            || $post->post_status === 'trash'
            || !current_user_can('edit_post', $postId)
        ) {
            return new WP_Error('agent_post_missing', '文章或页面 #' . $postId . ' 不存在、在回收站中或无权编辑。', ['status' => 404]);
        }
        return $post;
    }

    private static function publishCapability(WP_Post $post, string $target): true|WP_Error
    {
        if (!in_array($target, ['publish', 'private'], true)) return true;
        $cap = $post->post_type === 'page' ? 'publish_pages' : 'publish_posts';
        return current_user_can($cap)
            ? true
            : new WP_Error('agent_post_publish_forbidden', '当前账号没有发布该内容的权限。', ['status' => 403]);
    }

    private static function fingerprint(WP_Post $post): string
    {
        return hash('sha256', (string) wp_json_encode([
            'id' => $post->ID,
            'type' => $post->post_type,
            'status' => $post->post_status,
            'title' => $post->post_title,
            'modified' => $post->post_modified_gmt,
        ], JSON_INVALID_UTF8_SUBSTITUTE));
    }

    private static function statusLabel(string $status): string
    {
        return self::STATUSES[$status] ?? match ($status) {
            'future' => '定时发布',
            default => $status,
        };
    }

    /** @param Run $run */
    private static function access(array $run): true|WP_Error
    {
        return Oyiso_Agent_Config::enabled()
            && Oyiso_Agent_Page_Context::enabled('post', true)
            && current_user_can('manage_options')
            && current_user_can('edit_posts')
            && Oyiso_Agent_Store::owned($run['id'])
            && !Oyiso_Agent_Store::cancelled($run['id'])
            ? true
            : new WP_Error('agent_post_status_forbidden', '请启用 WordPress 内容工具并确认编辑权限。', ['status' => 403]);
    }
}
