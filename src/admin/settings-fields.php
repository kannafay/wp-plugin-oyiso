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
        $count = count($fields);
        for ($i = 0; $i < $count; $i++) {
            $field = $fields[$i];
            $attached = null;
            $children = [];
            if (self::isPairedConfig($fields, $i, $prefix)) {
                $attached = $fields[$i + 1];
                $i++;
            } else {
                $children = self::collectDependentChildren($fields, $i, $prefix);
                $i += count($children);
            }
            $this->render($field, $values, $prefix, $attached, $children);
        }
    }

    public function renderPage(array $fields, array $values, string $prefix): void
    {
        $groupOpen = false;
        $count = count($fields);
        for ($i = 0; $i < $count; $i++) {
            $field = $fields[$i];
            $type = $field['type'];
            $standalone = $type === 'heading' || (in_array($type, ['callback', 'fieldset', 'widget'], true) && empty($field['title']));
            if ($groupOpen && $standalone) echo '</div>';
            if (!$groupOpen && !$standalone) echo '<div class="oyiso-settings-block">';
            $groupOpen = !$standalone;
            $attached = null;
            $children = [];
            if (self::isPairedConfig($fields, $i, $prefix)) {
                $attached = $fields[$i + 1];
                $i++;
            } else {
                $children = self::collectDependentChildren($fields, $i, $prefix);
                $i += count($children);
            }
            $this->render($field, $values, $prefix, $attached, $children);
        }
        if ($groupOpen) echo '</div>';
    }

    /**
     * Collect consecutive sibling fields whose dependency targets the parent field (or any already-collected descendant).
     *
     * @return list<array<string, mixed>>
     */
    private static function collectDependentChildren(array $fields, int $index, string $prefix): array
    {
        $parent = $fields[$index] ?? null;
        if (!is_array($parent) || empty($parent['id'])) {
            return [];
        }
        if (in_array($parent['type'] ?? '', ['heading', 'callback', 'fieldset', 'group'], true)) {
            return [];
        }
        if (($parent['type'] ?? '') === 'tabbed' && !self::isSelectableTabbed($parent)) {
            return [];
        }

        $tracked = [$prefix . '[' . $parent['id'] . ']' => true];
        $children = [];
        $count = count($fields);
        for ($j = $index + 1; $j < $count; $j++) {
            $candidate = $fields[$j] ?? null;
            if (!is_array($candidate) || ($candidate['type'] ?? '') === 'heading' || ($candidate['nest'] ?? true) === false) {
                break;
            }
            $conds = self::conditions($candidate, $prefix);
            if ($conds === []) {
                break;
            }
            $dependsOnTracked = false;
            foreach ($conds as $rule) {
                if (isset($tracked[$rule[0] ?? ''])) {
                    $dependsOnTracked = true;
                    break;
                }
            }
            if (!$dependsOnTracked) {
                break;
            }
            $children[] = $candidate;
            if (!empty($candidate['id'])) {
                $tracked[$prefix . '[' . $candidate['id'] . ']'] = true;
            }
        }

        return $children;
    }

    private static function isPairedConfig(array $fields, int $index, string $prefix): bool
    {
        $current = $fields[$index] ?? null;
        $next = $fields[$index + 1] ?? null;
        if (!is_array($current) || !is_array($next)) return false;
        if (($current['type'] ?? '') !== 'switcher' || empty($current['id'])) return false;
        if (!in_array($next['type'] ?? '', ['tabbed', 'fieldset', 'group'], true)) return false;
        if (self::isSelectableTabbed($next)) return false;
        if (($next['id'] ?? '') === 'agent_advanced') return false;

        $expectedName = $prefix . '[' . $current['id'] . ']';
        $nextConditions = self::conditions($next, $prefix);
        if (count($nextConditions) !== 1) return false;
        [$depName, $depOp, $depVal] = $nextConditions[0];
        if ($depName !== $expectedName || $depOp !== '==' || !in_array($depVal, [true, 'true', '1', 1], true)) {
            return false;
        }

        // Only merge when no other sibling depends on this switcher.
        foreach ($fields as $otherIndex => $other) {
            if ($otherIndex === $index || $otherIndex === $index + 1 || !is_array($other)) continue;
            foreach (self::conditions($other, $prefix) as $rule) {
                if (($rule[0] ?? '') === $expectedName) return false;
            }
        }
        return true;
    }

    public static function isSelectableTabbed(array $field): bool
    {
        if (($field['type'] ?? '') !== 'tabbed' || empty($field['id']) || empty($field['tabs']) || !is_array($field['tabs'])) {
            return false;
        }
        foreach ($field['tabs'] as $tab) {
            if (!is_array($tab) || !isset($tab['value']) || !is_scalar($tab['value']) || (string) $tab['value'] === '') {
                return false;
            }
        }
        return true;
    }

    public static function collectOptionIds(array $field): array
    {
        $id = (string) ($field['id'] ?? '');
        if ($id !== '' && !self::isSelectableTabbed($field)) {
            return [$id];
        }
        $ids = $id !== '' ? [$id] : [];
        if (!empty($field['fields']) && is_array($field['fields'])) {
            foreach ($field['fields'] as $child) {
                if (is_array($child)) {
                    $ids = array_merge($ids, self::collectOptionIds($child));
                }
            }
        }
        if (!empty($field['tabs']) && is_array($field['tabs'])) {
            foreach ($field['tabs'] as $tab) {
                if (!empty($tab['fields']) && is_array($tab['fields'])) {
                    foreach ($tab['fields'] as $child) {
                        if (is_array($child)) {
                            $ids = array_merge($ids, self::collectOptionIds($child));
                        }
                    }
                }
            }
        }
        return array_values(array_unique($ids));
    }

    /** @return list<string> */
    public static function collectResetPaths(array $field, string $prefix): array
    {
        $ids = self::collectOptionIds($field);
        $parentPath = self::extractOptionPath($prefix);
        if ($parentPath === '' || $ids === []) {
            return $ids;
        }
        return array_map(static fn(string $id): string => $parentPath . '.' . $id, $ids);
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

    public static function resolveDefault(mixed $default): mixed
    {
        if ($default instanceof Closure) {
            return $default();
        }
        if (is_string($default) && (str_starts_with($default, 'oyiso_') || str_contains($default, '::')) && is_callable($default)) {
            return $default();
        }
        if (
            is_array($default)
            && count($default) === 2
            && isset($default[0], $default[1])
            && (is_string($default[0]) || is_object($default[0]))
            && is_string($default[1])
            && is_callable($default)
        ) {
            return ($default)();
        }
        return $default;
    }

    private static function descriptor(array $field): array
    {
        $result = array_intersect_key($field, array_flip([
            'id', 'type', 'title', 'label', 'desc', 'placeholder', 'attributes', 'class', 'unit', 'min', 'max',
            'step', 'default', 'default_id_prefix', 'multiple', 'refreshable', 'inline', 'settings', 'button_title', 'accordion_title_prefix',
            'accordion_title_by', 'after', 'after_widget', 'widget', 'dependency', 'height', 'variables', 'tokens', 'preview',
        ]));
        if (array_key_exists('default', $result)) {
            if (self::isSecretField($field)) {
                $result['default'] = '';
            } elseif (($field['type'] ?? '') === 'group' && self::groupHasSecretChild($field)) {
                $result['default'] = [];
            } elseif ($result['default'] instanceof Closure || (is_string($result['default']) && (str_starts_with($result['default'], 'oyiso_') || str_contains($result['default'], '::')) && is_callable($result['default']))) {
                $result['default'] = self::resolveDefault($result['default']);
            }
        }
        if (isset($field['options'])) {
            $options = is_callable($field['options']) ? ($field['options'])() : $field['options'];
            $result['options'] = is_array($options) && $options !== [] && array_is_list($options)
                ? $options
                : (object) (is_array($options) ? $options : []);
        }
        if (isset($field['widget_data'])) {
            $result['widget_data'] = is_callable($field['widget_data']) ? ($field['widget_data'])() : $field['widget_data'];
        }
        if (isset($field['fields'])) {
            $result['fields'] = array_map([self::class, 'descriptor'], $field['fields']);
        }
        if (isset($field['tabs']) && is_array($field['tabs'])) {
            $result['tabs'] = array_map(static function (array $tab): array {
                $entry = array_intersect_key($tab, array_flip(['value', 'title', 'desc', 'icon']));
                if (isset($tab['fields']) && is_array($tab['fields'])) {
                    $entry['fields'] = array_map([self::class, 'descriptor'], $tab['fields']);
                }
                return $entry;
            }, $field['tabs']);
        }
        return $result;
    }

    private function render(array $field, array $values, string $prefix, ?array $attached = null, array $children = []): void
    {
        $type = $field['type'];
        if ($type === 'heading') {
            printf('<h2 class="oyiso-settings-heading">%s</h2>', wp_kses_post($field['content'] ?? ''));
            return;
        }
        if (
            $type === 'code_editor'
            && !empty($field['settings']['requireUnfilteredHtml'])
            && function_exists('wp_get_current_user')
            && !current_user_can('unfiltered_html')
        ) {
            $field['attributes'] = is_array($field['attributes'] ?? null) ? $field['attributes'] : [];
            $field['attributes']['disabled'] = true;
            $field['desc'] = trim((string) ($field['desc'] ?? '')) . ' 当前账号缺少 unfiltered_html 权限，已锁定为只读。';
        }
        $key = 'oyiso-setting-' . ++$this->sequence;
        $name = self::name($field, $prefix);
        $id = $field['id'] ?? '';
        $value = $id !== ''
            ? ($field['value'] ?? $values[$id] ?? (array_key_exists('default', $field) ? self::resolveDefault($field['default']) : ''))
            : ($field['value'] ?? '');
        $conditions = self::conditions($field, $prefix);
        $class = 'oyiso-setting oyiso-setting-' . $type . ' ' . ($field['class'] ?? '');
        if ($attached !== null) $class .= ' oyiso-setting-has-config';
        $title = $field['title'] ?? '';
        $adv = $id === 'agent_advanced';
        $collapsible = !$adv && $conditions !== [] && in_array($type, ['fieldset', 'tabbed'], true) && !self::isSelectableTabbed($field);
        $attachedKey = $attached !== null ? 'oyiso-setting-' . ++$this->sequence : '';
        ?>
        <div class="<?php echo esc_attr(trim($class)); ?>" data-setting-id="<?php echo esc_attr($id); ?>"
            <?php if ($conditions) echo 'data-setting-when="' . esc_attr(wp_json_encode($conditions)) . '"'; ?>>
            <?php if ($attached !== null): ?>
                <div class="oyiso-setting-config-head">
                    <?php if ($title !== ''): ?>
                        <div class="oyiso-setting-title"><span id="<?php echo esc_attr($key . '-label'); ?>" class="oyiso-setting-label"><?php echo wp_kses_post($title); ?></span></div>
                    <?php endif; ?>
                    <div class="oyiso-setting-body">
                        <?php
                        if (!empty($field['before'])) echo $field['before'];
                        echo '<div class="oyiso-setting-switch-row">';
                        $this->renderControl($field, $key, $name, $value, $adv, $prefix, $values);
                        printf(
                            '<div class="oyiso-setting-config-trigger-slot" data-setting-collapsible-trigger="%s"></div></div>',
                            esc_attr($attachedKey)
                        );
                        if ($type !== 'group' && !empty($field['after'])) echo '<div class="oyiso-setting-after">' . $field['after'] . '</div>';
                        if (!empty($field['desc'])) {
                            printf('<p id="%s" class="oyiso-setting-description">%s</p>', esc_attr($key . '-desc'), wp_kses_post($field['desc']));
                        }
                        ?>
                    </div>
                </div>
                <div class="oyiso-setting-config-body">
                    <?php $this->renderAttachedConfig($attached, $attachedKey, $values, $prefix, $title); ?>
                </div>
            <?php else: ?>
                <?php if ($title !== ''): ?>
                    <div class="oyiso-setting-title"><span id="<?php echo esc_attr($key . '-label'); ?>" class="oyiso-setting-label"><?php echo wp_kses_post($title); ?></span></div>
                <?php endif; ?>
                <div class="oyiso-setting-body">
                    <?php
                    if (!empty($field['before'])) echo $field['before'];
                    if ($collapsible) {
                        $collapsibleTitle = wp_strip_all_tags($title !== '' ? $title : '详细配置');
                        $collapsibleResetIds = self::collectResetPaths($field, $prefix);
                        $resetAttrs = $collapsibleResetIds !== []
                            ? sprintf(
                                ' data-collapsible-reset-ids="%s" data-collapsible-title="%s"',
                                esc_attr(wp_json_encode($collapsibleResetIds)),
                                esc_attr($collapsibleTitle)
                            )
                            : '';
                        printf('<div data-setting-collapsible="%s" data-collapsible-label="%s"%s></div><div data-setting-collapsible-body="%s">', esc_attr($key), esc_attr($collapsibleTitle), $resetAttrs, esc_attr($key));
                    }
                    $this->renderControl($field, $key, $name, $value, $adv, $prefix, $values);
                    if ($collapsible) echo '</div>';
                    if ($type !== 'group' && !empty($field['after'])) echo '<div class="oyiso-setting-after">' . $field['after'] . '</div>';
                    if (!empty($field['desc'])) {
                        printf('<p id="%s" class="oyiso-setting-description">%s</p>', esc_attr($key . '-desc'), wp_kses_post($field['desc']));
                    }
                    if ($children !== []) {
                        echo '<div class="oyiso-setting-children">';
                        $this->renderList($children, $values, $prefix);
                        echo '</div>';
                    }
                    ?>
                </div>
            <?php endif; ?>
        </div>
        <?php
    }

    private static function isSecretField(array $field): bool
    {
        $class = is_string($field['class'] ?? null) ? $field['class'] : '';
        $inputType = is_array($field['attributes'] ?? null) ? (string) ($field['attributes']['type'] ?? '') : '';
        return str_contains($class, 'oyiso-secret-field') || $inputType === 'password';
    }

    private static function groupHasSecretChild(array $field): bool
    {
        if (empty($field['fields']) || !is_array($field['fields'])) {
            return false;
        }
        foreach ($field['fields'] as $child) {
            if (is_array($child) && self::isSecretField($child)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Redacts secret fields inside repeater group rows before serializing into `#oyiso-settings-schema`.
     *
     * @param array<string, mixed> $field
     * @return mixed
     */
    private static function redactGroupValueForClient(array $field, mixed $value, string $groupPath): mixed
    {
        if (!is_array($value) || empty($field['fields']) || !is_array($field['fields'])) {
            return $value;
        }
        $secretChildIds = [];
        foreach ($field['fields'] as $child) {
            if (is_array($child) && !empty($child['id']) && self::isSecretField($child)) {
                $secretChildIds[] = (string) $child['id'];
            }
        }
        if ($secretChildIds === []) {
            return $value;
        }
        $redacted = [];
        foreach ($value as $idx => $row) {
            if (!is_array($row)) {
                $redacted[$idx] = $row;
                continue;
            }
            foreach ($secretChildIds as $childId) {
                $raw = isset($row[$childId]) && is_scalar($row[$childId]) ? trim((string) $row[$childId]) : '';
                $row[$childId] = '';
                if ($raw !== '') {
                    $row['__has_secret_' . $childId] = true;
                    $row['__masked_' . $childId] = class_exists('Oyiso_Secrets') ? Oyiso_Secrets::mask($raw) : '••••••••';
                    if (class_exists('Oyiso_Secrets') && $groupPath !== '') {
                        $row['__secret_ref_' . $childId] = Oyiso_Secrets::slotIdFor($groupPath . '.' . $childId, $raw);
                    }
                }
            }
            $redacted[$idx] = $row;
        }
        return $redacted;
    }

    private static function extractOptionPath(string $name): string
    {
        if (preg_match_all('/\[([^\]]+)\]/', $name, $matches) && !empty($matches[1])) {
            return implode('.', $matches[1]);
        }
        return '';
    }

    private function renderControl(array $field, string $key, string $name, mixed $value, bool $adv = false, string $prefix = '', array $parentValues = []): void
    {
        $type = $field['type'];
        if ($type === 'callback') {
            if (is_callable($field['function'] ?? null)) ($field['function'])($field['args'] ?? null);
        } elseif ($type === 'fieldset') {
            $childPrefix = $name !== '' ? $name : $prefix;
            $childValues = $name !== '' ? (is_array($value) ? $value : []) : $parentValues;
            if ($adv) echo '<div id="oyiso-agent-advanced"></div><div id="oyiso-agent-advanced-fields">';
            $this->renderList($field['fields'], $childValues, $childPrefix);
            if ($adv) echo '</div>';
        } elseif ($type === 'tabbed') {
            if (self::isSelectableTabbed($field)) {
                $tabValues = array_map(static fn(array $tab): string => (string) $tab['value'], $field['tabs']);
                $tabTitles = array_map(static fn(array $tab): string => (string) ($tab['title'] ?? $tab['value']), $field['tabs']);
                $tabIcons = array_map(static fn(array $tab): string => (string) ($tab['icon'] ?? ''), $field['tabs']);
                $current = is_scalar($value) ? (string) $value : '';
                $activeIndex = array_search($current, $tabValues, true);
                if ($activeIndex === false) {
                    $defaultVal = isset($field['default']) && is_scalar($field['default']) ? (string) $field['default'] : '';
                    $activeIndex = array_search($defaultVal, $tabValues, true);
                    if ($activeIndex === false) $activeIndex = 0;
                }
                $resolvedValue = $tabValues[$activeIndex] ?? '';
                $options = [];
                foreach ($tabValues as $i => $tabVal) {
                    $options[$tabVal] = $tabTitles[$i];
                }
                $control = self::descriptor($field);
                $control['type'] = 'tabbed_select';
                $control['key'] = $key;
                $control['name'] = $name;
                $control['value'] = $resolvedValue;
                $control['options'] = (object) $options;
                $control['tab_values'] = $tabValues;
                $control['tab_titles'] = $tabTitles;
                $control['tab_icons'] = $tabIcons;
                $this->controls[] = $control;

                printf('<div id="%1$s" data-setting-control="%1$s" class="oyiso-settings-tabbar"></div>', esc_attr($key));
                printf('<div class="oyiso-settings-tab-panels" data-settings-tab-panels="%s">', esc_attr($key));
                foreach ($field['tabs'] as $index => $tab) {
                    printf('<div class="oyiso-settings-tab-content" id="%1$s-panel-%2$d" role="tabpanel" aria-labelledby="%1$s-tab-%2$d" data-settings-tab="%1$s" data-tab-index="%2$d" %3$s>', esc_attr($key), $index, $index === $activeIndex ? '' : 'hidden');
                    if (!empty($tab['desc'])) {
                        printf('<p class="oyiso-setting-description">%s</p>', wp_kses_post($tab['desc']));
                    }
                    if (!empty($tab['fields']) && is_array($tab['fields'])) {
                        echo '<div class="oyiso-settings-nested-panel">';
                        $this->renderList($tab['fields'], $parentValues, $prefix);
                        echo '</div>';
                    }
                    echo '</div>';
                }
                echo '</div>';
                return;
            }
            $childPrefix = $name !== '' ? $name : $prefix;
            $childValues = $name !== '' ? (is_array($value) ? $value : []) : $parentValues;
            $this->tabs[] = [
                'key' => $key,
                'titles' => array_column($field['tabs'], 'title'),
                'icons' => array_map(static fn(array $tab): string => (string) ($tab['icon'] ?? ''), $field['tabs']),
            ];
            printf('<div id="%s" class="oyiso-settings-tabbar"></div>', esc_attr($key));
            printf('<div class="oyiso-settings-tab-panels" data-settings-tab-panels="%s">', esc_attr($key));
            foreach ($field['tabs'] as $index => $tab) {
                printf('<div class="oyiso-settings-tab-content" id="%1$s-panel-%2$d" role="tabpanel" aria-labelledby="%1$s-tab-%2$d" data-settings-tab="%1$s" data-tab-index="%2$d" %3$s>', esc_attr($key), $index, $index === 0 ? '' : 'hidden');
                if (!empty($tab['desc'])) {
                    printf('<p class="oyiso-setting-description">%s</p>', wp_kses_post($tab['desc']));
                }
                $this->renderList($tab['fields'], $childValues, $childPrefix);
                echo '</div>';
            }
            echo '</div>';
        } else {
            $control = self::descriptor($field);
            $control['key'] = $key;
            $control['name'] = $name;
            if (self::isSecretField($field)) {
                $rawSecret = is_scalar($value) ? trim((string) $value) : '';
                $control['value'] = '';
                $control['has_secret'] = $rawSecret !== '';
                $control['masked_hint'] = $rawSecret !== '' && class_exists('Oyiso_Secrets')
                    ? Oyiso_Secrets::mask($rawSecret)
                    : '';
            } elseif ($type === 'group') {
                $control['value'] = self::redactGroupValueForClient($field, $value, self::extractOptionPath($name));
            } else {
                $control['value'] = $value;
            }
            if ($type === 'code_editor' && !empty($field['settings']['filesOption'])) {
                $filesOption = (string) $field['settings']['filesOption'];
                $control['files_name'] = $prefix !== '' ? $prefix . '[' . $filesOption . ']' : $filesOption;
                $rawFiles = $parentValues[$filesOption] ?? [];
                $control['files_value'] = is_array($rawFiles) ? array_values($rawFiles) : [];
            }
            $this->controls[] = $control;
            printf('<div data-setting-control="%s"></div>', esc_attr($key));
        }
    }

    private function renderAttachedConfig(array $field, string $key, array $values, string $prefix, string $parentTitle = ''): void
    {
        $type = $field['type'];
        $id = $field['id'] ?? '';
        $name = self::name($field, $prefix);
        $value = $id !== ''
            ? ($field['value'] ?? $values[$id] ?? (array_key_exists('default', $field) ? self::resolveDefault($field['default']) : ''))
            : ($field['value'] ?? '');
        $class = 'oyiso-setting-attached-config oyiso-setting-' . $type . ' ' . ($field['class'] ?? '');
        $resetIds = self::collectResetPaths($field, $prefix);
        $resetTitle = wp_strip_all_tags($parentTitle !== '' ? $parentTitle : ($field['title'] ?? ''));
        ?>
        <div class="<?php echo esc_attr(trim($class)); ?>" data-setting-id="<?php echo esc_attr($id); ?>">
            <div class="oyiso-setting-body">
                <div data-setting-collapsible="<?php echo esc_attr($key); ?>" data-collapsible-label="配置" data-collapsible-attached="1"<?php if ($resetIds !== []): ?> data-collapsible-reset-ids="<?php echo esc_attr(wp_json_encode($resetIds)); ?>" data-collapsible-title="<?php echo esc_attr($resetTitle); ?>"<?php endif; ?>></div>
                <div data-setting-collapsible-body="<?php echo esc_attr($key); ?>">
                    <?php
                    if (!empty($field['before'])) echo $field['before'];
                    $this->renderControl($field, $key, $name, $value, false, $prefix, $values);
                    if ($type !== 'group' && !empty($field['after'])) echo '<div class="oyiso-setting-after">' . $field['after'] . '</div>';
                    if (!empty($field['desc'])) {
                        printf('<p id="%s" class="oyiso-setting-description">%s</p>', esc_attr($key . '-desc'), wp_kses_post($field['desc']));
                    }
                    ?>
                </div>
            </div>
        </div>
        <?php
    }
}
