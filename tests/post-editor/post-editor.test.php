<?php

declare(strict_types=1);

$wpLoad = getenv('OYISO_WP_LOAD') ?: dirname(__DIR__, 5) . '/wp-load.php';
require_once $wpLoad;

$checks = 0;
$check = static function (bool $condition, string $message) use (&$checks): void {
    $checks++;
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
};

// 1. Mode sanitization & legacy fallback resolution
$check(Oyiso_Post_Editor::sanitizeMode('oyiso') === 'oyiso', 'Valid oyiso mode preserved.');
$check(Oyiso_Post_Editor::sanitizeMode('classic') === 'classic', 'Valid classic mode preserved.');
$check(Oyiso_Post_Editor::sanitizeMode('unknown', 'block') === 'block', 'Unknown mode falls back cleanly.');

$check(Oyiso_Post_Editor::resolveModeForType('post', []) === 'block', 'Default post editor is block.');
$check(Oyiso_Post_Editor::resolveModeForType('post', ['opt-gutenberg-post' => '1']) === 'classic', 'Legacy opt-gutenberg-post=1 migrates to classic.');
$check(Oyiso_Post_Editor::resolveModeForType('page', ['opt-gutenberg-page' => '1']) === 'classic', 'Legacy opt-gutenberg-page=1 migrates to classic.');
$check(Oyiso_Post_Editor::resolveModeForType('post', ['opt-editor-post' => 'oyiso', 'opt-gutenberg-post' => '0']) === 'oyiso', 'Explicit opt-editor-post overrides legacy boolean.');
$check(Oyiso_Post_Editor::resolveModeForType('product', ['opt-editor-post' => 'oyiso']) === 'block', 'Unsupported post types stay block.');

// 2. Bidirectional legacy option sync
$syncedOyiso = Oyiso_Post_Editor::syncLegacyOptions(
    ['opt-editor-post' => 'oyiso', 'opt-editor-page' => 'block'],
    ['opt-editor-post' => 'block', 'opt-gutenberg-post' => '0']
);
$check($syncedOyiso['opt-editor-post'] === 'oyiso' && $syncedOyiso['opt-gutenberg-post'] === '1', 'Saving oyiso marks legacy opt-gutenberg-post=1.');
$check($syncedOyiso['opt-editor-page'] === 'block' && $syncedOyiso['opt-gutenberg-page'] === '0', 'Saving block marks legacy opt-gutenberg-page=0.');

$syncedLegacy = Oyiso_Post_Editor::syncLegacyOptions(
    ['opt-editor-post' => 'block', 'opt-gutenberg-post' => '1'],
    ['opt-editor-post' => 'block', 'opt-gutenberg-post' => '0']
);
$check($syncedLegacy['opt-editor-post'] === 'classic' && $syncedLegacy['opt-gutenberg-post'] === '1', 'Legacy toggle update syncs opt-editor-post to classic.');

// 3. Complex Gutenberg block detection
$basicBlocks = '<!-- wp:heading --><h2>Title</h2><!-- /wp:heading --><!-- wp:paragraph --><p>Hello</p><!-- /wp:paragraph -->';
$complexBlocks = '<!-- wp:wd/products {"count":4} /--><!-- wp:paragraph --><p>Text</p><!-- /wp:paragraph -->';
$columnsBlock = '<!-- wp:columns --><div class="wp-block-columns"></div><!-- /wp:columns -->';
$check(Oyiso_Post_Editor::detectComplexGutenbergBlocks('<p>Plain HTML</p>') === false, 'Plain HTML has no complex blocks.');
$check(Oyiso_Post_Editor::detectComplexGutenbergBlocks($basicBlocks) === false, 'Basic core paragraph/heading blocks are safe.');
$check(Oyiso_Post_Editor::detectComplexGutenbergBlocks($complexBlocks) === true, 'Third-party WoodMart blocks flagged as complex.');
$check(Oyiso_Post_Editor::detectComplexGutenbergBlocks($columnsBlock) === true, 'Layout columns block flagged as complex.');

// 4. Switch URLs & redirect override preservation
$existingUrls = Oyiso_Post_Editor::buildSwitchUrls(42, 'post');
$check(str_contains($existingUrls['oyiso'], 'post=42') && str_contains($existingUrls['oyiso'], 'oyiso_editor=oyiso'), 'Existing post switch URL carries post ID and oyiso_editor param.');
$newPageUrls = Oyiso_Post_Editor::buildSwitchUrls(0, 'page');
$check(str_contains($newPageUrls['classic'], 'post_type=page') && str_contains($newPageUrls['classic'], 'oyiso_editor=classic'), 'New page switch URL carries post_type=page and oyiso_editor.');

