<?php

declare(strict_types=1);

if (!defined('WP_ADMIN')) {
    define('WP_ADMIN', true);
}
require_once 'd:/phpstudy_pro/WWW/vape.local/wp-load.php';

$passed = 0;
$check = static function (bool $condition, string $label) use (&$passed): void {
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$label}\n");
        exit(1);
    }
    $passed++;
};

// 1. Filename sanitization strips path traversal, slashes, control chars, enforces allowed extensions (html/css/js), and enforces length cap
$check(
    oyiso_custom_code_sanitize_filename('  ../evil\\sub/gtm.js  ', 'head.html') === 'evilsubgtm.js',
    'Sanitizes path traversal and slashes out of virtual filenames.'
);
$check(
    oyiso_custom_code_sanitize_filename('payload.php', 'head.html') === 'payloadphp.html',
    'Rejects custom/unsupported extensions and preserves allowed fallback extension.'
);
$check(
    oyiso_custom_code_sanitize_filename('   ...   ', 'fallback.html') === 'fallback.html',
    'Falls back cleanly when sanitized virtual filename is empty.'
);
$check(
    mb_strlen(oyiso_custom_code_sanitize_filename(str_repeat('a', 90) . '.css', 'head.html'), 'UTF-8') === 60
    && str_ends_with(oyiso_custom_code_sanitize_filename(str_repeat('a', 90) . '.css', 'head.html'), '.css'),
    'Truncates overly long filenames to 60 characters while keeping the extension.'
);

// 2. Files list normalization & 20-file cap
$many = [];
for ($i = 0; $i < 25; $i++) {
    $many[] = ['id' => 'dup', 'name' => "part-{$i}.html", 'content' => "<!-- {$i} -->\r\n"];
}
$sanitizedMany = oyiso_custom_code_sanitize_files(wp_json_encode($many), 'head.html');
$check(count($sanitizedMany) === 20, 'Caps virtual files list at 20 entries.');
$check(count(array_unique(array_column($sanitizedMany, 'id'))) === 20, 'Deduplicates virtual file IDs.');
$check($sanitizedMany[0]['content'] === "<!-- 0 -->\n", 'Normalizes CRLF line endings to LF.');

// 3. Combining ordered virtual files into single frontend output
$combined = oyiso_custom_code_combine_files([
    ['id' => 'f1', 'name' => 'meta.html', 'content' => '<meta name="verify" content="1">'],
    ['id' => 'f2', 'name' => 'empty.css', 'content' => "   \n  "],
    ['id' => 'f3', 'name' => 'theme.css', 'content' => '.btn { color: red; }'],
    ['id' => 'f4', 'name' => 'already-wrapped.css', 'content' => '<style>.ok { display: block; }</style>'],
    ['id' => 'f5', 'name' => 'track.js', 'content' => 'console.log(1);'],
    ['id' => 'f6', 'name' => 'already-wrapped.js', 'content' => "<!-- GTM -->\n<script>window.x=1;</script>"],
]);
$expectedCombined = implode("\n", [
    '<meta name="verify" content="1">',
    "<style>\n.btn { color: red; }\n</style>",
    '<style>.ok { display: block; }</style>',
    "<script>\nconsole.log(1);\n</script>",
    "<!-- GTM -->\n<script>window.x=1;</script>",
]);
$check($combined === $expectedCombined, 'Combines virtual files in exact tab order with smart CSS/JS wrapping and blank skipping.');

// 4. Security: non-unfiltered_html users cannot modify *_files or raw custom code
wp_set_current_user(0);
$prevOption = [
    'oyiso_custom_code_head' => '<meta name="safe">',
    'oyiso_custom_code_head_files' => [['id' => 'f1', 'name' => 'head.html', 'content' => '<meta name="safe">']],
];
$attackAttempt = [
    'oyiso_custom_code_head' => '<script>alert(1)</script>',
    'oyiso_custom_code_head_files' => [['id' => 'f1', 'name' => 'xss.js', 'content' => 'alert(1)']],
];
$protected = oyiso_protect_custom_code_option($attackAttempt, $prevOption);
$check(
    $protected['oyiso_custom_code_head'] === '<meta name="safe">'
    && $protected['oyiso_custom_code_head_files'] === $prevOption['oyiso_custom_code_head_files'],
    'Blocks users without unfiltered_html from overwriting custom code or virtual files.'
);

// 5. Admin with unfiltered_html: saving virtual files syncs combined output; legacy string update clears stale files
wp_set_current_user(1);
$adminSave = oyiso_protect_custom_code_option([
    'oyiso_custom_code_head' => 'stale-client-string',
    'oyiso_custom_code_head_files' => wp_json_encode([
        ['id' => 'a', 'name' => 'one.js', 'content' => 'window.a = 1;'],
        ['id' => 'b', 'name' => 'two.css', 'content' => 'body { margin: 0; }'],
    ]),
], []);
$check(
    is_array($adminSave['oyiso_custom_code_head_files'])
    && count($adminSave['oyiso_custom_code_head_files']) === 2
    && $adminSave['oyiso_custom_code_head'] === "<script>\nwindow.a = 1;\n</script>\n<style>\nbody { margin: 0; }\n</style>",
    'Recomputes combined single frontend output from ordered virtual files on save.'
);

