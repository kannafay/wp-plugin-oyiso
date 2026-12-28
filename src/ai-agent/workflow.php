<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

use Symfony\Component\Workflow\Definition;
use Symfony\Component\Workflow\StateMachine;
use Symfony\Component\Workflow\Transition;
use WordPress\AiClient\Messages\DTO\MessagePart;
use WordPress\AiClient\Messages\DTO\UserMessage;

/** @phpstan-import-type Run from Oyiso_Agent_Store
 * @phpstan-import-type Change from Oyiso_Agent_Store
 * @phpstan-import-type ContentChange from Oyiso_Agent_Content
 * @phpstan-type ProposalState array{phase:string,turn:int,previous_status?:string,started?:int,editor_user?:int,notice?:string,fields?:list<string>}
 * @phpstan-type Group 'changes'|'content_changes'
 */
final class Oyiso_Agent_Proposal_Workflow
{
    private const GROUPS = ['changes', 'content_changes'];
    private const WATCH = '_oyiso_agent_editor_watch';
    private const STALE_AFTER = 180;
    private static bool $writing = false;

    /** @param Run $run
     * @return ProposalState
     */
    public static function pending(array $run): array
    {
        return ['phase' => 'pending', 'turn' => self::turn($run)];
    }

    /** @param ProposalState $state */
    private static function transition(array &$state, string $name): void
    {
        static $machine = null;
        if ($machine === null) {
            require_once dirname(__DIR__, 2) . '/vendor/autoload.php';
            $machine = new StateMachine(new Definition(
                ['pending', 'confirmed', 'executing', 'awaiting_save', 'verified', 'needs_review', 'blocked'],
                [
                    new Transition('confirm', 'pending', 'confirmed'),
                    new Transition('confirm', 'awaiting_save', 'confirmed'),
                    new Transition('start', 'confirmed', 'executing'),
                    new Transition('fill', 'pending', 'awaiting_save'),
                    new Transition('verify', 'executing', 'verified'),
                    new Transition('verify', 'awaiting_save', 'verified'),
                    new Transition('review', 'executing', 'needs_review'),
                    new Transition('review', 'awaiting_save', 'needs_review'),
                    new Transition('block', 'executing', 'blocked'),
                ]
            ));
        }
        $subject = (object) ['marking' => $state['phase']];
        $machine->apply($subject, $name);
        $state['phase'] = $subject->marking;
    }

    /** @param Run $run
     * @param Group $group
     */
    public static function approve(array $run, string $group, int $index): WP_REST_Response|WP_Error
    {
        $card = $run[$group][$index] ?? null;
        $state = $card['workflow'] ?? null;
        if ($card === null || $state === null) return self::conflict();
        if (in_array($state['phase'], ['confirmed', 'executing', 'verified', 'needs_review', 'blocked'], true)) {
            return new WP_REST_Response(Oyiso_Agent_Store::view($run));
        }
        if (!in_array($state['phase'], ['pending', 'awaiting_save'], true) || $card['status'] !== 'pending' || in_array($run['status'], ['queued', 'running'], true)) return self::conflict();
        $allowed = self::authorized($run['id'], $card);
        if (is_wp_error($allowed)) return $allowed;

        $before = $run;
        if ($state['phase'] === 'awaiting_save') {
            self::clearWatch($run, $group, $index);
            unset($state['editor_user']);
        }
        self::transition($state, 'confirm');
        $state['previous_status'] = $run['status'];
        self::record($run, $group, $index, $state);
        $run['status'] = 'queued';
        Oyiso_Agent_Store::event($run, 'info', '已确认修改，等待执行');
        if (!Oyiso_Agent_Store::checkpoint($run, $before)) return self::conflict();
        Oyiso_Agent_Runner::enqueue($run['id']);
        return new WP_REST_Response(Oyiso_Agent_Store::view($run));
    }

    /** Persist the save watch before releasing editor fields to the browser.
     * @param Run $run
     * @param Group $group
     */
    public static function expectSave(array $run, string $group, int $index, int $postId): true|WP_Error
    {
        $card = $run[$group][$index] ?? null;
        $state = $card['workflow'] ?? null;
        if ($card === null || $state === null) return self::conflict();
        if ($state['phase'] === 'pending') {
            $before = $run;
            self::transition($state, 'fill');
            $state['editor_user'] = get_current_user_id();
            self::record($run, $group, $index, $state);
            if (!Oyiso_Agent_Store::checkpoint($run, $before)) return self::conflict();
        }
        if ($state['phase'] !== 'awaiting_save' || !isset($state['editor_user'])) return self::conflict();
        $ticket = self::ticket($run['id'], $card['id'], $state['editor_user']);
        $watches = self::watches($postId);
        if (in_array($ticket, $watches, true) || in_array('saved:' . $ticket, $watches, true)) return true;
        return add_post_meta($postId, self::WATCH, $ticket) !== false ? true : new WP_Error('agent_editor_watch', '无法记录编辑器保存状态，请重新填入。', ['status' => 500]);
    }

