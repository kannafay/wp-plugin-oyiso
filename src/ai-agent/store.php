<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * @phpstan-type Fields array<string, string>
 * @phpstan-import-type ProposalState from Oyiso_Agent_Proposal_Workflow
 * @phpstan-type Change array{id:string, product_id:int, name:string, before:Fields, after:Fields, status:string, type?:string, sku?:string, product_type?:string, reason?:string, previous_status?:string, variation_count?:int, variation_statuses?:array<int,string>, fingerprint?:string,editor_before?:Fields,message_index?:int,workflow?:ProposalState}
 * @phpstan-import-type PageContext from Oyiso_Agent_Page_Context
 * @phpstan-import-type ContentChange from Oyiso_Agent_Content
 * @phpstan-type RunEvent array{time:string, type:string, label:string, detail:string}
 * @phpstan-type Execution array{index:int,status:string,step:int,tokens:int,token_start:int,events:list<RunEvent>,model_label?:string,legacy?:bool,truncated?:bool,summary_calls?:int,review_calls?:int,input_tokens?:int,cached_tokens?:int,cache_write_tokens?:int}
 * @phpstan-import-type OrderPreview from Oyiso_Agent_Order_Update
 * @phpstan-import-type MenuActionPreview from Oyiso_Agent_Menus
 * @phpstan-import-type PostStatusPreview from Oyiso_Agent_Post_Status
 * @phpstan-type MCPAction array{id:string,name:string,label:string,input_json:string,status:string,result:string,message_index?:int,plugin?:array{file:string,name:string,version:string,before:string,after:string},plugin_fingerprint?:string,orders?:OrderPreview,order_fingerprints?:array<int,string>,menu_action?:MenuActionPreview,menu_fingerprint?:string,post_status?:PostStatusPreview,post_status_fingerprint?:string}
 * @phpstan-import-type Attachment from Oyiso_Agent_Attachments
 * @phpstan-import-type QuestionRequest from Oyiso_Agent_Questions
 * @phpstan-type PermissionRequest array{id:string,tools:list<array{name:string,label:string,source:string,source_label:string}>,plugins?:list<array{id:string,label:string,kind:string,tool_count:int}>,reason:string,status:string,message_index?:int}
 * @phpstan-type Run array{id:int, selection?:string,context_usage?:array{selection:string,input:int,output:int,cursor?:int,cached?:int,cache_write?:int},context_memory?:array{cursor:int,summary:string,count:int},context_state?:array{phase:string,count:int},context_retry?:string,last_model_at?:int,pruned_before?:int,completion_state?:string,completion_retries?:int,tool_recovery?:string,proposal_resume?:true,order_snapshots?:array<int,string>,menu_snapshots?:array<int,string>, page_context?:PageContext,content_changes?:list<ContentChange>,post_snapshots?:array<int,array{fields:Fields,saved:Fields}>,partial?:array{text:string,model:string,model_label?:string,provisional?:bool}, mcp_actions?:list<MCPAction>, permission_requests?:list<PermissionRequest>, question_requests?:list<QuestionRequest>, plugin_snapshots?:array<string,string>,plugin_retry?:bool,product_snapshots?:array<int,string>,executions?:list<Execution>, status:string, step:int, tokens:int, messages:list<array<string, mixed>>, conversation:list<array{role:string, text:string, model?:string,model_label?:string, attachments?:list<Attachment>}>, events:list<RunEvent>, changes:list<Change>, snapshots:array<int, Fields>, error:string}
 */
final class Oyiso_Agent_Store
{
    public const TYPE = 'oyiso_agent_task';
    private const META = '_oyiso_agent_run';
    /** @var array<string, string> */
    private static array $locks = [];

    public static function register(): void
    {
        register_post_type(self::TYPE, ['public' => false, 'show_ui' => false, 'show_in_rest' => false, 'exclude_from_search' => true, 'rewrite' => false, 'supports' => []]);
    }

