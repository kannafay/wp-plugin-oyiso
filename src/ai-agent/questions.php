<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

use WordPress\AiClient\Messages\DTO\MessagePart;
use WordPress\AiClient\Messages\DTO\UserMessage;

/**
 * Interactive single/multi-select clarification cards (Codex-style ask_question) for AI Agent.
 *
 * @phpstan-type QuestionOption array{id:string,label:string,description:string,recommended:bool}
 * @phpstan-type QuestionItem array{id:string,question:string,multi_select:bool,options:list<QuestionOption>,allow_custom:bool}
 * @phpstan-type QuestionAnswer array{question_id:string,question:string,selected:list<string>,custom_text:string}
 * @phpstan-type QuestionRequest array{id:string,title:string,questions:list<QuestionItem>,answers?:list<QuestionAnswer>,status:string,message_index?:int}
 */
final class Oyiso_Agent_Questions
{
    public const TOOL = 'oyiso/ask-user-question';
    public const MAX_QUESTIONS = 4;
    public const MAX_OPTIONS = 6;
    public const MIN_OPTIONS = 2;
    private const MAX_PER_RUN = 30;

    /** @return array<string, array{0:string,1:string,2:array<string,mixed>,3:list<string>}> */
    public static function definitions(): array
    {
        return [
            'ask-user-question' => [
                '向用户发起选择提问',
                'Present 1-4 interactive single/multi-select choice cards (2-6 options each) when requirements are ambiguous or require choosing targets/scope/style. UI includes a built-in "Other" option—do not add one manually. Do not use for simple yes/no, tool permissions (use request-tool-permission), or concrete write previews.',
                [
                    'title' => [
                        'type' => 'string',
                        'maxLength' => 60,
                        'description' => 'Optional short card title.',
                    ],
                    'questions' => [
                        'type' => 'array',
                        'minItems' => 1,
                        'maxItems' => self::MAX_QUESTIONS,
                        'items' => [
                            'type' => 'object',
                            'properties' => [
                                'question' => [
                                    'type' => 'string',
                                    'minLength' => 1,
                                    'maxLength' => 300,
                                    'description' => 'Concise question text (omit multi-select hints).',
                                ],
                                'multi_select' => [
                                    'type' => 'boolean',
                                    'default' => false,
                                    'description' => 'Allow selecting multiple options; defaults to false.',
                                ],
                                'options' => [
                                    'type' => 'array',
                                    'minItems' => self::MIN_OPTIONS,
                                    'maxItems' => self::MAX_OPTIONS,
                                    'items' => [
                                        'type' => 'object',
                                        'properties' => [
                                            'label' => [
                                                'type' => 'string',
                                                'minLength' => 1,
                                                'maxLength' => 80,
                                                'description' => 'Short option label without numbering or "Other".',
                                            ],
                                            'description' => [
                                                'type' => 'string',
                                                'maxLength' => 160,
                                                'description' => 'Optional brief explanation of this option.',
                                            ],
                                            'recommended' => [
                                                'type' => 'boolean',
                                                'default' => false,
                                                'description' => 'Mark as recommended default (at most 1 per question).',
                                            ],
                                        ],
                                        'required' => ['label'],
                                        'additionalProperties' => false,
                                    ],
                                ],
                            ],
                            'required' => ['question', 'options'],
                            'additionalProperties' => false,
                        ],
                    ],
                ],
                ['questions'],
            ],
        ];
    }