    /** Remove pending editor-save watch meta when a pending card is approved directly or dismissed.
     * @param Run $run
     * @param Group $group
     */
    public static function clearWatch(array $run, string $group, int $index): void
    {
        $card = $run[$group][$index] ?? null;
        $state = $card['workflow'] ?? null;
        if ($card === null || $state === null || !isset($state['editor_user'])) return;
        $postId = self::target($card);
        if ($postId <= 0) return;
        $ticket = self::ticket($run['id'], $card['id'], (int) $state['editor_user']);
        delete_post_meta($postId, self::WATCH, $ticket);
        delete_post_meta($postId, self::WATCH, 'saved:' . $ticket);
    }

    public static function postSaved(int $postId, WP_Post $post): void
    {
        if (self::$writing || wp_doing_cron() || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) || !in_array($post->post_type, ['post', 'page', 'product'], true) || in_array($post->post_status, ['auto-draft', 'trash'], true) || wp_is_post_revision($postId) || wp_is_post_autosave($postId)) return;
        $user = get_current_user_id();
        if (!$user || !current_user_can('manage_options') || !current_user_can('edit_post', $postId)) return;
        $isRestSave = defined('REST_REQUEST') && REST_REQUEST;
        foreach (self::watches($postId) as $watch) {
            $saved = str_starts_with($watch, 'saved:');
            [$id, $proposal, $author] = array_pad(explode(':', $saved ? substr($watch, 6) : $watch, 3), 3, '');
            if ((int) $author !== $user) continue;
            $runId = (int) $id;
            $watchedCard = self::watchedCard($runId, $postId, $proposal, $post->post_type === 'product' ? 'changes' : 'content_changes');
            if ($watchedCard !== null) {
                if ($isRestSave && self::expectsSeoFields($watchedCard)) {
                    continue;
                }
                if (!$saved && update_post_meta($postId, self::WATCH, 'saved:' . $watch, $watch)) Oyiso_Agent_Runner::enqueue($runId);
            } else {
                delete_post_meta($postId, self::WATCH, $watch);
            }
        }
    }

    /** @param Run $run */
    public static function editorSaveReady(array $run): bool
    {
        foreach (self::GROUPS as $group) {
            foreach ($run[$group] ?? [] as $card) if (self::editorTicket($run['id'], $card) !== null) return true;
        }
        return false;
    }

    /** Process confirmed cards before calling the model. A stale write checkpoint is reconciled by reading only.
     * @param Run $run
     */
    public static function advance(array &$run): bool
    {
        foreach (self::GROUPS as $group) {
            foreach ($run[$group] ?? [] as $index => $card) {
                $phase = $card['workflow']['phase'] ?? '';
                if ($phase === 'confirmed') {
                    if (($card['status'] ?? '') !== 'pending') continue;
                    if (!self::execute($run, $group, $index)) return false;
                } elseif ($phase === 'executing') {
                    if (($card['workflow']['started'] ?? 0) > time() - self::STALE_AFTER) return false;
                    if (!self::finish($run, $group, $index)) return false;
                } else {
                    $ticket = self::editorTicket($run['id'], $card);
                    if ($ticket === null) continue;
                    if (!self::finish($run, $group, $index, editor: true)) return false;
                    delete_post_meta(self::target($card), self::WATCH, $ticket);
                }
            }
        }
        return true;
    }

    /** @param Run $run
     * @param Group $group
     */
    private static function execute(array &$run, string $group, int $index): bool
    {
        $card = $run[$group][$index] ?? null;
        $state = $card['workflow'] ?? null;
        if ($card === null || $state === null) return false;
        $queued = $run;
        self::transition($state, 'start');
        $state['started'] = time();
        self::record($run, $group, $index, $state);
        $run['status'] = 'running';
        // The distinct arguments let the recovery event coexist with a pending regular step.
        wp_schedule_single_event(time() + self::STALE_AFTER + 5, Oyiso_Agent_Runner::HOOK, [$run['id'], $card['id']]);
        if (!Oyiso_Agent_Store::checkpoint($run, $queued)) return false;
        $allowed = self::authorized($run['id'], $card);
        if (is_wp_error($allowed)) return self::finish($run, $group, $index, $allowed, blocked: true);

        $checkpoint = $run;
        $beforeWrite = static fn(): true|WP_Error => self::authorized($checkpoint['id'], $card);
        self::$writing = true;
        try {
            if (isset($card['product_id'])) {
                $tools = new Oyiso_Agent_Tools($run, 'apply', $beforeWrite);
                $result = $tools->execute('apply-product-update', ['proposal_id' => $card['id']]);
            } else {
                $result = Oyiso_Agent_Content::write($card, 'apply', $beforeWrite);
                if (!is_wp_error($result) && isset($run['content_changes'][$index])) {
                    $result['workflow'] = $state;
                    $run['content_changes'][$index] = $result;
                }
            }
        } catch (Throwable $error) {
            $result = new WP_Error('agent_proposal_write', Oyiso_Agent_Config::error($error->getMessage()));
        } finally {
            self::$writing = false;
        }
        $error = is_wp_error($result) ? $result : null;
        $blocked = $error !== null && in_array($error->get_error_code(), ['agent_write_disabled', 'agent_proposal_forbidden'], true);
        return self::finish($run, $group, $index, $error, blocked: $blocked, previous: $checkpoint);
    }

    /** @param Run $run
     * @param Group $group
     * @param Run|null $previous
     */
    private static function finish(array &$run, string $group, int $index, ?WP_Error $error = null, bool $editor = false, bool $blocked = false, ?array $previous = null): bool
    {
        $previous ??= $run;
        $card = $run[$group][$index] ?? null;
        $state = $card['workflow'] ?? null;
        if ($card === null || $state === null) return false;
        $expected = [];
        if ($error === null) {
            $id = self::target($card);
            if ($id === 0 && !isset($card['product_id'])) $id = Oyiso_Agent_Content::savedDraft($card);
            $baseline = $editor ? $card['before'] : ($card['saved'] ?? $card['before']);
            $expected = array_diff_assoc($card['after'], $baseline);
            try { $saved = self::readBack($card, $id); }
            catch (Throwable) { $saved = null; }
            if ($saved === null || !self::matchesExpected($saved, $expected, $editor)) {
                $error = new WP_Error('agent_proposal_verify', '读回的内容与方案不一致或无法读取，请到对应内容核对。');
            } elseif (!isset($card['product_id']) && $card['kind'] === 'draft') {
                $card['post_id'] = $id;
                $card['url'] = admin_url('post.php?post=' . $id . '&action=edit');
            }
        }
        $verified = $error === null;
        self::transition($state, $verified ? 'verify' : ($blocked ? 'block' : 'review'));
        $state['notice'] = $error === null ? '已读回并核对保存内容。' : $error->get_error_message();
        if ($verified) $state['fields'] = array_keys($expected);
        $returnStatus = $state['previous_status'] ?? null;
        unset($state['started'], $state['previous_status'], $state['editor_user']);
        $nextStatus = $editor
            ? ($verified || ($card['status'] ?? '') === 'filled' ? 'filled' : ($card['status'] ?? 'pending'))
            : ($verified ? 'applied' : 'failed');
        self::record($run, $group, $index, $state, $nextStatus);
        if (isset($card['url'], $run['content_changes'][$index]) && $group === 'content_changes') {
            $run['content_changes'][$index]['post_id'] = $card['post_id'];
            $run['content_changes'][$index]['url'] = $card['url'];
        }

        $sameTurn = $state['turn'] >= 0 && ($card['message_index'] ?? -1) > $state['turn'] && $state['turn'] === self::turn($run);
        if ($returnStatus !== null) $run['status'] = $returnStatus;
        if ($sameTurn) {
            Oyiso_Agent_Store::event($run, $verified ? 'success' : 'error', '保存结果核对', $state['notice']);
            if ($verified && !in_array($run['status'], ['queued', 'running'], true)) self::resume($run, $card, $state['fields'] ?? []);
        }
        if ($run['status'] === 'waiting' && !self::pendingCards($run)) $run['status'] = 'completed';
        if (!Oyiso_Agent_Store::checkpoint($run, $previous)) return false;
        if (!$editor) wp_clear_scheduled_hook(Oyiso_Agent_Runner::HOOK, [$run['id'], $card['id']]);
        return true;
    }

    /** @param array<string,string> $saved
     * @param array<string,string> $expected
     */
    private static function matchesExpected(array $saved, array $expected, bool $editor): bool
    {
        $richFields = ['content', 'description', 'excerpt', 'short_description'];
        foreach ($expected as $field => $wanted) {
            if (!array_key_exists($field, $saved)) return false;
            $actual = $saved[$field];
            if ($actual === $wanted) continue;
            if (str_replace(["\r\n", "\r"], "\n", $actual) === str_replace(["\r\n", "\r"], "\n", $wanted)) continue;
            if ($editor && in_array($field, $richFields, true) && self::normalizeRichHtml($actual) === self::normalizeRichHtml($wanted)) {
                continue;
            }
            return false;
        }
        return true;
    }

    /** Normalize editor-only HTML formatting differences (wpautop/removep, CRLF, list indentation, Gutenberg comments). */
    private static function normalizeRichHtml(string $value): string
    {
        $value = str_replace(["\r\n", "\r"], "\n", $value);
        $value = str_replace(["&nbsp;", "\xc2\xa0"], ' ', $value);
        $value = preg_replace('/<!--\s*\/?wp:[^>]*-->/', '', $value) ?? $value;
        if (function_exists('wpautop')) $value = wpautop($value);
        $value = preg_replace('#<(li|blockquote)>\s*<p>((?:(?!</p>).)*?)</p>\s*</\1>#is', '<$1>$2</$1>', $value) ?? $value;
        $value = preg_replace('#<(br|hr)\s*/?>#i', '<$1>', $value) ?? $value;
        $value = preg_replace('#>\s+<#', '><', $value) ?? $value;
        $value = preg_replace('#<(p|li|h[1-6]|blockquote|div)>\s+#i', '<$1>', $value) ?? $value;
        $value = preg_replace('#\s+</(p|li|h[1-6]|blockquote|div)>#i', '</$1>', $value) ?? $value;
        $value = preg_replace('#[ \t]+#', ' ', $value) ?? $value;
        return trim($value);
    }

    /** @param Change|ContentChange $card
     * @return array<string,string>|null
     */
    private static function readBack(array $card, int $id): ?array
    {
        if ($id <= 0 || !current_user_can('manage_options') || !current_user_can('edit_post', $id)) return null;
        clean_post_cache($id);
        $post = get_post($id);
        if (!$post instanceof WP_Post || in_array($post->post_status, ['trash', 'auto-draft'], true)) return null;
        if (isset($card['product_id'])) {
            if (!function_exists('wc_get_product_object') || !current_user_can('edit_products') || !in_array($post->post_type, ['product', 'product_variation'], true)) return null;
            $type = WC_Product_Factory::get_product_type($id);
            return is_string($type) ? Oyiso_Agent_Tools::fields(wc_get_product_object($type, $id)) : null;
        }
        if ($post->post_type !== $card['post_type']) return null;
        if ($card['kind'] === 'draft' && ($post->post_status !== 'draft' || get_post_meta($id, '_oyiso_agent_draft', true) !== $card['id'])) return null;
        return Oyiso_Agent_Page_Context::fields($post);
    }

    /** @param Change|ContentChange $card */
    private static function authorized(int $id, array $card): true|WP_Error
    {
        if (!Oyiso_Agent_Config::supported() || !Oyiso_Agent_Store::owned($id) || Oyiso_Agent_Store::cancelled($id) || !current_user_can('manage_options')) return new WP_Error('agent_proposal_forbidden', '任务已取消或没有执行权限。', ['status' => 403]);
        $permission = isset($card['product_id']) ? 'oyiso/apply-product-update' : ($card['kind'] === 'draft' ? 'oyiso/create-post-draft' : 'oyiso/apply-post-update');
        $grant = Oyiso_Agent_Permissions::check($permission);
        if (is_wp_error($grant)) return $grant;
        $target = self::target($card);
        if ($target > 0) {
            clean_post_cache($target);
            $post = get_post($target);
            $types = isset($card['product_id']) ? ['product', 'product_variation'] : [$card['post_type']];
            $allowed = $post instanceof WP_Post && $post->post_status !== 'trash' && in_array($post->post_type, $types, true) && current_user_can('edit_post', $target) && (!isset($card['product_id']) || current_user_can('edit_products'));
        } else {
            $type = isset($card['post_type']) ? get_post_type_object($card['post_type']) : null;
            $allowed = $type !== null && current_user_can($type->cap->create_posts);
        }
        return $allowed ? true : new WP_Error('agent_proposal_forbidden', '内容不存在或没有编辑权限。', ['status' => 403]);
    }

    /** @param Run $run
     * @param Change|ContentChange $card
     * @param list<string> $fields
     */
    private static function resume(array &$run, array $card, array $fields): void
    {
        $receipt = ['proposal_id' => $card['id'], 'target_id' => self::target($card), 'verified_fields' => $fields];
        $message = (new UserMessage([new MessagePart('Save receipt received and verified against stored site data. Continue any remaining read-only steps for the user\'s request and report factually. Leave other pending cards untouched. Receipt: ' . wp_json_encode($receipt, JSON_UNESCAPED_UNICODE))]))->toArray();
        $message['oyiso_internal'] = true;
        $run['messages'][] = $message;
        $run['proposal_resume'] = true;
        $run['status'] = 'queued';
        $run['step'] = 0;
        $run['error'] = '';
        unset($run['partial'], $run['completion_state'], $run['completion_retries'], $run['tool_recovery'], $run['context_retry']);
    }

    /** @param Run $run */
    private static function turn(array $run): int
    {
        foreach (array_reverse($run['conversation'], true) as $index => $entry) if ($entry['role'] === 'user') return $index;
        return -1;
    }

    /** @param Run $run */
    private static function pendingCards(array $run): bool
    {
        return Oyiso_Agent_Content::pending($run) || Oyiso_Agent_MCP::pending($run) || Oyiso_Agent_Permissions::pending($run) || Oyiso_Agent_Questions::pending($run) || in_array('pending', array_column($run['changes'], 'status'), true);
    }

    /** @param Change|ContentChange $card */
    private static function target(array $card): int
    {
        return $card['product_id'] ?? $card['post_id'];
    }

    /** @param Change|ContentChange $card */
    private static function editorTicket(int $run, array $card): ?string
    {
        if (($card['workflow']['phase'] ?? '') !== 'awaiting_save' || !isset($card['workflow']['editor_user']) || !in_array($card['status'], ['pending', 'filled'], true)) return null;
        $ticket = 'saved:' . self::ticket($run, $card['id'], $card['workflow']['editor_user']);
        return in_array($ticket, self::watches(self::target($card)), true) ? $ticket : null;
    }

    /** @param Group $group
     * @return (Change|ContentChange)|null
     */
    private static function watchedCard(int $id, int $target, string $proposal, string $group): ?array
    {
        if (!Oyiso_Agent_Store::owned($id) || Oyiso_Agent_Store::cancelled($id)) return null;
        $run = Oyiso_Agent_Store::get($id);
        if (is_wp_error($run)) return null;
        foreach ($run[$group] ?? [] as $card) {
            if ($card['id'] === $proposal && self::target($card) === $target && ($card['workflow']['phase'] ?? '') === 'awaiting_save' && in_array($card['status'], ['pending', 'filled'], true)) return $card;
        }
        return null;
    }

    /** @param Change|ContentChange $card */
    private static function expectsSeoFields(array $card): bool
    {
        if (!class_exists('Oyiso_Agent_Tools')) return false;
        $after = is_array($card['after'] ?? null) ? $card['after'] : [];
        $before = is_array($card['before'] ?? null) ? $card['before'] : [];
        $expected = array_keys(array_diff_assoc($after, $before));
        return array_intersect($expected, array_keys(Oyiso_Agent_Tools::SEO)) !== [];
    }

    private static function ticket(int $run, string $proposal, int $user): string
    {
        return $run . ':' . $proposal . ':' . $user;
    }

    /** @return list<string> */
    private static function watches(int $postId): array
    {
        $rows = get_post_meta($postId, self::WATCH, false);
        return is_array($rows) ? array_values(array_filter($rows, 'is_string')) : [];
    }

    /** @param Run $run
     * @param Group $group
     * @param ProposalState $state
     */
    private static function record(array &$run, string $group, int $index, array $state, ?string $status = null): void
    {
        if ($group === 'changes' && isset($run['changes'][$index])) {
            $run['changes'][$index]['workflow'] = $state;
            if ($status !== null) $run['changes'][$index]['status'] = $status;
        } elseif ($group === 'content_changes' && isset($run['content_changes'][$index])) {
            $run['content_changes'][$index]['workflow'] = $state;
            if ($status !== null) $run['content_changes'][$index]['status'] = $status;
        }
    }

    private static function conflict(): WP_Error
    {
        return new WP_Error('agent_proposal_state', '方案状态已变更，请刷新对话后重试。', ['status' => 409]);
    }
}
