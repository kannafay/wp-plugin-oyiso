(function ($) {
    'use strict';

    var WIDGET_TYPE = 'oyiso_coupon_lottery';
    var currentBinding = null;

    function roundToStep(value, step) {
        if (step === 0.1) {
            return Math.round(value * 10) / 10;
        }

        return Math.round(value);
    }

    function normalizeSliderValue(value, min, max) {
        var normalized = $.isPlainObject(value) ? $.extend(true, {}, value) : {};
        var rawSize = $.isPlainObject(value) && value.size !== undefined ? value.size : value;
        var size = parseFloat(rawSize);

        if (!isFinite(size)) {
            size = min;
        }

        size = Math.max(min, size);

        if (typeof max === 'number') {
            size = Math.min(max, size);
        }

        size = roundToStep(size, 1);
        normalized.unit = normalized.unit || '%';
        normalized.size = size;

        return normalized;
    }

    function normalizeNumberValue(value, min) {
        var numeric = parseFloat(value);

        if (!isFinite(numeric)) {
            numeric = min;
        }

        numeric = Math.max(min, numeric);

        return roundToStep(numeric, 0.1);
    }

    function normalizeRule(rule, rangeType) {
        var normalized = $.isPlainObject(rule) ? $.extend(true, {}, rule) : {};
        var mode = normalized.mode === 'single' ? 'single' : 'range';

        normalized.mode = mode;
        normalized.probability = normalizeSliderValue(normalized.probability, 1, 100);

        if (rangeType === 'amount') {
            if (mode === 'range') {
                normalized.start_amount = normalizeNumberValue(normalized.start_amount, 0.1);
                normalized.end_amount = normalizeNumberValue(normalized.end_amount, 0.1);
            } else {
                normalized.value_amount = normalizeNumberValue(normalized.value_amount, 0.1);
            }

            return normalized;
        }

        if (mode === 'range') {
            normalized.start_percent = normalizeSliderValue(normalized.start_percent, 1, 100);
            normalized.end_percent = normalizeSliderValue(normalized.end_percent, 1, 100);
        } else {
            normalized.value_percent = normalizeSliderValue(normalized.value_percent, 1, 100);
        }

        return normalized;
    }

    function normalizeRules(rules, rangeType) {
        if (!Array.isArray(rules)) {
            return rules;
        }

        return rules.map(function (rule) {
            return normalizeRule(rule, rangeType);
        });
    }

    function normalizeCollection(collection, rangeType) {
        if (!collection || typeof collection.each !== 'function') {
            return;
        }

        collection.each(function (rowModel) {
            if (!rowModel || typeof rowModel.toJSON !== 'function' || typeof rowModel.set !== 'function') {
                return;
            }
            var current = rowModel.toJSON();
            var normalized = normalizeRule(current, rangeType);
            var changed = {};
            var hasChange = false;

            Object.keys(normalized).forEach(function (key) {
                if (JSON.stringify(current[key]) !== JSON.stringify(normalized[key])) {
                    changed[key] = normalized[key];
                    hasChange = true;
                }
            });

            if (hasChange) {
                rowModel.set(changed);
            }
        });
    }

    function normalizeSettingsModel(settingsModel) {
        var specs = [
            { key: 'percent_rules', type: 'percent' },
            { key: 'amount_rules', type: 'amount' }
        ];

        specs.forEach(function (spec) {
            var value = typeof settingsModel.get === 'function' ? settingsModel.get(spec.key) : null;
            if (value && typeof value.each === 'function') {
                normalizeCollection(value, spec.type);
            } else if (Array.isArray(value)) {
                var normalizedRules = normalizeRules(value, spec.type);
                if (JSON.stringify(value) !== JSON.stringify(normalizedRules)) {
                    var patch = {};
                    patch[spec.key] = normalizedRules;
                    settingsModel.set(patch);
                }
            }
        });
    }

    function unbindSettingsModel() {
        if (!currentBinding) {
            return;
        }
        if (currentBinding.settingsModel && typeof currentBinding.settingsModel.off === 'function') {
            currentBinding.settingsModel.off('change', currentBinding.handler);
            currentBinding.settingsModel.off('destroy', unbindSettingsModel);
        }
        if (Array.isArray(currentBinding.collections)) {
            currentBinding.collections.forEach(function (col) {
                if (col && typeof col.off === 'function') {
                    col.off('change add', currentBinding.handler);
                }
            });
        }
        currentBinding = null;
    }

    function bindSettingsModel(model) {
        var settingsModel = model && typeof model.get === 'function' ? model.get('settings') : null;

        if (!settingsModel || typeof settingsModel.get !== 'function' || typeof settingsModel.set !== 'function') {
            return;
        }

        if (currentBinding && currentBinding.settingsModel === settingsModel) {
            currentBinding.handler();
            return;
        }

        unbindSettingsModel();

        var syncing = false;
        var handler = function () {
            if (syncing) {
                return;
            }

            syncing = true;
            try {
                normalizeSettingsModel(settingsModel);
            } finally {
                syncing = false;
            }
        };

        var collections = [];
        ['percent_rules', 'amount_rules'].forEach(function (key) {
            var col = settingsModel.get(key);
            if (col && typeof col.on === 'function' && typeof col.each === 'function') {
                col.on('change add', handler);
                collections.push(col);
            }
        });

        currentBinding = {
            settingsModel: settingsModel,
            collections: collections,
            handler: handler
        };

        if (typeof settingsModel.on === 'function') {
            settingsModel.on('change', handler);
            settingsModel.on('destroy', unbindSettingsModel);
        }
        handler();
    }

    function boot() {
        if (window.oyisoCouponLotteryEditorBooted || !window.elementor || !window.elementor.hooks) {
            return;
        }
        window.oyisoCouponLotteryEditorBooted = true;

        window.elementor.hooks.addAction('panel/open_editor/widget', function (panel, model) {
            if (model && typeof model.get === 'function' && model.get('widgetType') === WIDGET_TYPE) {
                bindSettingsModel(model);
            } else {
                unbindSettingsModel();
            }
        });

        window.elementor.hooks.addAction('panel/close_editor/widget', unbindSettingsModel);

        if (typeof window.elementor.getCurrentElement === 'function') {
            var currentElement = window.elementor.getCurrentElement();
            var currentModel = currentElement && typeof currentElement.getEditModel === 'function'
                ? currentElement.getEditModel()
                : null;

            if (currentModel && currentModel.get('widgetType') === WIDGET_TYPE) {
                bindSettingsModel(currentModel);
            }
        }
    }

    $(boot);
}(jQuery));
