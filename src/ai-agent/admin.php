<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/** @phpstan-type AgentRequest array{id?:int|string, run_id?:int, message?:string, selection?:string, page?:int, action?:string, proposal?:string,page_context?:string} */
final class Oyiso_Agent_Admin
{
    public static function routes(): void
    {
        Oyiso_Agent_Model_Settings::routes();
        Oyiso_Agent_File_Manager::routes();
        Oyiso_Agent_Messages::routes();
        Oyiso_Agent_MCP::routes();
        $permission = static fn(): bool => current_user_can('manage_options');
        $root = 'oyiso-agent/v1';
        register_rest_route($root, '/status', ['methods' => 'GET', 'permission_callback' => $permission, 'callback' => static fn(): WP_REST_Response => new WP_REST_Response(['enabled' => Oyiso_Agent_Config::enabled(), 'supported' => Oyiso_Agent_Config::supported(), 'writeTools' => Oyiso_Agent_Permissions::granted(), 'secrets' => Oyiso_Agent_Config::secretStatus(), 'models' => Oyiso_Agent_Connections::choices()])]);
        register_rest_route($root, '/connections/(?P<preset>deepseek|gemini|agnes)/test', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => static function (WP_REST_Request $request): WP_REST_Response|WP_Error {
            $result = Oyiso_Agent_Connectors::test((string) $request->get_param('preset'));
            return is_wp_error($result) ? $result : new WP_REST_Response($result);
        }]);
        register_rest_route($root, '/runs', [
            ['methods' => 'GET', 'permission_callback' => $permission, 'callback' => static fn(WP_REST_Request $request): WP_REST_Response => new WP_REST_Response(Oyiso_Agent_Store::recent(max(1, (int) $request->get_param('page'))), 200, ['Cache-Control' => 'no-store, private']), 'args' => ['page' => ['type' => 'integer', 'minimum' => 1, 'default' => 1]]],
            ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [self::class, 'send'], 'args' => ['message' => ['type' => 'string', 'required' => true, 'minLength' => 1, 'maxLength' => 4000], 'selection' => ['type' => 'string', 'minLength' => 1, 'maxLength' => 251], 'run_id' => ['type' => 'integer', 'minimum' => 0, 'default' => 0], 'page_context' => ['type' => 'string', 'maxLength' => 110000]]],
            ['methods' => 'DELETE', 'permission_callback' => $permission, 'callback' => static function (WP_REST_Request $request): WP_REST_Response|WP_Error {
                $ids = $request->get_param('ids');
                if (!is_array($ids)) return new WP_Error('agent_delete_ids', '请选择要删除的对话。', ['status' => 400]);
                $result = Oyiso_Agent_Store::remove($ids);
                return is_wp_error($result) ? $result : new WP_REST_Response(['deleted' => $result]);
            }, 'args' => ['ids' => ['type' => 'array', 'required' => true, 'minItems' => 1, 'maxItems' => 100, 'uniqueItems' => true, 'items' => ['type' => 'integer', 'minimum' => 1]]]],
        ]);
        register_rest_route($root, '/runs/(?P<id>\d+)', ['methods' => 'GET', 'permission_callback' => $permission, 'callback' => [self::class, 'read']]);
        register_rest_route($root, '/files/(?P<id>\d+)', ['methods' => 'GET', 'permission_callback' => $permission, 'callback' => static function (WP_REST_Request $request): WP_REST_Response|WP_Error {
            $file = Oyiso_Agent_Attachments::read((int) $request->get_param('id'));
            return is_wp_error($file) ? $file : new WP_REST_Response($file, 200, ['Cache-Control' => 'no-store, private']);
        }]);
        foreach (['step', 'cancel'] as $action) {
            register_rest_route($root, '/runs/(?P<id>\d+)/' . $action, ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => static fn(WP_REST_Request $request): WP_REST_Response|WP_Error => self::control($request, $action)]);
        }
        register_rest_route($root, '/runs/(?P<id>[0-9]+)/content/(?P<proposal>[a-f0-9-]{36})', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [Oyiso_Agent_Content::class, 'control']]);
        register_rest_route($root, '/runs/(?P<id>\d+)/changes/(?P<proposal>[a-f0-9-]{36})', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [self::class, 'change'], 'args' => ['action' => ['type' => 'string', 'enum' => ['apply', 'trash', 'restore', 'revert', 'dismiss'], 'required' => true]]]);
        register_rest_route($root, '/runs/(?P<id>\d+)/mcp/(?P<proposal>[a-f0-9-]{36})', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [self::class, 'mcp'], 'args' => ['action' => ['type' => 'string', 'enum' => ['execute', 'dismiss'], 'required' => true]]]);
        register_rest_route($root, '/runs/(?P<id>\d+)/permissions/(?P<proposal>[a-f0-9-]{36})', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [self::class, 'permissionRequest'], 'args' => ['action' => ['type' => 'string', 'enum' => ['approve', 'dismiss'], 'required' => true]]]);
        register_rest_route($root, '/runs/(?P<id>\d+)/questions/(?P<proposal>[a-f0-9-]{36})', ['methods' => 'POST', 'permission_callback' => $permission, 'callback' => [self::class, 'questionRequest'], 'args' => ['action' => ['type' => 'string', 'enum' => ['submit', 'dismiss'], 'required' => true], 'answers' => ['type' => 'array']]]);
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function send(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        if (!Oyiso_Agent_Config::supported() || !Oyiso_Agent_Config::enabled()) {
            return new WP_Error('agent_not_ready', '请先启用 AI Agent，并使用 WordPress 7.0 或以上版本。', ['status' => 400]);
        }
        $message = trim((string) $request->get_param('message'));
        $uploads = Oyiso_Agent_Attachments::uploads($request);
        if (is_wp_error($uploads)) return $uploads;
        $context = Oyiso_Agent_Page_Context::parse($request->get_param('page_context'));
        if (is_wp_error($context)) return $context;
        if ($message === '' && $uploads !== []) $message = '请分析附件。';
        if ($message === '') {
            return new WP_Error('agent_message_empty', '请输入要处理的任务。', ['status' => 400]);
        }
        $id = (int) $request->get_param('run_id');
        if ($id > 0 && !Oyiso_Agent_Store::owned($id)) {
            return self::missing();
        }
        $selection = $request->get_param('selection');
        if ($id === 0 && (!is_string($selection) || !isset(Oyiso_Agent_Connections::choices()[$selection]))) {
            return new WP_Error('agent_model_selection', '请先在 AI 助手中选择已添加且可用的模型。', ['status' => 400]);
        }
        $run = $id > 0 ? Oyiso_Agent_Store::get($id) : Oyiso_Agent_Store::create($message, is_string($selection) ? $selection : null);
        if (is_wp_error($run)) {
            return $run;
        }
        $id = $run['id'];
        $locked = Oyiso_Agent_Store::lock('run_' . $id);
        if (!$locked && Oyiso_Agent_Store::cancelled($id)) {
            for ($attempt = 0; $attempt < 5 && !$locked; $attempt++) {
                usleep(200000);
                $locked = Oyiso_Agent_Store::lock('run_' . $id);
            }
        }
        if (!$locked) {
            return self::busy();
        }
        try {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) {
                return $run;
            }
            $wasCancelled = Oyiso_Agent_Store::cancelled($id);
            if (!$wasCancelled && $run['conversation'] !== [] && in_array($run['status'], ['queued', 'running'], true)) {
                return new WP_Error('agent_task_active', '当前任务仍在执行，请等待完成或先停止后再发送。', ['status' => 409]);
            }
            $selection = is_string($selection) ? $selection : ($run['selection'] ?? null);
            if ($selection === null) return new WP_Error('agent_model_selection', '此对话尚未选择模型，请在 AI 助手中选择模型后重新发送。', ['status' => 400]);
            if (!isset(Oyiso_Agent_Connections::choices()[$selection])) return new WP_Error('agent_model_selection', '所选模型已不可用，请重新选择模型。', ['status' => 400]);
            $run['selection'] = $selection;
            $attachments = Oyiso_Agent_Attachments::save($id, $uploads);
            if (is_wp_error($attachments)) return $attachments;
            if ($wasCancelled) {
                // The lock guarantees any cancelled worker has exited before starting a follow-up turn.
                delete_post_meta($id, '_oyiso_agent_cancelled');
            }
            Oyiso_Agent_Runner::message($run, $message, $attachments, $context);
        } finally {
            Oyiso_Agent_Store::unlock('run_' . $id);
        }
        if (!Oyiso_Agent_Live::requested($request)) Oyiso_Agent_Runner::enqueue($id);
        elseif (!wp_next_scheduled(Oyiso_Agent_Runner::HOOK, [$id])) wp_schedule_single_event(time() + 10, Oyiso_Agent_Runner::HOOK, [$id]);
        return new WP_REST_Response(Oyiso_Agent_Store::view($run), 201);
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function read(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) {
            return self::missing();
        }
        $run = Oyiso_Agent_Store::get($id);
        return is_wp_error($run) ? $run : new WP_REST_Response(Oyiso_Agent_Store::view($run), 200, ['Cache-Control' => 'no-store, private']);
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function control(WP_REST_Request $request, string $action): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) {
            return self::missing();
        }
        if ($action === 'cancel') {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) {
                return $run;
            }
            if (!in_array($run['status'], ['queued', 'running', 'waiting'], true)) {
                return new WP_Error('agent_cancel_state', '此任务当前无需取消。', ['status' => 409]);
            }
            Oyiso_Agent_Store::cancel($id);
        } elseif (!Oyiso_Agent_Live::requested($request)) {
            (new Oyiso_Agent_Runner(new Oyiso_Agent_Model()))->step($id);
        }
        return self::read($request);
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function change(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) {
            return self::missing();
        }
        if (!Oyiso_Agent_Config::supported() || !Oyiso_Agent_Store::lock('run_' . $id)) {
            return self::busy();
        }
        try {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) {
                return $run;
            }
            $action = (string) $request->get_param('action');
            if (!in_array($action, ['apply', 'trash', 'restore', 'revert', 'dismiss'], true)) {
                return new WP_Error('agent_action_invalid', '操作无效。', ['status' => 400]);
            }
            if ($run['status'] === 'cancelled' && !in_array($action, ['revert', 'restore'], true)) {
                return new WP_Error('agent_change_cancelled', '任务已取消，待审核的修改已停止。', ['status' => 409]);
            }
            $proposal = (string) $request->get_param('proposal');
            $index = array_search($proposal, array_column($run['changes'], 'id'), true);
            if ($index === false) return new WP_Error('agent_proposal_missing', '商品操作方案不存在。', ['status' => 404]);
            $kind = ($run['changes'][$index]['type'] ?? 'update') === 'trash' ? 'trash' : 'update';
            if ($action === 'apply' && $kind === 'update' && isset($run['changes'][$index]['workflow'])) {
                return Oyiso_Agent_Proposal_Workflow::approve($run, 'changes', $index);
            }
            if (in_array($run['status'], ['queued', 'running'], true)) {
                return new WP_Error('agent_change_state', '请等待任务停止后再操作修改方案。', ['status' => 409]);
            }
            if ($kind === 'trash' && in_array($action, ['apply', 'revert'], true)) return new WP_Error('agent_trash_confirmation', '请刷新页面，通过新的“移入回收站”或“恢复商品”按钮确认。', ['status' => 400]);
            if ($kind !== 'trash' && in_array($action, ['trash', 'restore', 'dismiss'], true)) return new WP_Error('agent_action_invalid', '此修改方案不支持该操作。', ['status' => 400]);
            if ($action === 'trash') $action = 'apply';
            if ($action === 'restore') $action = 'revert';
            Oyiso_Agent_Abilities::bind(new Oyiso_Agent_Tools($run, $action));
            $ability = wp_get_ability('oyiso/' . $action . '-product-' . $kind);
            $result = $ability?->execute(['proposal_id' => $proposal]);
            if (is_wp_error($result)) {
                return $result;
            }
            if ($result === null) {
                return new WP_Error('agent_ability_missing', '商品修改能力尚未注册。', ['status' => 400]);
            }
            $hasPendingAction = count(array_filter($run['changes'], static fn(array $change): bool => $change['status'] === 'pending')) > 0 || Oyiso_Agent_Content::pending($run) || Oyiso_Agent_MCP::pending($run) || Oyiso_Agent_Permissions::pending($run);
            $run['status'] = $hasPendingAction ? 'waiting' : (Oyiso_Agent_Questions::pending($run) ? 'awaiting_input' : 'completed');
            $run['error'] = '';
            Oyiso_Agent_Store::save($run);
            return new WP_REST_Response(Oyiso_Agent_Store::view($run));
        } finally {
            Oyiso_Agent_Abilities::bind(null);
            Oyiso_Agent_Store::unlock('run_' . $id);
        }
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function mcp(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) return self::missing();
        if (!Oyiso_Agent_Store::lock('run_' . $id)) return self::busy();
        $enqueue = false;
        try {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) return $run;
            if (in_array($run['status'], ['queued', 'running'], true)) return self::busy();
            $proposal = (string) $request->get_param('proposal');
            $decision = (string) $request->get_param('action');
            $result = Oyiso_Agent_MCP::approve($run, $proposal, $decision);
            if (is_wp_error($result)) return $result;
            $pendingAction = Oyiso_Agent_MCP::pending($run) || Oyiso_Agent_Content::pending($run) || Oyiso_Agent_Permissions::pending($run) || count(array_filter($run['changes'], static fn(array $change): bool => $change['status'] === 'pending')) > 0;
            $pendingQuestion = Oyiso_Agent_Questions::pending($run);
            $executed = count(array_filter($run['mcp_actions'] ?? [], static fn(array $action): bool => $action['id'] === $proposal && $action['status'] === 'completed')) > 0;
            $failed = count(array_filter($run['mcp_actions'] ?? [], static fn(array $action): bool => $action['id'] === $proposal && $action['status'] === 'failed')) > 0;
            $run['status'] = $pendingAction ? 'waiting' : ($pendingQuestion ? 'awaiting_input' : ($failed ? 'failed' : ($decision === 'execute' && $executed ? 'queued' : 'completed')));
            if ($run['status'] === 'queued') $run['step'] = 0;
            if (!Oyiso_Agent_Store::save($run, true)) return new WP_Error('agent_mcp_result_save', '无法保存操作结果。请刷新并核对工具的实际状态，不要重复执行。', ['status' => 500]);
            $enqueue = $run['status'] === 'queued';
            return new WP_REST_Response(Oyiso_Agent_Store::view($run));
        } finally {
            Oyiso_Agent_Store::unlock('run_' . $id);
            if ($enqueue) Oyiso_Agent_Runner::enqueue($id);
        }
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function permissionRequest(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) return self::missing();
        if (!Oyiso_Agent_Config::supported() || !Oyiso_Agent_Config::enabled()) {
            return new WP_Error('agent_not_ready', '请先启用 AI Agent。', ['status' => 400]);
        }
        if (!Oyiso_Agent_Store::lock('run_' . $id)) return self::busy();
        $enqueue = false;
        try {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) return $run;
            if (in_array($run['status'], ['queued', 'running'], true)) return self::busy();
            if ($run['status'] === 'cancelled') {
                return new WP_Error('agent_change_cancelled', '任务已取消，无法处理授权请求。', ['status' => 409]);
            }
            $proposal = (string) $request->get_param('proposal');
            $decision = (string) $request->get_param('action');
            $result = Oyiso_Agent_Permissions::decide($run, $proposal, $decision);
            if (is_wp_error($result)) return $result;

            $hasPendingAction = Oyiso_Agent_Permissions::pending($run)
                || Oyiso_Agent_MCP::pending($run)
                || Oyiso_Agent_Content::pending($run)
                || count(array_filter($run['changes'], static fn(array $change): bool => $change['status'] === 'pending')) > 0;
            $hasPendingQuestion = Oyiso_Agent_Questions::pending($run);

            if ($result['resume'] && !$hasPendingAction && !$hasPendingQuestion) {
                $run['status'] = 'queued';
                $run['step'] = 0;
                $run['error'] = '';
            } else {
                $run['status'] = $hasPendingAction ? 'waiting' : ($hasPendingQuestion ? 'awaiting_input' : 'completed');
            }

            if (!Oyiso_Agent_Store::save($run, true)) {
                return new WP_Error('agent_permission_save', '无法保存授权状态，请刷新重试。', ['status' => 500]);
            }
            $enqueue = $run['status'] === 'queued';
            $payload = Oyiso_Agent_Store::view($run);
            $payload['writeTools'] = $result['writeTools'];
            return new WP_REST_Response($payload);
        } finally {
            Oyiso_Agent_Store::unlock('run_' . $id);
            if ($enqueue) Oyiso_Agent_Runner::enqueue($id);
        }
    }

    /** @param WP_REST_Request<AgentRequest> $request */
    public static function questionRequest(WP_REST_Request $request): WP_REST_Response|WP_Error
    {
        $id = (int) $request->get_param('id');
        if (!Oyiso_Agent_Store::owned($id)) return self::missing();
        if (!Oyiso_Agent_Config::supported() || !Oyiso_Agent_Config::enabled()) {
            return new WP_Error('agent_not_ready', '请先启用 AI Agent。', ['status' => 400]);
        }
        if (!Oyiso_Agent_Store::lock('run_' . $id)) return self::busy();
        $enqueue = false;
        try {
            $run = Oyiso_Agent_Store::get($id);
            if (is_wp_error($run)) return $run;
            if (in_array($run['status'], ['queued', 'running'], true)) return self::busy();
            if ($run['status'] === 'cancelled') {
                return new WP_Error('agent_change_cancelled', '任务已取消，无法提交选择结果。', ['status' => 409]);
            }
            $proposal = (string) $request->get_param('proposal');
            $decision = (string) $request->get_param('action');
            $result = Oyiso_Agent_Questions::answer($run, $proposal, $decision, $request->get_param('answers'));
            if (is_wp_error($result)) return $result;

            $hasPendingAction = Oyiso_Agent_Permissions::pending($run)
                || Oyiso_Agent_MCP::pending($run)
                || Oyiso_Agent_Content::pending($run)
                || count(array_filter($run['changes'], static fn(array $change): bool => $change['status'] === 'pending')) > 0;
            $hasPendingQuestion = Oyiso_Agent_Questions::pending($run);

            if ($result['resume'] && !$hasPendingAction && !$hasPendingQuestion) {
                $run['status'] = 'queued';
                $run['step'] = 0;
                $run['error'] = '';
            } else {
                $run['status'] = $hasPendingAction ? 'waiting' : ($hasPendingQuestion ? 'awaiting_input' : 'completed');
            }

            if (!Oyiso_Agent_Store::save($run, true)) {
                return new WP_Error('agent_question_save', '无法保存选择结果，请刷新重试。', ['status' => 500]);
            }
            $enqueue = $run['status'] === 'queued';
            return new WP_REST_Response(Oyiso_Agent_Store::view($run));
        } finally {
            Oyiso_Agent_Store::unlock('run_' . $id);
            if ($enqueue) Oyiso_Agent_Runner::enqueue($id);
        }
    }

    public static function assets(string $hook): void
    {
        Oyiso_Agent_Model_Settings::assets($hook);
        Oyiso_Agent_File_Manager::assets($hook);
        Oyiso_Agent_MCP::assets($hook);
        if (!self::available()) {
            return;
        }
        Oyiso_Agent_File_Manager::previewAssets();
        $osCss = dirname(__DIR__) . '/admin/assets/overlayscrollbars.min.css';
        wp_enqueue_style('oyiso-overlayscrollbars', plugins_url('../admin/assets/overlayscrollbars.min.css', __FILE__), [], (string) filemtime($osCss));
        wp_enqueue_style('oyiso-agent', plugins_url('assets/agent.css', __FILE__), ['oyiso-modals', 'oyiso-overlayscrollbars'], (string) filemtime(__DIR__ . '/assets/agent.css'));
        $shell = require __DIR__ . '/assets/agent-shell.asset.php';
        wp_enqueue_script('oyiso-agent-shell', plugins_url('assets/agent-shell.js', __FILE__), $shell['dependencies'], $shell['version'], true);
        wp_enqueue_script('oyiso-agent-panel', plugins_url('assets/panel.js', __FILE__), ['oyiso-agent-shell'], (string) filemtime(__DIR__ . '/assets/panel.js'), true);
        wp_enqueue_script('oyiso-agent-page', plugins_url('assets/page-context.js', __FILE__), ['oyiso-agent-panel'], (string) filemtime(__DIR__ . '/assets/page-context.js'), true);
        wp_add_inline_script('oyiso-agent-page', 'window.oyisoAgent.pageContext = ' . wp_json_encode(Oyiso_Agent_Page_Context::current()) . ';', 'before');
        wp_enqueue_script('oyiso-agent-markdown-it', plugins_url('assets/lib/markdown-it.min.js', __FILE__), [], '15.0.3', true);
        wp_enqueue_script('oyiso-agent-markdown', plugins_url('assets/markdown.js', __FILE__), ['oyiso-agent-markdown-it'], (string) filemtime(__DIR__ . '/assets/markdown.js'), true);
        wp_enqueue_script('oyiso-agent-live', plugins_url('assets/live.js', __FILE__), [], (string) filemtime(__DIR__ . '/assets/live.js'), true);
        wp_enqueue_script('oyiso-agent', plugins_url('assets/agent.js', __FILE__), ['oyiso-agent-panel', 'oyiso-agent-page', 'oyiso-agent-markdown', 'oyiso-agent-live'], (string) filemtime(__DIR__ . '/assets/agent.js'), true);
        wp_localize_script('oyiso-agent-panel', 'oyisoAgent', ['url' => rest_url('oyiso-agent/v1/'), 'nonce' => wp_create_nonce('wp_rest'), 'user' => get_current_user_id(), 'enabled' => Oyiso_Agent_Config::enabled(), 'supported' => Oyiso_Agent_Config::supported(), 'writeTools' => Oyiso_Agent_Permissions::granted(), 'models' => Oyiso_Agent_Connections::choices(), 'attachmentMaxFile' => min(Oyiso_Agent_Attachments::MAX_FILE, wp_max_upload_size()), 'attachmentMaxImage' => min(Oyiso_Agent_Attachments::MAX_IMAGE_UPLOAD, wp_max_upload_size()), 'attachmentMaxVideo' => min(Oyiso_Agent_Attachments::MAX_VIDEO_UPLOAD, wp_max_upload_size()), 'attachmentMaxTotal' => min(Oyiso_Agent_Attachments::MAX_UPLOAD_TOTAL, max(0, wp_convert_hr_to_bytes(ini_get('post_max_size') ?: '8M') - 65536)), 'attachmentTextPreview' => Oyiso_Agent_Attachments::MAX_TEXT_PREVIEW]);
        wp_add_inline_script('oyiso-agent-panel', 'window.oyisoAgent.contextModels = ' . wp_json_encode(Oyiso_Agent_Context::models()) . ';', 'after');
    }

    public static function frontendAssets(): void
    {
        if (is_admin() || !self::available()) return;
        require_once dirname(__DIR__) . '/admin/admin-theme.php';
        oyiso_enqueue_admin_theme_assets();
        wp_enqueue_style('dashicons');
        self::assets('');
        wp_enqueue_style('oyiso-agent-frontend', plugins_url('assets/frontend.css', __FILE__), ['oyiso-agent'], (string) filemtime(__DIR__ . '/assets/frontend.css'));
    }

    /** @param list<string> $classes
     * @return list<string>
     */
    public static function bodyClasses(array $classes): array
    {
        if (!is_admin() && self::available()) $classes[] = 'oyiso-agent-frontend';
        return $classes;
    }

    private static function available(): bool
    {
        return Oyiso_Agent_Config::enabled() && current_user_can('manage_options') && !is_network_admin() && !is_user_admin() && (is_admin() || Oyiso_Agent_Config::frontendEnabled());
    }

    public static function toolbar(WP_Admin_Bar $bar): void
    {
        if (!self::available() || !$bar->get_node('oyiso')) return;
        if (class_exists('Oyiso_WC_Product_Table') && Oyiso_WC_Product_Table::isCurrentRequest()) return;
        $parent = $bar->get_node('oyiso-actions') ? 'oyiso-actions' : 'oyiso';
        $bar->add_node(['id' => 'oyiso-agent', 'parent' => $parent, 'title' => 'AI 助手', 'href' => '#oyiso-agent-panel']);
    }

    public static function panel(): void
    {
        if (!self::available()) {
            return;
        }
        ?>
        <span id="oyiso-agent-launcher-help" class="screen-reader-text">拖动或用方向键移动，靠边自动收起。右键或按 Shift+F10 打开菜单。</span>
        <div id="oyiso-agent-launcher-wrap" style="visibility: hidden" data-agent-initializing></div>
        <div id="oyiso-agent-sheet-backdrop" class="oyiso-agent-sheet-backdrop" data-agent-sheet-backdrop aria-hidden="true" hidden></div>
        <aside id="oyiso-agent-panel" class="oyiso-agent oyiso-agent-panel" data-agent-panel-mount
            data-agent-model-settings-url="<?php echo esc_url(admin_url('plugins.php?page=oyiso#tab=ai-agent/agent-model')); ?>" aria-labelledby="oyiso-agent-title" hidden></aside>
        <?php
    }

    public static function connection(): void
    {
        if (!Oyiso_Agent_Config::supported()) {
            echo '<p>AI Agent 需要 WordPress 7.0 或以上版本，当前环境暂不可用。</p>';
            return;
        }
        printf('<p>选择下方的 DeepSeek、Gemini 或 Agnes AI 预设后，可直接在本页配置。每个预设分别保存地址、模型和密钥。</p><p>也可使用已安装的 WordPress 模型连接器。<a href="%s">管理 WordPress 连接器</a></p>', esc_url(admin_url('options-connectors.php')));
    }

    public static function connectionTest(string $preset): void
    {
        if (!Oyiso_Agent_Config::enabled()) {
            echo '<p class="description">请先启用 AI Agent 并保存配置，刷新页面后测试连接。</p>';
            return;
        }
        printf('<button type="button" class="button" data-agent-test-connection="%s">测试连接</button><p class="description">先保存配置。测试会发送两次简短模型请求，检查工具调用和结果回传，并消耗少量 API 额度。</p><p data-agent-connection-notice="%s" role="status" aria-live="polite"></p>', esc_attr($preset), esc_attr($preset));
    }

    public static function history(): void
    {
        if (!Oyiso_Agent_Config::enabled()) {
            echo '<p class="description">请先启用 AI Agent 并保存配置，刷新页面后查看对话记录。</p>';
            return;
        }
        echo '<div id="oyiso-agent-history" class="oyiso-agent" data-agent-runs="history"></div>';
    }

    public static function tools(): void
    {
        Oyiso_Agent_MCP::render();
    }

    private static function missing(): WP_Error
    {
        return new WP_Error('agent_task_missing', '任务不存在或不属于当前用户。', ['status' => 404]);
    }

    private static function busy(): WP_Error
    {
        return new WP_Error('agent_task_busy', '任务正在处理，请稍后重试。', ['status' => 409]);
    }
}