    /**
     * Queue a user-facing interactive single/multi-select question card.
     *
     * @param array<string, mixed> $run
     * @param array<string, mixed> $input
     * @return array<string, mixed>|WP_Error
     */
    public static function ask(array &$run, array $input): array|WP_Error
    {
        $rawQuestions = $input['questions'] ?? null;
        if (!is_array($rawQuestions) || $rawQuestions === []) {
            return new WP_Error('agent_question_empty', '请至少提供 1 个包含选项的问题。');
        }
        if (count($rawQuestions) > self::MAX_QUESTIONS) {
            return new WP_Error('agent_question_limit', '单次选择提问最多支持 ' . self::MAX_QUESTIONS . ' 个问题。');
        }
        if (count($run['question_requests'] ?? []) >= self::MAX_PER_RUN) {
            return new WP_Error('agent_question_cap', '本次对话的选择提问次数已达上限，请直接与用户沟通或新建对话。');
        }

        $title = is_string($input['title'] ?? null)
            ? sanitize_text_field(mb_substr(trim($input['title']), 0, 60))
            : '';

        $questions = [];
        foreach (array_values($rawQuestions) as $qIndex => $raw) {
            if (!is_array($raw)) {
                return new WP_Error('agent_question_invalid', '问题格式必须是对象。');
            }
            $prompt = is_string($raw['question'] ?? null)
                ? sanitize_text_field(mb_substr(trim($raw['question']), 0, 300))
                : '';
            if ($prompt === '') {
                return new WP_Error('agent_question_invalid', '每个问题都必须包含非空的问题文本。');
            }
            $multiSelect = !empty($raw['multi_select']) || !empty($raw['is_multi_select']);
            $rawOptions = $raw['options'] ?? null;
            if (!is_array($rawOptions) || count($rawOptions) < self::MIN_OPTIONS) {
                return new WP_Error('agent_question_options', '每个问题至少需要 ' . self::MIN_OPTIONS . ' 个选项。');
            }

            $parsedOptions = [];
            $seenLabels = [];
            $hasRecommended = false;

            foreach (array_values($rawOptions) as $rawOpt) {
                if (count($parsedOptions) >= self::MAX_OPTIONS) break;
                $label = '';
                $description = '';
                $recommended = false;

                if (is_string($rawOpt)) {
                    $label = trim($rawOpt);
                } elseif (is_array($rawOpt) && is_string($rawOpt['label'] ?? null)) {
                    $label = trim($rawOpt['label']);
                    if (is_string($rawOpt['description'] ?? null)) {
                        $description = sanitize_text_field(mb_substr(trim($rawOpt['description']), 0, 160));
                    }
                    $recommended = !empty($rawOpt['recommended']);
                }
                if ($label === '') continue;

                // Normalize "(推荐)" / "(Recommended)" prefix into recommended flag cleanly
                if (preg_match('/^(?:[（(]\s*(?:推荐|Recommended)\s*[）)]\s*)+/iu', $label, $match) === 1) {
                    $recommended = true;
                    $label = trim(substr($label, strlen($match[0])));
                }
                // Strip redundant leading numbering like "1. " or "A) "
                $label = preg_replace('/^(?:\d+|[A-F])[.、)]\s*/u', '', $label) ?? $label;
                $label = sanitize_text_field(mb_substr(trim($label), 0, 80));
                if ($label === '') continue;

                $key = mb_strtolower($label);
                if (isset($seenLabels[$key])) continue;
                $seenLabels[$key] = true;

                if ($recommended && $hasRecommended) {
                    $recommended = false;
                } elseif ($recommended) {
                    $hasRecommended = true;
                }

                $parsedOptions[] = [
                    'label' => $label,
                    'description' => $description,
                    'recommended' => $recommended,
                ];
            }

            // Remove redundant manual "其他/Other" when UI provides built-in custom input
            $withoutOther = array_values(array_filter(
                $parsedOptions,
                static fn(array $opt): bool => preg_match('/^(?:其他|其它|other)(?:\s*[（(].*[）)])?$/iu', $opt['label']) !== 1
            ));
            if (count($withoutOther) >= self::MIN_OPTIONS) {
                $parsedOptions = $withoutOther;
            }

            if (count($parsedOptions) < self::MIN_OPTIONS) {
                return new WP_Error('agent_question_options', '每个问题至少需要 ' . self::MIN_OPTIONS . ' 个不重复的有效选项。');
            }

            $finalOptions = [];
            foreach ($parsedOptions as $oIndex => $opt) {
                $finalOptions[] = [
                    'id' => 'o' . ($oIndex + 1),
                    'label' => $opt['label'],
                    'description' => $opt['description'],
                    'recommended' => $opt['recommended'],
                ];
            }

            $questions[] = [
                'id' => 'q' . ($qIndex + 1),
                'question' => $prompt,
                'multi_select' => $multiSelect,
                'options' => $finalOptions,
                'allow_custom' => true,
            ];
        }

        // Supersede any stale pending question card from earlier steps
        self::dismissPending($run);

        $id = wp_generate_uuid4();
        $run['question_requests'] ??= [];
        $run['question_requests'][] = [
            'id' => $id,
            'title' => $title,
            'questions' => $questions,
            'status' => 'pending',
        ];

        return [
            'question_id' => $id,
            'status' => 'awaiting_user_answer',
            'count' => count($questions),
            'notice' => '选择提问卡片已展示给用户，等待用户在卡片中选择并提交。不要在聊天正文中重复罗列这些选项。',
        ];
    }

