const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const moduleRoot = path.join(repo, 'src/plugin-extensions/woocommerce-quick-attributes');
const bridgeSource = fs.readFileSync(path.join(moduleRoot, 'assets/quick-attributes.js'), 'utf8');
const modalsBundle = fs.readFileSync(path.join(repo, 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.js'), 'utf8');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const jquery = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/jquery/jquery.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

const flavour = { id: 12, name: 'CHUPPA CHUPPS STRAWBERRY', new: false };
const added = terms => ({ success: true, data: { terms } });

async function flush() {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 15));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
}

function clock(window) {
    let now = 0;
    let sequence = 0;
    const timers = new Map();
    window.setTimeout = (callback, delay = 0) => {
        timers.set(++sequence, { callback, at: now + delay });
        return sequence;
    };
    window.clearTimeout = id => timers.delete(id);
    return {
        advance(ms) {
            const end = now + ms;
            while (true) {
                const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                const [id, timer] = next;
                timers.delete(id);
                now = timer.at;
                timer.callback();
            }
            now = end;
        },
    };
}

function setReactValue(window, element, value) {
    const proto = element.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function fixture(t) {
    const dom = new JSDOM(
        `<button class="oyiso-qa-btn" data-taxonomy="pa_flavour" data-label="Flavour" data-idx="0">Flavour</button>` +
        `<button class="oyiso-qa-btn" data-taxonomy="pa_size" data-label="Size" data-idx="1">Size</button>` +
        `<select multiple class="attribute_values" data-taxonomy="pa_flavour"><option value="11" selected>Lemon</option></select>` +
        `<select multiple class="attribute_values" data-taxonomy="pa_size"></select>`,
        { url: 'https://vape.local/wp-admin/post.php', runScripts: 'outside-only' }
    );
    const { window } = dom;
    const errors = [];
    window.addEventListener('error', event => errors.push(event.error));
    const channels = [];
    window.MessageChannel = class extends globalThis.MessageChannel {
        constructor() {
            super();
            this.port1.unref?.();
            this.port2.unref?.();
            channels.push(this);
        }
    };
    window.requestAnimationFrame = cb => window.setTimeout(() => cb(Date.now()), 0);
    window.cancelAnimationFrame = id => window.clearTimeout(id);
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

    const timers = clock(window);
    window.eval(jquery);
    for (const script of reactScripts) {
        window.eval(script);
    }

    const $ = window.jQuery;
    const requests = [];
    $.ajaxTransport('+*', options => {
        const request = { options, aborted: false };
        requests.push(request);
        return {
            send(headers, complete) {
                request.raw = (text, status = 200) => complete(status, status === 200 ? 'OK' : 'Error', { text }, 'Content-Type: application/json\r\n');
                request.reply = (body, status = 200) => request.raw(JSON.stringify(body), status);
            },
            abort() { request.aborted = true; },
        };
    });

    window.oyisoQAConfig = {
        ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
        nonce: 'fixture-nonce',
        action: 'add',
        previewAction: 'preview',
        getTermsAction: 'terms',
    };

    window.eval(modalsBundle);
    window.eval(bridgeSource);

    t.after(() => {
        window.oyisoWcModals?.closeAll?.();
        channels.forEach(ch => { ch.port1.close(); ch.port2.close(); });
        window.close();
        assert.deepEqual(errors, []);
    });

    const isOpen = () => Boolean(window.document.querySelector('#oyiso-qa-modal'));

    return {
        window,
        $,
        requests,
        timers,
        isOpen,
        async open(taxonomy = 'pa_flavour') {
            $(`.oyiso-qa-btn[data-taxonomy="${taxonomy}"]`).trigger('click');
            await flush();
        },
        async type(value) {
            const area = window.document.querySelector('#oyiso-qa-modal-textarea');
            assert.ok(area, 'textarea must be mounted');
            setReactValue(window, area, value);
            await flush();
        },
        async click(selector) {
            const el = window.document.querySelector(selector);
            assert.ok(el, `element ${selector} must exist`);
            el.click();
            await flush();
        },
        async submit(value = flavour.name) {
            if (value !== undefined) {
                await this.type(value);
            }
            await this.click('.oyiso-qa-modal-do');
        },
    };
}

function assertIdle(f, { expectDisabled = false } = {}) {
    const doBtn = f.window.document.querySelector('.oyiso-qa-modal-do');
    if (doBtn) {
        assert.equal(doBtn.disabled, expectDisabled);
        assert.equal(f.window.document.querySelector('.oyiso-qa-modal-spinner'), null);
        assert.equal(f.window.document.querySelectorAll('.oyiso-qa-tab:disabled').length, 0);
        const area = f.window.document.querySelector('#oyiso-qa-modal-textarea');
        if (area) assert.equal(area.disabled, false);
    }
}

test('a normal reuse preserves selected terms, avoids duplicate submissions, and closes with idle controls', async t => {
    const f = fixture(t);
    await f.open();
    await f.submit();
    await f.click('.oyiso-qa-modal-do');
    assert.equal(f.requests.length, 1);
    assert.equal(new URLSearchParams(f.requests[0].options.data).get('taxonomy'), 'pa_flavour');
    f.requests[0].reply(added([flavour]));
    await flush();
    assert.deepEqual(Array.from(f.$('.attribute_values[data-taxonomy="pa_flavour"]').val()), ['11', '12']);
    assert.equal(f.isOpen(), false);
    assertIdle(f);
});

test('a stalled submission times out, restores controls, and can be retried successfully', async t => {
    const f = fixture(t);
    await f.open();
    await f.submit();
    assert.equal(f.window.document.querySelector('.oyiso-qa-modal-do').disabled, true);
    assert.ok(f.window.document.querySelector('.oyiso-qa-modal-spinner'));
    f.timers.advance(30000);
    await flush();
    assertIdle(f);
    assert.equal(f.requests[0].aborted, true);
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /超时/);
    await f.submit();
    f.requests[1].reply(added([flavour]));
    await flush();
    assert.equal(f.isOpen(), false);
});

