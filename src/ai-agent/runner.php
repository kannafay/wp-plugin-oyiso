<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

use WordPress\AiClient\Messages\DTO\MessagePart;
use WordPress\AiClient\Messages\DTO\UserMessage;
use WordPress\AiClient\Tools\DTO\FunctionResponse;

/** @phpstan-import-type Run from Oyiso_Agent_Store
 * @phpstan-import-type Attachment from Oyiso_Agent_Attachments
 * @phpstan-import-type PageContext from Oyiso_Agent_Page_Context
 * @phpstan-import-type Plan from Oyiso_Agent_Compaction
 */
final class Oyiso_Agent_Runner
{
    public const HOOK = 'oyiso_agent_run_step';
    public const MAX_TOOL_CALLS = 24;

    public function __construct(private readonly Oyiso_Agent_Model_Gateway $model)
    {
    }

    public static function enqueue(int $id): void
    {
        if (function_exists('as_enqueue_async_action') && did_action('action_scheduler_init') > 0) {
            if (as_enqueue_async_action(self::HOOK, [$id], 'oyiso-agent') > 0) {
                return;
            }
        }
        if (!wp_next_scheduled(self::HOOK, [$id])) {
            wp_schedule_single_event(time() + 1, self::HOOK, [$id]);
        }
    }

    /** @param Run $run
     * @param list<Attachment> $attachments
     * @param PageContext|null $context
     */
    public static function message(array &$run, string $text, array $attachments = [], ?array $context = null, ?int $replaceFrom = null): void
    {
        Oyiso_Agent_Store::beginExecution($run, $replaceFrom);
        Oyiso_Agent_Questions::dismissPending($run);
        // Read-before-write snapshots belong to one user turn, not the whole conversation.
        unset($run['partial'], $run['post_snapshots'], $run['product_snapshots'], $run['plugin_snapshots'], $run['order_snapshots'], $run['menu_snapshots'], $run['plugin_retry'], $run['context_retry'], $run['completion_state'], $run['completion_retries'], $run['tool_recovery'], $run['proposal_resume']);
        $run['snapshots'] = [];
        // Advance cold-cache prune cursor only after the provider prompt cache TTL has elapsed, keeping warm prefixes append-only.
        if (
            $run['messages'] !== []
            && isset($run['last_model_at'])
            && is_int($run['last_model_at'])
            && (time() - $run['last_model_at']) >= Oyiso_Agent_Compaction::CACHE_TTL
        ) {
            $run['pruned_before'] = max((int) ($run['pruned_before'] ?? 0), count($run['messages']));
        }
        $activeStart = max((int) ($run['context_memory']['cursor'] ?? 0), (int) ($run['pruned_before'] ?? 0));
        $lastActiveContext = null;
        for ($i = count($run['messages']) - 1; $i >= $activeStart; $i--) {
            if (isset($run['messages'][$i]['oyiso_page_context'])) {
                $lastActiveContext = Oyiso_Agent_Page_Context::stored($run['messages'][$i]['oyiso_page_context']);
                if ($lastActiveContext !== null) break;
            }
        }
        unset($run['page_context']);
        $message = (new UserMessage([new MessagePart($text)]))->toArray();
        $message['oyiso_user_index'] = count($run['conversation']);
        if ($context !== null) {
            $run['page_context'] = $context;
            if (!Oyiso_Agent_Page_Context::same($lastActiveContext, $context)) {
                $message['oyiso_page_context'] = $context;
            }
        }
        if ($attachments !== []) $message['oyiso_attachments'] = array_column($attachments, 'id');
        $run['messages'][] = $message;
        $entry = ['role' => 'user', 'text' => $text];
        if ($attachments !== []) $entry['attachments'] = $attachments;
        $run['conversation'][] = $entry;
        $run['step'] = 0;
        $run['status'] = 'queued';
        $run['error'] = '';
        Oyiso_Agent_Store::event($run, 'info', '已接收任务');
        Oyiso_Agent_Store::save($run);
    }