    /** @return Run|WP_Error */
    public static function create(string $message, ?string $selection = null): array|WP_Error
    {
        $id = wp_insert_post(['post_type' => self::TYPE, 'post_status' => 'private', 'post_author' => get_current_user_id(), 'post_title' => mb_substr(wp_strip_all_tags($message), 0, 70)], true);
        if (is_wp_error($id)) {
            return $id;
        }
        $run = ['id' => $id, 'status' => 'queued', 'step' => 0, 'tokens' => 0, 'messages' => [], 'conversation' => [], 'events' => [], 'changes' => [], 'snapshots' => [], 'error' => ''];
        if ($selection !== null) $run['selection'] = $selection;
        self::save($run);
        return $run;
    }

    /** @return Run|WP_Error */
    public static function get(int $id): array|WP_Error
    {
        $post = get_post($id);
        $run = get_post_meta($id, self::META, true);
        if (!$post instanceof WP_Post || $post->post_type !== self::TYPE || !is_array($run) || !isset($run['status'], $run['messages'], $run['changes'])) {
            return new WP_Error('agent_task_missing', '任务不存在。', ['status' => 404]);
        }
        /** @var Run $run */
        return $run;
    }

    public static function owned(int $id): bool
    {
        $post = get_post($id);
        return $post instanceof WP_Post && $post->post_type === self::TYPE && $post->post_status === 'private' && (int) $post->post_author === get_current_user_id();
    }

    /** @param array<mixed> $ids
     * @return list<int>|WP_Error
     */
    public static function remove(array $ids): array|WP_Error
    {
        if (!current_user_can('manage_options') || $ids === [] || count($ids) > 100) return new WP_Error('agent_delete_invalid', '请选择 1–100 个对话。', ['status' => 400]);
        $valid = [];
        foreach ($ids as $id) {
            if (!is_int($id) || !self::owned($id)) return new WP_Error('agent_delete_forbidden', '部分对话不存在或不属于当前账号，未执行删除。', ['status' => 404]);
            $valid[] = $id;
        }
        $valid = array_values(array_unique($valid));
        $deleted = [];
        foreach ($valid as $id) {
            self::cancel($id);
            $files = Oyiso_Agent_Attachments::eraseRun($id);
            if (is_wp_error($files)) {
                if ($deleted !== []) $files->add_data(array_merge(is_array($files->get_error_data()) ? $files->get_error_data() : [], ['deleted' => $deleted]));
                return $files;
            }
            // Keep records recoverable even on sites with EMPTY_TRASH_DAYS set to zero.
            update_post_meta($id, '_wp_trash_meta_status', 'private');
            update_post_meta($id, '_wp_trash_meta_time', time());
            $result = wp_update_post(['ID' => $id, 'post_status' => 'trash'], true);
            if (is_wp_error($result)) {
                if ($deleted !== []) $result->add_data(array_merge(is_array($result->get_error_data()) ? $result->get_error_data() : [], ['deleted' => $deleted]));
                return $result;
            }
            $deleted[] = $id;
        }
        return $deleted;
    }

    /** @param Run $run
     * @param Run|null $previous Require the persisted checkpoint to still match before replacing it.
     */
    public static function save(array $run, bool $verify = false, ?array $previous = null): bool
    {
        if (self::cancelled($run['id'])) {
            $run['status'] = 'cancelled';
            foreach ($run['changes'] as &$change) {
                if ($change['status'] === 'pending') {
                    $change['status'] = 'cancelled';
                    if (isset($change['workflow']['phase']) && $change['workflow']['phase'] === 'confirmed') {
                        $change['workflow']['phase'] = 'blocked';
                    }
                }
            }
            unset($change);
            foreach ($run['content_changes'] ?? [] as $index => $change) {
                if ($change['status'] === 'pending') {
                    $run['content_changes'][$index]['status'] = 'cancelled';
                    if (isset($change['workflow']['phase']) && $change['workflow']['phase'] === 'confirmed') {
                        $run['content_changes'][$index]['workflow']['phase'] = 'blocked';
                    }
                }
            }
            foreach ($run['mcp_actions'] ?? [] as $index => $action) {
                if ($action['status'] === 'pending') $run['mcp_actions'][$index]['status'] = 'cancelled';
            }
            foreach ($run['permission_requests'] ?? [] as $index => $req) {
                if (($req['status'] ?? '') === 'pending') $run['permission_requests'][$index]['status'] = 'cancelled';
            }
            foreach ($run['question_requests'] ?? [] as $index => $req) {
                if (($req['status'] ?? '') === 'pending') $run['question_requests'][$index]['status'] = 'cancelled';
            }
        }
        if (isset($run['executions'])) $run['executions'] = self::updateExecutions($run['executions'], $run['status'], $run['step'], $run['tokens']);
        $updated = update_post_meta($run['id'], self::META, wp_slash($run), $previous ?? '');
        if ($previous !== null && $updated === false) return false;
        if (!$verify) return $updated !== false;
        // A confirmation checkpoint must exist in the database, not just an object cache or metadata filter.
        global $wpdb;
        $stored = $wpdb->get_var($wpdb->prepare("SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s LIMIT 1", $run['id'], self::META));
        return is_string($stored) && $stored === maybe_serialize($run);
    }