test('HTTP failures and invalid responses leave the modal open with a visible error and usable controls', async t => {
    const f = fixture(t);
    const failures = [
        request => request.reply({ success: false, data: { message: '权限不足' } }, 403),
        request => request.reply({ success: false, data: { message: '无法添加' } }),
        request => request.raw('<html>server error</html>', 500),
        request => request.raw('<html>invalid JSON</html>'),
        request => request.reply(null),
        request => request.reply(added(null)),
        request => request.reply(added([])),
        request => request.reply(added([null])),
    ];
    for (const fail of failures) {
        await f.open();
        await f.submit();
        assert.doesNotThrow(() => fail(f.requests.at(-1)));
        await flush();
        assertIdle(f);
        assert.equal(f.isOpen(), true);
        assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-error'), true);
    }
    assert.equal(f.$.active, 0);
});

test('a failing change listener cannot strand a new-value submission or prevent a later retry', async t => {
    const f = fixture(t);
    const select = f.$('.attribute_values[data-taxonomy="pa_flavour"]');
    select.on('change.fixture', () => { throw new Error('another plugin failed'); });
    await f.open();
    await f.submit();
    assert.doesNotThrow(() => f.requests[0].reply(added([flavour])));
    await flush();
    assertIdle(f);
    assert.equal(f.isOpen(), true);
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-error'), true);
    assert.equal(f.$.active, 0);
    select.off('.fixture');
    await f.submit();
    f.requests[1].reply(added([flavour]));
    await flush();
    assert.equal(select.find('option[value="12"]').length, 1);
    assert.equal(f.isOpen(), false);
});

test('existing-value selection also recovers from a change listener exception without losing the checks', async t => {
    const f = fixture(t);
    await f.open();
    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    f.requests[0].reply({ success: true, data: { terms: [flavour] } });
    await flush();
    await f.click('.oyiso-qa-term-check');
    const select = f.$('.attribute_values[data-taxonomy="pa_flavour"]');
    select.on('change.fixture', () => { throw new Error('another plugin failed'); });
    await f.click('.oyiso-qa-modal-do');
    assertIdle(f);
    assert.equal(f.isOpen(), true);
    assert.equal(f.window.document.querySelectorAll('.oyiso-qa-term-check[data-checked]').length, 1);
    assert.match(f.$('.oyiso-qa-term-count').text(), /失败/);
    select.off('.fixture');
    await f.click('.oyiso-qa-modal-do');
    assert.equal(f.isOpen(), false);
});

test('synchronous AJAX setup errors restore the submission controls', async t => {
    const f = fixture(t);
    f.$.ajax = () => { throw new Error('AJAX setup failed'); };
    await f.open();
    await f.submit();
    assertIdle(f);
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-error'), true);
});

test('a global beforeSend cancellation cannot leave the submit button busy', async t => {
    const f = fixture(t);
    f.$.ajaxPrefilter(options => { options.beforeSend = () => false; });
    await f.open();
    await f.submit();
    assert.equal(f.requests.length, 0);
    assert.equal(f.$.active, 0);
    assertIdle(f);
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-error'), true);
});

