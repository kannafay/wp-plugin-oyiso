<?php

defined('ABSPATH') || exit;

if (!class_exists('Oyiso_WC_Quick_Attributes')) {
    final class Oyiso_WC_Quick_Attributes
    {
        private const OPTION_ENABLED = 'oyiso_wc_quick_attributes_enabled';
        private const OPTION_QUICK_OPS = 'oyiso_wc_variation_quick_ops';
        private const AJAX_ACTION = 'oyiso_wc_quick_attributes';
        private const AJAX_PREVIEW_ACTION = 'oyiso_wc_quick_attributes_preview';
        private const AJAX_GET_TERMS_ACTION = 'oyiso_wc_quick_attributes_get_terms';

        public static function init(): void
        {
            if (!class_exists('WooCommerce') || !self::isEnabled()) {
                return;
            }

            add_action('woocommerce_product_option_terms', [__CLASS__, 'renderButton'], 10, 3);
            add_action('admin_enqueue_scripts', [__CLASS__, 'enqueueAssets']);
            add_action('wp_ajax_' . self::AJAX_ACTION, [__CLASS__, 'ajaxAddTerms']);
            add_action('wp_ajax_' . self::AJAX_PREVIEW_ACTION, [__CLASS__, 'ajaxPreview']);
            add_action('wp_ajax_' . self::AJAX_GET_TERMS_ACTION, [__CLASS__, 'ajaxGetTerms']);
        }

        public static function isEnabled(): bool
        {
            $options = get_option('oyiso', []);
            $quick_ops = $options[self::OPTION_QUICK_OPS] ?? [];

            return is_array($quick_ops) && !empty($quick_ops[self::OPTION_ENABLED]);
        }

        public static function renderButton($attribute_taxonomy, int $i, $attribute): void
        {
            $label = function_exists('wc_attribute_label') ? wc_attribute_label($attribute->get_taxonomy()) : $attribute->get_taxonomy();
            echo ' <button type="button" class="button oyiso-qa-btn" data-idx="' . esc_attr($i) . '" data-taxonomy="' . esc_attr($attribute->get_taxonomy()) . '" data-label="' . esc_attr($label) . '">快速添加</button>';
        }

        public static function enqueueAssets(string $hook): void
        {
            if (!in_array($hook, ['post.php', 'post-new.php'], true)) {
                return;
            }

            $screen = get_current_screen();
            if (!$screen || $screen->post_type !== 'product') {
                return;
            }

            if (class_exists('Oyiso_WC_Admin_Modals')) {
                Oyiso_WC_Admin_Modals::enqueue();
            }

            wp_enqueue_script(
                'oyiso-wc-quick-attributes',
                plugins_url('assets/quick-attributes.js', __FILE__),
                ['jquery', 'select2', 'oyiso-wc-admin-modals'],
                (string) filemtime(__DIR__ . '/assets/quick-attributes.js'),
                true
            );

            wp_localize_script('oyiso-wc-quick-attributes', 'oyisoQAConfig', [
                'nonce' => wp_create_nonce(self::AJAX_ACTION),
                'ajaxurl' => admin_url('admin-ajax.php'),
                'action' => self::AJAX_ACTION,
                'previewAction' => self::AJAX_PREVIEW_ACTION,
                'getTermsAction' => self::AJAX_GET_TERMS_ACTION,
            ]);
        }

        public static function ajaxAddTerms(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $taxonomy = isset($_POST['taxonomy']) ? sanitize_text_field(wp_unslash($_POST['taxonomy'])) : '';
            $raw = isset($_POST['values']) ? sanitize_textarea_field(wp_unslash($_POST['values'])) : '';

            if (!$taxonomy || !$raw) {
                wp_send_json_error(['message' => '参数不完整']);
            }

            if (!self::isAllowedAttributeTaxonomy($taxonomy)) {
                wp_send_json_error(['message' => '属性分类法不存在']);
            }

            $taxonomy_object = get_taxonomy($taxonomy);
            $manage_capability = $taxonomy_object->cap->manage_terms ?? '';
            if (!is_string($manage_capability) || $manage_capability === '' || !current_user_can($manage_capability)) {
                wp_send_json_error(['message' => '没有管理此属性值的权限。'], 403);
            }

            $names = self::parseValues($raw);
            if (empty($names)) {
                wp_send_json_error(['message' => '未解析到有效的属性值']);
            }

            $result = self::syncTerms($taxonomy, $names);
            wp_send_json_success($result);
        }

        public static function ajaxPreview(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $taxonomy = isset($_POST['taxonomy']) ? sanitize_text_field(wp_unslash($_POST['taxonomy'])) : '';
            $raw = isset($_POST['values']) ? sanitize_textarea_field(wp_unslash($_POST['values'])) : '';

            if (!$taxonomy || !$raw) {
                wp_send_json_error(['message' => '参数不完整']);
            }

            if (!self::isAllowedAttributeTaxonomy($taxonomy)) {
                wp_send_json_error(['message' => '属性分类法不存在']);
            }

            $names = self::parseValues($raw);
            if (empty($names)) {
                wp_send_json_error(['message' => '未解析到有效的属性值']);
            }

            $existing = [];
            $existingIds = [];
            $new_vals = [];

            foreach ($names as $name) {
                $term = get_term_by('name', $name, $taxonomy);
                if ($term && !is_wp_error($term)) {
                    $termId = (int) $term->term_id;
                    if (!isset($existingIds[$termId])) {
                        $existingIds[$termId] = true;
                        $existing[] = ['id' => $termId, 'name' => self::decodeTermName($term->name)];
                    }
                } else {
                    $new_vals[] = $name;
                }
            }

            wp_send_json_success([
                'existing' => $existing,
                'new_vals' => $new_vals,
                'total' => count($existing) + count($new_vals),
            ]);
        }

        public static function ajaxGetTerms(): void
        {
            check_ajax_referer(self::AJAX_ACTION, 'nonce');

            if (!current_user_can('edit_products')) {
                wp_send_json_error(['message' => '权限不足']);
            }

            $taxonomy = isset($_POST['taxonomy']) ? sanitize_text_field(wp_unslash($_POST['taxonomy'])) : '';

            if (!$taxonomy || !self::isAllowedAttributeTaxonomy($taxonomy)) {
                wp_send_json_error(['message' => '属性分类法不存在']);
            }

            $terms = get_terms([
                'taxonomy' => $taxonomy,
                'hide_empty' => false,
                'orderby' => 'name',
                'order' => 'ASC',
            ]);

            if (is_wp_error($terms)) {
                wp_send_json_error(['message' => '获取属性值失败']);
            }

            $data = array_map(
                fn($t) => ['id' => (int) $t->term_id, 'name' => self::decodeTermName($t->name)],
                $terms
            );
            wp_send_json_success(['terms' => $data]);
        }

        private static function decodeTermName(string $name): string
        {
            if (function_exists('wp_specialchars_decode')) {
                return wp_specialchars_decode($name, ENT_QUOTES);
            }

            return html_entity_decode($name, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        }

        private static function parseValues(string $raw): array
        {
            $values = preg_split('/[,，\|\n\r]+/u', $raw);
            if (!is_array($values)) {
                return [];
            }

            $unique = [];
            $seen = [];
            foreach ($values as $value) {
                $trimmed = trim($value);
                if ($trimmed === '') {
                    continue;
                }
                $key = function_exists('mb_strtolower') ? mb_strtolower($trimmed, 'UTF-8') : strtolower($trimmed);
                if (isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;
                $unique[] = $trimmed;
            }

            return $unique;
        }

        private static function isAllowedAttributeTaxonomy(string $taxonomy): bool
        {
            if (!taxonomy_exists($taxonomy)) {
                return false;
            }

            if (function_exists('taxonomy_is_product_attribute')) {
                return taxonomy_is_product_attribute($taxonomy);
            }

            return strpos($taxonomy, 'pa_') === 0;
        }

        private static function syncTerms(string $taxonomy, array $names): array
        {
            $created = 0;
            $terms = [];
            $seenIds = [];

            foreach ($names as $name) {
                $term = get_term_by('name', $name, $taxonomy);

                if ($term && !is_wp_error($term)) {
                    $termId = (int) $term->term_id;
                    if (!isset($seenIds[$termId])) {
                        $seenIds[$termId] = true;
                        $terms[] = ['id' => $termId, 'name' => self::decodeTermName($term->name), 'new' => false];
                    }
                    continue;
                }

                $result = wp_insert_term($name, $taxonomy);
                if (!is_wp_error($result)) {
                    $termId = (int) $result['term_id'];
                    if (!isset($seenIds[$termId])) {
                        $seenIds[$termId] = true;
                        $terms[] = ['id' => $termId, 'name' => $name, 'new' => true];
                        $created++;
                    }
                    continue;
                }

                if ($result->get_error_code() === 'term_exists') {
                    $existingId = (int) $result->get_error_data('term_exists');
                    $existingTerm = $existingId > 0 ? get_term($existingId, $taxonomy) : null;
                    if ($existingTerm && !is_wp_error($existingTerm)) {
                        $termId = (int) $existingTerm->term_id;
                        if (!isset($seenIds[$termId])) {
                            $seenIds[$termId] = true;
                            $terms[] = ['id' => $termId, 'name' => self::decodeTermName($existingTerm->name), 'new' => false];
                        }
                    }
                }
            }

            return [
                'terms' => $terms,
                'created' => $created,
                'reused' => count($terms) - $created,
                'message' => sprintf('新建 %d 个，复用 %d 个，共 %d 个属性值', $created, count($terms) - $created, count($terms)),
            ];
        }
    }
}

Oyiso_WC_Quick_Attributes::init();