    /** @param Run $run
     * @param Run $previous
     */
    public static function checkpoint(array &$run, array $previous): bool
    {
        if (!self::save($run, true, $previous)) return false;
        $stored = self::get($run['id']);
        if (is_wp_error($stored)) return false;
        $run = $stored;
        return true;
    }

    /** Called before appending a new user message, so the previous turn keeps its final values.
     * @param Run $run
     */
    public static function beginExecution(array &$run, ?int $replaceFrom = null): void
    {
        $previousStatus = $run['status'] === 'awaiting_input' ? 'completed' : $run['status'];
        $executions = self::updateExecutions(($run['executions'] ?? []) ?: self::legacyExecutions($run), $previousStatus, $run['step'], $run['tokens']);
        if ($replaceFrom !== null) $executions = array_values(array_filter($executions, static fn(array $record): bool => $record['index'] < $replaceFrom));
        $executions[] = ['index' => count($run['conversation']), 'status' => 'queued', 'step' => 0, 'tokens' => 0, 'token_start' => $run['tokens'], 'events' => [], 'model_label' => Oyiso_Agent_Connections::label($run['selection'] ?? null)];
        $run['executions'] = $executions;
    }

    /** @param list<Execution> $executions
     * @return list<Execution>
     */
    private static function updateExecutions(array $executions, string $status, int $step, int $tokens): array
    {
        $index = array_key_last($executions);
        if ($index === null) return $executions;
        $executions[$index]['status'] = $status;
        $executions[$index]['step'] = $step;
        $executions[$index]['tokens'] = max(0, $tokens - $executions[$index]['token_start']);
        return $executions;
    }

    /** Older events were not associated with individual user messages. Do not invent that history.
     * @param Run $run
     * @return list<Execution>
     */
    private static function legacyExecutions(array $run): array
    {
        if ($run['conversation'] === [] && $run['events'] === []) return [];
        $index = -1;
        foreach ($run['conversation'] as $key => $entry) if ($entry['role'] === 'user') $index = $key;
        return [['index' => $index, 'status' => $run['status'], 'step' => $run['step'], 'tokens' => $run['tokens'], 'token_start' => 0, 'events' => $run['events'], 'legacy' => true]];
    }

    /** @param Run $run */
    public static function event(array &$run, string $type, string $label, string $detail = ''): void
    {
        $event = ['time' => gmdate('c'), 'type' => $type, 'label' => $label, 'detail' => mb_substr($detail, 0, 2000)];
        $run['events'][] = $event;
        $run['events'] = array_slice($run['events'], -100);
        $executions = $run['executions'] ?? [];
        $index = array_key_last($executions);
        if ($index !== null) {
            $execution = $executions[$index];
            if (mb_strlen($event['label']) > 150 || mb_strlen($event['detail']) > 300) $execution['truncated'] = true;
            $event['label'] = mb_substr($event['label'], 0, 150);
            $event['detail'] = mb_substr($event['detail'], 0, 300);
            $execution['events'][] = $event;
            if (count($execution['events']) > 50) {
                $execution['events'] = array_slice($execution['events'], -50);
                $execution['truncated'] = true;
            }
            $executions[$index] = $execution;
            $run['executions'] = $executions;
        }
    }

