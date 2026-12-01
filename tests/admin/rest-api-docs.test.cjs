const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const markdown = read('README.md').split('## 设置 REST API')[1].trim();
const renderer = read('src/ai-agent/assets/lib/markdown-it.min.js');
const script = read('src/admin/assets/rest-api-docs.js');
const endpoint = 'http://vape.local/?rest_route=/oyiso/v1/settings&lang=zh';

function openDocs(t, { clipboard, execCommand, render = true } = {}) {
    const dom = new JSDOM(`
        <div data-oyiso-rest-api-docs>
            <button type="button" data-copy-prompt hidden><span data-copy-label>复制给 AI</span></button>
            <span role="status" data-copy-status></span>
            <div data-copy-manual hidden><textarea readonly></textarea></div>
            <div data-rest-api-content><pre></pre></div>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/' });
    t.after(() => dom.window.close());
    const { document, navigator } = dom.window;
    document.querySelector('[data-oyiso-rest-api-docs]').dataset.endpoint = endpoint;
    document.querySelector('pre').textContent = markdown;
    Object.defineProperty(navigator, 'clipboard', { value: clipboard });
    document.execCommand = command => execCommand?.(command, document.activeElement);
    if (render) dom.window.eval(renderer);
    dom.window.eval(script);
    return document;
}

async function clickCopy(document) {
    const button = document.querySelector('[data-copy-prompt]');
    assert.equal(button.hidden, false);
    button.focus();
    button.click();
    await new Promise(resolve => setImmediate(resolve));
    return button;
}

test('the README provides the endpoint, field groups and JSON example', t => {
    const document = openDocs(t);
    const methods = Array.from(document.querySelectorAll('[data-method]'), code => code.textContent);
    assert.deepEqual(methods, ['GET', 'PATCH']);
    const groups = Array.from(document.querySelectorAll('.oyiso-rest-api-fields details'));
    assert.deepEqual(groups.map(group => group.querySelector('summary').textContent), ['功能开关', '变体工具', '结账维护文案']);
    assert.deepEqual(groups.map(group => group.open), [true, false, false]);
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
