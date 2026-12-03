<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

final class Oyiso_Admin_Settings_Fields
{
    private array $controls = [];
    private array $tabs = [];
    private int $sequence = 0;

    public function controls(): array
    {
        return $this->controls;
    }

    public function tabs(): array
    {
        return $this->tabs;
    }

    public function renderList(array $fields, array $values, string $prefix): void
    {
        foreach ($fields as $field) {
            $this->render($field, $values, $prefix);
        }
    }

    public function renderPage(array $fields, array $values, string $prefix): void
    {
        $groupOpen = false;
        foreach ($fields as $field) {
            $type = $field['type'];
            $standalone = $type === 'heading' || (in_array($type, ['callback', 'fieldset', 'widget'], true) && empty($field['title']));
            if ($groupOpen && $standalone) echo '</div>';
            if (!$groupOpen && !$standalone) echo '<div class="oyiso-settings-block">';
            $groupOpen = !$standalone;
            $this->render($field, $values, $prefix);
        }
        if ($groupOpen) echo '</div>';
    }

    private static function name(array $field, string $prefix): string
    {
        return $field['name'] ?? (!empty($field['id']) ? $prefix . '[' . $field['id'] . ']' : '');
    }

    public static function conditions(array $field, string $prefix): array
    {
        $dependency = $field['dependency'] ?? [];
        if ($dependency === []) return [];
        if (is_array($dependency[0])) {
            $rules = $dependency;
        } else {
            $names = explode('|', (string) $dependency[0]);
            $operators = explode('|', (string) $dependency[1]);
            $values = count($names) === 1 ? [$dependency[2]] : explode('|', (string) $dependency[2]);
            $rules = [];
            foreach ($names as $i => $name) $rules[] = [$name, $operators[$i] ?? '==', $values[$i] ?? ''];
        }
        return array_map(static fn(array $rule): array => [$prefix . '[' . $rule[0] . ']', $rule[1], $rule[2]], $rules);
    }

    private static function descriptor(array $field): array
    {
        $result = array_intersect_key($field, array_flip([
            'id', 'type', 'title', 'label', 'desc', 'placeholder', 'attributes', 'class', 'unit', 'min', 'max',
            'step', 'default', 'multiple', 'inline', 'settings', 'button_title', 'accordion_title_prefix',
            'accordion_title_by', 'after', 'after_widget', 'widget', 'dependency',
        ]));
        if (isset($field['options'])) {
            $options = is_callable($field['options']) ? ($field['options'])() : $field['options'];
            $result['options'] = (object) (is_array($options) ? $options : []);
        }
        if (isset($field['widget_data'])) {
            $result['widget_data'] = is_callable($field['widget_data']) ? ($field['widget_data'])() : $field['widget_data'];
        }
        if (isset($field['fields'])) {
            $result['fields'] = array_map([self::class, 'descriptor'], $field['fields']);
        }
        return $result;
    }

    private function render(array $field, array $values, string $prefix): void
    {
        $type = $field['type'];
        if ($type === 'heading') {
            printf('<h2 class="oyiso-settings-heading">%s</h2>', wp_kses_post($field['content'] ?? ''));
            return;
        }
        $key = 'oyiso-setting-' . ++$this->sequence;
        $name = self::name($field, $prefix);
        $id = $field['id'] ?? '';
        $value = $field['value'] ?? $values[$id] ?? $field['default'] ?? '';
        $conditions = self::conditions($field, $prefix);
        $class = 'oyiso-setting oyiso-setting-' . $type . ' ' . ($field['class'] ?? '');
        $title = $field['title'] ?? '';
        $adv = $id === 'agent_advanced';
        $collapsible = !$adv && $conditions !== [] && in_array($type, ['fieldset', 'tabbed'], true);
        ?>
        <div class="<?php echo esc_attr(trim($class)); ?>" data-setting-id="<?php echo esc_attr($id); ?>"
            <?php if ($conditions) echo 'data-setting-when="' . esc_attr(wp_json_encode($conditions)) . '"'; ?>>
            <?php if ($title !== ''): ?>
                <div class="oyiso-setting-title"><span id="<?php echo esc_attr($key . '-label'); ?>" class="oyiso-setting-label"><?php echo wp_kses_post($title); ?></span></div>
            <?php endif; ?>
            <div class="oyiso-setting-body">
                <?php
                if (!empty($field['before'])) echo $field['before'];
                if ($collapsible) {
                    printf('<div data-setting-collapsible="%s" data-collapsible-label="%s"></div><div data-setting-collapsible-body="%s">', esc_attr($key), esc_attr(wp_strip_all_tags($title !== '' ? $title : '详细配置')), esc_attr($key));
                }
                if ($type === 'callback') {
                    if (is_callable($field['function'] ?? null)) ($field['function'])($field['args'] ?? null);
                } elseif ($type === 'wp_editor') {
                    wp_editor((string) $value, $key, [
                        'textarea_name' => $name,
                        'media_buttons' => $field['media_buttons'] ?? false,
                        'wpautop' => $field['wpautop'] ?? false,
                        'editor_height' => (int) ($field['height'] ?? 200),
                    ]);
                } elseif ($type === 'fieldset') {
                    if ($adv) echo '<div id="oyiso-agent-advanced"></div><div id="oyiso-agent-advanced-fields">';
                    $this->renderList($field['fields'], is_array($value) ? $value : [], $name);
                    if ($adv) echo '</div>';
                } elseif ($type === 'tabbed') {
                    $this->tabs[] = ['key' => $key, 'titles' => array_column($field['tabs'], 'title')];
                    printf('<div id="%s" class="oyiso-settings-tabbar"></div>', esc_attr($key));
                    foreach ($field['tabs'] as $index => $tab) {
                        printf('<div class="oyiso-settings-tab-content" id="%1$s-panel-%2$d" role="tabpanel" aria-labelledby="%1$s-tab-%2$d" data-settings-tab="%1$s" data-tab-index="%2$d" %3$s>', esc_attr($key), $index, $index === 0 ? '' : 'hidden');
                        $this->renderList($tab['fields'], is_array($value) ? $value : [], $name);
                        echo '</div>';
                    }
                } else {
                    $control = self::descriptor($field);
                    $control['key'] = $key;
                    $control['name'] = $name;
                    $control['value'] = $value;
                    $this->controls[] = $control;
                    printf('<div data-setting-control="%s"></div>', esc_attr($key));
                }
                if ($collapsible) echo '</div>';
                if ($type !== 'group' && !empty($field['after'])) echo '<div class="oyiso-setting-after">' . $field['after'] . '</div>';
                if (!empty($field['desc'])) {
                    printf('<p id="%s" class="oyiso-setting-description">%s</p>', esc_attr($key . '-desc'), wp_kses_post($field['desc']));
                }
                ?>
            </div>
        </div>
        <?php
    }
}
