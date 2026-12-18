<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

const OYISO_CUSTOM_CODE_MAX_FILES = 20;
const OYISO_CUSTOM_CODE_ALLOWED_EXTS = ['html', 'css', 'js'];

/**
 * Sanitize a virtual file display name for the custom code editor.
 * Enforces an allowed extension (html, css, js) and strips dots/path chars from the stem.
 */
function oyiso_custom_code_sanitize_filename(string $name, string $fallback = 'snippet.html'): string
{
    $fallbackExt = strtolower((string) pathinfo($fallback, PATHINFO_EXTENSION));
    if (!in_array($fallbackExt, OYISO_CUSTOM_CODE_ALLOWED_EXTS, true)) {
        $fallbackExt = 'html';
    }
    $fallbackStem = (string) pathinfo($fallback, PATHINFO_FILENAME);
    $fallbackStem = preg_replace('/[\x00-\x1F\x7F\/\\\\.]+/u', '', $fallbackStem);
    $fallbackStem = is_string($fallbackStem) && trim($fallbackStem) !== '' ? trim($fallbackStem) : 'snippet';

    $clean = preg_replace('/[\x00-\x1F\x7F\/\\\\]+/u', '', $name);
    $clean = is_string($clean) ? trim($clean) : '';
    $clean = str_replace('..', '', $clean);
    $clean = ltrim($clean, '.');

    $ext = $fallbackExt;
    $stem = $clean;
    if ($clean !== '' && preg_match('/^(.*)\.([a-zA-Z0-9]+)$/', $clean, $match) === 1) {
        $candidateExt = strtolower($match[2]);
        if (in_array($candidateExt, OYISO_CUSTOM_CODE_ALLOWED_EXTS, true)) {
            $ext = $candidateExt;
            $stem = $match[1];
        }
    }

    $stem = str_replace('.', '', $stem);
    $stem = trim($stem);
    if ($stem !== '') {
        $maxStem = 60 - strlen($ext) - 1;
        $stem = function_exists('mb_substr') ? mb_substr($stem, 0, $maxStem, 'UTF-8') : substr($stem, 0, $maxStem);
        $stem = trim($stem);
    }

    return ($stem !== '' ? $stem : $fallbackStem) . '.' . $ext;
}

/**
 * Ensure virtual filenames are unique (case-insensitive) within a single editor list.
 *
 * @param array<string, bool> $seenNames
 */
function oyiso_custom_code_dedupe_filename(string $name, array &$seenNames): string
{
    $lower = strtolower($name);
    if (!isset($seenNames[$lower])) {
        $seenNames[$lower] = true;
        return $name;
    }
    $ext = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));
    if (!in_array($ext, OYISO_CUSTOM_CODE_ALLOWED_EXTS, true)) {
        $ext = 'html';
    }
    $stem = (string) pathinfo($name, PATHINFO_FILENAME);
    $stem = trim(str_replace('.', '', $stem));
    if ($stem === '') {
        $stem = 'snippet';
    }
    for ($n = 2; $n <= 99; $n++) {
        $suffix = '-' . $n;
        $maxBase = max(1, 60 - strlen($ext) - 1 - strlen($suffix));
        $base = function_exists('mb_substr') ? mb_substr($stem, 0, $maxBase, 'UTF-8') : substr($stem, 0, $maxBase);
        $candidate = (trim($base) !== '' ? trim($base) : 'snippet') . $suffix . '.' . $ext;
        $candidateLower = strtolower($candidate);
        if (!isset($seenNames[$candidateLower])) {
            $seenNames[$candidateLower] = true;
            return $candidate;
        }
    }
    $seenNames[$lower] = true;
    return $name;
}

/**
 * Normalize virtual files list from JSON string or PHP array.
 *
 * @return list<array{id: string, name: string, content: string}>
 */
