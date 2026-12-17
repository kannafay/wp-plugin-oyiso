<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

define('WP_ADMIN', true);
define('DISABLE_WP_CRON', true);
$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

use WordPress\AiClient\Messages\DTO\MessagePart;
use WordPress\AiClient\Messages\DTO\ModelMessage;
use WordPress\AiClient\Tools\DTO\FunctionCall;

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        throw new RuntimeException($message);
    }
};

$admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
$adminId = (int) ($admins[0] ?? 1);
wp_set_current_user($adminId);

$origOptions = get_option('oyiso', null);
$createdRuns = [];
$failed = null;

try {
    $opts = is_array($origOptions) ? $origOptions : [];
    $opts['agent_enabled'] = true;
    $opts['agent_max_steps'] = '8';
    update_option('oyiso', $opts);

    // 1. Ability registration & allowlist
    $check(class_exists('Oyiso_Agent_Questions'), 'Oyiso_Agent_Questions must be loaded.');
    $ability = wp_get_ability(Oyiso_Agent_Questions::TOOL);
    $check($ability !== null, 'oyiso/ask-user-question ability must be registered.');
    $check(in_array(Oyiso_Agent_Questions::TOOL, Oyiso_Agent_Abilities::allowed(), true), 'oyiso/ask-user-question must be included in allowed abilities.');

    // 2. Runner executes ask-user-question tool, pauses in awaiting_input, attaches card without duplicate prose
    $run = Oyiso_Agent_Store::create('帮我改一下这篇文章');
    $check(is_array($run), 'Temporary agent run must be created.');
    $createdRuns[] = $run['id'];
    Oyiso_Agent_Runner::message($run, '帮我改一下这篇文章');

    $fakeModel = new class implements Oyiso_Agent_Model_Gateway {
        public function generate(array $history, array $abilities, ?string $selection = null, ?Closure $onText = null): Oyiso_Agent_Turn|WP_Error
        {
            $call = new FunctionCall(
                wp_generate_uuid4(),
                WP_AI_Client_Ability_Function_Resolver::ability_name_to_function_name(Oyiso_Agent_Questions::TOOL),
                [
                    'title' => '确认改写方向',
                    'questions' => [
                        [
                            'question' => '希望采用哪种语气？',
                            'multi_select' => false,
                            'options' => [
                                ['label' => '(推荐) 专业评测', 'description' => '偏数据与参数对比'],
                                ['label' => '轻松口语'],
                                ['label' => '其他'],
                            ],
                        ],
                        [
                            'question' => '同步改哪些部分？',
                            'multi_select' => true,
                            'options' => [
                                ['label' => '标题'],
                                ['label' => '正文'],
                                ['label' => 'SEO 摘要'],
                            ],
                        ],
                    ],
                ]
            );
            return new Oyiso_Agent_Turn(new ModelMessage([new MessagePart('先确认一下需求细节：'), new MessagePart($call)]), 60, 'fixture-model');
        }
    };

    $runner = new Oyiso_Agent_Runner($fakeModel);
    $runner->step($run['id']);
    $stored = Oyiso_Agent_Store::get($run['id']);
    $check(is_array($stored), 'Run must reload cleanly.');
    $check($stored['status'] === 'awaiting_input', 'Run pauses in awaiting_input after ask-user-question.');
    $check(count($stored['question_requests'] ?? []) === 1, 'One question card created.');
    $card = $stored['question_requests'][0];
    $check($card['status'] === 'pending', 'Question card starts pending.');
    $check($card['message_index'] === 1, 'Question card attaches to existing assistant intro bubble without adding a duplicate bubble.');
    $check(count($stored['conversation']) === 2, 'Conversation has 1 user + 1 assistant message.');
    $check(count($card['questions'][0]['options']) === 2, 'Redundant manual "其他" option is automatically stripped.');
    $check($card['questions'][0]['options'][0]['recommended'] === true && $card['questions'][0]['options'][0]['label'] === '专业评测', '(推荐) prefix is normalized into recommended flag.');

    // 3. Validation rejects incomplete and single-select multi-choice submissions
    $incomplete = Oyiso_Agent_Questions::answer($stored, $card['id'], 'submit', [
        ['question_id' => 'q1', 'selected' => ['o1'], 'custom_text' => ''],
    ]);
    $check(is_wp_error($incomplete) && $incomplete->get_error_code() === 'agent_question_incomplete', 'Incomplete multi-question submission is rejected.');

    $tooMany = Oyiso_Agent_Questions::answer($stored, $card['id'], 'submit', [
        ['question_id' => 'q1', 'selected' => ['o1', 'o2'], 'custom_text' => ''],
        ['question_id' => 'q2', 'selected' => ['o1'], 'custom_text' => ''],
    ]);
    $check(is_wp_error($tooMany) && $tooMany->get_error_code() === 'agent_question_single', 'Single-select rejects multiple options.');

    // 4. Valid submission resolves card, appends internal continuation message, and signals resume
    $answered = Oyiso_Agent_Questions::answer($stored, $card['id'], 'submit', [
        ['question_id' => 'q1', 'selected' => ['o1'], 'custom_text' => ''],
        ['question_id' => 'q2', 'selected' => ['o1', 'o3'], 'custom_text' => '保留首段结构'],
    ]);
    $check(is_array($answered) && $answered['status'] === 'answered' && $answered['resume'] === true, 'Valid answer marks answered and signals resume.');
    $check($stored['question_requests'][0]['status'] === 'answered', 'Persisted card status transitions to answered.');
    $lastMsg = $stored['messages'][array_key_last($stored['messages'])] ?? [];
    $check(($lastMsg['oyiso_internal'] ?? false) === true, 'Continuation message is marked oyiso_internal.');
    $lastText = (string) ($lastMsg['parts'][0]['text'] ?? '');
    $check(str_contains($lastText, '专业评测') && str_contains($lastText, '标题、SEO 摘要') && str_contains($lastText, '保留首段结构'), 'Continuation prompt includes structured single/multi + custom answers.');

    // 5. Sending a new manual user turn auto-dismisses pending questions and clears stale awaiting_input on previous execution
    $run2 = Oyiso_Agent_Store::create('测试等待补充收尾');
    $check(is_array($run2), 'Second temporary run created.');
    $createdRuns[] = $run2['id'];
    Oyiso_Agent_Runner::message($run2, '第一轮');
    $runner->step($run2['id']);
    $stored2 = Oyiso_Agent_Store::get($run2['id']);
    $check(is_array($stored2) && $stored2['status'] === 'awaiting_input' && Oyiso_Agent_Questions::pending($stored2), 'First turn enters awaiting_input with pending question.');

    Oyiso_Agent_Runner::message($stored2, '不用选了，直接改成英文');
    $check(!Oyiso_Agent_Questions::pending($stored2), 'Sending a new manual message auto-dismisses pending questions.');
    $check($stored2['question_requests'][0]['status'] === 'dismissed', 'Superseded question card becomes dismissed.');
    $check(($stored2['executions'][0]['status'] ?? '') === 'completed', 'Previous execution transitions from awaiting_input to completed when next turn starts.');
    $check(($stored2['executions'][1]['status'] ?? '') === 'queued', 'New execution starts as queued.');

    // 6. Store::view exposes question_requests cleanly
    $view = Oyiso_Agent_Store::view($stored);
    $check(isset($view['question_requests']) && count($view['question_requests']) === 1, 'Store::view exports question_requests.');
} catch (Throwable $e) {
    $failed = $e;
} finally {
    Oyiso_Agent_Abilities::bind(null);
    foreach ($createdRuns as $id) {
        wp_clear_scheduled_hook(Oyiso_Agent_Runner::HOOK, [$id]);
        if (function_exists('as_unschedule_all_actions')) {
            as_unschedule_all_actions(Oyiso_Agent_Runner::HOOK, [$id], 'oyiso-agent');
        }
        wp_delete_post($id, true);
    }
    if ($origOptions === null) {
        delete_option('oyiso');
    } else {
        update_option('oyiso', $origOptions);
    }
}

if ($failed !== null) {
    fwrite(STDERR, 'FAIL: ' . $failed->getMessage() . "\n");
    exit(1);
}

echo "OK: {$checks} AI agent question & awaiting_input checks passed.\n";
