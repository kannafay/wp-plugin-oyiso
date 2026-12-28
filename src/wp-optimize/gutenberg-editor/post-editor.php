<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Post_Editor
{
    public const OPTION_POST = 'opt-editor-post';
    public const OPTION_PAGE = 'opt-editor-page';
    public const LEGACY_POST = 'opt-gutenberg-post';
    public const LEGACY_PAGE = 'opt-gutenberg-page';
    public const QUERY_VAR = 'oyiso_editor';
    public const OVERRIDE_FIELD = 'oyiso_editor_override';
    public const UPLOAD_ACTION = 'oyiso_post_editor_upload_image';
    public const UPLOAD_NONCE = 'oyiso_post_editor_upload';
    public const ASSET_HANDLE = 'oyiso-post-editor';
    public const SWITCHER_HANDLE = 'oyiso-editor-switcher';

    /** @var list<string> */
    public const MODES = ['block', 'classic', 'oyiso'];

    /** @var list<string> */
    public const SUPPORTED_TYPES = ['post', 'page'];

    /** @var list<string> */
    private const BASIC_BLOCKS = [
        'paragraph',
        'heading',
        'list',
        'list-item',
        'quote',
        'code',
        'preformatted',
        'separator',
        'image',
        'table',
        'freeform',
        'html',
    ];

    /** @var list<string> */
    private const ALLOWED_IMAGE_MIMES = [
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
        'image/avif',
    ];

    private static bool $activeOnCurrentScreen = false;
    private static ?WP_Post $screenPost = null;
    private static string $screenPostType = '';
    private static string $screenEffectiveMode = 'block';
    private static string $screenDefaultMode = 'block';
    private static ?string $screenOverride = null;

    public static function sanitizeMode(mixed $value, string $fallback = 'block'): string
    {
        if (!is_string($value)) {
            return $fallback;
        }
        $trimmed = trim($value);
        return in_array($trimmed, self::MODES, true) ? $trimmed : $fallback;
    }

    /** @param array<string, mixed>|null $options */
    public static function resolveModeForType(string $postType, ?array $options = null): string
    {
        if (!in_array($postType, self::SUPPORTED_TYPES, true)) {
            return 'block';
        }
        if ($options === null) {
            $saved = get_option('oyiso', []);
            $options = is_array($saved) ? $saved : [];
        }
        $optKey = $postType === 'page' ? self::OPTION_PAGE : self::OPTION_POST;
        $legacyKey = $postType === 'page' ? self::LEGACY_PAGE : self::LEGACY_POST;

        if (isset($options[$optKey]) && is_string($options[$optKey]) && in_array(trim($options[$optKey]), self::MODES, true)) {
            return trim($options[$optKey]);
        }
        if (!empty($options[$legacyKey]) && $options[$legacyKey] !== '0' && $options[$legacyKey] !== 'false') {
            return 'classic';
        }
        return 'block';
    }

    public static function isElementorPost(int $postId): bool
    {
        if ($postId <= 0) {
            return false;
        }
        return get_post_meta($postId, '_elementor_edit_mode', true) === 'builder';
    }

    public static function getQueryOverride(): ?string
    {
        $raw = null;
        if (isset($_GET[self::QUERY_VAR]) && is_string($_GET[self::QUERY_VAR])) {
            $raw = trim($_GET[self::QUERY_VAR]);
        } elseif (isset($_POST[self::OVERRIDE_FIELD]) && is_string($_POST[self::OVERRIDE_FIELD])) {
            $raw = trim($_POST[self::OVERRIDE_FIELD]);
        }
        if ($raw === null || !in_array($raw, self::MODES, true)) {
            return null;
        }
        return $raw;
    }

    /** @param array<string, mixed>|null $options */
    public static function resolveEffectiveMode(WP_Post|int|null $post, string $postType, ?array $options = null, ?string $override = null): string
    {
        if (!in_array($postType, self::SUPPORTED_TYPES, true)) {
            return 'block';
        }
        $postId = $post instanceof WP_Post ? (int) $post->ID : (int) ($post ?? 0);
        if ($postId > 0 && self::isElementorPost($postId)) {
            return 'block';
        }
        $requested = $override ?? self::getQueryOverride();
        if ($requested !== null && in_array($requested, self::MODES, true)) {
            return $requested;
        }
        return self::resolveModeForType($postType, $options);
    }

    public static function detectComplexGutenbergBlocks(string $content): bool
    {
        if ($content === '' || !str_contains($content, '<!-- wp:')) {
            return false;
        }
        if (!preg_match_all('/<!--\s+wp:([a-z0-9_-]+(?:\/[a-z0-9_-]+)?)\b/i', $content, $matches)) {
            return false;
        }
        foreach ($matches[1] as $blockName) {
            $name = strtolower($blockName);
            if (str_starts_with($name, 'core/')) {
                $name = substr($name, 5);
            }
            if (!in_array($name, self::BASIC_BLOCKS, true)) {
                return true;
            }
        }
        return false;
    }

    /** @param array<string, mixed> $options */
    public static function getSettingsFields(array $options): array
    {
        $postMode = self::resolveModeForType('post', $options);
        $pageMode = self::resolveModeForType('page', $options);

        $buildTabs = static fn(): array => [
            [
                'value' => 'block',
                'title' => '区块编辑器',
                'desc' => '保留 WordPress 原生古腾堡区块编辑器。',
                'fields' => [],
            ],
            [
                'value' => 'classic',
                'title' => '经典编辑器',
                'desc' => '停用区块编辑器，使用 WordPress 经典 TinyMCE 编辑器。',
                'fields' => [],
            ],
            [
                'value' => 'oyiso',
                'title' => '橘子猫头编辑器',
                'desc' => '无缝替换正文编辑区为现代块级富文本（支持 / 快捷插入、Markdown 语法、媒体库插图、表格、代码块与 HTML 源码），保留所有原生侧栏与 Meta Box，自动跳过 Elementor 页面。',
                'fields' => [],
            ],
        ];

        $postField = [
            'id' => self::OPTION_POST,
            'type' => 'tabbed',
            'title' => '文章编辑器',
            'default' => 'block',
            'sanitize' => [self::class, 'sanitizeMode'],
            'tabs' => $buildTabs(),
        ];
        if (!array_key_exists(self::OPTION_POST, $options) && $postMode !== 'block') {
            $postField['value'] = $postMode;
        }

        $pageField = [
            'id' => self::OPTION_PAGE,
            'type' => 'tabbed',
            'title' => '页面编辑器',
            'default' => 'block',
            'sanitize' => [self::class, 'sanitizeMode'],
            'tabs' => $buildTabs(),
        ];
        if (!array_key_exists(self::OPTION_PAGE, $options) && $pageMode !== 'block') {
            $pageField['value'] = $pageMode;
        }

        return [$postField, $pageField];
    }

    /** @param array<string, mixed> $options */
    public static function register(array $options): void
    {
        add_filter('pre_update_option_oyiso', [self::class, 'syncLegacyOptions'], 10, 2);

        // Keep Gutenberg toggle filters aware of both configured modes and per-post overrides
        add_filter('use_block_editor_for_post_type', static function (mixed $use, mixed $postType) use ($options): bool {
            $fallback = (bool) $use;
            if (!is_string($postType) || !in_array($postType, self::SUPPORTED_TYPES, true)) {
                return $fallback;
            }
            $override = self::getQueryOverride();
            if ($override !== null) {
                return $override === 'block';
            }
            return self::resolveModeForType($postType, $options) === 'block';
        }, 20, 2);

        add_filter('use_block_editor_for_post', static function (mixed $use, mixed $post) use ($options): bool {
            $fallback = (bool) $use;
            if (!$post instanceof WP_Post || !in_array($post->post_type, self::SUPPORTED_TYPES, true)) {
                return $fallback;
            }
            if (self::isElementorPost((int) $post->ID)) {
                return $fallback;
            }
            $mode = self::resolveEffectiveMode($post, $post->post_type, $options);
            return $mode === 'block';
        }, 20, 2);

        // Only dequeue classic block CSS on classic themes and non-WC block screens
        $postMode = self::resolveModeForType('post', $options);
        $pageMode = self::resolveModeForType('page', $options);
        if ($postMode !== 'block' && $pageMode !== 'block') {
            add_action('wp_enqueue_scripts', static function (): void {
                if (function_exists('wp_is_block_theme') && wp_is_block_theme()) {
                    return;
                }
                wp_dequeue_style('wp-block-library');
                wp_dequeue_style('wp-block-library-theme');
                $isWcInteractivePage = (function_exists('is_cart') && is_cart())
                    || (function_exists('is_checkout') && is_checkout())
                    || (function_exists('is_account_page') && is_account_page());
                if (!$isWcInteractivePage) {
                    wp_dequeue_style('wc-block-style');
                }
            }, 100);
        }

        // Admin edit-screen integration, row actions, redirect preservation, and image upload AJAX
        add_action('wp_ajax_' . self::UPLOAD_ACTION, [self::class, 'ajaxUploadImage']);

        if (!is_admin()) {
            return;
        }

        add_action('current_screen', static function (mixed $screen) use ($options): void {
            if ($screen instanceof WP_Screen) {
                self::bootEditScreen($screen, $options);
            }
        });
        add_filter('redirect_post_location', [self::class, 'preserveOverrideOnRedirect'], 10, 2);
        add_filter('post_row_actions', static function (mixed $actions, mixed $post) use ($options): mixed {
            if (!is_array($actions) || !$post instanceof WP_Post) {
                return $actions;
            }
            return self::addRowActions($actions, $post, $options);
        }, 15, 2);
        add_filter('page_row_actions', static function (mixed $actions, mixed $post) use ($options): mixed {
            if (!is_array($actions) || !$post instanceof WP_Post) {
                return $actions;
            }
            return self::addRowActions($actions, $post, $options);
        }, 15, 2);
    }

    /**
     * Keep legacy opt-gutenberg-{post|page} and new opt-editor-{post|page} in sync on option save.
     *
     * @param mixed $newValue
     * @param mixed $oldValue
     * @return mixed
     */
    public static function syncLegacyOptions(mixed $newValue, mixed $oldValue): mixed
    {
        if (!is_array($newValue)) {
            return $newValue;
        }
        $old = is_array($oldValue) ? $oldValue : [];

        $pairs = [
            [self::OPTION_POST, self::LEGACY_POST],
            [self::OPTION_PAGE, self::LEGACY_PAGE],
        ];
        foreach ($pairs as [$modeKey, $legacyKey]) {
            $hasNewMode = array_key_exists($modeKey, $newValue);
            $hasNewLegacy = array_key_exists($legacyKey, $newValue);

            $oldMode = is_string($old[$modeKey] ?? null) ? trim($old[$modeKey]) : null;
            $newMode = $hasNewMode ? self::sanitizeMode($newValue[$modeKey], 'block') : null;
            $oldLegacy = !empty($old[$legacyKey]) && $old[$legacyKey] !== '0' && $old[$legacyKey] !== 'false';
            $newLegacy = $hasNewLegacy && !empty($newValue[$legacyKey]) && $newValue[$legacyKey] !== '0' && $newValue[$legacyKey] !== 'false';

            if ($hasNewMode && (!$hasNewLegacy || $newMode !== $oldMode)) {
                $newValue[$modeKey] = $newMode;
                $newValue[$legacyKey] = $newMode === 'block' ? '0' : '1';
            } elseif ($hasNewLegacy && $newLegacy !== $oldLegacy) {
                $newValue[$modeKey] = $newLegacy ? 'classic' : 'block';
                $newValue[$legacyKey] = $newLegacy ? '1' : '0';
            } elseif ($hasNewMode) {
                $newValue[$modeKey] = $newMode;
            }
        }

        return $newValue;
    }

    /** @param array<string, mixed> $options */
    private static function bootEditScreen(WP_Screen $screen, array $options): void
    {
        if ($screen->base !== 'post' || !in_array($screen->post_type, self::SUPPORTED_TYPES, true)) {
            return;
        }

        $postId = isset($_GET['post']) && is_numeric($_GET['post']) ? (int) $_GET['post'] : 0;
        $post = $postId > 0 ? get_post($postId) : null;
        if ($post instanceof WP_Post && self::isElementorPost((int) $post->ID)) {
            return;
        }

        $defaultMode = self::resolveModeForType($screen->post_type, $options);
        $override = self::getQueryOverride();
        $effectiveMode = self::resolveEffectiveMode($post, $screen->post_type, $options, $override);

        self::$screenPost = $post instanceof WP_Post ? $post : null;
        self::$screenPostType = $screen->post_type;
        self::$screenDefaultMode = $defaultMode;
        self::$screenOverride = $override;
        self::$screenEffectiveMode = $effectiveMode;
        self::$activeOnCurrentScreen = ($effectiveMode === 'oyiso');

        add_action('edit_form_after_title', [self::class, 'renderAfterTitle']);
        add_action('post_submitbox_misc_actions', [self::class, 'renderSubmitBoxSwitcher']);

        if (!self::$activeOnCurrentScreen) {
            if (self::$screenEffectiveMode === 'block') {
                add_action('enqueue_block_editor_assets', [self::class, 'enqueueBlockEditorSwitcher'], 25);
            } elseif (self::$screenEffectiveMode === 'classic') {
                add_action('media_buttons', [self::class, 'renderClassicMediaSwitcher'], 20);
                add_action('admin_enqueue_scripts', [self::class, 'enqueueClassicSwitcherAssets'], 25);
            }
            return;
        }

        // Disable TinyMCE/quicktags ONLY for the main #content editor so third-party metabox WYSIWYG fields stay intact.
        add_filter('wp_editor_settings', static function (mixed $settings, mixed $editorId): mixed {
            if (!is_array($settings) || $editorId !== 'content') {
                return $settings;
            }
            $settings['tinymce'] = false;
            $settings['quicktags'] = false;
            $settings['media_buttons'] = false;
            // When user_can_richedit() is true, format_to_edit() skips esc_textarea() expecting TinyMCE's
            // format_for_editor filter inside _WP_Editors::editor(). Re-apply one-shot HTML escaping so
            // <textarea id="content"> never outputs unescaped post_content that corrupts code blocks/entities.
            if (function_exists('user_can_richedit') && user_can_richedit() && function_exists('format_for_editor')) {
                $escapeOnce = null;
                $escapeOnce = static function (mixed $content) use (&$escapeOnce): string {
                    if ($escapeOnce !== null) {
                        remove_filter('the_editor_content', $escapeOnce, 10);
                    }
                    return format_for_editor(is_string($content) ? $content : '', 'html');
                };
                add_filter('the_editor_content', $escapeOnce, 10, 1);
            }
            return $settings;
        }, 99, 2);
        add_filter('admin_body_class', static function (mixed $classes): string {
            return (is_string($classes) ? $classes : '') . ' oyiso-post-editor-active';
        });
        add_action('admin_enqueue_scripts', [self::class, 'enqueueEditorAssets'], 25);
    }

    public static function renderAfterTitle(mixed $post): void
    {
        if (!$post instanceof WP_Post || !in_array($post->post_type, self::SUPPORTED_TYPES, true)) {
            return;
        }
        if (self::$screenOverride !== null) {
            printf(
                '<input type="hidden" name="%s" value="%s" />',
                esc_attr(self::OVERRIDE_FIELD),
                esc_attr(self::$screenOverride)
            );
        }
        if (!self::$activeOnCurrentScreen) {
            return;
        }
        echo '<div id="oyiso-post-editor-root" class="oyiso-post-editor-host" data-oyiso-post-editor-host=""></div>';
    }

    public static function renderSubmitBoxSwitcher(WP_Post $post): void
    {
        if (!in_array($post->post_type, self::SUPPORTED_TYPES, true) || self::isElementorPost((int) $post->ID)) {
            return;
        }
        $targetPostId = $post->post_status !== 'auto-draft' ? (int) $post->ID : 0;
        $urls = self::buildSwitchUrls($targetPostId, $post->post_type);
        $baseUrl = $targetPostId > 0
            ? admin_url('post.php?post=' . $targetPostId . '&action=edit')
            : ($post->post_type === 'page' ? admin_url('post-new.php?post_type=page') : admin_url('post-new.php'));
        $labels = [
            'block' => '区块',
            'classic' => '经典',
            'oyiso' => '橘子猫头',
        ];
        $currentLabel = $labels[self::$screenEffectiveMode] ?? '经典';
        $others = [];
        foreach (['oyiso', 'block', 'classic'] as $mode) {
            if ($mode === self::$screenEffectiveMode) {
                continue;
            }
            $href = $mode === self::$screenDefaultMode ? $baseUrl : $urls[$mode];
            $others[] = sprintf(
                '<a href="%s" class="oyiso-editor-switch-link" style="white-space:nowrap;">%s</a>',
                esc_url($href),
                esc_html($labels[$mode])
            );
        }
        echo '<div class="misc-pub-section oyiso-editor-pub-switcher">';
        echo '<span class="dashicons dashicons-edit" style="color:#8c8f94;margin-right:4px;font-size:17px;vertical-align:text-bottom;" aria-hidden="true"></span>';
        echo '编辑器：<strong>' . esc_html($currentLabel) . '</strong>';
        if ($others !== []) {
            echo ' <span class="oyiso-editor-switch-sep" style="color:#8c8f94;white-space:nowrap;">· 切至 ' . implode(' / ', $others) . '</span>';
        }
        echo '</div>';
    }

    public static function renderClassicMediaSwitcher(string $editorId = ''): void
    {
        if ($editorId !== 'content' || self::$screenEffectiveMode !== 'classic') {
            return;
        }
        $post = self::$screenPost;
        $postId = ($post instanceof WP_Post && $post->post_status !== 'auto-draft') ? (int) $post->ID : 0;
        $postType = self::$screenPostType ?: 'post';
        $isOverride = self::$screenOverride !== null && self::$screenEffectiveMode !== self::$screenDefaultMode;

        $shortLabels = [
            'oyiso' => '橘子猫头',
            'block' => '区块',
            'classic' => '经典',
        ];
        $fullLabels = [
            'oyiso' => '橘子猫头编辑器',
            'block' => '区块编辑器',
            'classic' => '经典编辑器',
        ];

        $iconSwitch = '<svg class="oyiso-es-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
        $iconChevron = '<svg class="oyiso-es-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

        echo '<div class="oyiso-es-wrap oyiso-es-wrap--classic" data-oyiso-editor-switcher="classic">';
        if ($isOverride && self::$screenDefaultMode !== 'classic') {
            $returnMode = self::$screenDefaultMode;
            $returnUrl = $postId > 0
                ? admin_url('post.php?post=' . $postId . '&action=edit')
                : ($postType === 'page' ? admin_url('post-new.php?post_type=page') : admin_url('post-new.php'));
            $returnShort = $shortLabels[$returnMode] ?? $returnMode;
            $returnFull = $fullLabels[$returnMode] ?? $returnMode;
            echo '<div class="oyiso-es-split">';
            printf(
                '<a href="%s" class="oyiso-es-btn oyiso-es-btn--return" data-oyiso-switch-mode="%s" aria-label="%s">%s<span class="oyiso-es-label">切回%s</span></a>',
                esc_url($returnUrl),
                esc_attr($returnMode),
                esc_attr('切回' . $returnFull),
                $iconSwitch,
                esc_html($returnShort)
            );
            printf(
                '<button type="button" class="oyiso-es-caret" data-oyiso-es-menu-trigger="1" data-include-default="0" aria-label="更多编辑器选项" aria-haspopup="menu" aria-expanded="false">%s</button>',
                $iconChevron
            );
            echo '</div>';
        } else {
            printf(
                '<button type="button" class="oyiso-es-btn oyiso-es-btn--trigger" data-oyiso-es-menu-trigger="1" data-include-default="1" aria-label="切换编辑器" aria-haspopup="menu" aria-expanded="false">%s<span class="oyiso-es-label">切换编辑器</span>%s</button>',
                $iconSwitch,
                $iconChevron
            );
        }
        echo '</div>';
    }

    /** @return array<string, mixed> */
    public static function buildSwitcherPayload(): array
    {
        $post = self::$screenPost;
        $postId = ($post instanceof WP_Post && $post->post_status !== 'auto-draft') ? (int) $post->ID : 0;
        $postType = self::$screenPostType ?: 'post';

        return [
            'postId' => $postId,
            'postType' => $postType,
            'effectiveMode' => self::$screenEffectiveMode,
            'defaultMode' => self::$screenDefaultMode,
            'isOverride' => self::$screenOverride !== null && self::$screenEffectiveMode !== self::$screenDefaultMode,
            'adminPostUrl' => admin_url('post.php'),
            'adminNewUrl' => admin_url('post-new.php'),
            'switchUrls' => self::buildSwitchUrls($postId, $postType),
            'settingsUrl' => function_exists('oyiso_get_settings_page_url')
                ? oyiso_get_settings_page_url() . '#tab=wp-optimize/gutenberg-editor'
                : admin_url('plugins.php?page=oyiso#tab=wp-optimize/gutenberg-editor'),
        ];
    }

    public static function enqueueBlockEditorSwitcher(): void
    {
        if (self::$screenEffectiveMode !== 'block') {
            return;
        }
        self::enqueueSwitcherAssets(['wp-plugins', 'wp-element']);
    }

    public static function enqueueClassicSwitcherAssets(): void
    {
        if (self::$screenEffectiveMode !== 'classic') {
            return;
        }
        self::enqueueSwitcherAssets([]);
    }

    /** @param list<string> $deps */
    private static function enqueueSwitcherAssets(array $deps): void
    {
        $baseDir = __DIR__ . '/assets/';
        $baseUrl = plugin_dir_url(__FILE__) . 'assets/';
        $cssVer = file_exists($baseDir . 'editor-switcher.css') ? (string) filemtime($baseDir . 'editor-switcher.css') : '2.0.0';
        $jsVer = file_exists($baseDir . 'editor-switcher.js') ? (string) filemtime($baseDir . 'editor-switcher.js') : '2.0.0';

        wp_enqueue_style(self::SWITCHER_HANDLE, $baseUrl . 'editor-switcher.css', [], $cssVer);
        wp_enqueue_script(self::SWITCHER_HANDLE, $baseUrl . 'editor-switcher.js', $deps, $jsVer, true);
        wp_localize_script(self::SWITCHER_HANDLE, 'oyisoEditorSwitcher', self::buildSwitcherPayload());
    }

    /** @return array<string, string> */
    public static function buildSwitchUrls(int $postId, string $postType): array
    {
        if ($postId > 0) {
            $base = admin_url('post.php?post=' . $postId . '&action=edit');
        } else {
            $base = $postType === 'page'
                ? admin_url('post-new.php?post_type=page')
                : admin_url('post-new.php');
        }
        return [
            'block' => add_query_arg(self::QUERY_VAR, 'block', $base),
            'classic' => add_query_arg(self::QUERY_VAR, 'classic', $base),
            'oyiso' => add_query_arg(self::QUERY_VAR, 'oyiso', $base),
        ];
    }

    public static function preserveOverrideOnRedirect(mixed $location, mixed $postId = 0): mixed
    {
        if (!is_string($location) || empty($_POST[self::OVERRIDE_FIELD]) || !is_string($_POST[self::OVERRIDE_FIELD])) {
            return $location;
        }
        $override = trim($_POST[self::OVERRIDE_FIELD]);
        if (!in_array($override, self::MODES, true)) {
            return $location;
        }
        return add_query_arg(self::QUERY_VAR, $override, $location);
    }

    /**
     * @param array<string, string> $actions
     * @param array<string, mixed> $options
     * @return array<string, string>
     */
    public static function addRowActions(array $actions, WP_Post $post, array $options): array
    {
        if (!in_array($post->post_type, self::SUPPORTED_TYPES, true) || $post->post_status === 'trash') {
            return $actions;
        }
        if (!current_user_can('edit_post', $post->ID) || self::isElementorPost((int) $post->ID)) {
            return $actions;
        }

        $defaultMode = self::resolveModeForType($post->post_type, $options);
        $urls = self::buildSwitchUrls((int) $post->ID, $post->post_type);
        $added = [];
        if ($defaultMode === 'oyiso') {
            $added['oyiso_edit_block'] = sprintf('<a href="%s">区块编辑</a>', esc_url($urls['block']));
            $added['oyiso_edit_classic'] = sprintf('<a href="%s">经典编辑</a>', esc_url($urls['classic']));
        } else {
            $added['oyiso_edit_modern'] = sprintf('<a href="%s">橘子猫头编辑</a>', esc_url($urls['oyiso']));
        }

        if (isset($actions['edit'])) {
            $result = [];
            foreach ($actions as $key => $html) {
                $result[$key] = $html;
                if ($key === 'edit') {
                    $result = array_merge($result, $added);
                }
            }
            return $result;
        }

        return array_merge($added, $actions);
    }

    public static function enqueueEditorAssets(): void
    {
        if (!self::$activeOnCurrentScreen) {
            return;
        }

        wp_enqueue_media();

        $baseDir = __DIR__ . '/assets/';
        $baseUrl = plugin_dir_url(__FILE__) . 'assets/';
        $assetFile = $baseDir . 'post-editor.asset.php';
        $asset = file_exists($assetFile) ? (array) require $assetFile : [];
        $deps = isset($asset['dependencies']) && is_array($asset['dependencies'])
            ? $asset['dependencies']
            : ['wp-element'];
        $ver = is_string($asset['version'] ?? null)
            ? $asset['version']
            : (file_exists($baseDir . 'post-editor.js') ? (string) filemtime($baseDir . 'post-editor.js') : '2.0.0');
        $cssVer = file_exists($baseDir . 'post-editor.css') ? (string) filemtime($baseDir . 'post-editor.css') : '2.0.0';

        $osCssFile = dirname(__DIR__, 2) . '/admin/assets/overlayscrollbars.min.css';
        $styleDeps = [];
        if (file_exists($osCssFile)) {
            wp_enqueue_style(
                'oyiso-overlayscrollbars',
                plugins_url('../../admin/assets/overlayscrollbars.min.css', __FILE__),
                [],
                (string) filemtime($osCssFile)
            );
            $styleDeps[] = 'oyiso-overlayscrollbars';
        }

        wp_enqueue_style(self::ASSET_HANDLE, $baseUrl . 'post-editor.css', $styleDeps, $cssVer);
        wp_enqueue_script(self::ASSET_HANDLE, $baseUrl . 'post-editor.js', $deps, $ver, true);

        $productCardsEnabled = class_exists('WooCommerce')
            && class_exists('Oyiso_WC_Post_Product_Cards')
            && Oyiso_WC_Post_Product_Cards::isEnabled();
        $ppcPayload = ['enabled' => false];
        if ($productCardsEnabled) {
            Oyiso_WC_Post_Product_Cards::enqueuePreviewStylesheet();
            $ppcSettings = Oyiso_WC_Post_Product_Cards::getSettings();
            $ppcAccentData = Oyiso_WC_Post_Product_Cards::accentWidgetData();
            $ppcPayload = [
                'enabled' => true,
                'previewAction' => Oyiso_WC_Post_Product_Cards::AJAX_PREVIEW_ACTION,
                'previewNonce' => wp_create_nonce(Oyiso_WC_Post_Product_Cards::AJAX_PREVIEW_NONCE),
                'defaults' => [
                    'template' => (string) $ppcSettings['template'],
                    'theme' => (string) $ppcSettings['theme'],
                    'accent' => (string) $ppcSettings['accent'],
                ],
                'templates' => Oyiso_WC_Post_Product_Cards::getTemplateDefinitions(),
                'accentPresets' => is_array($ppcAccentData['presets'] ?? null) ? $ppcAccentData['presets'] : [],
                'settingsUrl' => function_exists('oyiso_get_settings_page_url')
                    ? oyiso_get_settings_page_url() . '#tab=shop/storefront-display'
                    : admin_url('plugins.php?page=oyiso#tab=shop/storefront-display'),
            ];
        }

        $post = self::$screenPost;
        $postId = $post instanceof WP_Post ? (int) $post->ID : 0;
        $content = $post instanceof WP_Post ? (string) $post->post_content : '';
        $postType = self::$screenPostType ?: 'post';

        wp_localize_script(self::ASSET_HANDLE, 'oyisoPostEditor', [
            'postId' => $postId,
            'postType' => $postType,
            'effectiveMode' => self::$screenEffectiveMode,
            'defaultMode' => self::$screenDefaultMode,
            'isOverride' => self::$screenOverride !== null && self::$screenEffectiveMode !== self::$screenDefaultMode,
            'hasComplexBlocks' => self::detectComplexGutenbergBlocks($content),
            'canUpload' => current_user_can('upload_files'),
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'adminPostUrl' => admin_url('post.php'),
            'adminNewUrl' => admin_url('post-new.php'),
            'uploadAction' => self::UPLOAD_ACTION,
            'uploadNonce' => wp_create_nonce(self::UPLOAD_NONCE),
            'switchUrls' => self::buildSwitchUrls($postId, $postType),
            'settingsUrl' => function_exists('oyiso_get_settings_page_url')
                ? oyiso_get_settings_page_url() . '#tab=wp-optimize/gutenberg-editor'
                : admin_url('plugins.php?page=oyiso#tab=wp-optimize/gutenberg-editor'),
            'productCards' => $ppcPayload,
        ]);
    }

    public static function ajaxUploadImage(): void
    {
        check_ajax_referer(self::UPLOAD_NONCE, 'nonce');

        if (!current_user_can('upload_files')) {
            wp_send_json_error(['message' => '当前账号没有上传媒体的权限。'], 403);
        }

        $postId = isset($_POST['post_id']) && is_numeric($_POST['post_id']) ? (int) $_POST['post_id'] : 0;
        if ($postId > 0 && !current_user_can('edit_post', $postId)) {
            wp_send_json_error(['message' => '无权编辑此内容。'], 403);
        }

        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            wp_send_json_error(['message' => '未收到上传的图片文件。'], 400);
        }

        $file = $_FILES['file'];
        $tmpName = is_string($file['tmp_name'] ?? null) ? $file['tmp_name'] : '';
        $fileName = is_string($file['name'] ?? null) ? sanitize_file_name($file['name']) : 'image.png';

        if ($tmpName === '' || !is_uploaded_file($tmpName)) {
            wp_send_json_error(['message' => '无效的上传文件。'], 400);
        }

        $allowedMimes = [
            'jpg|jpeg|jpe' => 'image/jpeg',
            'png' => 'image/png',
            'gif' => 'image/gif',
            'webp' => 'image/webp',
            'avif' => 'image/avif',
        ];
        $checked = wp_check_filetype_and_ext($tmpName, $fileName, $allowedMimes);
        $mime = is_string($checked['type'] ?? null) ? $checked['type'] : '';
        $imageInfo = @getimagesize($tmpName);
        $detectedMime = is_array($imageInfo) && is_string($imageInfo['mime'] ?? null) ? $imageInfo['mime'] : '';
        $finalMime = $detectedMime !== '' ? $detectedMime : $mime;

        if ($mime === '' || !in_array($finalMime, self::ALLOWED_IMAGE_MIMES, true)) {
            wp_send_json_error(['message' => '仅支持 JPG、PNG、GIF、WebP 或 AVIF 图片格式。'], 400);
        }

        if (!function_exists('wp_handle_upload')) {
            require_once ABSPATH . 'wp-admin/includes/file.php';
        }
        if (!function_exists('wp_generate_attachment_metadata')) {
            require_once ABSPATH . 'wp-admin/includes/image.php';
        }

        $uploaded = wp_handle_upload($file, [
            'test_form' => false,
            'mimes' => $allowedMimes,
        ]);
        if (!is_array($uploaded) || isset($uploaded['error'])) {
            wp_send_json_error([
                'message' => is_string($uploaded['error'] ?? null) ? $uploaded['error'] : '图片上传失败。',
            ], 500);
        }

        $attachment = [
            'post_mime_type' => $uploaded['type'] ?? $finalMime,
            'post_title' => preg_replace('/\.[^.]+$/', '', basename((string) $uploaded['file'])) ?: 'image',
            'post_content' => '',
            'post_status' => 'inherit',
        ];
        $attachId = wp_insert_attachment($attachment, (string) $uploaded['file'], $postId);
        if (is_wp_error($attachId) || !$attachId) {
            wp_send_json_error(['message' => '创建媒体附件记录失败。'], 500);
        }

        $metadata = wp_generate_attachment_metadata((int) $attachId, (string) $uploaded['file']);
        if (is_array($metadata)) {
            wp_update_attachment_metadata((int) $attachId, $metadata);
        }

        wp_send_json_success([
            'id' => (int) $attachId,
            'url' => (string) ($uploaded['url'] ?? wp_get_attachment_url((int) $attachId)),
            'alt' => '',
            'width' => is_array($imageInfo) ? (int) ($imageInfo[0] ?? 0) : 0,
            'height' => is_array($imageInfo) ? (int) ($imageInfo[1] ?? 0) : 0,
        ]);
    }
}
