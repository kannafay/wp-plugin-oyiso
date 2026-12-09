<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Variation_Swatches_Term_Meta', false)) {
    final class Oyiso_WC_Variation_Swatches_Term_Meta
    {
        public const OPTION_ATTR_CONFIGS = 'oyiso_wc_swatch_attr_configs';
        public const META_COLOR = '_oyiso_swatch_color';
        public const META_COLOR_SECONDARY = '_oyiso_swatch_color_secondary';
        public const META_IMAGE = '_oyiso_swatch_image';

        public static function init(): void
        {
            if (!is_admin()) {
                return;
            }

            add_action('woocommerce_after_add_attribute_fields', [self::class, 'renderAddAttributeFields']);
            add_action('woocommerce_after_edit_attribute_fields', [self::class, 'renderEditAttributeFields']);
            add_action('woocommerce_attribute_added', [self::class, 'saveAttributeConfig'], 10, 2);
            add_action('woocommerce_attribute_updated', [self::class, 'saveAttributeConfig'], 10, 3);
            add_action('woocommerce_attribute_deleted', [self::class, 'deleteAttributeConfig'], 10, 3);

            add_action('admin_init', [self::class, 'registerTaxonomyHooks']);
            add_action('admin_enqueue_scripts', [self::class, 'enqueueAdminAssets']);
        }

        /** @return array<string, array{style: string, radius: string}> */
        public static function getAttributeConfigs(): array
        {
            $raw = get_option(self::OPTION_ATTR_CONFIGS, []);
            if (!is_array($raw)) {
                return [];
            }

            $clean = [];
            foreach ($raw as $taxonomy => $cfg) {
                if (!is_string($taxonomy) || $taxonomy === '' || !is_array($cfg)) {
                    continue;
                }
                $style = is_string($cfg['style'] ?? null) ? $cfg['style'] : '';
                if (!in_array($style, ['', 'auto_image', 'image_label', 'color', 'label'], true)) {
                    $style = '';
                }
                $radius = isset($cfg['radius']) && $cfg['radius'] !== '' && is_numeric($cfg['radius'])
                    ? (string) max(0, min(999, (int) $cfg['radius']))
                    : '';
                $clean[$taxonomy] = [
                    'style' => $style,
                    'radius' => $radius,
                ];
            }

            return $clean;
        }

        /** @return array{style: string, radius: string} */
        public static function getAttributeConfig(string $taxonomy): array
        {
            $configs = self::getAttributeConfigs();
            return $configs[$taxonomy] ?? ['style' => '', 'radius' => ''];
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

        /** @return array<string, string> */
        private static function styleOptions(): array
        {
            return [
                '' => '跟随全局默认',
                'auto_image' => '自动变体图',
                'image_label' => '图 + 文字',
                'color' => '颜色块',
                'label' => '文字胶囊',
            ];
        }

        public static function renderAddAttributeFields(): void
        {
            ?>
            <div class="form-field">
                <label for="oyiso_swatch_style">Oyiso 色块样式</label>
                <select name="oyiso_swatch_style" id="oyiso_swatch_style">
                    <?php foreach (self::styleOptions() as $val => $label): ?>
                        <option value="<?php echo esc_attr($val); ?>"><?php echo esc_html($label); ?></option>
                    <?php endforeach; ?>
                </select>
                <p class="description">留空则沿用「橘子猫头 → 店铺管理 → 前台展示 → 变体色块与选规格」中的全局样式。</p>
            </div>
            <div class="form-field">
                <label for="oyiso_swatch_radius">Oyiso 圆角覆盖（px）</label>
                <input name="oyiso_swatch_radius" id="oyiso_swatch_radius" type="number" min="0" max="999" step="1" placeholder="跟随全局" />
                <p class="description">可选。填 0 为直角，999 为正圆/胶囊，留空跟随全局设置。</p>
            </div>
            <?php
        }

        public static function renderEditAttributeFields(): void
        {
            $editId = isset($_GET['edit']) ? absint($_GET['edit']) : 0;
            $taxonomy = '';
            if ($editId > 0 && function_exists('wc_get_attribute')) {
                $attr = wc_get_attribute($editId);
                if ($attr && !empty($attr->slug)) {
                    $taxonomy = (string) $attr->slug;
                }
            }
            $cfg = $taxonomy !== '' ? self::getAttributeConfig($taxonomy) : ['style' => '', 'radius' => ''];
            ?>
            <tr class="form-field">
                <th scope="row"><label for="oyiso_swatch_style">Oyiso 色块样式</label></th>
                <td>
                    <select name="oyiso_swatch_style" id="oyiso_swatch_style">
                        <?php foreach (self::styleOptions() as $val => $label): ?>
                            <option value="<?php echo esc_attr($val); ?>" <?php selected($cfg['style'], $val); ?>><?php echo esc_html($label); ?></option>
                        <?php endforeach; ?>
                    </select>
                    <p class="description">覆盖全局默认样式；设为「跟随全局默认」即沿用插件设置。</p>
                </td>
            </tr>
            <tr class="form-field">
                <th scope="row"><label for="oyiso_swatch_radius">Oyiso 圆角覆盖（px）</label></th>
                <td>
                    <input name="oyiso_swatch_radius" id="oyiso_swatch_radius" type="number" min="0" max="999" step="1" value="<?php echo esc_attr($cfg['radius']); ?>" placeholder="跟随全局" />
                    <p class="description">可选。填 0 为直角，999 为正圆/胶囊，留空跟随全局设置。</p>
                </td>
            </tr>
            <?php
        }

        /** @param array<string, mixed> $data */
        public static function saveAttributeConfig(int $id, array $data, ?string $oldSlug = null): void
        {
            if (!current_user_can('manage_product_terms')) {
                return;
            }

            $attrName = isset($data['attribute_name']) && is_string($data['attribute_name']) ? $data['attribute_name'] : '';
            if ($attrName === '' && function_exists('wc_get_attribute')) {
                $attr = wc_get_attribute($id);
                $taxonomy = $attr && !empty($attr->slug) ? (string) $attr->slug : '';
            } else {
                $taxonomy = wc_attribute_taxonomy_name($attrName);
            }
            if ($taxonomy === '') {
                return;
            }

            $oldTaxonomy = is_string($oldSlug) && $oldSlug !== '' ? wc_attribute_taxonomy_name($oldSlug) : '';
            $configs = self::getAttributeConfigs();

            // Do not wipe saved swatch config when an attribute is updated programmatically outside the WP admin form.
            if (!isset($_POST['oyiso_swatch_style']) && !isset($_POST['oyiso_swatch_radius'])) {
                if ($oldTaxonomy !== '' && $oldTaxonomy !== $taxonomy && isset($configs[$oldTaxonomy])) {
                    $configs[$taxonomy] = $configs[$oldTaxonomy];
                    unset($configs[$oldTaxonomy]);
                    update_option(self::OPTION_ATTR_CONFIGS, $configs, false);
                }
                return;
            }

            $styleRaw = isset($_POST['oyiso_swatch_style']) && is_string($_POST['oyiso_swatch_style'])
                ? sanitize_key(wp_unslash($_POST['oyiso_swatch_style']))
                : '';
            if (!in_array($styleRaw, ['', 'auto_image', 'image_label', 'color', 'label'], true)) {
                $styleRaw = '';
            }

            $radiusRaw = isset($_POST['oyiso_swatch_radius']) && is_string($_POST['oyiso_swatch_radius'])
                ? trim(wp_unslash($_POST['oyiso_swatch_radius']))
                : '';
            $radius = $radiusRaw !== '' && is_numeric($radiusRaw)
                ? (string) max(0, min(999, (int) $radiusRaw))
                : '';

            if ($oldTaxonomy !== '' && $oldTaxonomy !== $taxonomy) {
                unset($configs[$oldTaxonomy]);
            }
            if ($styleRaw === '' && $radius === '') {
                unset($configs[$taxonomy]);
            } else {
                $configs[$taxonomy] = ['style' => $styleRaw, 'radius' => $radius];
            }

            update_option(self::OPTION_ATTR_CONFIGS, $configs, false);
        }

        public static function deleteAttributeConfig(int $id, string $name, string $taxonomy): void
        {
            $configs = self::getAttributeConfigs();
            if (isset($configs[$taxonomy])) {
                unset($configs[$taxonomy]);
                update_option(self::OPTION_ATTR_CONFIGS, $configs, false);
            }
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
