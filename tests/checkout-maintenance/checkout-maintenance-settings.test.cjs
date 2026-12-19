const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const settingsScript = fs.readFileSync(path.join(repo, 'src/admin/assets/settings-view.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

const defaults = {
    template: 'default',
    theme: 'light',
    accent: '#a36616',
    title: 'Checkout is under maintenance',
    message: 'Checkout is currently under maintenance. Please try placing your order again later.',
    button: 'Got it',
};
const templates = ['default', 'minimal', 'soft', 'sheet', 'editorial', 'banner', 'outline', 'compact'];

const settle = async () => {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
};

function setControlValue(window, input, value) {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function fixture(t, router) {
    const schema = {
        menu: [{ id: 'plugin-extensions', title: '插件扩展', pages: [{ id: 'plugin-extensions/woocommerce-checkout-maintenance', title: '下单维护' }] }],
        fields: [
            {
                key: 'oyiso-setting-1',
                id: 'template',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][template]',
                type: 'select',
                value: 'default',
                options: { default: '默认模板', minimal: '简约文字', soft: '温和居中', dark: '深色面板' },
            },
            {
                key: 'oyiso-setting-2',
                id: 'accent',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][accent]',
                type: 'widget',
                widget: 'checkout-maintenance-accent',
                value: '#a36616',
                default: '#a36616',
                widget_data: {
                    default: '#a36616',
                    presets: [
                        { color: '#a36616', label: '默认琥珀' },
                        { color: '#2563eb', label: '蓝色' },
                        { color: '#15803d', label: '绿色' },
                        { color: '#7c3aed', label: '紫色' },
                        { color: '#be123c', label: '玫红' },
                        { color: '#334155', label: '石板灰' },
                    ],
                },
            },
            {
                key: 'oyiso-setting-3',
                id: 'title',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][title]',
                type: 'text',
                value: defaults.title,
            },
            {
                key: 'oyiso-setting-4',
                id: 'button',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][button]',
                type: 'text',
                value: defaults.button,
            },
            {
                key: 'oyiso-setting-5',
                type: 'widget',
                widget: 'checkout-maintenance-preview',
                widget_data: {
                    defaults,
                    templates,
                    settingsRoot: 'oyiso[oyiso_wc_checkout_maintenance_options]',
                    previewUrl: '/preview',
                    nonce: 'preview-nonce',
                },
            },
        ],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };

    const html = `<div class="oyiso-settings" data-unique="oyiso">
        <form id="oyiso-settings-form">
            <nav id="oyiso-settings-nav"></nav>
            <div id="oyiso-settings-app"></div>
            <main class="oyiso-settings-content">
                <section class="oyiso-settings-section" data-section-id="plugin-extensions/woocommerce-checkout-maintenance">
                    <div data-setting-control="oyiso-setting-1"></div>
                    <div data-setting-control="oyiso-setting-2"></div>
                    <div data-setting-control="oyiso-setting-3"></div>
                    <textarea id="oyiso-maintenance-message" name="oyiso[oyiso_wc_checkout_maintenance_options][message]">${defaults.message}</textarea>
                    <div data-setting-control="oyiso-setting-4"></div>
                    <div data-setting-control="oyiso-setting-5"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;

    const dom = new JSDOM(html, {
        url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=plugin-extensions/woocommerce-checkout-maintenance',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const errors = [];
    const calls = [];
    window.addEventListener('error', event => errors.push(event.error));
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'settings-nonce' };
    window.fetch = async (url, options) => {
        calls.push({ url, options });
        if (router) return router(url, options);
        return { ok: true, json: async () => JSON.parse(options.body) };
    };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    const flush = window.wp.element.flushSync;
    const $ = selector => window.document.querySelector(selector);
    const click = target => flush(() => { (typeof target === 'string' ? $(target) : target).click(); });
    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    return { window, calls, flush, $, click };
}

test('React accent widget syncs presets, native color input, and hex text with one saved input', async t => {
    const f = fixture(t);
    const native = f.$('[data-oyiso-maintenance-accent]');
    const hex = f.$('[data-oyiso-maintenance-accent-hex]');
    const blue = f.$('[data-oyiso-maintenance-color="#2563eb"]');
    let changes = 0;
    f.$('#oyiso-settings-form').addEventListener('change', () => { ++changes; });

    assert.equal(native.type, 'color');
    assert.equal(f.window.document.querySelectorAll('[name="oyiso[oyiso_wc_checkout_maintenance_options][accent]"]').length, 1);

    f.click(blue);
    await settle();
    assert.equal(native.value, '#2563eb');
    assert.equal(hex.value, '#2563eb');
    assert.equal(blue.getAttribute('aria-pressed'), 'true');
    assert.ok(changes >= 1);

    f.flush(() => setControlValue(f.window, native, '#0f766e'));
    assert.equal(hex.value, '#0f766e');
    assert.equal(blue.getAttribute('aria-pressed'), 'false');

    f.flush(() => setControlValue(f.window, hex, '#ABC'));
    assert.equal(native.value, '#aabbcc');
    f.flush(() => { hex.focus(); hex.blur(); });
    assert.equal(hex.value, '#aabbcc');

    f.flush(() => setControlValue(f.window, hex, 'invalid'));
    f.flush(() => { hex.focus(); hex.blur(); });
    assert.equal(native.value, defaults.accent);
    assert.equal(hex.value, defaults.accent);

    // Reset icon button disables at default, enables after picking custom color, and restores default
    const resetBtn = f.$('[data-oyiso-color-reset]');
    assert.ok(resetBtn, 'color picker should render reset icon button');
    assert.equal(resetBtn.disabled, true);
    f.click(blue);
    await settle();
    assert.equal(resetBtn.disabled, false);
    f.click(resetBtn);
    await settle();
    assert.equal(native.value, defaults.accent);
    assert.equal(hex.value, defaults.accent);
    assert.equal(resetBtn.disabled, true);
});

test('React preview widget reads active TinyMCE or textarea, posts to PHP, and opens Base UI preview dialog', async t => {
    let hidden = false;
    let finish;
    const f = fixture(t, async (url, options) => {
        assert.equal(url, '/preview');
        assert.equal(options.method, 'POST');
        assert.equal(options.headers['X-WP-Nonce'], 'preview-nonce');
        const payload = JSON.parse(options.body);
        assert.equal(payload.message, hidden ? '<p>Code textarea</p>' : '<p><strong>Visual HTML</strong></p>');
        await new Promise(resolve => { finish = resolve; });
        return { ok: true, json: async () => ({ ...payload, template: 'banner', theme: 'dark', accent: '#2563eb', messageHtml: '<p><em>PHP filtered</em></p>' }) };
    });

    const textarea = f.$('#oyiso-maintenance-message');
    textarea.value = '<p>Code textarea</p>';
    f.window.tinymce = {
        get: id => {
            assert.equal(id, textarea.id);
            return { isHidden: () => hidden, getContent: () => '<p><strong>Visual HTML</strong></p>' };
        },
    };

    for (hidden of [false, true]) {
        f.click('[data-oyiso-checkout-maintenance-preview]');
        assert.equal(f.$('.oyiso-checkout-maintenance-preview-popup'), null);
        assert.equal(f.$('[data-oyiso-checkout-maintenance-preview]').disabled, true);
        finish();
        await settle();
        const popup = f.$('.oyiso-checkout-maintenance-preview-popup');
        assert.ok(popup);
        assert.equal(popup.dataset.template, 'banner');
        assert.equal(popup.dataset.theme, 'dark');
        assert.equal(popup.style.getPropertyValue('--oyiso-maintenance-accent'), '#2563eb');
        assert.equal(popup.querySelector('em').textContent, 'PHP filtered');
        assert.equal(f.$('[data-oyiso-checkout-maintenance-preview]').disabled, false);
        f.click('[data-oyiso-maintenance-close]');
        await settle();
        assert.equal(f.$('.oyiso-checkout-maintenance-preview-popup'), null);
    }
});

test('failed preview shows inline alert and never injects raw editor HTML', async t => {
    const f = fixture(t, async () => ({ ok: false, status: 403 }));
    f.click('[data-oyiso-checkout-maintenance-preview]');
    await settle();
    assert.equal(f.$('.oyiso-checkout-maintenance-preview-popup'), null);
    assert.equal(f.$('[data-oyiso-maintenance-preview-error]').hidden, false);
    assert.equal(f.$('[data-oyiso-checkout-maintenance-preview]').disabled, false);
});

test('visual template picker and Tiptap rich editor sync live values into saved inputs and preview', async t => {
    const schema = {
        menu: [{ id: 'plugin-extensions', title: '插件扩展', pages: [{ id: 'plugin-extensions/woocommerce-checkout-maintenance', title: '下单维护' }] }],
        fields: [
            {
                key: 'oyiso-setting-1',
                id: 'template',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][template]',
                type: 'widget',
                widget: 'checkout-maintenance-template',
                value: 'default',
                default: 'default',
                widget_data: {
                    default: 'default',
                    accent: '#a36616',
                    templates: [
                        { id: 'default', label: '标准卡片' },
                        { id: 'minimal', label: '极简纯白' },
                        { id: 'soft', label: '居中提示' },
                        { id: 'sheet', label: '底栏分隔' },
                        { id: 'editorial', label: '衬线画报' },
                        { id: 'banner', label: '顶部色头' },
                        { id: 'outline', label: '硬边线稿' },
                        { id: 'compact', label: '紧凑轻窗' },
                    ],
                },
            },
            {
                key: 'oyiso-setting-2',
                id: 'accent',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][accent]',
                type: 'widget',
                widget: 'checkout-maintenance-accent',
                value: '#a36616',
                default: '#a36616',
                widget_data: {
                    default: '#a36616',
                    presets: [{ color: '#a36616', label: '默认琥珀' }, { color: '#2563eb', label: '蓝色' }],
                },
            },
            {
                key: 'oyiso-setting-3',
                id: 'message',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][message]',
                type: 'wp_editor',
                value: '<p>Initial notice</p>',
                height: '180px',
            },
            {
                key: 'oyiso-setting-4',
                type: 'widget',
                widget: 'checkout-maintenance-preview',
                widget_data: {
                    defaults,
                    templates,
                    settingsRoot: 'oyiso[oyiso_wc_checkout_maintenance_options]',
                    previewUrl: '/preview',
                    nonce: 'preview-nonce',
                },
            },
        ],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };

    const html = `<div class="oyiso-settings" data-unique="oyiso">
        <form id="oyiso-settings-form">
            <nav id="oyiso-settings-nav"></nav>
            <div id="oyiso-settings-app"></div>
            <main class="oyiso-settings-content">
                <section class="oyiso-settings-section" data-section-id="plugin-extensions/woocommerce-checkout-maintenance">
                    <div data-setting-control="oyiso-setting-1"></div>
                    <div data-setting-control="oyiso-setting-2"></div>
                    <div data-setting-control="oyiso-setting-3"></div>
                    <div data-setting-control="oyiso-setting-4"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;

    const dom = new JSDOM(html, {
        url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=plugin-extensions/woocommerce-checkout-maintenance',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const errors = [];
    let lastPreviewPayload = null;
    window.addEventListener('error', event => errors.push(event.error));
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'settings-nonce' };
    window.fetch = async (url, options) => {
        lastPreviewPayload = JSON.parse(options.body);
        return { ok: true, json: async () => ({ ...lastPreviewPayload, messageHtml: lastPreviewPayload.message }) };
    };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    t.after(() => { window.close(); assert.deepEqual(errors, []); });

    const flush = window.wp.element.flushSync;
    const $ = selector => window.document.querySelector(selector);
    await settle();

    const templateInput = $('[name="oyiso[oyiso_wc_checkout_maintenance_options][template]"]');
    assert.equal(templateInput.value, 'default');
    const liveCard = $('.oyiso-checkout-maintenance-live-card');
    assert.ok(liveCard);
    assert.equal(liveCard.dataset.template, 'default');

    flush(() => $('[data-template-option="editorial"]').click());
    await settle();
    assert.equal(templateInput.value, 'editorial');
    assert.equal(liveCard.dataset.template, 'editorial');
    assert.equal(liveCard.dataset.theme, 'light');

    const themeInput = $('[name="oyiso[oyiso_wc_checkout_maintenance_options][theme]"]');
    assert.equal(themeInput.value, 'light');
    flush(() => $('[data-theme-option="dark"]').click());
    await settle();
    assert.equal(themeInput.value, 'dark');
    assert.equal(liveCard.dataset.theme, 'dark');

    flush(() => $('[data-oyiso-maintenance-color="#2563eb"]').click());
    await settle();
    assert.equal($('.oyiso-maintenance-template-widget').style.getPropertyValue('--oyiso-maintenance-accent'), '#2563eb');
    assert.equal(liveCard.style.getPropertyValue('--oyiso-maintenance-accent'), '#2563eb');

    const messageInput = $('[name="oyiso[oyiso_wc_checkout_maintenance_options][message]"]');
    assert.equal(messageInput.value, '<p>Initial notice</p>');

    const htmlModeButton = $('[data-editor-mode="html"]');
    assert.ok(htmlModeButton.classList.contains('oyiso-segmented-item'), 'editor mode switch must use shared SettingsSegmentedControl');
    assert.ok($('[data-theme-option="dark"]').classList.contains('oyiso-segmented-item'), 'theme mode switch must use shared SettingsSegmentedControl');
    flush(() => htmlModeButton.click());
    await settle();
    const sourceArea = $('.oyiso-rich-editor-source');
    assert.ok(sourceArea);
    flush(() => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(
            sourceArea,
            '<p><strong>Tiptap HTML</strong><script>alert(1)</script><a href="javascript:alert(1)">bad</a></p>'
        );
        sourceArea.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await settle();
    assert.equal(liveCard.querySelector('[data-oyiso-live-message] strong').textContent, 'Tiptap HTML');
    assert.equal(liveCard.querySelector('[data-oyiso-live-message] script'), null);
    assert.equal(liveCard.querySelector('[data-oyiso-live-message] a'), null);

    flush(() => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(sourceArea, '<p><strong>Tiptap HTML</strong></p>');
        sourceArea.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await settle();
    assert.equal(messageInput.value, '<p><strong>Tiptap HTML</strong></p>');

    flush(() => $('[data-oyiso-checkout-maintenance-preview]').click());
    await settle();
    assert.equal(lastPreviewPayload.template, 'editorial');
    assert.equal(lastPreviewPayload.theme, 'dark');
    assert.equal(lastPreviewPayload.accent, '#2563eb');
    assert.equal(lastPreviewPayload.message, '<p><strong>Tiptap HTML</strong></p>');
    assert.equal($('.oyiso-checkout-maintenance-preview-popup').dataset.template, 'editorial');
    assert.equal($('.oyiso-checkout-maintenance-preview-popup').dataset.theme, 'dark');
});
