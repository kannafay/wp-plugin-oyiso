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

function mountCheckoutFormSettings(t, { coreValue = {}, customValue = [], countriesValue = [] } = {}) {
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
            { key: 'cf-tabs', titles: ['核心字段', '额外字段', '国家预设'], icons: ['fas fa-sliders-h', 'fas fa-list-ul', 'fas fa-globe'] },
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
                        { key: 'phone', label: '联系电话', group: 'contact', modes: ['default', 'optional', 'required', 'hidden'], supportsPlaceholder: true },
                        { key: 'order_comments', label: '订单备注', group: 'order', modes: ['default', 'optional', 'hidden'], supportsPlaceholder: true },
                    ],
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
            {
                key: 'ctrl-countries',
                id: 'oyiso_wc_checkout_form_countries',
                name: 'oyiso[oyiso_wc_checkout_form_countries]',
                type: 'widget',
                widget: 'checkout-form-countries',
                title: '',
                value: countriesValue,
                default: [],
                widget_data: {
                    presets: [
                        { code: 'PL', name: '波兰（PL）', summary: '波兰预设', tags: ['街道/门牌号拆分', 'XX-XXX 邮编', '+48 手机校验'] },
                    ],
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
                                                    <div class="oyiso-settings-tab-content" id="cf-tabs-panel-2" data-settings-tab="cf-tabs" data-tab-index="2" hidden>
                                                        <div class="oyiso-setting oyiso-setting-widget" data-setting-id="oyiso_wc_checkout_form_countries">
                                                            <div class="oyiso-setting-body"><div data-setting-control="ctrl-countries"></div></div>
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

    // Click "隐藏" on company
    const companyGroup = document.querySelector('[aria-label="公司名称显示状态"]');
    assert.ok(companyGroup);
    const hideBtn = [...companyGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '隐藏');
    assert.ok(hideBtn);
    hideBtn.click();
    await flush();

    const parsed1 = JSON.parse(coreInput.value);
    assert.equal(parsed1.company.mode, 'hidden');

    // Copy toggle should be disabled when hidden
    const companyCopyBtn = document.querySelector('[aria-label="编辑公司名称文案"]');
    assert.equal(companyCopyBtn.disabled, true);

    // Edit phone copy
    const phoneCopyBtn = document.querySelector('[aria-label="编辑联系电话文案"]');
    phoneCopyBtn.click();
    await flush();

    const phoneRow = phoneCopyBtn.closest('.oyiso-cf-core-row');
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

    // Revert button should appear and restore empty rules
    const revertBtn = document.querySelector('.oyiso-settings-revert');
    assert.ok(revertBtn, 'Revert button should become visible after edits');
    revertBtn.click();
    await flush();
    assert.equal(coreInput.value, '{}');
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

test('CheckoutFormCountriesWidget toggles Poland preset and serializes array cleanly', async t => {
    const { document } = mountCheckoutFormSettings(t, { countriesValue: ['PL'] });
    await flush();

    const countriesInput = document.querySelector('input[name="oyiso[oyiso_wc_checkout_form_countries]"]');
    assert.ok(countriesInput);
    assert.equal(countriesInput.value, '["PL"]');

    const plSwitch = document.querySelector('[aria-label="启用波兰（PL）结账预设"]');
    assert.ok(plSwitch);
    plSwitch.click();
    await flush();
    assert.equal(countriesInput.value, '[]');

    plSwitch.click();
    await flush();
    assert.equal(countriesInput.value, '["PL"]');
});