    /** @param (Closure(string,int,string):void)|null $onText
     * @param (Closure(array<string,mixed>):void)|null $onState
     */
    public function step(int $id, ?Closure $onText = null, ?Closure $onState = null): void
    {
        if (!Oyiso_Agent_Store::lock('run_' . $id)) {
            return;
        }
        $previousUser = get_current_user_id();
        $previousAbort = ignore_user_abort(true);
        try {
            if (function_exists('set_time_limit')) {
                set_time_limit(150);
            }
            $post = get_post($id);
            if (!$post instanceof WP_Post || $post->post_type !== Oyiso_Agent_Store::TYPE) {
                return;
            }
            wp_set_current_user((int) $post->post_author);
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run) || Oyiso_Agent_Store::cancelled($id) || !Oyiso_Agent_Proposal_Workflow::advance($run) || !in_array($run['status'], ['queued', 'running'], true)) {
                return;
            }
            if (!Oyiso_Agent_Config::enabled() || !current_user_can('manage_options') || !Oyiso_Agent_Config::supported()) {
                $this->fail($run, 'Agent 未启用、运行环境不支持或任务发起人已无权限。');
                return;
            }
            $allowed = Oyiso_Agent_Abilities::allowed();
            if (isset($run['proposal_resume'])) $allowed = array_values(array_intersect($allowed, ['oyiso/get-product', 'oyiso/search-products', 'oyiso/get-post', 'oyiso/search-posts']));
            $plan = Oyiso_Agent_Compaction::plan($run, $allowed, ($run['context_retry'] ?? '') === 'pending');
            if (is_wp_error($plan)) { $this->fail($run, $plan->get_error_message()); return; }
            if ($plan !== null) {
                $this->compact($run, $plan, $allowed, $onState);
                if ($onText === null && $run['status'] === 'queued' && !Oyiso_Agent_Store::cancelled($id)) self::enqueue($id);
                return;
            }
            if ($run['step'] >= Oyiso_Agent_Config::maxSteps()) {
                $this->fail($run, '本次任务已达到执行轮次上限。请缩小任务范围后重试。');
                return;
            }
            $run['status'] = 'running';
            unset($run['partial']);
            $run['step']++;
            Oyiso_Agent_Store::event($run, 'info', '正在分析任务', '第 ' . $run['step'] . ' 轮');
            Oyiso_Agent_Store::save($run);
            $checkpoint = $run;
            $savedAt = 0.0;
            $run['partial'] = ['text' => '', 'model' => explode('|', $run['selection'] ?? '|AI', 2)[1] ?? 'AI', 'model_label' => Oyiso_Agent_Connections::label($run['selection'] ?? null), 'provisional' => true];
            $requestedModel = $run['partial']['model'];
            $modelLabel = $run['partial']['model_label'];
            $turn = Oyiso_Agent_Connections::withCacheKey(
                self::cacheKey($run),
                fn() => $this->model->generate(Oyiso_Agent_Compaction::history($run), $allowed, $run['selection'] ?? null, static function (string $text) use (&$run, &$savedAt, $id, $onState): void {
                    if (Oyiso_Agent_Store::cancelled($id)) throw new RuntimeException('任务已取消。');
                    if ($text === '') return;
                    $run['partial']['text'] .= $text;
                    if (microtime(true) - $savedAt >= 1.0) {
                        Oyiso_Agent_Store::save($run); $savedAt = microtime(true);
                        if ($onState !== null) $onState(Oyiso_Agent_Store::view($run));
                    }
                })
            );
            if (Oyiso_Agent_Store::cancelled($id)) {
                if (($run['partial']['text'] ?? '') === '') unset($run['partial']);
                Oyiso_Agent_Store::save($run);
                return;
            }
            if (is_wp_error($turn)) {
                if (($run['context_retry'] ?? '') !== 'attempted' && Oyiso_Agent_Compaction::overflow($turn)) {
                    $retry = Oyiso_Agent_Compaction::plan($run, $allowed, true);
                    if (is_array($retry)) {
                        $run['context_retry'] = 'pending'; $run['status'] = 'queued';
                        $run['context_state'] = ['phase' => 'compacting', 'count' => $run['context_memory']['count'] ?? 0];
                        unset($run['partial']);
                        Oyiso_Agent_Store::event($run, 'info', '上下文过长，准备自动整理'); Oyiso_Agent_Store::save($run);
                        if ($onText === null) self::enqueue($id);
                        return;
                    }
                }
                $this->fail($run, $turn->get_error_message());
                return;
            }
            $calls = [];
            $text = '';
            foreach ($turn->message->getParts() as $part) {
                if ($part->getChannel()->value === 'content' && $part->getText() !== null) {
                    $text .= $part->getText();
                }
                $functionCall = $part->getFunctionCall();
                if ($functionCall !== null) {
                    $calls[] = $functionCall;
                }
            }
            if (count($calls) > self::MAX_TOOL_CALLS) {
                $this->fail($run, '单轮工具请求超过上限（最多 ' . self::MAX_TOOL_CALLS . ' 个），请缩小任务范围后重试。');
                return;
            }
            $run['tokens'] += $turn->tokens;
            $run['last_model_at'] = time();
            $checkpoint['last_model_at'] = $run['last_model_at'];
            unset($run['context_retry']);
            // Context occupancy comes from one request's reported input, never cumulative usage.
            if ($turn->inputTokens !== null && $turn->inputTokens > 0) {
                $usageEntry = ['selection' => $run['selection'] ?? '', 'input' => $turn->inputTokens, 'output' => max(0, $turn->outputTokens ?? 0), 'cursor' => $run['context_memory']['cursor'] ?? 0];
                if ($turn->cachedTokens > 0) $usageEntry['cached'] = $turn->cachedTokens;
                if ($turn->cacheWriteTokens > 0) $usageEntry['cache_write'] = $turn->cacheWriteTokens;
                $run['context_usage'] = $usageEntry;
                $checkpoint['context_usage'] = $run['context_usage'];
                $executions = $run['executions'] ?? [];
                $execIndex = array_key_last($executions);
                if ($execIndex !== null) {
                    $executions[$execIndex]['input_tokens'] = ($executions[$execIndex]['input_tokens'] ?? 0) + $turn->inputTokens;
                    if ($turn->cachedTokens > 0) {
                        $executions[$execIndex]['cached_tokens'] = ($executions[$execIndex]['cached_tokens'] ?? 0) + $turn->cachedTokens;
                    }
                    if ($turn->cacheWriteTokens > 0) {
                        $executions[$execIndex]['cache_write_tokens'] = ($executions[$execIndex]['cache_write_tokens'] ?? 0) + $turn->cacheWriteTokens;
                    }
                    $run['executions'] = $executions;
                }
            } else {
                unset($run['context_usage'], $checkpoint['context_usage']);
            }
            unset($run['partial']);
            $run['messages'][] = $turn->message->toArray();
            if ($calls === [] && !isset($run['proposal_resume']) && Oyiso_Agent_Plugins::missingConfirmation($run, $text)) {
                if (array_intersect($allowed, Oyiso_Agent_Plugins::ACTIONS) === []) {
                    $this->fail($run, '未生成插件确认卡片。请先在工具权限中允许 WordPress 写入并保存，再重试此消息。');
                    return;
                }
                if (!empty($run['plugin_retry'])) {
                    $this->fail($run, '模型未调用工具生成插件确认卡片，本次启停尚未执行。请重试此消息。');
                    return;
                }
                $run['plugin_retry'] = true;
                $run['messages'][] = (new UserMessage([new MessagePart('Execution verification: no plugin confirmation card was created this turn; your previous claim had no tool backing. Call `list-plugins` now and then `activate-plugin` or `deactivate-plugin` to generate a real confirmation card. If permissions or errors prevent it, state so clearly—never claim a card exists in plain text or bypass confirmation.')]))->toArray() + ['oyiso_internal' => true];
                $run['status'] = 'queued';
                Oyiso_Agent_Store::event($run, 'info', '正在补全插件确认卡片');
                Oyiso_Agent_Store::save($run);
                if ($onText === null) self::enqueue($id);
                return;
            }
            $completion = 'completed';
            if ($calls === [] && trim($text) !== '') {
                $run['partial'] = ['text' => $text, 'model' => $turn->model, 'model_label' => $modelLabel, 'provisional' => true];
                $completion = $this->review($run, $text, $allowed, $onState);
                if ($completion === null) {
                    if ($onText === null && $run['status'] === 'queued' && !Oyiso_Agent_Store::cancelled($id)) self::enqueue($id);
                    return;
                }
                unset($run['partial']);
            }
            if ($calls !== []) unset($run['completion_retries'], $run['tool_recovery']);
            $replyLabel = str_ends_with($modelLabel, ' / ' . $requestedModel) ? substr($modelLabel, 0, -strlen($requestedModel)) . $turn->model : Oyiso_Agent_Connections::label($run['selection'] ?? null, $turn->model);
            if (trim($text) !== '') {
                $run['conversation'][] = ['role' => 'assistant', 'text' => $text, 'model' => $turn->model, 'model_label' => $replyLabel];
                // Publish only an accepted answer (or a completed tool-call turn), never a draft that review may withdraw.
                if ($onText !== null) $onText($text, $run['step'], $turn->model);
            }
            Oyiso_Agent_Store::event($run, 'info', '模型已响应', $turn->model);
            $tools = new Oyiso_Agent_Tools($run);
            Oyiso_Agent_Abilities::bind($tools);
            $responses = [];
            $proposalsBefore = count($run['changes']) + count($run['content_changes'] ?? []);
            $mcpBefore = count($run['mcp_actions'] ?? []);
            $permBefore = count($run['permission_requests'] ?? []);
            $questionBefore = count($run['question_requests'] ?? []);
            $proposalStarts = ['changes' => count($run['changes']), 'content_changes' => count($run['content_changes'] ?? []), 'mcp_actions' => $mcpBefore, 'permission_requests' => $permBefore, 'question_requests' => $questionBefore];
            $toolsDeadline = microtime(true) + 60.0;
            $cancelledInLoop = false;
            foreach ($calls as $call) {
                if (!$cancelledInLoop && Oyiso_Agent_Store::cancelled($id)) {
                    $cancelledInLoop = true;
                }
                if ($cancelledInLoop) {
                    $responses[] = new MessagePart(new FunctionResponse($call->getId(), $call->getName(), [
                        'error' => '任务已取消，工具未执行。',
                        'code'  => 'agent_cancelled',
                    ]));
                    continue;
                }
                $name = WP_AI_Client_Ability_Function_Resolver::function_name_to_ability_name($call->getName() ?? '');
                $ability = in_array($name, $allowed, true) ? wp_get_ability($name) : null;
                $args = $call->getArgs();
                $args = is_object($args) ? (array) $args : $args;
                if (microtime(true) > $toolsDeadline) {
                    $timeoutError = new WP_Error('agent_tool_budget', '本轮工具执行总耗时已达上限，请分批或缩小范围后继续。');
                    Oyiso_Agent_Store::event($run, 'error', $ability?->get_label() ?? '工具调用跳过', $timeoutError->get_error_message());
                    $responses[] = new MessagePart(new FunctionResponse($call->getId(), $call->getName(), Oyiso_Agent_Tool_Feedback::result($timeoutError, $name, $allowed)));
                    continue;
                }
                Oyiso_Agent_Store::event($run, 'info', '调用工具', $ability?->get_label() ?? $name);
                // A killed worker must leave a complete model conversation to retry.
                $checkpoint['events'] = $run['events'];
                $checkpoint['executions'] = $run['executions'] ?? [];
                $checkpoint['tokens'] = $run['tokens'];
                Oyiso_Agent_Store::save($checkpoint);
                try {
                    $result = $ability === null ? Oyiso_Agent_Tool_Feedback::unavailable($name, $allowed)
                        : (is_array($args) ? $ability->execute($args) : new WP_Error('agent_tool_arguments', '工具参数必须是符合 schema 的 JSON 对象，未执行。'));
                } catch (Throwable $error) {
                    $result = new WP_Error('agent_tool_error', Oyiso_Agent_Config::error($error->getMessage()));
                }
                if (is_wp_error($result)) {
                    $error = Oyiso_Agent_Config::error($result->get_error_message());
                    Oyiso_Agent_Store::event($run, 'error', $ability?->get_label() ?? '工具调用失败', $error);
                    $result = Oyiso_Agent_Tool_Feedback::result($result, $name, $allowed);
                    if ($result['code'] === 'agent_tool_replaced') $run['tool_recovery'] = $name;
                } else {
                    Oyiso_Agent_Store::event($run, 'success', $ability?->get_label() ?? '工具执行完成');
                    if (is_array($result)) {
                        $sources = isset($result['url']) ? [$result] : ($result['results'] ?? []);
                        foreach (is_array($sources) ? $sources : [] as $source) {
                            if (is_array($source) && is_string($source['url'] ?? null)) {
                                $title = is_string($source['title'] ?? null) ? $source['title'] : '';
                                Oyiso_Agent_Store::event($run, 'info', '资料来源', $title . ' ' . $source['url']);
                            }
                        }
                    }
                }
                $responses[] = new MessagePart(new FunctionResponse($call->getId(), $call->getName(), $result));
            }
            foreach ($responses as $response) $run['messages'][] = (new UserMessage([$response]))->toArray();
            $pendingAction = count(array_filter($run['changes'], static fn(array $change): bool => $change['status'] === 'pending')) > 0 || Oyiso_Agent_Content::pending($run) || Oyiso_Agent_MCP::pending($run) || Oyiso_Agent_Permissions::pending($run);
            $pendingQuestion = Oyiso_Agent_Questions::pending($run);
            $hasNewProposals = count($run['changes']) + count($run['content_changes'] ?? []) > $proposalsBefore || count($run['mcp_actions'] ?? []) > $mcpBefore || count($run['permission_requests'] ?? []) > $permBefore;
            $hasNewQuestions = count($run['question_requests'] ?? []) > $questionBefore;
            if ($hasNewProposals) {
                $run['status'] = 'waiting';
                $trash = count(array_filter($run['changes'], static fn(array $change): bool => ($change['type'] ?? '') === 'trash' && $change['status'] === 'pending')) > 0;
                $review = $trash ? '商品操作方案已生成，尚未执行。请核对卡片中的商品，再确认是否移入回收站。' : '修改方案已生成。请查看前后对照，再选择是否应用。';
                $owner = count($run['conversation']);
                $workflow = Oyiso_Agent_Proposal_Workflow::pending($run);
                foreach ($run['changes'] as $index => $proposal) {
                    if ($index < $proposalStarts['changes']) continue;
                    $proposal['message_index'] = $owner;
                    if (($proposal['type'] ?? 'update') === 'update') $proposal['workflow'] = $workflow;
                    $run['changes'][$index] = $proposal;
                }
                foreach ($run['content_changes'] ?? [] as $index => $proposal) {
                    if ($index < $proposalStarts['content_changes']) continue;
                    $proposal['message_index'] = $owner;
                    $proposal['workflow'] = $workflow;
                    $run['content_changes'][$index] = $proposal;
                }
                foreach ($run['mcp_actions'] ?? [] as $index => $proposal) if ($index >= $proposalStarts['mcp_actions']) { $proposal['message_index'] = $owner; $run['mcp_actions'][$index] = $proposal; }
                foreach ($run['permission_requests'] ?? [] as $index => $proposal) if ($index >= $proposalStarts['permission_requests']) { $proposal['message_index'] = $owner; $run['permission_requests'][$index] = $proposal; }
                foreach ($run['question_requests'] ?? [] as $index => $proposal) if ($index >= $proposalStarts['question_requests']) { $proposal['message_index'] = $owner; $run['question_requests'][$index] = $proposal; }
                $newMcpActions = array_slice($run['mcp_actions'] ?? [], $mcpBefore);
                $pluginActions = array_filter($newMcpActions, static fn(array $action): bool => in_array($action['name'], Oyiso_Agent_Plugins::ACTIONS, true));
                $orderActions = array_filter($newMcpActions, static fn(array $action): bool => $action['name'] === Oyiso_Agent_Order_Update::TOOL);
                $menuActions = array_filter($newMcpActions, static fn(array $action): bool => in_array($action['name'], Oyiso_Agent_Menus::ACTIONS, true));
                $postStatusActions = array_filter($newMcpActions, static fn(array $action): bool => $action['name'] === Oyiso_Agent_Post_Status::TOOL);
                $newPerms = array_slice($run['permission_requests'] ?? [], $permBefore);
                $onlyPermissions = $newPerms !== [] && count($run['changes']) + count($run['content_changes'] ?? []) === $proposalsBefore && $newMcpActions === [];
                $permHasPlugins = count(array_filter($newPerms, static fn(array $req): bool => !empty($req['plugins']))) > 0;
                $permHasTools = count(array_filter($newPerms, static fn(array $req): bool => !empty($req['tools']))) > 0;
                $permText = $permHasPlugins && $permHasTools
                    ? '需要先开启相关插件并授权写入权限，点击下方确认后我将自动继续处理。'
                    : ($permHasPlugins ? '需要先开启相关插件工具，点击下方确认后我将自动继续处理。' : '需要先开启相关写入权限，点击下方授权后我将自动继续处理。');
                $assistantText = $onlyPermissions
                    ? $permText
                    : ($orderActions !== []
                        ? '订单状态修改方案已生成，尚未执行。请核对卡片中的订单和前后状态，再确认执行。'
                        : ($pluginActions !== []
                            ? '插件启停方案已生成，尚未执行。请核对插件名称和状态，再确认是否执行。'
                            : ($menuActions !== []
                                ? '导航菜单操作方案已生成，尚未执行。请核对卡片中的菜单和变更内容，再确认执行。'
                                : ($postStatusActions !== []
                                    ? '内容状态变更方案已生成，尚未执行。请核对卡片中的标题和前后状态，再确认执行。'
                                    : ($newMcpActions !== [] ? 'MCP 操作尚未执行。请查看工具和参数，再选择是否执行。' : $review)))));
                $run['conversation'][] = ['role' => 'assistant', 'text' => $assistantText, 'model' => $turn->model, 'model_label' => $replyLabel];
            } elseif ($hasNewQuestions) {
                $run['status'] = $pendingAction ? 'waiting' : 'awaiting_input';
                if (trim($text) === '') {
                    $run['conversation'][] = ['role' => 'assistant', 'text' => '请先确认以下选项，提交后我将继续处理。', 'model' => $turn->model, 'model_label' => $replyLabel];
                }
                $owner = count($run['conversation']) - 1;
                foreach ($run['question_requests'] ?? [] as $index => $proposal) {
                    if ($index >= $proposalStarts['question_requests']) {
                        $proposal['message_index'] = $owner;
                        $run['question_requests'][$index] = $proposal;
                    }
                }
            } elseif ($calls === []) {
                $run['status'] = $pendingAction ? 'waiting' : ($pendingQuestion ? 'awaiting_input' : $completion);
                if (trim($text) === '') {
                    $this->fail($run, '模型没有返回内容，请调整指令后重试。');
                    return;
                }
            } elseif ($cancelledInLoop) {
                $run['status'] = 'cancelled';
            } else {
                $run['status'] = 'queued';
            }
            if ($run['status'] !== 'queued') unset($run['proposal_resume']);
            Oyiso_Agent_Store::save($run);
            if ($onText === null && $run['status'] === 'queued' && !Oyiso_Agent_Store::cancelled($id)) {
                self::enqueue($id);
            }
        } catch (Throwable $error) {
            if (isset($run) && is_array($run)) {
                if (Oyiso_Agent_Store::cancelled($id)) {
                    if (($run['partial']['text'] ?? '') === '') unset($run['partial']);
                    Oyiso_Agent_Store::save($run);
                    return;
                }
                if (isset($checkpoint)) {
                    $checkpoint['events'] = $run['events'];
                    $checkpoint['executions'] = $run['executions'] ?? [];
                    $checkpoint['tokens'] = $run['tokens'];
                    if (isset($run['partial'])) $checkpoint['partial'] = $run['partial'];
                    $run = $checkpoint;
                }
                $this->fail($run, Oyiso_Agent_Config::error($error->getMessage()));
            }
        } finally {
            ignore_user_abort($previousAbort !== 0);
            Oyiso_Agent_Abilities::bind(null);
            wp_set_current_user($previousUser);
            Oyiso_Agent_Store::unlock('run_' . $id);
        }
    }

    /** A text-only model turn is a candidate, not proof that the user's task is done.
     * @param Run $run
     * @param list<string> $allowed
     * @param (Closure(array<string,mixed>):void)|null $onState
     */
    private function review(array &$run, string $text, array $allowed, ?Closure $onState): ?string
    {
        if (!$this->model instanceof Oyiso_Agent_Completion_Reviewer) { $this->fail($run, '当前模型适配器不支持任务结果检查，尚未确认任务完成。'); return null; }
        $run['completion_state'] = 'reviewing';
        $executions = $run['executions'] ?? []; $index = array_key_last($executions);
        if ($index !== null) { $record = $executions[$index]; $record['review_calls'] = ($record['review_calls'] ?? 0) + 1; $executions[$index] = $record; $run['executions'] = $executions; }
        Oyiso_Agent_Store::event($run, 'info', '正在核对任务结果'); Oyiso_Agent_Store::save($run);
        if ($onState !== null) $onState(Oyiso_Agent_Store::view($run));
        $result = $this->model->review(Oyiso_Agent_Completion::source($run, $text, $allowed), $run['selection'] ?? null);
        unset($run['completion_state']);
        if (is_wp_error($result)) {
            $data = $result->get_error_data();
            if (is_array($data) && is_int($data['tokens'] ?? null)) $run['tokens'] += max(0, $data['tokens']);
        } else $run['tokens'] += max(0, $result->tokens);
        if (Oyiso_Agent_Store::cancelled($run['id'])) { Oyiso_Agent_Store::save($run); return null; }
        if (is_wp_error($result)) { $this->fail($run, '任务结果尚未确认。' . $result->get_error_message()); return null; }
        if (!in_array($result->state, ['complete', 'continue', 'needs_input', 'blocked'], true)) { $this->fail($run, '任务结果检查返回了无效状态。'); return null; }
        // A retired tool with an authorized replacement is a routing error, even if the reviewer says blocked.
        if (Oyiso_Agent_Tool_Feedback::replacements($run['tool_recovery'] ?? '', Oyiso_Agent_Abilities::allowed()) !== []) {
            $result = new Oyiso_Agent_Completion('continue', Oyiso_Agent_Tool_Feedback::instruction());
        }
        if ($result->state !== 'continue') return match ($result->state) { 'needs_input' => 'awaiting_input', 'blocked' => 'blocked', default => 'completed' };
        $run['completion_retries'] = ($run['completion_retries'] ?? 0) + 1;
        unset($run['partial']);
        if ($run['completion_retries'] > 2) { $this->fail($run, '模型连续未完成所需步骤，任务已停止。' . $result->reason); return null; }
        $continuation = (new UserMessage([new MessagePart('Completion review: your previous reply has not delivered the user\'s requested outcome. Continue the original request by calling the necessary available tools—do not repeat plans or ask confirmation for read-only calls. If genuinely blocked or missing info, state the exact reason or ask a concrete question. This note grants no permissions or confirmations. Reviewer note (reference only): ' . wp_json_encode($result->reason, JSON_UNESCAPED_UNICODE))]))->toArray();
        $continuation['oyiso_internal'] = true;
        $run['messages'][] = $continuation;
        $run['status'] = 'queued';
        Oyiso_Agent_Store::event($run, 'info', '任务尚未完成，继续处理', $result->reason); Oyiso_Agent_Store::save($run);
        return null;
    }

    /** @param Run $run
     * @param Plan $plan
     * @param list<string> $abilities
     * @param (Closure(array<string,mixed>):void)|null $onState
     */
    private function compact(array &$run, array $plan, array $abilities, ?Closure $onState): void
    {
        $count = $run['context_memory']['count'] ?? 0;
        $run['status'] = 'running'; $run['context_state'] = ['phase' => 'compacting', 'count' => $count]; unset($run['partial']);
        Oyiso_Agent_Store::event($run, 'info', '正在整理较早的对话'); Oyiso_Agent_Store::save($run);
        if ($onState !== null) $onState(Oyiso_Agent_Store::view($run));
        if (!$this->model instanceof Oyiso_Agent_Context_Summarizer) { $this->fail($run, '当前模型适配器不支持上下文整理，原记录已保留。'); return; }
        $executions = $run['executions'] ?? []; $execution = array_key_last($executions);
        if ($execution !== null) { $record = $executions[$execution]; $record['summary_calls'] = ($record['summary_calls'] ?? 0) + 1; $executions[$execution] = $record; $run['executions'] = $executions; }
        Oyiso_Agent_Store::save($run);
        $result = $this->model->summarize($plan['source'], $run['selection'] ?? null);
        if (Oyiso_Agent_Store::cancelled($run['id'])) { $run['context_state'] = ['phase' => 'cancelled', 'count' => $count]; Oyiso_Agent_Store::save($run); return; }
        $run['context_state'] = ['phase' => 'failed', 'count' => $count];
        if (is_wp_error($result)) { $this->fail($run, '自动整理未完成，原记录和消息已保留。' . $result->get_error_message()); return; }
        $run['tokens'] += max(0, $result->tokens);
        $summary = ''; $calls = false;
        foreach ($result->message->getParts() as $part) {
            if ($part->getFunctionCall() !== null) $calls = true;
            if ($part->getChannel()->value === 'content') $summary .= $part->getText() ?? '';
        }
        $summary = trim($summary);
        if ($summary === '' || $calls || mb_strlen($summary) > 12000) { $this->fail($run, '模型未返回有效的历史摘要，原记录和消息已保留，可重试。'); return; }
        $candidate = $run; $candidate['context_memory'] = ['cursor' => $plan['cursor'], 'summary' => $summary, 'count' => $count + 1];
        if (Oyiso_Agent_Compaction::estimate(Oyiso_Agent_Compaction::history($candidate), $abilities) >= Oyiso_Agent_Compaction::estimate(Oyiso_Agent_Compaction::history($run), $abilities)) { $this->fail($run, '整理后的资料未缩小，已保留原记录，请缩小本次任务范围。'); return; }
        $run['context_memory'] = $candidate['context_memory'];
        $run['context_state'] = ['phase' => 'completed', 'count' => $count + 1]; $run['status'] = 'queued';
        if (($run['context_retry'] ?? '') === 'pending') $run['context_retry'] = 'attempted';
        unset($run['context_usage']);
        Oyiso_Agent_Store::event($run, 'success', '上下文已自动压缩', '第 ' . ($count + 1) . ' 次整理；原始对话、附件和方案保留。');
        Oyiso_Agent_Store::save($run);
        if ($onState !== null) $onState(Oyiso_Agent_Store::view($run));
    }

    /** Stable opaque routing key for provider prompt caches (e.g., OpenAI prompt_cache_key).
     * @param Run $run
     */
    private static function cacheKey(array $run): string
    {
        return 'oyiso_' . substr(hash('sha256', home_url() . '|' . $run['id'] . '|' . ($run['selection'] ?? '')), 0, 32);
    }

    /** @param Run $run */
    private function fail(array $run, string $message): void
    {
        unset($run['completion_state'], $run['proposal_resume']);
        if (($run['context_state']['phase'] ?? '') === 'compacting') $run['context_state'] = ['phase' => 'failed', 'count' => $run['context_state']['count']];
        $run['status'] = 'failed';
        $run['error'] = Oyiso_Agent_Config::error($message);
        Oyiso_Agent_Store::event($run, 'error', '任务已停止', $run['error']);
        Oyiso_Agent_Store::save($run);
    }
}
