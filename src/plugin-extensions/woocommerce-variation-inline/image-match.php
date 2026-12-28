<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

require_once __DIR__ . '/image-matcher.php';

/**
 * @phpstan-type GalleryImage array{id: int, filename: string, url: string, preview_url?: string}
 * @phpstan-type ImageData array{id: int, filename: string, url: string, preview_url?: string, ambiguous: bool}
 * @phpstan-type PreviewRow array{id: int, label: string, value: string, separator_invalid: bool, current_image_id: int, current_image_url: string, current_image_preview_url?: string, current_gallery_ids: list<int>, candidates: list<ImageData>, suggested_image_id: int}
 * @phpstan-type PreviewData array{attribute: string, attributes: list<array{id: string, label: string}>, gallery: list<GalleryImage>, rows: list<PreviewRow>}
 * @phpstan-type Selection array{variation_id: int, image_id: int, expected_image_id: int}
 * @phpstan-type SaveResult array{variation_id: int, success: bool, message: string, image_id?: int, url?: string, gallery_ids?: list<int>, gallery_html?: string}
 */
final class Oyiso_WC_Variation_Image_Match
{
    private const OPTION = 'oyiso_wc_variation_image_match_enabled';
    private const NONCE = 'oyiso_wc_variation_image_match';
    private const PREVIEW_ACTION = 'oyiso_wc_variation_image_match_preview';
    private const APPLY_ACTION = 'oyiso_wc_variation_image_match_apply';

    public static function init(): void
    {
        if (!class_exists('WooCommerce') || !self::isEnabled()) {
            return;
        }
        add_action('admin_enqueue_scripts', [self::class, 'enqueueAssets']);
        add_action('wp_ajax_' . self::PREVIEW_ACTION, [self::class, 'ajaxPreview']);
        add_action('wp_ajax_' . self::APPLY_ACTION, [self::class, 'ajaxApply']);
    }

    public static function isEnabled(): bool
    {
        $options = get_option('oyiso', []);
        if (!is_array($options)) {
            return false;
        }
        $quickOps = $options['oyiso_wc_variation_quick_ops'] ?? [];

        return is_array($quickOps)
            && !empty($quickOps[self::OPTION]);
    }

    public static function enqueueAssets(string $hook): void
    {
        $screen = get_current_screen();
        if (!in_array($hook, ['post.php', 'post-new.php'], true) || !$screen || $screen->post_type !== 'product') {
            return;
        }
        wp_enqueue_media();
        if (class_exists('Oyiso_WC_Admin_Modals')) {
            Oyiso_WC_Admin_Modals::enqueue();
        }
        wp_enqueue_script('oyiso-variation-image-match', plugins_url('assets/image-match.js', __FILE__), ['jquery', 'media-views', 'oyiso-wc-admin-modals'], (string) filemtime(__DIR__ . '/assets/image-match.js'), true);
        wp_localize_script('oyiso-variation-image-match', 'oyisoVariationImageMatch', [
            'ajaxurl' => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce(self::NONCE),
            'preview_action' => self::PREVIEW_ACTION,
            'apply_action' => self::APPLY_ACTION,
            'hideStandaloneButton' => class_exists('Oyiso_WC_Variation_Inline') && Oyiso_WC_Variation_Inline::isEnabled(),
        ]);
    }

    /** @return list<array{id: string, label: string}> */
    private static function attributes(WC_Product_Variable $product): array
    {
        $attributes = [];
        foreach ($product->get_attributes() as $key => $definition) {
            if ($definition->get_variation()) {
                $attributes[] = ['id' => $key, 'label' => wc_attribute_label($definition->get_name(), $product)];
            }
        }

        return $attributes;
    }