function oyiso_custom_code_sanitize_files(mixed $raw, string $defaultFilename = 'head.html'): array
{
    if (is_string($raw)) {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return [];
        }
        $decoded = json_decode($trimmed, true);
        if (!is_array($decoded)) {
            return [];
        }
        $raw = $decoded;
    }

    if (!is_array($raw)) {
        return [];
    }

    $files = [];
    $seenIds = [];
    $seenNames = [];
    $index = 0;

    foreach ($raw as $entry) {
        if (count($files) >= OYISO_CUSTOM_CODE_MAX_FILES) {
            break;
        }
        if (!is_array($entry)) {
            continue;
        }
        $index++;
        $rawId = is_scalar($entry['id'] ?? null) ? (string) $entry['id'] : '';
        $id = preg_replace('/[^a-zA-Z0-9_-]/', '', $rawId);
        if (!is_string($id) || $id === '' || isset($seenIds[$id])) {
            $id = 'file-' . $index;
            while (isset($seenIds[$id])) {
                $index++;
                $id = 'file-' . $index;
            }
        }
        $seenIds[$id] = true;

        $fallbackName = $files === [] ? $defaultFilename : ('snippet-' . count($files) . '.html');
        $name = oyiso_custom_code_sanitize_filename(
            is_scalar($entry['name'] ?? null) ? (string) $entry['name'] : '',
            $fallbackName
        );
        $name = oyiso_custom_code_dedupe_filename($name, $seenNames);

        $content = is_scalar($entry['content'] ?? null) ? (string) $entry['content'] : '';
        $content = str_replace(["\r\n", "\r"], "\n", $content);

        $files[] = [
            'id' => $id,
            'name' => $name,
            'content' => $content,
        ];
    }

    return $files;
}

/**
 * Combine ordered virtual files into a single frontend output block.
 *
 * @param list<array{id?: string, name?: string, content?: string}> $files
 */
function oyiso_custom_code_combine_files(array $files): string
{
    $parts = [];
    foreach ($files as $file) {
        if (!is_array($file)) {
            continue;
        }
        $content = is_scalar($file['content'] ?? null) ? (string) $file['content'] : '';
        $content = str_replace(["\r\n", "\r"], "\n", $content);
        if (trim($content) === '') {
            continue;
        }

        $name = is_scalar($file['name'] ?? null) ? (string) $file['name'] : '';
        $ext = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));
        if ($ext === 'css' && preg_match('/^\s*(?:<!--.*?-->\s*)*<style\b/is', $content) !== 1) {
            $content = "<style>\n" . $content . "\n</style>";
        } elseif ($ext === 'js' && preg_match('/^\s*(?:<!--.*?-->\s*)*<script\b/is', $content) !== 1) {
            $content = "<script>\n" . $content . "\n</script>";
        }
        $parts[] = $content;
    }

    return implode("\n", $parts);
}

/** Apply the same script-editing permission to settings saves and backup imports. */
function oyiso_protect_custom_code_option(mixed $value, mixed $previous): mixed
{
    if (!is_array($value)) {
        return $value;
    }

    $previous = is_array($previous) ? $previous : [];
    $pairs = [
        'oyiso_custom_code_head' => ['oyiso_custom_code_head_files', 'head.html'],
        'oyiso_custom_code_footer' => ['oyiso_custom_code_footer_files', 'footer.html'],
    ];

    if (!(function_exists('wp_get_current_user') && current_user_can('unfiltered_html'))) {
        // Backup imports must not bypass the HTML restrictions used by normal form saves.
        $sanitize = static fn (mixed $item): mixed => is_string($item) ? wp_kses_post($item) : $item;
        foreach ($value as $key => $item) {
            $value[$key] = map_deep($item, $sanitize);
        }
        foreach ($pairs as $codeKey => [$filesKey]) {
            foreach ([$codeKey, $filesKey] as $key) {
                if (array_key_exists($key, $previous)) {
                    $value[$key] = $previous[$key];
                } else {
                    unset($value[$key]);
                }
            }
        }
        return $value;
    }

    foreach ($pairs as $codeKey => [$filesKey, $defaultFilename]) {
        if (array_key_exists($filesKey, $value)) {
            $sanitizedFiles = oyiso_custom_code_sanitize_files($value[$filesKey], $defaultFilename);
            $prevFiles = $previous[$filesKey] ?? null;
            $codeChanged = array_key_exists($codeKey, $value) && ($previous[$codeKey] ?? null) !== $value[$codeKey];
            $filesChanged = $prevFiles !== $sanitizedFiles;

            if ($codeChanged && !$filesChanged && $sanitizedFiles !== []) {
                // Direct raw string update (legacy/programmatic) without touching virtual files: drop stale files list.
                unset($value[$filesKey]);
                continue;
            }

            $value[$filesKey] = $sanitizedFiles;
            if ($sanitizedFiles !== []) {
                $value[$codeKey] = oyiso_custom_code_combine_files($sanitizedFiles);
            } elseif (!array_key_exists($codeKey, $value) || $filesChanged) {
                $value[$codeKey] = '';
            }
        }
    }

    return $value;
}