    /** @param array<string, mixed> $run */
    public static function pending(array $run): bool
    {
        foreach ($run['question_requests'] ?? [] as $req) {
            if (($req['status'] ?? '') === 'pending') return true;
        }
        return false;
    }

    /** Dismiss any lingering pending question cards (e.g. when user sends a manual text reply).
     * @param array<string, mixed> $run
     */
    public static function dismissPending(array &$run): void
    {
        foreach ($run['question_requests'] ?? [] as $index => $req) {
            if (($req['status'] ?? '') === 'pending') {
                $run['question_requests'][$index]['status'] = 'dismissed';
            }
        }
    }

    /**
     * Process an explicit user submission or skip on an interactive question card.
     *
     * @param array<string, mixed> $run
     * @return array{status:string,resume:bool}|WP_Error
     */
    public static function answer(array &$run, string $requestId, string $decision, mixed $rawAnswers = null): array|WP_Error
    {
        if (!in_array($decision, ['submit', 'dismiss'], true)) {
            return new WP_Error('agent_question_decision', '选择操作无效。', ['status' => 400]);
        }

        $requests = $run['question_requests'] ?? [];
        $targetIndex = null;
        foreach ($requests as $idx => $req) {
            if (($req['id'] ?? '') === $requestId) {
                $targetIndex = $idx;
                break;
            }
        }
        if ($targetIndex === null) {
            return new WP_Error('agent_question_missing', '选择提问卡片不存在。', ['status' => 404]);
        }
        if (($requests[$targetIndex]['status'] ?? '') !== 'pending') {
            return new WP_Error('agent_question_state', '此选择提问已处理。', ['status' => 409]);
        }

        if ($decision === 'dismiss') {
            $run['question_requests'][$targetIndex]['status'] = 'dismissed';
            Oyiso_Agent_Store::event($run, 'info', '已跳过选择提问');
            return ['status' => 'dismissed', 'resume' => false];
        }

        if (!is_array($rawAnswers) || $rawAnswers === []) {
            return new WP_Error('agent_question_incomplete', '请先选择答案后再提交。', ['status' => 400]);
        }

        $indexed = [];
        foreach ($rawAnswers as $key => $entry) {
            if (!is_array($entry)) continue;
            $qid = is_string($entry['question_id'] ?? null) ? trim($entry['question_id']) : (is_string($key) ? trim($key) : '');
            if ($qid !== '') {
                $indexed[$qid] = $entry;
            } else {
                $indexed['#' . (is_int($key) ? $key : count($indexed))] = $entry;
            }
        }

        $questions = is_array($requests[$targetIndex]['questions'] ?? null) ? $requests[$targetIndex]['questions'] : [];
        if ($questions === []) {
            return new WP_Error('agent_question_invalid', '提问数据异常。', ['status' => 400]);
        }

        $answers = [];
        $summaryLines = [];
        $eventBits = [];

        foreach ($questions as $qIdx => $question) {
            $qid = (string) ($question['id'] ?? ('q' . ($qIdx + 1)));
            $prompt = (string) ($question['question'] ?? '');
            $multi = !empty($question['multi_select']);
            $options = is_array($question['options'] ?? null) ? $question['options'] : [];

            $byId = [];
            $byLabel = [];
            foreach ($options as $opt) {
                if (!is_array($opt)) continue;
                $oid = (string) ($opt['id'] ?? '');
                $olabel = (string) ($opt['label'] ?? '');
                if ($oid !== '' && $olabel !== '') {
                    $byId[$oid] = $olabel;
                    $byLabel[$olabel] = $olabel;
                }
            }

            $entry = $indexed[$qid] ?? ($indexed['#' . $qIdx] ?? null);
            if (!is_array($entry)) {
                return new WP_Error('agent_question_incomplete', '请完成所有问题后再提交。', ['status' => 400]);
            }

            $rawSelected = $entry['selected'] ?? [];
            if (is_string($rawSelected)) $rawSelected = [$rawSelected];
            if (!is_array($rawSelected)) $rawSelected = [];

            $selected = [];
            $seen = [];
            foreach ($rawSelected as $choice) {
                if (!is_string($choice)) continue;
                $choice = trim($choice);
                $resolved = $byId[$choice] ?? ($byLabel[$choice] ?? null);
                if ($resolved === null) {
                    return new WP_Error('agent_question_option_invalid', '包含无效的选项，请重新选择。', ['status' => 400]);
                }
                if (!isset($seen[$resolved])) {
                    $seen[$resolved] = true;
                    $selected[] = $resolved;
                }
            }

            $customText = is_string($entry['custom_text'] ?? null)
                ? sanitize_textarea_field(mb_substr(trim($entry['custom_text']), 0, 500))
                : '';

            if (!$multi) {
                if (count($selected) > 1 || ($selected !== [] && $customText !== '')) {
                    return new WP_Error('agent_question_single', '单选题只能选择一个选项或填写自定义回答。', ['status' => 400]);
                }
            }

            if ($selected === [] && $customText === '') {
                return new WP_Error('agent_question_incomplete', '请完成所有问题后再提交。', ['status' => 400]);
            }

            $answers[] = [
                'question_id' => $qid,
                'question' => $prompt,
                'selected' => $selected,
                'custom_text' => $customText,
            ];

            $parts = [];
            if ($selected !== []) $parts[] = implode('、', $selected);
            if ($customText !== '') $parts[] = '自定义：' . $customText;
            $answerText = implode('；', $parts);
            $summaryLines[] = ($qIdx + 1) . '. ' . $prompt . ' => ' . $answerText;
            $eventBits[] = $answerText;
        }

        $run['question_requests'][$targetIndex]['status'] = 'answered';
        $run['question_requests'][$targetIndex]['answers'] = $answers;

        Oyiso_Agent_Store::event($run, 'success', '已提交选择结果', implode(' | ', $eventBits));

        $continuation = (new UserMessage([
            new MessagePart(
                "User answered the interactive question card:\n"
                . implode("\n", $summaryLines)
                . "\nProceed directly based on these answers without re-asking."
            ),
        ]))->toArray();
        $continuation['oyiso_internal'] = true;
        $run['messages'][] = $continuation;

        return ['status' => 'answered', 'resume' => true];
    }

    public static function instructions(): string
    {
        return "## Clarification Cards\n"
            . '- Use `ask-user-question` (instead of numbered text lists) when requirements are ambiguous or need choices on target/scope/style. Put the recommended option first (`recommended=true`), use `multi_select=true` for non-exclusive choices, and never add an "Other" option (built into UI). Do not use for simple yes/no, permissions (`request-tool-permission`), or ready write previews. Do not repeat card options in chat text.';
    }
}