    /**
     * @param list<int> $galleryIds
     * @return PreviewData|WP_Error
     */
    public static function preview(WC_Product_Variable $product, string $attribute, array $galleryIds, bool $multiFlavor = false, string $separator = ''): array|WP_Error
    {
        $separator = trim($separator);
        $customSeparator = $multiFlavor && $separator !== '';
        $attributes = self::attributes($product);
        $attribute = $attribute !== '' ? $attribute : ($attributes[0]['id'] ?? '');
        if (!in_array($attribute, array_column($attributes, 'id'), true)) {
            return new WP_Error('attribute', '请先添加用于变体的属性。');
        }
        $images = self::getImages($galleryIds);
        if ($images === []) {
            return new WP_Error('gallery', '请先选择可用的图片，再进行匹配。');
        }

        $variations = [];
        $values = [];
        $variationIds = get_posts([
            'post_parent' => $product->get_id(),
            'post_type' => 'product_variation',
            'post_status' => ['publish', 'private', 'draft'],
            'numberposts' => -1,
            'orderby' => ['menu_order' => 'ASC', 'ID' => 'ASC'],
            'fields' => 'ids',
        ]);
        foreach ($variationIds as $variationId) {
            $variation = wc_get_product($variationId);
            if (!$variation instanceof WC_Product_Variation || $variation->get_parent_id() !== $product->get_id()) {
                continue;
            }
            $variations[] = $variation;
            $value = $variation->get_attributes()[$attribute] ?? '';
            if ($value !== '') {
                $label = self::attributeValueLabel($attribute, $value);
                // A custom separator applies to the visible attribute name, not its sanitized slug.
                $values['value:' . $value] = $customSeparator ? [$label] : [$label, $value];
            }
        }
        if ($variations === []) {
            return new WP_Error('variations', '请先生成或添加变体，再进行匹配。');
        }
        $matches = Oyiso_Variation_Image_Matcher::match($values, $images, $multiFlavor, $separator);
        $rows = [];
        foreach ($variations as $variation) {
            $value = $variation->get_attributes()[$attribute] ?? '';
            $match = $matches['value:' . $value] ?? ['matches' => [], 'ambiguous' => []];
            $candidates = [];
            foreach (['matches', 'ambiguous'] as $bucket) {
                foreach ($match[$bucket] as $image) {
                    $candidates[] = [
                        'id' => $image->id,
                        'filename' => $image->filename,
                        'url' => $image->url,
                        'preview_url' => $image->previewUrl ?: $image->url,
                        'ambiguous' => $bucket === 'ambiguous',
                    ];
                }
            }
            $imageId = (int) $variation->get_image_id('edit');
            $currentGalleryIds = self::displayGalleryIds($variation);
            $label = self::attributeValueLabel($attribute, $value);
            $rows[] = [
                'id' => $variation->get_id(),
                'label' => self::variationLabel($variation, $product),
                'value' => $label,
                'separator_invalid' => $customSeparator && $value !== '' && !Oyiso_Variation_Image_Matcher::canSplitFlavors($label, $separator),
                'current_image_id' => $imageId,
                'current_image_url' => $imageId > 0 ? (wp_get_attachment_image_url($imageId, 'thumbnail') ?: '') : '',
                'current_image_preview_url' => $imageId > 0 ? (wp_get_attachment_image_url($imageId, 'medium') ?: wp_get_attachment_image_url($imageId, 'thumbnail') ?: '') : '',
                'current_gallery_ids' => $currentGalleryIds,
                'candidates' => $candidates,
                'suggested_image_id' => $match['matches'][0]->id ?? 0,
            ];
        }

        $gallery = [];
        foreach ($images as $image) {
            $gallery[] = [
                'id' => $image->id,
                'filename' => $image->filename,
                'url' => $image->url,
                'preview_url' => $image->previewUrl ?: $image->url,
            ];
        }

        return ['attribute' => $attribute, 'attributes' => $attributes, 'gallery' => $gallery, 'rows' => $rows];
    }

