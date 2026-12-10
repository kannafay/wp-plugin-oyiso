<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Variation_Swatches_Term_Meta', false)) {
    final class Oyiso_WC_Variation_Swatches_Term_Meta
    {
        public const META_COLOR = '_oyiso_swatch_color';
        public const META_COLOR_SECONDARY = '_oyiso_swatch_color_secondary';
        public const META_IMAGE = '_oyiso_swatch_image';

        public static function init(): void
        {
            if (!is_admin()) {
                return;
            }

            add_action('admin_init', [self::class, 'registerTaxonomyHooks']);
            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);
        }

        /** @return array{color: string, color_secondary: string, image_id: int, image_url: string} */
        public static function getTermMeta(int $termId, string $imageSize = 'thumbnail'): array
        {
            $color = sanitize_hex_color((string) get_term_meta($termId, self::META_COLOR, true)) ?: '';
            $colorSecondary = sanitize_hex_color((string) get_term_meta($termId, self::META_COLOR_SECONDARY, true)) ?: '';
            $imageId = absint(get_term_meta($termId, self::META_IMAGE, true));
            $imageUrl = '';
            if ($imageId > 0) {
                $imageUrl = class_exists('Oyiso_WC_Variation_Swatches_Data')
                    ? Oyiso_WC_Variation_Swatches_Data::resolveSubsizeUrl($imageId, $imageSize, true)
                    : (string) (wp_get_attachment_image_url($imageId, $imageSize) ?: wp_get_attachment_image_url($imageId, 'thumbnail') ?: '');
            }

            return [
                'color' => $color,
                'color_secondary' => $colorSecondary,
                'image_id' => $imageId,
                'image_url' => (string) $imageUrl,
            ];
        }

        public static function registerTaxonomyHooks(): void
        {
            if (!function_exists('wc_get_attribute_taxonomies')) {
                return;
            }

            foreach (wc_get_attribute_taxonomies() as $tax) {
                $taxonomy = wc_attribute_taxonomy_name($tax->attribute_name);
                add_action("{$taxonomy}_add_form_fields", [self::class, 'renderAddTermFields']);
                add_action("{$taxonomy}_edit_form_fields", [self::class, 'renderEditTermFields'], 10, 2);
                add_action("created_{$taxonomy}", [self::class, 'saveTermMeta']);
                add_action("edited_{$taxonomy}", [self::class, 'saveTermMeta']);
                add_filter("manage_edit-{$taxonomy}_columns", [self::class, 'addTermPreviewColumn']);
                add_filter("manage_{$taxonomy}_custom_column", [self::class, 'renderTermPreviewColumn'], 10, 3);
            }
        }

        public static function enqueueAdminAssets(string $hook): void
        {
            if (!in_array($hook, ['edit-tags.php', 'term.php'], true)) {
                return;
            }

            $taxonomy = isset($_GET['taxonomy']) && is_string($_GET['taxonomy']) ? sanitize_key($_GET['taxonomy']) : '';
            if (!str_starts_with($taxonomy, 'pa_')) {
                return;
            }

            wp_enqueue_media();
            $scriptPath = __DIR__ . '/assets/admin-terms.js';
            wp_enqueue_script(
                'oyiso-wc-swatch-admin-terms',
                plugins_url('assets/admin-terms.js', __FILE__),
                ['jquery'],
                is_file($scriptPath) ? (string) filemtime($scriptPath) : null,
                true
            );
        }

        public static function renderAddTermFields(): void
        {
            wp_nonce_field('oyiso_wc_swatch_term_meta', 'oyiso_wc_swatch_term_nonce');
            ?>
            <div class="form-field">
                <label for="oyiso_swatch_color">色块主色</label>
                <div style="display:flex;align-items:center;gap:8px;">
                    <input type="color" data-oyiso-color-picker="oyiso_swatch_color" value="#111827" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
                    <input type="text" name="oyiso_swatch_color" id="oyiso_swatch_color" value="" placeholder="#111827" style="width:120px;" />
                </div>
                <p class="description">颜色块模式使用；留空时自动回退为文字胶囊。</p>
            </div>
            <div class="form-field">
                <label for="oyiso_swatch_color_secondary">色块副色（可选双拼）</label>
                <div style="display:flex;align-items:center;gap:8px;">
                    <input type="color" data-oyiso-color-picker="oyiso_swatch_color_secondary" value="#e5e7eb" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
                    <input type="text" name="oyiso_swatch_color_secondary" id="oyiso_swatch_color_secondary" value="" placeholder="留空为单色" style="width:120px;" />
                </div>
                <p class="description">填写后显示对角双色块，适合双拼口味。</p>
            </div>
            <div class="form-field">
                <label for="oyiso_swatch_image">自定义属性图（可选）</label>
                <div class="oyiso-swatch-image-field" style="display:flex;align-items:center;gap:10px;">
                    <input type="hidden" name="oyiso_swatch_image" id="oyiso_swatch_image" value="" />
                    <div data-oyiso-swatch-preview style="width:44px;height:44px;border:1px solid #dcdcde;border-radius:6px;background:#f6f7f7;display:flex;align-items:center;justify-content:center;overflow:hidden;"></div>
                    <button type="button" class="button" data-oyiso-swatch-upload>选择图片</button>
                    <button type="button" class="button" data-oyiso-swatch-remove style="display:none;">移除</button>
                </div>
                <p class="description">留空时在「自动变体图」模式下直接读取对应变体封面图。</p>
            </div>
            <?php
        }

        public static function renderEditTermFields(WP_Term $term): void
        {
            $meta = self::getTermMeta((int) $term->term_id);
            wp_nonce_field('oyiso_wc_swatch_term_meta', 'oyiso_wc_swatch_term_nonce');
            ?>
            <tr class="form-field">
                <th scope="row"><label for="oyiso_swatch_color">色块主色</label></th>
                <td>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <input type="color" data-oyiso-color-picker="oyiso_swatch_color" value="<?php echo esc_attr($meta['color'] ?: '#111827'); ?>" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
                        <input type="text" name="oyiso_swatch_color" id="oyiso_swatch_color" value="<?php echo esc_attr($meta['color']); ?>" placeholder="#111827" style="width:120px;" />
                    </div>
                </td>
            </tr>
            <tr class="form-field">
                <th scope="row"><label for="oyiso_swatch_color_secondary">色块副色（可选双拼）</label></th>
                <td>
                    <div style="display:flex;align-items:center;gap:8px;">
                        <input type="color" data-oyiso-color-picker="oyiso_swatch_color_secondary" value="<?php echo esc_attr($meta['color_secondary'] ?: '#e5e7eb'); ?>" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
                        <input type="text" name="oyiso_swatch_color_secondary" id="oyiso_swatch_color_secondary" value="<?php echo esc_attr($meta['color_secondary']); ?>" placeholder="留空为单色" style="width:120px;" />
                    </div>
                </td>
            </tr>
            <tr class="form-field">
                <th scope="row"><label for="oyiso_swatch_image">自定义属性图（可选）</label></th>
                <td>
                    <div class="oyiso-swatch-image-field" style="display:flex;align-items:center;gap:10px;">
                        <input type="hidden" name="oyiso_swatch_image" id="oyiso_swatch_image" value="<?php echo esc_attr($meta['image_id'] > 0 ? (string) $meta['image_id'] : ''); ?>" />
                        <div data-oyiso-swatch-preview style="width:44px;height:44px;border:1px solid #dcdcde;border-radius:6px;background:#f6f7f7;display:flex;align-items:center;justify-content:center;overflow:hidden;">
                            <?php if ($meta['image_url'] !== ''): ?>
                                <img src="<?php echo esc_url($meta['image_url']); ?>" alt="" style="width:100%;height:100%;object-fit:cover;" />
                            <?php endif; ?>
                        </div>
                        <button type="button" class="button" data-oyiso-swatch-upload>选择图片</button>
                        <button type="button" class="button" data-oyiso-swatch-remove <?php echo $meta['image_url'] === '' ? 'style="display:none;"' : ''; ?>>移除</button>
                    </div>
                    <p class="description">留空时在「自动变体图」模式下直接读取对应变体封面图。</p>
                </td>
            </tr>
            <?php
        }

        public static function saveTermMeta(int $termId): void
        {
            if (!isset($_POST['oyiso_wc_swatch_term_nonce']) || !is_string($_POST['oyiso_wc_swatch_term_nonce'])) {
                return;
            }
            if (!wp_verify_nonce(wp_unslash($_POST['oyiso_wc_swatch_term_nonce']), 'oyiso_wc_swatch_term_meta')) {
                return;
            }
            if (!current_user_can('manage_product_terms')) {
                return;
            }

            $color = isset($_POST['oyiso_swatch_color']) && is_string($_POST['oyiso_swatch_color'])
                ? (sanitize_hex_color(trim(wp_unslash($_POST['oyiso_swatch_color']))) ?: '')
                : '';
            $colorSecondary = isset($_POST['oyiso_swatch_color_secondary']) && is_string($_POST['oyiso_swatch_color_secondary'])
                ? (sanitize_hex_color(trim(wp_unslash($_POST['oyiso_swatch_color_secondary']))) ?: '')
                : '';
            $imageId = isset($_POST['oyiso_swatch_image']) ? absint($_POST['oyiso_swatch_image']) : 0;

            if ($color !== '') {
                update_term_meta($termId, self::META_COLOR, $color);
            } else {
                delete_term_meta($termId, self::META_COLOR);
            }

            if ($colorSecondary !== '') {
                update_term_meta($termId, self::META_COLOR_SECONDARY, $colorSecondary);
            } else {
                delete_term_meta($termId, self::META_COLOR_SECONDARY);
            }

            if ($imageId > 0) {
                update_term_meta($termId, self::META_IMAGE, $imageId);
            } else {
                delete_term_meta($termId, self::META_IMAGE);
            }
        }

        /** @param array<string, string> $columns
         *  @return array<string, string>
         */
        public static function addTermPreviewColumn(array $columns): array
        {
            $next = [];
            foreach ($columns as $key => $label) {
                $next[$key] = $label;
                if ($key === 'cb') {
                    $next['oyiso_swatch_preview'] = '色块';
                }
            }
            return $next;
        }

        public static function renderTermPreviewColumn(string $content, string $column, int $termId): string
        {
            if ($column !== 'oyiso_swatch_preview') {
                return $content;
            }

            $meta = self::getTermMeta($termId);
            if ($meta['image_url'] !== '') {
                return '<span style="display:inline-block;width:28px;height:28px;border-radius:6px;overflow:hidden;border:1px solid #dcdcde;vertical-align:middle;"><img src="' . esc_url($meta['image_url']) . '" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" /></span>';
            }
            if ($meta['color'] !== '') {
                $bg = $meta['color_secondary'] !== ''
                    ? sprintf('linear-gradient(135deg, %s 50%%, %s 50%%)', $meta['color'], $meta['color_secondary'])
                    : $meta['color'];
                return '<span style="display:inline-block;width:24px;height:24px;border-radius:6px;border:1px solid rgba(0,0,0,.15);vertical-align:middle;background:' . esc_attr($bg) . ';"></span>';
            }

            return '<span style="color:#9ca3af;">—</span>';
        }
    }
}