    /** @phpstan-impure Cancellation may be updated by another request. */
    public static function cancelled(int $id): bool
    {
        global $wpdb;
        // Bypass this worker's metadata cache so another request can stop it.
        return $wpdb->get_var($wpdb->prepare("SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s LIMIT 1", $id, '_oyiso_agent_cancelled')) === '1';
    }

    public static function cancel(int $id): void
    {
        update_post_meta($id, '_oyiso_agent_cancelled', true);
        $run = self::get($id);
        if (!is_wp_error($run)) {
            self::save($run);
        }
        wp_clear_scheduled_hook(Oyiso_Agent_Runner::HOOK, [$id]);
        if (function_exists('as_unschedule_all_actions')) {
            as_unschedule_all_actions(Oyiso_Agent_Runner::HOOK, [$id], 'oyiso-agent');
        }
    }

    public static function lock(string $resource): bool
    {
        $key = 'oyiso_agent_lock_' . $resource;
        $stamp = time() . ':' . wp_generate_uuid4();
        if (add_option($key, $stamp, '', false)) {
            self::$locks[$resource] = $stamp;
            return true;
        }
        $old = get_option($key);
        if (!is_scalar($old) || (int) $old > time() - 180) {
            return false;
        }
        global $wpdb;
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", $key, (string) $old));
        wp_cache_delete($key, 'options');
        $locked = add_option($key, $stamp, '', false);
        if ($locked) {
            self::$locks[$resource] = $stamp;
        }
        return $locked;
    }

    public static function unlock(string $resource): void
    {
        if (!isset(self::$locks[$resource])) {
            return;
        }
        global $wpdb;
        $key = 'oyiso_agent_lock_' . $resource;
        $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value = %s", $key, self::$locks[$resource]));
        wp_cache_delete($key, 'options');
        unset(self::$locks[$resource]);
    }

    /** @return array{items:list<array{id:int,title:string,status:string,updated:string}>,pages:int} */
    public static function recent(int $page): array
    {
        $query = new WP_Query(['post_type' => self::TYPE, 'post_status' => 'private', 'author' => get_current_user_id(), 'posts_per_page' => 15, 'paged' => max(1, $page), 'orderby' => 'ID', 'order' => 'DESC']);
        $items = [];
        foreach ($query->posts as $post) {
            if (!$post instanceof WP_Post) {
                continue;
            }
            $run = self::get($post->ID);
            if (!is_wp_error($run)) {
                $items[] = ['id' => $post->ID, 'title' => $post->post_title, 'status' => $run['status'], 'updated' => $post->post_date];
            }
        }
        return ['items' => $items, 'pages' => (int) $query->max_num_pages];
    }

    /** @param Run $run
     * @return array<string, mixed>
     */
    public static function view(array $run): array
    {
        $revision = self::revision($run);
        self::proposalOrigins($run);
        foreach ($run['conversation'] as &$entry) {
            if ($entry['role'] === 'assistant' && isset($entry['model']) && !isset($entry['model_label'])) {
                $entry['model_label'] = Oyiso_Agent_Connections::label('', $entry['model']);
            }
            if (isset($entry['attachments'])) foreach ($entry['attachments'] as &$file) $file = Oyiso_Agent_Attachments::metadata($file['id']) ?? ($file + ['deleted' => true]);
            unset($file);
        }
        unset($entry);
        if (self::cancelled($run['id'])) $run['status'] = 'cancelled';
        $executions = self::updateExecutions(($run['executions'] ?? []) ?: self::legacyExecutions($run), $run['status'], $run['step'], $run['tokens']);
        $view = array_intersect_key($run, array_flip(['id', 'selection', 'partial', 'mcp_actions', 'permission_requests', 'question_requests', 'status', 'step', 'tokens', 'conversation', 'events', 'executions', 'changes', 'content_changes', 'page_context', 'completion_state', 'error']));
        $view['revision'] = $revision;
        if (($run['partial']['provisional'] ?? false) === true) unset($view['partial']);
        if (isset($run['mcp_actions'])) $view['mcp_actions'] = array_map(static function (array $action): array { unset($action['plugin_fingerprint'], $action['order_fingerprints'], $action['menu_fingerprint'], $action['post_status_fingerprint']); return $action; }, $run['mcp_actions']);
        if (isset($run['context_usage'])) $view['context_usage'] = $run['context_usage'];
        if (isset($run['context_state'])) $view['context_state'] = $run['context_state'];
        $view['executions'] = array_map(static function (array $execution): array { unset($execution['token_start']); return $execution; }, $executions);
        $lock = get_option('oyiso_agent_lock_run_' . $run['id'], '');
        $view['recoverable'] = $view['status'] === 'running' && (!is_string($lock) || (int) $lock <= time() - 180);
        if ($view['status'] !== 'cancelled' && Oyiso_Agent_Proposal_Workflow::editorSaveReady($run)) $view['proposal_ready'] = true;
        return $view;
    }