    /**
     * Save only the cover through WC CRUD. Other variation fields and gallery
     * images are retained; a stale preview cannot overwrite a newer cover.
     *
     * @param list<int> $galleryIds
     * @param list<Selection> $selections
     * @return list<SaveResult>|WP_Error
     */
    public static function apply(WC_Product_Variable $product, string $attribute, array $galleryIds, array $selections, bool $overwrite, bool $multiFlavor = false, string $separator = ''): array|WP_Error
    {
        if (count($selections) > 20) {
            return new WP_Error('batch', '每次最多处理 20 个变体，请分批应用。');
        }
        $preview = self::preview($product, $attribute, $galleryIds, $multiFlavor, $separator);
        if (is_wp_error($preview)) {
            return $preview;
        }
        $rows = array_column($preview['rows'], null, 'id');
        $allowedImages = array_column($preview['gallery'], 'id');
        $results = [];
        $seen = [];
        foreach ($selections as $selection) {
            $id = $selection['variation_id'];
            if (isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            $row = $rows[$id] ?? null;
            $error = '';
            if ($row === null || !current_user_can('edit_post', $id)) {
                $error = '变体不存在或没有修改权限。';
            } elseif ($row['current_image_id'] !== $selection['expected_image_id']) {
                $error = '封面已更改，请重新识别。';
            } elseif (!$overwrite && $row['current_image_id'] > 0) {
                $error = '已有封面，已跳过。';
            } elseif (!in_array($selection['image_id'], $allowedImages, true)) {
                $error = '图片不在本次选图范围内或无权使用，请重新识别。';
            }
            if ($error !== '') {
                $results[] = ['variation_id' => $id, 'success' => false, 'message' => $error];
                continue;
            }
            $variation = wc_get_product($id);
            if (!$variation instanceof WC_Product_Variation) {
                $results[] = ['variation_id' => $id, 'success' => false, 'message' => '变体不存在。'];
                continue;
            }
            try {
                $variationGalleryIds = array_map('intval', $variation->get_gallery_image_ids());
                if (in_array($selection['image_id'], $variationGalleryIds, true)) {
                    // A selected secondary image must become the primary on the next native save too.
                    $variation->set_gallery_image_ids(array_values(array_filter(
                        $variationGalleryIds, static fn (int $imageId): bool => $imageId !== $selection['image_id']
                    )));
                    if (class_exists(\Automattic\WooCommerce\Internal\VariationGallery\LegacyVariationGalleryCompatibility::class)) {
                        \Automattic\WooCommerce\Internal\VariationGallery\LegacyVariationGalleryCompatibility::mark_core_managed($variation);
                    }
                }
                $variation->set_image_id($selection['image_id']);
                $variation->save();
                $results[] = [
                    'variation_id' => $id,
                    'success' => true,
                    'message' => '封面已保存',
                    'image_id' => $selection['image_id'],
                    'url' => wp_get_attachment_image_url($selection['image_id'], 'thumbnail') ?: '',
                    'gallery_ids' => self::displayGalleryIds($variation),
                    'gallery_html' => self::galleryMarkup($id),
                ];
            } catch (Throwable $exception) {
                $results[] = ['variation_id' => $id, 'success' => false, 'message' => '保存失败，请重新识别后重试。'];
            }
        }

        return $results;
    }

    /**
     * @param list<int> $galleryIds
     * @return list<Oyiso_Variation_Image_Candidate>
     */
    private static function getImages(array $galleryIds): array
    {
        $images = [];
        foreach (array_unique($galleryIds) as $id) {
            if ($id <= 0 || !wp_attachment_is_image($id) || !current_user_can('read_post', $id)) {
                continue;
            }
            $file = get_attached_file($id, true);
            if (!is_string($file) || $file === '') {
                continue;
            }
            $thumbUrl = wp_get_attachment_image_url($id, 'thumbnail') ?: '';
            $previewUrl = wp_get_attachment_image_url($id, 'medium') ?: $thumbUrl;
            $images[] = new Oyiso_Variation_Image_Candidate($id, wp_basename($file), $thumbUrl, $previewUrl);
        }

        return $images;
    }

    private static function attributeValueLabel(string $attribute, string $value): string
    {
        if (taxonomy_exists($attribute)) {
            $term = get_term_by('slug', $value, $attribute);
            if ($term instanceof WP_Term) {
                $value = $term->name;
            }
        }

        return html_entity_decode($value, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    private static function variationLabel(WC_Product_Variation $variation, WC_Product_Variable $product): string
    {
        $labels = [];
        foreach ($variation->get_attributes() as $key => $value) {
            $labels[] = $value !== '' ? self::attributeValueLabel($key, $value) : '任意 ' . wc_attribute_label($key, $product);
        }

        return implode(' / ', $labels);
    }

    /**
     * Match the native admin gallery using the stored cover, without frontend inheritance.
     *
     * @return list<int>
     */
    private static function displayGalleryIds(WC_Product_Variation $variation): array
    {
        $ids = [];
        foreach ($variation->get_gallery_image_ids() as $id) {
            $ids[] = (int) $id;
        }
        $imageId = (int) $variation->get_image_id('edit');
        if ($imageId > 0 && !in_array($imageId, $ids, true)) {
            array_unshift($ids, $imageId);
        }
        return $ids;
    }

    private static function galleryMarkup(int $variationId): string
    {
        $post = get_post($variationId);
        if (!$post instanceof WP_Post) {
            return '';
        }
        $bufferLevel = ob_get_level();
        ob_start();
        try {
            do_action('woocommerce_variation_after_upload_image', 0, get_post_meta($variationId), $post);

            return ob_get_contents() ?: '';
        } catch (Throwable $exception) {
            // A preview hook failure must not invalidate an already saved cover.
            return '';
        } finally {
            while (ob_get_level() > $bufferLevel) {
                ob_end_clean();
            }
        }
    }

    private static function requestedProduct(): WC_Product_Variable|WP_Error
    {
        $id = absint(self::requestText('product_id'));
        if (!self::isEnabled() || !$id || !current_user_can('edit_post', $id)) {
            return new WP_Error('permission', '没有修改此产品的权限。');
        }
        $product = wc_get_product($id);

        return $product instanceof WC_Product_Variable ? $product : new WP_Error('product', '请先设置可变产品并添加变体。');
    }

    private static function requestText(string $key): string
    {
        $value = $_POST[$key] ?? '';

        return is_string($value) ? sanitize_text_field((string) wp_unslash($value)) : '';
    }

    private static function requestSeparator(): string
    {
        $value = $_POST['separator'] ?? '';

        // Used as a literal delimiter, including symbols that HTML sanitization removes.
        return is_string($value) ? trim(wp_check_invalid_utf8((string) wp_unslash($value))) : '';
    }

    /** @return list<int> */
    private static function requestGalleryIds(): array
    {
        $values = $_POST['gallery_ids'] ?? [];
        $ids = [];
        foreach (is_array($values) ? $values : [] as $value) {
            if ((is_int($value) || is_string($value)) && ctype_digit((string) $value) && (int) $value > 0) {
                $ids[] = (int) $value;
            }
        }

        return array_values(array_unique($ids));
    }

    private static function verifyNonce(): void
    {
        if (check_ajax_referer(self::NONCE, 'nonce', false) === false) {
            wp_send_json_error(['message' => '页面已过期，请刷新后重试。'], 403);
        }
    }

    private static function requestAttribute(WC_Product_Variable $product): string
    {
        $raw = isset($_POST['attribute']) && is_string($_POST['attribute']) ? trim(wp_unslash($_POST['attribute'])) : '';
        if ($raw === '') {
            return '';
        }
        $validIds = array_column(self::attributes($product), 'id');
        if (in_array($raw, $validIds, true)) {
            return $raw;
        }
        $titled = sanitize_title($raw);
        if (in_array($titled, $validIds, true)) {
            return $titled;
        }
        return $titled;
    }

    public static function ajaxPreview(): void
    {
        self::verifyNonce();
        $product = self::requestedProduct();
        if (is_wp_error($product)) {
            wp_send_json_error(['message' => $product->get_error_message()], 403);
        }
        $attribute = self::requestAttribute($product);
        $preview = self::preview($product, $attribute, self::requestGalleryIds(), self::requestText('multi_flavor') === '1', self::requestSeparator());
        if (is_wp_error($preview)) {
            $attributes = self::attributes($product);
            wp_send_json_error([
                'message' => $preview->get_error_message(),
                'attributes' => $attributes,
                'attribute' => in_array($attribute, array_column($attributes, 'id'), true) ? $attribute : ($attributes[0]['id'] ?? ''),
            ]);
        }
        wp_send_json_success($preview);
    }

    public static function ajaxApply(): void
    {
        self::verifyNonce();
        $product = self::requestedProduct();
        if (is_wp_error($product)) {
            wp_send_json_error(['message' => $product->get_error_message()], 403);
        }
        $input = json_decode(self::requestText('selections'), true);
        $selections = [];
        if (!is_array($input) || $input === [] || count($input) > 20) {
            wp_send_json_error(['message' => '请选择要应用的变体。']);
        }
        foreach ($input as $selection) {
            if (!is_array($selection) || !isset($selection['variation_id'], $selection['image_id'], $selection['expected_image_id'])
                || !is_int($selection['variation_id']) || !is_int($selection['image_id']) || !is_int($selection['expected_image_id'])
                || $selection['variation_id'] <= 0 || $selection['image_id'] <= 0 || $selection['expected_image_id'] < 0) {
                wp_send_json_error(['message' => '匹配数据无效，请重新识别。']);
            }
            $selections[] = ['variation_id' => $selection['variation_id'], 'image_id' => $selection['image_id'], 'expected_image_id' => $selection['expected_image_id']];
        }
        $results = self::apply($product, self::requestAttribute($product), self::requestGalleryIds(), $selections, self::requestText('overwrite') === '1', self::requestText('multi_flavor') === '1', self::requestSeparator());
        if (is_wp_error($results)) {
            wp_send_json_error(['message' => $results->get_error_message()]);
        }
        wp_send_json_success(['results' => $results]);
    }
}

Oyiso_WC_Variation_Image_Match::init();
