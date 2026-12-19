const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(root, '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const settingsScript = read('src/admin/assets/settings-view.js');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

function flush() {
    return new Promise(resolve => setTimeout(resolve, 35));
}

function mountCheckoutFormSettings(t, { coreValue = {}, customValue = [] } = {}) {
    const schema = {
        version: '2.0.0',
        overview: {},
        menu: [
            {
                id: 'shop',
                title: '店铺管理',
                pages: [{ id: 'shop/checkout-shipping', title: '结账与配送' }],
            },
        ],
        tabs: [
            { key: 'cf-tabs', titles: ['核心字段', '额外字段'], icons: ['fas fa-sliders-h', 'fas fa-list-ul'] },
        ],
        fields: [
            {
                key: 'ctrl-enabled',
                id: 'oyiso_wc_checkout_form_enabled',
                name: 'oyiso[oyiso_wc_checkout_form_enabled]',
                type: 'switcher',
                title: '结账表单定制',
                value: true,
                default: false,
            },
            {
                key: 'ctrl-core',
                id: 'oyiso_wc_checkout_form_core_fields',
                name: 'oyiso[oyiso_wc_checkout_form_core_fields]',
                type: 'widget',
                widget: 'checkout-form-core-fields',
                title: '',
                value: coreValue,
                default: {},
                widget_data: {
                    fields: [
                        { key: 'first_name', label: '名字', group: 'address', modes: ['default', 'optional', 'required'], supportsPlaceholder: true },
                        { key: 'company', label: '公司名称', group: 'address', modes: ['default', 'optional', 'required', 'hidden'], supportsPlaceholder: true },
                        { key: 'phone', label: '联系电话', group: 'contact', modes: ['default', 'optional', 'required', 'hidden'], supportsPlaceholder: true, supportsFormatValidation: true, supportsPhoneFormat: true },
                        { key: 'address_1', label: '街道地址', group: 'address', modes: ['default', 'optional', 'required'], supportsPlaceholder: true, supportsSplitHouseNumber: true },
                        { key: 'postcode', label: '邮政编码', group: 'address', modes: ['default', 'optional', 'required', 'hidden'], supportsPlaceholder: true, supportsFormatValidation: true },
                        { key: 'order_comments', label: '订单备注', group: 'order', modes: ['default', 'optional', 'hidden'], supportsPlaceholder: true },
                    ],
                    countryOptions: [
                        { value: 'PL', label: '波兰 (PL)' },
                        { value: 'DE', label: '德国 (DE)' },
                        { value: 'CZ', label: '捷克 (CZ)' },
                        { value: 'AU', label: '澳大利亚 (AU)' },
                    ],
                    phoneExamples: {
                        international: '+48512345678',
                        local: '512345678',
                    },
                },
            },
            {
                key: 'ctrl-custom',
                id: 'oyiso_wc_checkout_form_custom_fields',
                name: 'oyiso[oyiso_wc_checkout_form_custom_fields]',
                type: 'widget',
                widget: 'checkout-form-custom-fields',
                title: '',
                value: customValue,
                default: [],
                widget_data: {
                    namespace: 'oyiso-checkout',
                    maxFields: 20,
                    reservedKeys: ['street', 'house-number'],
                },
            },
        ],
    };

    const html = `
        <div class="oyiso-settings" data-unique="oyiso">
            <form id="oyiso-settings-form">
                <nav id="oyiso-settings-nav"></nav>
                <div id="oyiso-settings-app"></div>
                <main class="oyiso-settings-content">
                    <section class="oyiso-settings-section" data-section-id="shop/checkout-shipping">
                        <div class="oyiso-settings-block">
                            <div class="oyiso-setting oyiso-setting-switcher oyiso-setting-has-config" data-setting-id="oyiso_wc_checkout_form_enabled">
                                <div class="oyiso-setting-config-head">
                                    <div class="oyiso-setting-title"><span class="oyiso-setting-label">结账表单定制</span></div>
                                    <div class="oyiso-setting-body">
                                        <div class="oyiso-setting-switch-row">
                                            <div data-setting-control="ctrl-enabled"></div>
                                            <div class="oyiso-setting-config-trigger-slot" data-setting-collapsible-trigger="cf-config"></div>
                                        </div>
                                    </div>
                                </div>
                                <div class="oyiso-setting-config-body">
                                    <div class="oyiso-setting-attached-config oyiso-setting-tabbed">
                                        <div class="oyiso-setting-body">
                                            <div data-setting-collapsible="cf-config" data-collapsible-label="配置" data-collapsible-attached="1"></div>
                                            <div data-setting-collapsible-body="cf-config">
                                                <div id="cf-tabs" class="oyiso-settings-tabbar"></div>
                                                <div class="oyiso-settings-tab-panels" data-settings-tab-panels="cf-tabs">
                                                    <div class="oyiso-settings-tab-content" id="cf-tabs-panel-0" data-settings-tab="cf-tabs" data-tab-index="0">
                                                        <div class="oyiso-setting oyiso-setting-widget" data-setting-id="oyiso_wc_checkout_form_core_fields">
                                                            <div class="oyiso-setting-body"><div data-setting-control="ctrl-core"></div></div>
                                                        </div>
                                                    </div>
                                                    <div class="oyiso-settings-tab-content" id="cf-tabs-panel-1" data-settings-tab="cf-tabs" data-tab-index="1" hidden>
                                                        <div class="oyiso-setting oyiso-setting-widget" data-setting-id="oyiso_wc_checkout_form_custom_fields">
                                                            <div class="oyiso-setting-body"><div data-setting-control="ctrl-custom"></div></div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>
                </main>
            </form>
            <script id="oyiso-settings-schema" type="application/json">${JSON.stringify(schema)}</script>
        </div>
    `;

    const dom = new JSDOM(html, {
        url: 'http://vape.local/wp-admin/plugins.php?page=oyiso#tab=shop/checkout-shipping',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());

    window.oyisoSettings = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        nonce: 'test-nonce',
        initialPage: 'shop/checkout-shipping',
    };
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    window.HTMLElement.prototype.scrollIntoView = () => {};

    for (const src of reactScripts) {
        window.eval(src);
    }
    window.eval(settingsScript);

    return { window, document: window.document };
}

test('CheckoutFormCoreFieldsWidget toggles modes, edits copy, marks dirty, and reverts cleanly', async t => {
    const { window, document } = mountCheckoutFormSettings(t);
    await flush();

    const coreInput = document.querySelector('input[name="oyiso[oyiso_wc_checkout_form_core_fields]"]');
    assert.ok(coreInput, 'core fields hidden input should exist');
    assert.equal(coreInput.value, '{}');

    // Mode switcher must use SettingsSegmentedControl (role="tablist", .oyiso-segmented--sm)
    const companyGroup = document.querySelector('[aria-label="公司名称显示状态"]');
    assert.ok(companyGroup);
    assert.equal(companyGroup.getAttribute('role'), 'tablist', 'core field mode switcher must use SettingsSegmentedControl tablist');
    assert.ok(companyGroup.classList.contains('oyiso-segmented--sm'), 'core field mode switcher must use compact segmented style');
    const hideBtn = [...companyGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '隐藏');
    assert.ok(hideBtn);
    hideBtn.click();
    await flush();

    const parsed1 = JSON.parse(coreInput.value);
    assert.equal(parsed1.company.mode, 'hidden');

    // Copy toggle should be disabled when hidden
    const companyCopyBtn = document.querySelector('[aria-label="编辑公司名称文案"]');
    assert.equal(companyCopyBtn.disabled, true);

    // Toggle phone format validation on -> opens 号码格式 panel, chevron collapses/expands independently
    const validateBtn = document.querySelector('[aria-label="切换联系电话格式校验"]');
    assert.ok(validateBtn, 'phone row should render 格式校验 button');
    assert.equal(validateBtn.getAttribute('aria-pressed'), 'false');
    const phoneFormatPanels = document.querySelectorAll('.oyiso-cf-phone-format-panel');
    assert.equal(phoneFormatPanels.length, 1, 'phone row should mount exactly one 号码格式 Collapsible panel');
    const phoneFormatPanel = phoneFormatPanels[0];
    assert.equal(phoneFormatPanel.hidden, true, 'phone format panel starts hidden when validation is off');
    validateBtn.click();
    await flush();
    assert.equal(validateBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(phoneFormatPanel.hidden, false, 'turning on phone validation opens 号码格式 panel');
    assert.equal(JSON.parse(coreInput.value).phone.validate_format, true);
    assert.equal(JSON.parse(coreInput.value).phone.phone_format, undefined, 'default international format omits phone_format');

    const phoneExpandBtn = document.querySelector('[aria-label="展开或收起联系电话号码格式"]');
    assert.ok(phoneExpandBtn, 'active phone validation should render fold chevron');
    phoneExpandBtn.click();
    await flush();
    assert.equal(phoneFormatPanel.hidden, true, 'clicking chevron collapses 号码格式 panel without disabling validation');
    assert.equal(validateBtn.getAttribute('aria-pressed'), 'true');
    phoneExpandBtn.click();
    await flush();
    assert.equal(phoneFormatPanel.hidden, false, 'clicking chevron again re-expands 号码格式 panel');

    const phoneFormatGroup = document.querySelector('[aria-label="手机号校验与输出格式"]');
    const phoneExampleChip = document.querySelector('[data-phone-example]');
    assert.equal(phoneExampleChip?.textContent.trim(), '如 +48512345678');
    const localFormatBtn = [...phoneFormatGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '本地格式');
    assert.ok(localFormatBtn);
    localFormatBtn.click();
    await flush();
    assert.equal(JSON.parse(coreInput.value).phone.phone_format, 'local');
    assert.equal(phoneExampleChip?.textContent.trim(), '如 512345678');

    // Turning validation off & back on preserves 本地格式
    validateBtn.click();
    await flush();
    assert.equal(phoneFormatPanel.hidden, true);
    assert.equal(JSON.parse(coreInput.value).phone.phone_format, 'local');
    validateBtn.click();
    await flush();
    assert.equal(phoneFormatPanel.hidden, false);
    assert.equal(JSON.parse(coreInput.value).phone.phone_format, 'local');

    // Edit phone copy inside animated Collapsible.Panel
    const phoneCopyBtn = document.querySelector('[aria-label="编辑联系电话文案"]');
    const phoneRow = phoneCopyBtn.closest('.oyiso-cf-core-row');
    const phonePanel = phoneRow.querySelector('.oyiso-cf-copy-panel');
    assert.ok(phonePanel, 'core field copy drawer must use animated .oyiso-settings-collapsible panel');
    assert.equal(phonePanel.hidden, true, 'collapsed copy drawer should remain mounted yet hidden');
    phoneCopyBtn.click();
    await flush();
    assert.equal(phonePanel.hidden, false, 'clicking 文案 should open collapsible copy drawer');

    const [labelInput, placeholderInput] = phoneRow.querySelectorAll('input.oyiso-settings-input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(labelInput, 'Mobile Phone');
    labelInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    setter.call(placeholderInput, '+48 512 345 678');
    placeholderInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flush();

    const parsed2 = JSON.parse(coreInput.value);
    assert.equal(parsed2.phone.label, 'Mobile Phone');
    assert.equal(parsed2.phone.placeholder, '+48 512 345 678');
    assert.equal(parsed2.phone.validate_format, true);

    // Hiding phone disables the format validation button while retaining validate_format for unhiding
    const phoneGroup = document.querySelector('[aria-label="联系电话显示状态"]');
    const phoneHideBtn = [...phoneGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '隐藏');
    phoneHideBtn.click();
    await flush();
    assert.equal(validateBtn.disabled, true);
    assert.equal(validateBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(JSON.parse(coreInput.value).phone.validate_format, true, 'hiding phone must retain validate_format so unhiding restores it');

    const phoneReqBtn = [...phoneGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '必填');
    phoneReqBtn.click();
    await flush();
    assert.equal(validateBtn.disabled, false);
    assert.equal(validateBtn.getAttribute('aria-pressed'), 'true', 'unhiding phone must immediately restore validate_format');

    // Toggle address_1 split_house_number, configure country scope, and toggle postcode validate_format
    const splitBtn = document.querySelector('[aria-label="切换街道地址拆分门牌号"]');
    assert.ok(splitBtn, 'address_1 row should render 拆分门牌号 button');
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'false');
    splitBtn.click();
    await flush();
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(JSON.parse(coreInput.value).address_1.split_house_number, true);
    assert.equal(JSON.parse(coreInput.value).address_1.split_countries, undefined, 'default scope (全部国家) omits split_countries');

    // Switch scope to 仅指定国家, verify animated Collapsible panel + persistence across toggling 拆分门牌号 off & back on
    const scopeGroup = document.querySelector('[aria-label="门牌号拆分生效国家范围"]');
    assert.ok(scopeGroup, 'split scope segmented control should render inside address_1 row');
    const countriesPanel = document.querySelector('.oyiso-cf-split-countries-panel');
    assert.ok(countriesPanel, 'country picker must be wrapped in animated Collapsible panel');
    assert.equal(countriesPanel.hidden, true, 'country picker panel starts hidden in 全部国家 mode');

    const selectedScopeBtn = [...scopeGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '仅指定国家');
    assert.ok(selectedScopeBtn);
    selectedScopeBtn.click();
    await flush();
    assert.equal(countriesPanel.hidden, false, 'selecting 仅指定国家 should open animated country picker panel');
    assert.ok(document.querySelector('[aria-label="选择拆分门牌号的生效国家"]'), 'selecting 仅指定国家 should render searchable country combobox');

    // Toggle 拆分门牌号 OFF then ON -> scope mode ("仅指定国家") must be preserved!
    splitBtn.click();
    await flush();
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'false');
    splitBtn.click();
    await flush();
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(countriesPanel.hidden, false, 're-enabling 拆分门牌号 must retain 仅指定国家 mode');

    const allScopeBtn = [...scopeGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '全部国家');
    allScopeBtn.click();
    await flush();
    assert.equal(countriesPanel.hidden, true, 'switching back to 全部国家 should collapse country picker panel');

    const postcodeValidateBtn = document.querySelector('[aria-label="切换邮政编码格式校验"]');
    assert.ok(postcodeValidateBtn, 'postcode row should render 格式校验 button');
    postcodeValidateBtn.click();
    await flush();
    assert.equal(postcodeValidateBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(JSON.parse(coreInput.value).postcode.validate_format, true);

    // Hiding postcode disables the button while retaining postcode.validate_format
    const postcodeGroup = document.querySelector('[aria-label="邮政编码显示状态"]');
    const postcodeHideBtn = [...postcodeGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '隐藏');
    postcodeHideBtn.click();
    await flush();
    assert.equal(postcodeValidateBtn.disabled, true);
    assert.equal(postcodeValidateBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(JSON.parse(coreInput.value).postcode.validate_format, true, 'hiding postcode must retain validate_format');

    // Revert button should appear and restore empty rules
    const revertBtn = document.querySelector('.oyiso-settings-revert');
    assert.ok(revertBtn, 'Revert button should become visible after edits');
    revertBtn.click();
    await flush();
    assert.equal(coreInput.value, '{}');
});

test('CheckoutFormCoreFieldsWidget preserves split_countries across split toggle off/on and scope switches', async t => {
    const { document } = mountCheckoutFormSettings(t, {
        coreValue: {
            address_1: {
                mode: 'default',
                label: '',
                placeholder: '',
                split_house_number: true,
                split_countries: ['PL', 'DE'],
            },
        },
    });
    await flush();

    const coreInput = document.querySelector('input[name="oyiso[oyiso_wc_checkout_form_core_fields]"]');
    const splitBtn = document.querySelector('[aria-label="切换街道地址拆分门牌号"]');
    const splitScopePanel = document.querySelector('.oyiso-cf-split-scope-panel');
    const splitExpandBtn = document.querySelector('[aria-label="展开或收起街道地址拆分范围"]');
    const summaryBadge = document.querySelector('.oyiso-cf-summary-badge');
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(splitScopePanel.hidden, true, 'pre-enabled split scope starts folded cleanly on initial load');
    assert.ok(splitExpandBtn, 'pre-enabled split renders fold chevron');
    splitExpandBtn.click();
    await flush();
    assert.equal(splitScopePanel.hidden, false, 'clicking chevron unfolds split scope panel');
    assert.deepEqual(JSON.parse(coreInput.value).address_1.split_countries, ['PL', 'DE']);
    assert.match(summaryBadge.textContent, /已自定义 1 项/);

    // Turn off 拆分门牌号 -> collapses panel, retains split_countries, shows default summary badge
    splitBtn.click();
    await flush();
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(splitScopePanel.hidden, true);
    assert.deepEqual(JSON.parse(coreInput.value).address_1.split_countries, ['PL', 'DE']);
    assert.equal(JSON.parse(coreInput.value).address_1.split_house_number, undefined);
    assert.match(summaryBadge.textContent, /全部沿用 WooCommerce 默认/);

    // Turn back on -> auto-expands panel and PL & DE / 仅指定国家 are still selected
    splitBtn.click();
    await flush();
    assert.equal(splitBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(splitScopePanel.hidden, false);
    assert.deepEqual(JSON.parse(coreInput.value).address_1.split_countries, ['PL', 'DE']);
    assert.equal(document.querySelector('.oyiso-cf-split-countries-panel').hidden, false);

    // Switch 仅指定国家 -> 全部国家 -> 仅指定国家 restores remembered countries
    const scopeGroup = document.querySelector('[aria-label="门牌号拆分生效国家范围"]');
    const allBtn = [...scopeGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '全部国家');
    const selectedBtn = [...scopeGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '仅指定国家');
    allBtn.click();
    await flush();
    assert.equal(JSON.parse(coreInput.value).address_1.split_countries, undefined);
    selectedBtn.click();
    await flush();
    assert.deepEqual(JSON.parse(coreInput.value).address_1.split_countries, ['PL', 'DE']);
});

test('CheckoutFormCustomFieldsWidget adds quick templates, reorders, deletes, and serializes options', async t => {
    const { document } = mountCheckoutFormSettings(t);
    await flush();

    const customInput = document.querySelector('input[name="oyiso[oyiso_wc_checkout_form_custom_fields]"]');
    assert.ok(customInput);
    assert.equal(customInput.value, '[]');

    // Add via quick template chips
    const vatChip = [...document.querySelectorAll('.oyiso-cf-preset-chip')].find(el => el.textContent.includes('VAT'));
    assert.ok(vatChip);
    vatChip.click();
    await flush();

    const firstCard = document.querySelector('.oyiso-cf-custom-card');
    const customPanel = firstCard?.querySelector('.oyiso-settings-collapsible');
    assert.ok(customPanel, 'custom field card body must use animated .oyiso-settings-collapsible panel');
    assert.equal(customPanel.hidden, false, 'newly added custom field card opens immediately');
    const condPanels = firstCard.querySelectorAll('.oyiso-cf-custom-cond-panel');
    assert.equal(condPanels.length, 2, 'placeholder and select options must both use animated Collapsible panels');
    assert.equal(condPanels[0].hidden, false, 'text field shows placeholder Collapsible panel');
    assert.equal(condPanels[1].hidden, true, 'text field hides select options Collapsible panel');
    firstCard.querySelector('.oyiso-cf-custom-trigger').click();
    await flush();
    assert.equal(firstCard.getAttribute('data-open'), null, 'clicking custom field header collapses card');

    const ageChip = [...document.querySelectorAll('.oyiso-cf-preset-chip')].find(el => el.textContent.includes('年龄确认'));
    ageChip.click();
    await flush();

    let list = JSON.parse(customInput.value);
    assert.equal(list.length, 2);
    assert.equal(list[0].key, 'vat_id');
    assert.equal(list[1].key, 'age_confirmed');
    assert.equal(list[1].type, 'checkbox');
    assert.equal(list[1].required, true);

    // Move second item up
    const moveUpBtns = document.querySelectorAll('[aria-label="上移字段"]');
    assert.equal(moveUpBtns.length, 2);
    moveUpBtns[1].click();
    await flush();

    list = JSON.parse(customInput.value);
    assert.equal(list[0].key, 'age_confirmed');
    assert.equal(list[1].key, 'vat_id');

    // Delete first item
    const deleteBtns = document.querySelectorAll('[aria-label="删除字段"]');
    deleteBtns[0].click();
    await flush();

    list = JSON.parse(customInput.value);
    assert.equal(list.length, 1);
    assert.equal(list[0].key, 'vat_id');
});

test('checkout-form.js formats phones/postcodes, syncs split address, and validates Blocks checkout across countries', async t => {
    const checkoutFormJs = read('src/plugin-extensions/woocommerce-checkout-form/assets/checkout-form.js');
    const dom = new JSDOM(`<!doctype html><html><body>
        <form class="checkout">
            <div class="woocommerce-billing-fields__field-wrapper">
                <select id="billing_country"><option value="AU" selected>AU</option><option value="HU">HU</option><option value="PL">PL</option><option value="CZ">CZ</option><option value="RO">RO</option></select>
                <p id="billing_address_1_field" class="form-row-wide"><input id="billing_address_1" value="" /></p>
                <p id="billing_oyiso_house_number_field" class="form-row-last oyiso-cf-hidden"><label>House number <span class="optional">(optional)</span></label><input id="billing_oyiso_house_number" value="" /></p>
                <p id="billing_address_2_field" class="form-row-wide"><input id="billing_address_2" value="" /></p>
                <input id="billing_postcode" value="" />
                <input id="billing_phone" value="" />
            </div>
        </form>
        <div class="wp-block-woocommerce-checkout">
            <div class="wc-block-components-address-form" id="billing">
                <input id="billing-oyiso-checkout-street" value="" />
                <input id="billing-oyiso-checkout-house-number" value="" />
                <input id="billing-postcode" value="" />
                <input id="billing-phone" value="" />
            </div>
        </div>
    </body></html>`, { url: 'http://vape.local/checkout/', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;

    const $ = sel => {
        const els = typeof sel === 'string'
            ? Array.from(document.querySelectorAll(sel))
            : sel ? (Array.isArray(sel) ? sel : [sel]) : [];
        const api = {
            length: els.length,
            0: els[0],
            val(v) { if (v === undefined) return els[0]?.value ?? ''; els.forEach(e => { e.value = v; }); return api; },
            addClass(cls) { cls.split(/\s+/).filter(Boolean).forEach(c => els.forEach(e => e.classList.add(c))); return api; },
            toggleClass(cls, force) { els.forEach(e => e.classList.toggle(cls, Boolean(force))); return api; },
            prop(k, v) { els.forEach(e => { e[k] = v; }); return api; },
            attr(k, v) { if (v === undefined) return els[0]?.getAttribute(k); els.forEach(e => e.setAttribute(k, v)); return api; },
            removeAttr(k) { els.forEach(e => e.removeAttribute(k)); return api; },
            closest(sub) { return $(els.map(e => e.closest(sub)).filter(Boolean)); },
            on(ev, matchSel, fn) {
                const handler = typeof matchSel === 'function' ? matchSel : fn;
                const selector = typeof matchSel === 'string' ? matchSel : null;
                ev.split(/\s+/).forEach(name => {
                    els.forEach(e => e.addEventListener(name, evt => {
                        if (!selector || evt.target?.matches?.(selector)) handler.call(evt.target, evt);
                    }, true));
                });
                return api;
            },
            trigger(ev) { els.forEach(e => e.dispatchEvent(new window.Event(ev, { bubbles: true }))); return api; },
        };
        return api;
    };

    const customerData = {
        billingAddress: {
            country: 'AU',
            address_1: '12A George St',
            postcode: '',
            phone: '',
            'oyiso-checkout/street': 'Marszałkowska',
            'oyiso-checkout/house-number': '11A',
        },
        shippingAddress: { country: 'AU', address_1: '', postcode: '', phone: '' },
    };
    const validationErrors = {};
    let checkoutValidator = null;
    const listeners = [];

    window.jQuery = $;
    window.wp = {
        data: {
            select(store) {
                if (store === 'cart') return { getCustomerData: () => customerData };
                if (store === 'validation') return { getValidationError: id => validationErrors[id] };
                return {};
            },
            dispatch(store) {
                if (store === 'cart') {
                    return {
                        setBillingAddress(patch) { Object.assign(customerData.billingAddress, patch); listeners.forEach(fn => fn()); },
                        setShippingAddress(patch) { Object.assign(customerData.shippingAddress, patch); listeners.forEach(fn => fn()); },
                    };
                }
                if (store === 'validation') {
                    return {
                        setValidationErrors(map) { Object.assign(validationErrors, map); },
                        clearValidationError(id) { delete validationErrors[id]; },
                    };
                }
                return {};
            },
            subscribe(fn) { listeners.push(fn); return () => {}; },
        },
    };
    window.wc = {
        wcBlocksData: { cartStore: 'cart', validationStore: 'validation' },
        blocksCheckoutEvents: { checkoutEvents: { onCheckoutValidation(fn) { checkoutValidator = fn; } } },
    };
    window.oyisoCheckoutForm = {
        addressSplit: true,
        splitCountries: ['PL', 'CZ'],
        address1Required: true,
        streetFieldKey: 'oyiso-checkout/street',
        houseFieldKey: 'oyiso-checkout/house-number',
        phoneValidation: true,
        phoneRules: {
            AU: { d: '61', t: '0', min: 9, max: 9, ex: '+61 412 345 678' },
            HU: { d: '36', t: '06', min: 8, max: 9, ex: '+36 20 123 4567' },
            PL: { d: '48', t: '', min: 9, max: 9, ex: '+48 512 345 678' },
        },
        phoneErrorTemplate: 'Please enter a valid phone number with country code, e.g. %s.',
        defaultPhoneExample: '+1 555 234 5678',
        postcodeValidation: true,
        postcodeRules: {
            AU: { f: 'plain', p: '^\\d{4}$', ex: '2000' },
            PL: { f: 'pl', p: '^\\d{2}-\\d{3}$', ex: '00-001' },
            CZ: { f: 'cz', p: '^\\d{3} \\d{2}$', ex: '110 00' },
            RO: { f: 'plain', p: '^\\d{6}$', ex: '010011' },
        },
        postcodeErrorTemplate: 'Please enter a valid postcode, e.g. %s.',
        defaultPostcodeExample: '10001',
    };

    window.eval(checkoutFormJs);
    await flush();

    // AU is outside splitCountries=['PL','CZ'], so Blocks keeps native address_1 untouched and Classic hides house number
    assert.equal(customerData.billingAddress.address_1, '12A George St', 'Non-split country AU must keep native Blocks address_1');
    assert.equal(document.body.classList.contains('oyiso-cf-split-billing'), false, 'Non-split country AU must not add split body class');
    assert.ok(document.getElementById('billing_oyiso_house_number_field').classList.contains('oyiso-cf-hidden'), 'Non-split AU must hide Classic house number');

    // Switching Blocks country to PL activates split class and syncs street + house into address_1
    window.wp.data.dispatch('cart').setBillingAddress({ country: 'PL' });
    assert.equal(customerData.billingAddress.address_1, 'Marszałkowska 11A', 'Blocks split address must sync street + house into address_1 for PL');
    assert.ok(document.body.classList.contains('oyiso-cf-split-billing'), 'Blocks split address must add body layout class for PL');
    window.wp.data.dispatch('cart').setBillingAddress({ country: 'AU' });
    assert.equal(document.body.classList.contains('oyiso-cf-split-billing'), false, 'Switching back to AU must remove split body class');

    // Classic blur normalization for AU phone, HU phone, PL postcode, CZ postcode
    const phoneInput = document.getElementById('billing_phone');
    const postcodeInput = document.getElementById('billing_postcode');
    const countrySelect = document.getElementById('billing_country');
    phoneInput.value = '0412 345 678';
    phoneInput.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phoneInput.value, '+61412345678', 'Classic AU blur should normalize to +61412345678');

    countrySelect.value = 'HU';
    phoneInput.value = '06 20 123 4567';
    phoneInput.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phoneInput.value, '+36201234567', 'Classic HU blur should strip 06 trunk and normalize to +36201234567');

    countrySelect.value = 'PL';
    postcodeInput.value = '00001';
    postcodeInput.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(postcodeInput.value, '00-001', 'Classic PL postcode blur should format 00001 to 00-001');

    countrySelect.value = 'CZ';
    postcodeInput.value = '11000';
    postcodeInput.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(postcodeInput.value, '110 00', 'Classic CZ postcode blur should format 11000 to 110 00');

    // Blocks checkout validation rejects bad AU phone & bad AU postcode with AU examples, then clears when fixed
    const blockPhone = document.getElementById('billing-phone');
    const blockPostcode = document.getElementById('billing-postcode');
    blockPhone.value = '12345';
    customerData.billingAddress.phone = '12345';
    blockPostcode.value = '200';
    customerData.billingAddress.postcode = '200';
    const invalidRes = checkoutValidator();
    assert.equal(invalidRes?.type, 'error');
    assert.match(invalidRes.validationErrors.billing_phone.message, /\+61 412 345 678/);
    assert.match(invalidRes.validationErrors.billing_postcode.message, /2000/);

    blockPhone.value = '0412 345 678';
    blockPhone.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    assert.equal(customerData.billingAddress.phone, '+61412345678');
    assert.equal(validationErrors.billing_phone, undefined, 'valid formatted phone must clear validation error');

    blockPostcode.value = ' 2000 ';
    blockPostcode.dispatchEvent(new window.Event('focusout', { bubbles: true }));
    assert.equal(customerData.billingAddress.postcode, '2000');
    assert.equal(validationErrors.billing_postcode, undefined, 'valid AU postcode must clear validation error');
});

test('checkout-form.js local phoneFormat strips country code and validates local format across countries', async t => {
    const checkoutFormJs = read('src/plugin-extensions/woocommerce-checkout-form/assets/checkout-form.js');
    const dom = new JSDOM(`<!doctype html><html><body>
        <form class="checkout">
            <select id="billing_country"><option value="PL" selected>PL</option><option value="AU">AU</option><option value="HU">HU</option></select>
            <input id="billing_phone" value="" />
        </form>
    </body></html>`, { url: 'http://vape.local/checkout/', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    const $ = sel => {
        const els = typeof sel === 'string'
            ? Array.from(document.querySelectorAll(sel))
            : sel ? (Array.isArray(sel) ? sel : [sel]) : [];
        const api = {
            length: els.length,
            0: els[0],
            val(v) { if (v === undefined) return els[0]?.value ?? ''; els.forEach(e => { e.value = v; }); return api; },
            attr(k, v) { if (v === undefined) return els[0]?.getAttribute(k); els.forEach(e => e.setAttribute(k, v)); return api; },
            on(ev, matchSel, fn) {
                const handler = typeof matchSel === 'function' ? matchSel : fn;
                const selector = typeof matchSel === 'string' ? matchSel : null;
                ev.split(/\s+/).forEach(name => {
                    els.forEach(e => e.addEventListener(name, evt => {
                        if (!selector || evt.target?.matches?.(selector)) handler.call(evt.target, evt);
                    }, true));
                });
                return api;
            },
            trigger(ev) { els.forEach(e => e.dispatchEvent(new window.Event(ev, { bubbles: true }))); return api; },
        };
        return api;
    };
    window.jQuery = $;
    window.oyisoCheckoutForm = {
        phoneValidation: true,
        phoneFormat: 'local',
        phoneAutoPlaceholder: true,
        phoneRules: {
            PL: { d: '48', t: '', lt: '', min: 9, max: 9, ex: '512 345 678' },
            AU: { d: '61', t: '0', lt: '0', min: 9, max: 9, ex: '0412 345 678' },
            HU: { d: '36', t: '06', lt: '06', min: 8, max: 9, ex: '06 20 123 4567' },
        },
        phoneErrorTemplate: 'Please enter a valid local phone number, e.g. %s.',
        defaultPhoneExample: '555 234 5678',
    };
    window.eval(checkoutFormJs);
    await flush();

    const phone = document.getElementById('billing_phone');
    const country = document.getElementById('billing_country');

    assert.equal(phone.getAttribute('placeholder'), '512 345 678', 'PL local mode must auto-fill PL local placeholder');
    phone.value = '+48 512 345 678';
    phone.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phone.value, '512345678', 'PL local mode must strip +48 to 9 digits');

    country.value = 'AU';
    country.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(phone.getAttribute('placeholder'), '0412 345 678', 'switching to AU must update phone placeholder to AU local example');
    phone.value = '+61 412 345 678';
    phone.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phone.value, '0412345678', 'AU local mode must convert +61 to leading 0');

    country.value = 'HU';
    country.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(phone.getAttribute('placeholder'), '06 20 123 4567', 'switching to HU must update phone placeholder to HU local example');
    phone.value = '+36 20 123 4567';
    phone.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phone.value, '06201234567', 'HU local mode must convert +36 to leading 06');
});