test('cancelling and immediately reopening aborts the old request and isolates the new submission', async t => {
    const f = fixture(t);
    await f.open();
    await f.submit();
    const old = f.requests[0];
    await f.click('.oyiso-qa-modal-cancel');
    assert.equal(old.aborted, true);
    assert.equal(f.isOpen(), false);

    await f.open('pa_size');
    await f.submit('Large');
    // A late callback must not modify a newer modal session or release its busy state.
    old.options.success(added([flavour]));
    old.options.error({}, 'error');
    f.timers.advance(250);
    await flush();
    assert.equal(f.isOpen(), true);
    assert.equal(f.window.document.querySelector('.oyiso-qa-modal-do').disabled, true);
    assert.deepEqual(Array.from(f.$('.attribute_values[data-taxonomy="pa_flavour"]').val()), ['11']);

    f.requests[1].reply(added([{ id: 30, name: 'Large' }]));
    await flush();
    assert.deepEqual(Array.from(f.$('.attribute_values[data-taxonomy="pa_size"]').val()), ['30']);
    assert.equal(f.isOpen(), false);
});

test('a submission cancels pending previews so late preview results cannot replace its failure message', async t => {
    const f = fixture(t);
    await f.open();
    await f.type(flavour.name);
    f.timers.advance(200);
    await flush();
    const preview = f.requests[0];
    await f.click('.oyiso-qa-modal-do');
    assert.equal(preview.aborted, true);
    f.requests[1].reply({ success: false, data: { message: '添加失败，请重试。' } });
    await flush();
    preview.options.success({ success: true, data: { total: 1, new_vals: [], existing: [flavour] } });
    await flush();
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /添加失败/);
    assertIdle(f);
});

test('preview and existing-term requests time out with visible errors and no lingering loading indicator', async t => {
    const f = fixture(t);
    await f.open();
    await f.type(flavour.name);
    f.timers.advance(200);
    await flush();
    f.timers.advance(30000);
    await flush();
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-loading'), false);
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /超时/);

    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    f.timers.advance(30000);
    await flush();
    assert.equal(f.window.document.querySelector('.oyiso-qa-term-list .oyiso-wc-spinner'), null);
    assert.match(f.$('.oyiso-qa-term-list').text(), /超时/);
    assertIdle(f, { expectDisabled: true });
});

test('editing or closing cancels obsolete preview work before another attribute is opened', async t => {
    const f = fixture(t);
    await f.open();
    await f.type('Old');
    f.timers.advance(200);
    await flush();
    const old = f.requests[0];
    await f.type('New');
    assert.equal(old.aborted, true);
    await f.click('.oyiso-qa-modal-cancel');
    await f.open('pa_size');
    f.timers.advance(250);
    await flush();
    assert.equal(f.requests.length, 1);
    old.options.success({ success: true, data: { total: 1, new_vals: ['Old'], existing: [] } });
    await flush();
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /输入后/);
    assert.equal(f.isOpen(), true);
    assertIdle(f, { expectDisabled: true });
});

test('switching tabs keeps in-flight preview and terms requests alive without aborting or duplicating', async t => {
    const f = fixture(t);
    await f.open();
    await f.type(flavour.name);
    f.timers.advance(200);
    await flush();
    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    assert.equal(f.requests[0].aborted, false);
    assert.equal(f.requests.length, 2);
    await f.click('.oyiso-qa-tab[data-tab="new"]');
    assert.equal(f.requests[1].aborted, false);
    assert.equal(f.requests.length, 2);
    f.requests[0].reply({ success: true, data: { total: 1, new_vals: [], existing: [flavour] } });
    f.requests[1].reply({ success: true, data: { terms: [flavour] } });
    await flush();
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-loading'), false);
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /复用 1 个/);
    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    assert.equal(f.requests.length, 2);
    assert.equal(f.$('.oyiso-qa-term-item').length, 1);
    await f.click('.oyiso-qa-tab[data-tab="new"]');
    assertIdle(f);
});

test('separator-only input blocks empty submission, Ctrl+Enter submits, and inline retry recovers errors', async t => {
    const f = fixture(t);
    await f.open();

    // Delimiters only must not fire preview AJAX or enable primary submit
    await f.type(' , ， | \n ');
    f.timers.advance(250);
    await flush();
    assert.equal(f.requests.length, 0);
    assert.equal(f.window.document.querySelector('.oyiso-qa-modal-do').disabled, true);
    assert.match(f.$('#oyiso-qa-modal-preview').text(), /未识别到有效属性值/);

    // Valid input enables submit with deduped count; preview failure shows inline retry button
    await f.type('Mango, mango, Mint');
    assert.equal(f.window.document.querySelector('.oyiso-qa-modal-do').textContent.trim(), '确定添加 (2)');
    f.timers.advance(200);
    await flush();
    assert.equal(f.requests.length, 1);
    f.requests[0].reply({ success: false, data: { message: '预览异常' } });
    await flush();
    const retryBtn = f.window.document.querySelector('.oyiso-wc-qa-retry-btn');
    assert.ok(retryBtn, 'preview error renders inline retry button');
    retryBtn.click();
    await flush();
    assert.equal(f.requests.length, 2, 'retry button re-triggers preview');
    f.requests[1].reply({ success: true, data: { total: 2, new_vals: ['Mango', 'Mint'], existing: [] } });
    await flush();
    assert.equal(f.$('#oyiso-qa-modal-preview').hasClass('oyiso-qa-preview-active'), true);

    // Ctrl+Enter submits directly from textarea
    const area = f.window.document.querySelector('#oyiso-qa-modal-textarea');
    area.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    await flush();
    assert.equal(f.requests.length, 3, 'Ctrl+Enter submits from textarea');
    f.requests[2].reply(added([{ id: 41, name: 'Mango' }, { id: 42, name: 'Mint' }]));
    await flush();
    assert.equal(f.isOpen(), false);
});