    /** Recover old card ownership only when the original tool result identifies its user turn.
     * @param Run $run
     */
    public static function proposalOrigins(array &$run): void
    {
        $missing = false;
        foreach (['changes', 'content_changes', 'mcp_actions'] as $field) foreach ($run[$field] ?? [] as $change) if (!isset($change['message_index'])) $missing = true;
        if (!$missing) return;
        $owners = []; $users = [];
        foreach ($run['conversation'] as $index => $entry) if ($entry['role'] === 'user') $users[] = $index;
        foreach ($users as $turn => $start) {
            $end = $users[$turn + 1] ?? count($run['conversation']); $owner = null;
            for ($index = $start + 1; $index < $end; $index++) {
                $entry = $run['conversation'][$index];
                if ($entry['role'] !== 'assistant') continue;
                $owner ??= $index;
                if (str_contains($entry['text'], '方案已生成') || str_contains($entry['text'], 'MCP 操作尚未执行')) { $owner = $index; break; }
            }
            if ($owner !== null) $owners[$turn] = $owner;
        }
        $turn = -1; $origins = [];
        foreach ($run['messages'] as $message) {
            $parts = $message['parts'] ?? []; if (!is_array($parts)) continue;
            $hasText = false; $responses = [];
            foreach ($parts as $part) {
                if (!is_array($part)) continue;
                if (isset($part['text']) && is_string($part['text']) && $part['text'] !== '') $hasText = true;
                $response = is_array($part['functionResponse'] ?? null) ? ($part['functionResponse']['response'] ?? null) : null;
                if (is_array($response)) $responses[] = $response;
            }
            if (($message['role'] ?? '') === 'user' && ($message['oyiso_internal'] ?? false) !== true && $hasText && $responses === []) $turn++;
            if (!isset($owners[$turn])) continue;
            foreach ($responses as $response) {
                $id = $response['proposal_id'] ?? $response['action_id'] ?? null;
                if (is_string($id)) $origins[$id] ??= $owners[$turn];
            }
        }
        foreach ($run['changes'] as $index => $change) if (!isset($change['message_index']) && isset($origins[$change['id']])) { $change['message_index'] = $origins[$change['id']]; $run['changes'][$index] = $change; }
        foreach ($run['content_changes'] ?? [] as $index => $change) if (!isset($change['message_index']) && isset($origins[$change['id']])) { $change['message_index'] = $origins[$change['id']]; $run['content_changes'][$index] = $change; }
        foreach ($run['mcp_actions'] ?? [] as $index => $change) if (!isset($change['message_index']) && isset($origins[$change['id']])) { $change['message_index'] = $origins[$change['id']]; $run['mcp_actions'][$index] = $change; }
    }

    /** @param Run $run */
    public static function revision(array $run): string
    {
        if (($run['partial']['provisional'] ?? false) === true) {
            unset($run['partial']);
        }
        return hash('sha256', serialize($run));
    }
}