add_filter('sanitize_option_oyiso', static function (mixed $value): mixed {
    return oyiso_protect_custom_code_option($value, get_option('oyiso', []));
});

/**
 * 自定义代码 - 头部与底部
 */
if (class_exists(Oyiso_Admin_Settings::class)) {
    Oyiso_Admin_Settings::register([
        'parent'   => 'code-analytics',
        'id'       => 'custom-code',
        'title'    => '自定义代码',
        'icon'     => 'fas fa-file-code',
        'priority' => 20,
        'fields' => [
            [
                'type' => 'heading',
                'content' => '自定义代码',
            ],
            [
                'type' => 'tabbed',
                'tabs' => [
                    [
                        'title' => '头部代码（Head）',
                        'icon' => 'fas fa-window-maximize',
                        'fields' => [
                            [
                                'id' => 'oyiso_custom_code_head',
                                'type' => 'code_editor',
                                'title' => '头部代码（Head）',
                                'desc' => '注入至 &lt;head&gt; 标签内，支持多文件分组与目录排序，前台按左侧目录顺序合并输出（需具备 unfiltered_html 权限）。',
                                'sanitize' => false,
                                'settings' => [
                                    'mode' => 'htmlmixed',
                                    'filename' => 'head.html',
                                    'multiFile' => true,
                                    'height' => 560,
                                    'requireUnfilteredHtml' => true,
                                    'filesOption' => 'oyiso_custom_code_head_files',
                                    'placeholder' => '<!-- 在此输入注入到 <head> 的 Meta、CSS 或统计脚本 -->',
                                ],
                            ],
                        ],
                    ],
                    [
                        'title' => '底部代码（Footer）',
                        'icon' => 'fas fa-window-minimize',
                        'fields' => [
                            [
                                'id' => 'oyiso_custom_code_footer',
                                'type' => 'code_editor',
                                'title' => '底部代码（Footer）',
                                'desc' => '注入至 &lt;/body&gt; 标签前，支持多文件分组与目录排序，前台按左侧目录顺序合并输出（需具备 unfiltered_html 权限）。',
                                'sanitize' => false,
                                'settings' => [
                                    'mode' => 'htmlmixed',
                                    'filename' => 'footer.html',
                                    'multiFile' => true,
                                    'height' => 560,
                                    'requireUnfilteredHtml' => true,
                                    'filesOption' => 'oyiso_custom_code_footer_files',
                                    'placeholder' => '<!-- 在此输入注入到 </body> 前的延迟脚本或 HTML -->',
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ]
    ]);
}

// 自定义代码仅在前端输出（多虚拟文件保存时已按目录顺序合并为单份输出）
$custom_head = is_string($options['oyiso_custom_code_head'] ?? null) ? $options['oyiso_custom_code_head'] : '';
if ($custom_head === '' && !empty($options['oyiso_custom_code_head_files']) && is_array($options['oyiso_custom_code_head_files'])) {
    $custom_head = oyiso_custom_code_combine_files($options['oyiso_custom_code_head_files']);
}
if (!is_admin() && trim($custom_head) !== '') {
    add_action('wp_head', function () use ($custom_head) {
        echo $custom_head;
    }, 99);
}

$custom_footer = is_string($options['oyiso_custom_code_footer'] ?? null) ? $options['oyiso_custom_code_footer'] : '';
if ($custom_footer === '' && !empty($options['oyiso_custom_code_footer_files']) && is_array($options['oyiso_custom_code_footer_files'])) {
    $custom_footer = oyiso_custom_code_combine_files($options['oyiso_custom_code_footer_files']);
}
if (!is_admin() && trim($custom_footer) !== '') {
    add_action('wp_footer', function () use ($custom_footer) {
        echo $custom_footer;
    }, 99);
}
