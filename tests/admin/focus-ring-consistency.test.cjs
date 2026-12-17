const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

test('settings.css keeps focused input border blue when hovered and scopes tokens to portaled popovers', () => {
    const css = read('src/admin/assets/settings.css');

    assert.match(
        css,
        /\.oyiso-setting-body\s+:is\([^)]+\):hover:not\(:disabled,\s*:focus\)\s*\{\s*border-color:\s*#b7c5dd;\s*\}/,
        'settings input hover rule must exclude :focus so hover never overrides the primary blue focus border'
    );
    assert.doesNotMatch(
        css,
        /\.oyiso-setting-body\s+:is\([^)]+\):hover:not\(:disabled\)\s*\{/,
        'legacy higher-specificity :hover:not(:disabled) selector must not remain on settings inputs'
    );
    assert.match(
        css,
        /\.oyiso-rich-editor-link-popover[\s\S]*--oyiso-color-primary:\s*(?:var\(--oyiso-custom-primary,\s*#3858e9\)|#3858e9);[\s\S]*--oyiso-ring:\s*(?:var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\)|rgba\(56,\s*88,\s*233,\s*0\.22\));/,
        'portaled rich-editor link popover must inherit primary blue and ring tokens'
    );
    assert.match(css, /\.oyiso-rich-editor:hover:not\(:focus-within\)/);
    assert.match(css, /\.oyiso-settings-number:hover:not\(:focus-within\)/);
    assert.match(css, /\.oyiso-combobox:hover:not\(:focus-within\)/);
    assert.match(css, /\.oyiso-settings-select:hover:not\(:disabled,\s*:focus-visible,\s*\[data-popup-open\]\)/);
    assert.match(css, /\.oyiso-store-refresh:focus-visible:not\(:disabled\)/);
    assert.match(css, /\.oyiso-table-icon-btn:focus-visible:not\(:disabled\)/);
    assert.match(css, /\.oyiso-var-chip:focus-visible:not\(:disabled\)/);
    assert.match(css, /\.oyiso-switch:hover:focus-visible:not\(\[data-disabled\]\)[\s\S]*0 0 0 3px var\(--oyiso-ring\)/);
    assert.match(css, /\.oyiso-dialog-close:hover:focus-visible:not\(:disabled\)[\s\S]*0 0 0 3px var\(--oyiso-ring\)/);
    assert.match(css, /:is\(\.oyiso-choice-checkbox,\s*\.oyiso-choice-radio\):hover:not\(\[data-checked\],\s*\[data-indeterminate\],\s*\[data-disabled\],\s*:focus-visible\)/);
});

test('admin-theme, modals, agent, wc-modals, and checkout-maintenance unify blue 3px focus rings', () => {
    const adminTheme = read('src/admin/assets/admin-theme.css');
    assert.match(adminTheme, /--oyiso-ring:\s*(?:var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\)|rgba\(56,\s*88,\s*233,\s*0\.22\));/);
    assert.match(adminTheme, /\.oyiso-settings\s+:is\(input\[type="text"\][^)]+\):focus\s*\{[\s\S]*?box-shadow:\s*0 0 0 3px var\(--oyiso-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\);/);
    assert.doesNotMatch(adminTheme, /outline:\s*2px\s+solid\s+var\(--oyiso-color-primary\)\s*!important/, 'admin-theme button focus must use unified 3px soft ring instead of 2px solid !important outline');

    const modals = read('src/admin/assets/modals.css');
    assert.match(modals, /\.oyiso-confirm-dialog\s*\{[^}]*--oyiso-color-primary:\s*(?:var\(--oyiso-custom-primary,\s*#3858e9\)|#3858e9);[^}]*--oyiso-ring:\s*(?:var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\)|rgba\(56,\s*88,\s*233,\s*0\.22\));/);
    assert.match(modals, /\.oyiso-confirm-dialog__close:hover:focus-visible:not\(:disabled\)/);
    assert.match(modals, /\.oyiso-confirm-dialog\s+\.oyiso-confirm-dialog__footer\s+\.button:not\(\.oyiso-button-danger,\s*:disabled,\s*\.disabled\):focus-visible/);

    const updatePanel = read('src/update-backup/update/assets/update-panel.css');
    assert.match(updatePanel, /\.oyiso-update-repository:focus-visible/);
    assert.match(updatePanel, /\.oyiso-update-history-heading\s*>\s*a:focus-visible/);
    assert.match(updatePanel, /\.oyiso-update-release-body\s*>\s*a:focus-visible/);

    const restApiDocs = read('src/admin/assets/rest-api-docs.css');
    assert.doesNotMatch(restApiDocs, /\.oyiso-rest-api-docs\s*\{[^}]*overflow-wrap:\s*anywhere;/, 'rest-api-docs root must use overflow-wrap: break-word so CJK labels do not stack vertically');
    assert.match(restApiDocs, /\.oyiso-rest-api-group-body\s+td\s+code\s*\{[\s\S]*?display:\s*inline-block;[\s\S]*?max-inline-size:\s*100%;/);
    assert.match(restApiDocs, /\.oyiso-rest-api-docs\s+\.oyiso-vscode-pre::-webkit-scrollbar-thumb/);
    assert.match(restApiDocs, /\.oyiso-api-toggle-all:focus-visible/);
    assert.match(restApiDocs, /\.oyiso-vscode-copy:focus-visible/);
    assert.match(restApiDocs, /\.oyiso-api-col-side\s*\{\s*order:\s*-1;\s*\}[\s\S]*@container\s*\(min-width:\s*1200px\)\s*\{[\s\S]*\.oyiso-api-col-side\s*\{\s*order:\s*0;\s*\}/);

    const modelSettings = read('src/ai-agent/assets/model-settings.css');
    assert.match(modelSettings, /\.oyiso-agent-provider-fields\s+:is\(input:not\(\[type="checkbox"\]\),\s*select,\s*textarea\):hover:not\(:disabled,\s*:focus\)/);
    assert.match(modelSettings, /\.oyiso-agent-provider-fields\s+:is\(input:not\(\[type="checkbox"\]\),\s*select,\s*textarea\):focus\s*\{[\s\S]*?box-shadow:\s*0 0 0 3px var\(--oyiso-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\);/);

    const agent = read('src/ai-agent/assets/agent.css');
    assert.match(agent, /\.oyiso-agent-composer-surface:hover:not\(:focus-within\)/);
    assert.match(agent, /\.oyiso-agent-table-icon-btn:focus-visible:not\(:disabled\)/);

    const wcModals = read('src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css');
    assert.match(wcModals, /\.oyiso-wc-modal-popup\s*\{[\s\S]*?--oyiso-color-primary:\s*(?:var\(--oyiso-custom-primary,\s*#3858e9\)|#3858e9);[\s\S]*?--oyiso-ring:\s*(?:var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\)|rgba\(56,\s*88,\s*233,\s*0\.22\));/);
    assert.match(wcModals, /\.oyiso-wc-popover-popup\s*\{[\s\S]*?--oyiso-color-primary:\s*(?:var\(--oyiso-custom-primary,\s*#3858e9\)|#3858e9);[\s\S]*?--oyiso-ring:\s*(?:var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\)|rgba\(56,\s*88,\s*233,\s*0\.22\));/);
    assert.match(wcModals, /\.oyiso-wc-modal-popup\s+:is\(\.oyiso-wc-input,\s*\.oyiso-wc-textarea,\s*\.oyiso-wc-select\):hover:not\(:disabled,\s*:focus\)/);
    assert.match(wcModals, /\.oyiso-wc-modal-popup\s+\.oyiso-wc-select-trigger:hover:not\(:disabled,\s*:focus-visible,\s*\[data-popup-open\]\)/);
    assert.match(wcModals, /\.oyiso-wc-vim-picker-trigger:hover:not\(:disabled,\s*:focus-visible,\s*\[data-popup-open\]\)/);
    assert.ok(
        wcModals.indexOf('.oyiso-wc-modal-popup .oyiso-wc-btn:focus-visible:not(:disabled)') >
        wcModals.indexOf('.oyiso-wc-modal-popup .oyiso-wc-btn--ghost:hover:not(:disabled)'),
        'wc modal button :focus-visible rule must come after button hover rules'
    );

    const checkout = read('src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css');
    assert.match(checkout, /\.oyiso-accent-pill:hover:not\(:focus-within\)/);
    assert.doesNotMatch(checkout, /var\(--oyiso-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.1[468]\)\)/);

    const variationInline = read('src/plugin-extensions/woocommerce-variation-inline/assets/variation-inline.css');
    assert.match(variationInline, /\.oyiso-vi-inline\s+input\[type="text"\]\.oyiso-vi-price:hover:not\(:disabled,\s*:focus\)/);
    assert.match(variationInline, /\.oyiso-vi-inline\s+input\[type="text"\]\.oyiso-vi-price:focus\s*\{[\s\S]*?box-shadow:\s*0 0 0 3px var\(--oyiso-vi-ring\);/);
    assert.match(variationInline, /\.oyiso-vi-thumb-preview\s*\{[\s\S]*padding:\s*6px;[\s\S]*border-radius:\s*10px;[\s\S]*box-sizing:\s*border-box;/);
    assert.match(variationInline, /#variable_product_options\s+\.woocommerce_variation\.oyiso-vi-enhanced\s*>\s*h3\s+button\s*\{[\s\S]*float:\s*none\s*!important;[\s\S]*margin:\s*0\s*!important;/);
    assert.match(variationInline, /#variable_product_options\s+\.woocommerce_variation\.oyiso-vi-enhanced\s*>\s*h3\s+button\.oyiso-vi-select-trigger:hover:not\(:disabled,\s*:focus-visible,\s*\[aria-expanded="true"\]\)/);
    assert.match(variationInline, /#variable_product_options\s+\.woocommerce_variation\.oyiso-vi-enhanced\s*>\s*h3\s+button\.oyiso-vi-select-trigger:is\(:focus-visible,\s*\[aria-expanded="true"\]\):not\(:disabled\)/);
    assert.match(variationInline, /#variable_product_options\s+button\.oyiso-vi-checkbox:focus-visible:not\(:disabled\)/);
    assert.match(variationInline, /\.oyiso-vi-popover\s+\.oyiso-vi-popover-search\s+input\[type="text"\]\.oyiso-vi-popover-search-input\s*\{[\s\S]*border:\s*0\s*!important;[\s\S]*box-shadow:\s*none\s*!important;/);
    assert.match(variationInline, /\.oyiso-vi-bulk-bar\[hidden\],\s*\.oyiso-vi-bulk-clear\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
    assert.match(variationInline, /#variable_product_options\s+#message\.woocommerce-notice-invalid-variation[\s\S]*justify-content:\s*space-between;/);
    assert.match(variationInline, /\.woocommerce-add-variation-price-container\s*\{[\s\S]*margin-inline-start:\s*auto;/);
    assert.match(variationInline, /@container\s+oyiso-vi\s+\(max-width:\s*920px\)/);
    assert.match(variationInline, /@container\s+oyiso-vi\s+\(max-width:\s*560px\)/);
    assert.doesNotMatch(
        variationInline,
        /#variable_product_options[^{]*button\.oyiso-vi-thumb-x[^{]*\{[^}]*opacity:\s*0/,
        'thumbnail delete button opacity: 0 must not use an ID-prefixed selector that defeats hover opacity: 1'
    );
    assert.match(variationInline, /\.oyiso-vi-thumb-has-image:hover\s+button\.oyiso-vi-thumb-x[\s\S]*opacity:\s*1;/);
    assert.match(variationInline, /\.oyiso-vi-bulk-btn:hover:not\(:disabled,\s*\.is-primary,\s*\.is-danger\)\s+svg/);
    assert.match(variationInline, /\.oyiso-vi-bulk-btn\.is-danger\s+svg\s*\{\s*color:\s*currentColor;\s*\}/);
});
