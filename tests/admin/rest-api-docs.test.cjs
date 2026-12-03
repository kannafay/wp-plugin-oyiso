const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(root, '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const markdown = read('README.md').split('## 设置 REST API')[1].trim();
const renderer = read('src/ai-agent/assets/lib/markdown-it.min.js');
const settingsScript = read('src/admin/assets/settings-view.js');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });
const endpoint = 'http://vape.local/?rest_route=/oyiso/v1/settings&lang=zh';

function openDocs(t, { clipboard, execCommand, render = true } = {}) {
    const schema = {
        menu: [{ id: 'rest-api', title: 'REST API', pages: [{ id: 'rest-api', title: 'REST API' }] }],
        fields: [{
            key: 'oyiso-setting-1',
            type: 'widget',
            widget: 'rest-api-docs',
            widget_data: { markdown, endpoint, missing: false },
        }],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };
    const dom = new JSDOM(`
        <div class="oyiso-settings" data-unique="oyiso">
            <form id="oyiso-settings-form">
                <nav id="oyiso-settings-nav"></nav>
                <div id="oyiso-settings-app"></div>
                <main class="oyiso-settings-content">
                    <section class="oyiso-settings-section" data-section-id="rest-api">
                        <div data-setting-control="oyiso-setting-1"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=rest-api', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document, navigator } = window;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard });
    document.execCommand = command => execCommand?.(command, document.activeElement);
    for (const source of reactScripts) window.eval(source);
    if (render) window.eval(renderer);
    window.eval(settingsScript);
    return document;
}

async function clickCopy(document) {
    const button = document.querySelector('[data-copy-prompt]');
    assert.equal(button.hidden, false);
    button.focus();
    button.click();
    await new Promise(resolve => setTimeout(resolve, 35));
    return button;
}

test('the README provides the endpoint, field groups and JSON example', t => {
    const document = openDocs(t);
    const methods = Array.from(document.querySelectorAll('[data-method]'), code => code.textContent);
    assert.deepEqual(methods, ['GET', 'PATCH']);
    const groups = Array.from(document.querySelectorAll('.oyiso-rest-api-fields [data-rest-api-group]'));
    assert.deepEqual(groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').textContent), ['功能开关', '变体工具', '结账维护文案']);
    assert.deepEqual(groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').getAttribute('aria-expanded')), ['true', 'false', 'false']);
    const example = JSON.parse(document.querySelector('pre code.language-json').textContent);
    assert.equal(example.oyiso_wc_product_table_enabled, true);
});

test('copy for AI includes the real endpoint and the complete README reference', async t => {
    let text;
    const document = openDocs(t, { clipboard: { writeText: async value => { text = value; } } });
    const button = await clickCopy(document);
    assert.ok(text.includes(endpoint));
    assert.ok(text.includes(markdown));
    assert.match(text, /## 我的需求\n$/);
    assert.equal(button.textContent, '已复制');
    assert.equal(document.querySelector('[data-copy-manual]').hidden, true);
});

test('HTTP selection fallback copies even when Markdown is unavailable', async t => {
    let text;
    const document = openDocs(t, {
        render: false,
        execCommand: (command, buffer) => {
            assert.equal(command, 'copy');
            assert.equal(buffer.selectionEnd, buffer.value.length);
            text = buffer.value;
            return true;
        },
    });
    const button = await clickCopy(document);
    assert.ok(text.includes(markdown));
    assert.equal(document.activeElement, button);
    assert.equal(document.querySelector('.oyiso-rest-api-copy-buffer'), null);
    assert.equal(button.textContent, '已复制');
});

test('blocked clipboard access shows a selected manual copy instead of reporting success', async t => {
    const document = openDocs(t, {
        clipboard: { writeText: async () => { throw new Error('denied'); } },
        execCommand: () => false,
    });
    const button = await clickCopy(document);
    const fallback = document.querySelector('[data-copy-manual]');
    const field = fallback.querySelector('textarea');
    assert.equal(fallback.hidden, false);
    assert.equal(document.activeElement, field);
    assert.equal(field.selectionEnd, field.value.length);
    assert.ok(field.value.includes(endpoint));
    assert.equal(button.textContent, '复制给 AI');
});