$_POST[Oyiso_Post_Editor::OVERRIDE_FIELD] = 'oyiso';
$redirected = Oyiso_Post_Editor::preserveOverrideOnRedirect('http://vape.local/wp-admin/post.php?post=42&action=edit&message=1', 42);
$check(str_contains($redirected, 'oyiso_editor=oyiso'), 'Valid redirect override preserved on post save.');
$_POST[Oyiso_Post_Editor::OVERRIDE_FIELD] = 'evil';
$unmodified = Oyiso_Post_Editor::preserveOverrideOnRedirect('http://vape.local/wp-admin/post.php?post=42&action=edit', 42);
$check(!str_contains($unmodified, 'oyiso_editor='), 'Invalid override value ignored on redirect.');
unset($_POST[Oyiso_Post_Editor::OVERRIDE_FIELD]);

// 5. Elementor protection & row actions (isolated temp post cleaned up in finally)
$admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'ID']);
$adminId = !empty($admins) ? (int) $admins[0] : 0;
if ($adminId > 0) {
    wp_set_current_user($adminId);
}
$tempPostId = wp_insert_post([
    'post_type' => 'page',
    'post_status' => 'draft',
    'post_title' => 'Oyiso Editor Temp Test Page',
    'post_content' => '<p>Temp</p>',
]);
try {
    $check(is_int($tempPostId) && $tempPostId > 0, 'Created temporary page for editor mode checks.');
    $postObj = get_post($tempPostId);
    $check(
        Oyiso_Post_Editor::resolveEffectiveMode($postObj, 'page', ['opt-editor-page' => 'oyiso']) === 'oyiso',
        'Regular page resolves to configured oyiso editor.'
    );
    $check(
        Oyiso_Post_Editor::resolveEffectiveMode($postObj, 'page', ['opt-editor-page' => 'oyiso'], 'classic') === 'classic',
        'Per-post override switches regular page to classic.'
    );

    if ($adminId > 0) {
        $oyisoActions = Oyiso_Post_Editor::addRowActions(['edit' => '<a href="#">Edit</a>'], $postObj, ['opt-editor-page' => 'oyiso']);
        $check(isset($oyisoActions['oyiso_edit_block'], $oyisoActions['oyiso_edit_classic']), 'Default oyiso mode adds block & classic quick switch links in list row actions.');
        $blockActions = Oyiso_Post_Editor::addRowActions(['edit' => '<a href="#">Edit</a>'], $postObj, ['opt-editor-page' => 'block']);
        $check(isset($blockActions['oyiso_edit_modern']), 'Default block mode adds oyiso quick switch link in list row actions.');
    }

    // Elementor builder pages must never be hijacked by oyiso editor
    update_post_meta($tempPostId, '_elementor_edit_mode', 'builder');
    $check(Oyiso_Post_Editor::isElementorPost($tempPostId) === true, 'Elementor builder meta detected.');
    $check(
        Oyiso_Post_Editor::resolveEffectiveMode($postObj, 'page', ['opt-editor-page' => 'oyiso'], 'oyiso') === 'block',
        'Elementor page bypasses oyiso editor even when override=oyiso.'
    );
    if ($adminId > 0) {
        $elActions = Oyiso_Post_Editor::addRowActions(['edit' => '<a href="#">Edit</a>'], $postObj, ['opt-editor-page' => 'oyiso']);
        $check(!isset($elActions['oyiso_edit_block'], $elActions['oyiso_edit_modern']), 'Elementor page skips editor switch row actions.');
    }
} finally {
    if (is_int($tempPostId) && $tempPostId > 0) {
        wp_delete_post($tempPostId, true);
    }
    wp_set_current_user(0);
}

// 6. Settings schema structure
$fields = Oyiso_Post_Editor::getSettingsFields(['opt-gutenberg-post' => '1']);
$check(
    count($fields) === 2
    && $fields[0]['id'] === 'opt-editor-post'
    && $fields[0]['type'] === 'tabbed'
    && ($fields[0]['value'] ?? '') === 'classic'
    && count($fields[0]['tabs']) === 3
    && $fields[1]['id'] === 'opt-editor-page'
    && !isset($fields[1]['value']),
    'Settings fields render 3-way selectable tabs and migrate legacy opt-gutenberg-post cleanly.'
);

echo "Post Editor PHP checks passed ({$checks} assertions).\n";