test('existing tab syncs pre-selected WC terms bidirectionally and Escape clears search first', async t => {
    const f = fixture(t);
    await f.open();
    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    // id 11 (Lemon) is pre-selected in fixture <select>
    f.requests[0].reply({
        success: true,
        data: {
            terms: [
                { id: 11, name: 'Lemon' },
                { id: 12, name: 'Mango' },
                { id: 13, name: 'Mint & Ice' },
            ],
        },
    });
    await flush();

    const items = Array.from(f.window.document.querySelectorAll('.oyiso-qa-term-item'));
    assert.equal(items.length, 3);
    assert.equal(items[0].classList.contains('is-selected'), true, 'pre-selects terms already attached in WC');
    assert.equal(items[0].querySelector('.oyiso-qa-term-check').hasAttribute('data-disabled'), false, 'keeps already-attached term interactive');
    assert.equal(f.$('.oyiso-qa-term-count').text(), '已选 1 / 共 3 个');

    const selectAll = f.window.document.querySelector('.oyiso-qa-select-all');
    const deselectAll = f.window.document.querySelector('.oyiso-qa-deselect-all');
    const doBtn = f.window.document.querySelector('.oyiso-qa-modal-do');
    assert.equal(selectAll.disabled, false);
    assert.equal(deselectAll.disabled, false);
    assert.equal(doBtn.disabled, true, 'confirm stays disabled until selection differs from WC');
    assert.equal(doBtn.textContent.trim(), '确定同步');

    // Select all picks all 3 (adding 2 net new) and disables select-all
    selectAll.click();
    await flush();
    assert.equal(doBtn.disabled, false);
    assert.equal(doBtn.textContent.trim(), '确定添加 (2)');
    assert.equal(selectAll.disabled, true, 'select-all disables once all visible terms are checked');

    // Search narrows list; Escape clears search without closing modal
    const searchInput = f.window.document.querySelector('.oyiso-qa-term-search');
    setReactValue(f.window, searchInput, 'nonexistent');
    await flush();
    assert.equal(f.window.document.querySelectorAll('.oyiso-qa-term-item').length, 0);
    assert.equal(deselectAll.disabled, true, 'deselect-all disables when 0 filtered items are selected');

    searchInput.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(searchInput.value, '', 'Escape clears active search input');
    assert.equal(f.isOpen(), true, 'Escape with search query keeps modal open');
    assert.equal(f.window.document.querySelectorAll('.oyiso-qa-term-item').length, 3);

    // Uncheck Lemon (11) & Mint & Ice (13), leaving only Mango (12) -> mixed add + remove syncs cleanly to WC
    const currentItems = Array.from(f.window.document.querySelectorAll('.oyiso-qa-term-item'));
    currentItems[0].querySelector('.oyiso-qa-term-check').click();
    currentItems[2].querySelector('.oyiso-qa-term-check').click();
    await flush();
    assert.equal(doBtn.textContent.trim(), '确定同步 (1)');
    doBtn.click();
    await flush();
    assert.equal(f.isOpen(), false);
    assert.deepEqual(Array.from(f.$('.attribute_values[data-taxonomy="pa_flavour"]').val()), ['12']);

    // Reopen -> only Mango (12) is checked; unchecking all removes it from WC
    await f.open();
    await f.click('.oyiso-qa-tab[data-tab="existing"]');
    f.requests[1].reply({
        success: true,
        data: {
            terms: [
                { id: 11, name: 'Lemon' },
                { id: 12, name: 'Mango' },
                { id: 13, name: 'Mint & Ice' },
            ],
        },
    });
    await flush();
    assert.equal(f.$('.oyiso-qa-term-count').text(), '已选 1 / 共 3 个');
    f.window.document.querySelector('.oyiso-qa-deselect-all').click();
    await flush();
    const removeBtn = f.window.document.querySelector('.oyiso-qa-modal-do');
    assert.equal(removeBtn.disabled, false);
    assert.equal(removeBtn.textContent.trim(), '确定移除 (1)');
    removeBtn.click();
    await flush();
    assert.equal(f.isOpen(), false);
    assert.deepEqual(Array.from(f.$('.attribute_values[data-taxonomy="pa_flavour"]').val() || []), []);
});