$legacySave = oyiso_protect_custom_code_option([
    'oyiso_custom_code_head' => '<meta name="legacy-only">',
    'oyiso_custom_code_head_files' => $adminSave['oyiso_custom_code_head_files'],
], $adminSave);
$check(
    $legacySave['oyiso_custom_code_head'] === '<meta name="legacy-only">'
    && !array_key_exists('oyiso_custom_code_head_files', $legacySave),
    'Direct legacy string update without changing virtual files drops stale files list.'
);

// 6. Anonymous tabbed layout for Head / Footer preserves top-level option names, saved values, and files_value
[, $pages] = Oyiso_Admin_Settings::layout();
$section = $pages['code-analytics/custom-code'] ?? null;
$check(is_array($section), 'Registers code-analytics/custom-code settings page.');

$renderer = new Oyiso_Admin_Settings_Fields();
$savedSample = [
    'oyiso_custom_code_head' => '<meta name="head-test">',
    'oyiso_custom_code_head_files' => [['id' => 'f1', 'name' => 'head.html', 'content' => '<meta name="head-test">']],
    'oyiso_custom_code_footer' => '<script>window.f=1;</script>',
    'oyiso_custom_code_footer_files' => [['id' => 'f2', 'name' => 'footer.html', 'content' => '<script>window.f=1;</script>']],
];
ob_start();
$renderer->renderPage($section['fields'], $savedSample, Oyiso_Admin_Settings::OPTION);
$renderedHtml = (string) ob_get_clean();
$tabs = $renderer->tabs();
$controls = $renderer->controls();

$check(
    count($tabs) === 1
    && ($tabs[0]['titles'] ?? []) === ['头部代码（Head）', '底部代码（Footer）']
    && ($tabs[0]['icons'] ?? []) === ['fas fa-window-maximize', 'fas fa-window-minimize'],
    'Renders Head and Footer inside a single segmented tab bar with PanelTop/PanelBottom icons.'
);
$controlsById = [];
foreach ($controls as $ctrl) {
    if (!empty($ctrl['id'])) {
        $controlsById[$ctrl['id']] = $ctrl;
    }
}
$check(
    ($controlsById['oyiso_custom_code_head']['name'] ?? '') === 'oyiso[oyiso_custom_code_head]'
    && ($controlsById['oyiso_custom_code_head']['value'] ?? '') === '<meta name="head-test">'
    && ($controlsById['oyiso_custom_code_head']['files_name'] ?? '') === 'oyiso[oyiso_custom_code_head_files]'
    && count($controlsById['oyiso_custom_code_head']['files_value'] ?? []) === 1
    && ($controlsById['oyiso_custom_code_head']['settings']['height'] ?? 0) === 680,
    'Head tab preserves flat option key, saved value, virtual files, and spacious 680px height.'
);
$check(
    ($controlsById['oyiso_custom_code_footer']['name'] ?? '') === 'oyiso[oyiso_custom_code_footer]'
    && ($controlsById['oyiso_custom_code_footer']['value'] ?? '') === '<script>window.f=1;</script>'
    && ($controlsById['oyiso_custom_code_footer']['files_name'] ?? '') === 'oyiso[oyiso_custom_code_footer_files]'
    && count($controlsById['oyiso_custom_code_footer']['files_value'] ?? []) === 1
    && ($controlsById['oyiso_custom_code_footer']['settings']['height'] ?? 0) === 680,
    'Footer tab preserves flat option key, saved value, virtual files, and spacious 680px height.'
);
$check(
    str_contains($renderedHtml, 'data-tab-index="0"')
    && str_contains($renderedHtml, 'data-tab-index="1" hidden'),
    'Head panel is visible by default while Footer panel starts hidden until switched.'
);

// 7. Duplicate virtual filenames deduplicate cleanly (case-insensitive)
$deduped = oyiso_custom_code_sanitize_files([
    ['id' => 'f1', 'name' => 'head.html', 'content' => '<!-- 1 -->'],
    ['id' => 'f2', 'name' => 'HEAD.html', 'content' => '<!-- 2 -->'],
    ['id' => 'f3', 'name' => 'head.html', 'content' => '<!-- 3 -->'],
], 'head.html');
$check(
    array_column($deduped, 'name') === ['head.html', 'HEAD-2.html', 'head-3.html'],
    'Deduplicates duplicate virtual filenames case-insensitively on sanitize.'
);

// 8. Users lacking unfiltered_html receive disabled read-only editors at render time
wp_set_current_user(0);
$lockedRenderer = new Oyiso_Admin_Settings_Fields();
ob_start();
$lockedRenderer->renderPage($section['fields'], $savedSample, Oyiso_Admin_Settings::OPTION);
$lockedHtml = (string) ob_get_clean();
$lockedControls = [];
foreach ($lockedRenderer->controls() as $ctrl) {
    if (!empty($ctrl['id'])) {
        $lockedControls[$ctrl['id']] = $ctrl;
    }
}
$check(
    !empty($lockedControls['oyiso_custom_code_head']['attributes']['disabled'])
    && !empty($lockedControls['oyiso_custom_code_footer']['attributes']['disabled'])
    && str_contains($lockedHtml, '已锁定为只读'),
    'Locks Head and Footer code editors as read-only for users without unfiltered_html.'
);
wp_set_current_user(1);

echo "OK: {$passed} custom code virtual-file checks passed.\n";
