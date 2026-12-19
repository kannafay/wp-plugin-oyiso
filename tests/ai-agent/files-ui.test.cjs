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

const settle = async () => {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 20));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
};
const file = (id, name = 'reference.md') => ({ id, name, mime: 'text/plain', size: 1200, run_id: 12, run_title: '资料分析', created: '2026-10-20 12:00:00', legacy: false });
const page = (items = [file(1), file(2, 'source.pdf')], extra = {}) => ({ items, total: items.length, bytes: 2400, pages: 1, directory: 'D:/private/files', migration: { remaining: 0, failed: 0 }, ...extra });

function setInputValue(window, input, value) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function fixture(t, route = () => page()) {
    const schema = {
        menu: [{ id: 'ai-agent', title: 'AI Agent', pages: [{ id: 'ai-agent/agent-files', title: '文件管理', editable: false }] }],
        fields: [{ key: 'oyiso-setting-1', type: 'widget', widget: 'agent-files' }],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };
    const html = `<div class="oyiso-settings" data-unique="oyiso">
        <form id="oyiso-settings-form">
            <nav id="oyiso-settings-nav"></nav>
            <div id="oyiso-settings-app"></div>
            <main class="oyiso-settings-content">
                <section class="oyiso-settings-section" data-section-id="ai-agent/agent-files">
                    <div data-setting-control="oyiso-setting-1"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;
    const dom = new JSDOM(html, { url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=ai-agent/agent-files', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-settings-nonce' };
    window.oyisoAgentFiles = { url: 'https://vape.local/wp-json/oyiso-agent/v1/', nonce: 'fixture-nonce' };
    const calls = [], errors = [], objects = [], revoked = [], observers = [];
    window.IntersectionObserver = class {
        constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
        observe(target) { this.targets.add(target); }
        unobserve(target) { this.targets.delete(target); }
        disconnect() { this.targets.clear(); }
    };
    window.URL.createObjectURL = blob => { objects.push(blob); return `blob:https://vape.local/preview-${objects.length}`; };
    window.URL.revokeObjectURL = url => revoked.push(url);
    window.HTMLMediaElement.prototype.pause = function () { this.dataset.paused = 'true'; };
    window.HTMLMediaElement.prototype.load = function () { this.dataset.released = 'true'; };
    window.addEventListener('error', event => errors.push(event.error));
    window.fetch = async (url, options) => {
        calls.push({ route: url.replace(window.oyisoAgentFiles.url, ''), options });
        const result = await route(calls.at(-1).route, options);
        return { ok: result.ok !== false, status: result.status || 200, json: async () => result.body || result };
    };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    const flush = window.wp.element.flushSync;
    const $ = selector => window.document.querySelector(selector);
    const click = target => flush(() => { (typeof target === 'string' ? $(target) : target).click(); });
    const chooseSelect = (triggerSelector, optionLabel) => {
        click(triggerSelector);
        const option = [...window.document.querySelectorAll('[role="option"]')].find(item => item.textContent.trim() === optionLabel);
        assert.ok(option, `missing option ${optionLabel}`);
        click(option);
    };
    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    return {
        window,
        calls,
        objects,
        revoked,
        flush,
        click,
        chooseSelect,
        typeSearch: value => flush(() => setInputValue(window, $('#oyiso-agent-files-search'), value)),
        showThumbnails: () => flush(() => observers.forEach(observer => observer.callback([...observer.targets].map(target => ({ target, isIntersecting: true }))))),
        $,
    };
}

test('file manager lists mixed files safely and sends search and type filters without dirtying settings', async t => {
    const f = fixture(t, () => page([file(1, '<img src=x onerror=alert(1)>.md'), { ...file(2, 'photo.webp'), mime: 'image/webp' }]));
    await settle();
    assert.equal(f.$('[data-files-body] img[src]'), null);
    assert.match(f.$('[data-files-body]').textContent, /<img src=x onerror=alert\(1\)>/);
    assert.match(f.$('[data-files-body]').textContent, /图片/);
    assert.equal(f.calls[0].options.headers['X-WP-Nonce'], 'fixture-nonce');
    let changes = 0; f.$('#oyiso-settings-form').addEventListener('change', () => changes++);
    f.typeSearch('price & sku');
    f.chooseSelect('#oyiso-agent-files-type', '文本与代码');
    await settle();
    assert.equal(changes, 0);
    const query = new URLSearchParams(f.calls.at(-1).route.split('?')[1]);
    assert.equal(query.get('search'), 'price & sku'); assert.equal(query.get('type'), 'text');
});

test('file deletion requires confirmation and batch deletion emits the deleted IDs', async t => {
    let removed = false;
    const f = fixture(t, (route, options) => options.method === 'DELETE' ? (removed = true, { deleted: JSON.parse(options.body).ids }) : page(removed ? [] : [file(1), file(2)]));
    await settle();
    f.click('[data-files-all]');
    f.click('[data-files-delete-selected]');
    assert.equal(f.calls.filter(call => call.options.method === 'DELETE').length, 0);
    assert.ok(f.$('.oyiso-agent-files-confirm'));
    assert.match(f.$('[data-files-delete-description]').textContent, /2 个/);
    f.click('[data-files-delete-cancel]');
    await settle();
    assert.equal(f.$('.oyiso-agent-files-confirm'), null);
    f.click('[data-files-delete-selected]');
    f.click('[data-files-delete-close]');
    await settle();
    assert.equal(f.$('.oyiso-agent-files-confirm'), null);
    assert.equal(f.calls.filter(call => call.options.method === 'DELETE').length, 0);
    f.click('[data-files-delete-selected]');
    let notified; f.window.document.addEventListener('oyiso-agent-files-deleted', event => { notified = [...event.detail]; });
    f.click('[data-files-delete-confirm]'); await settle();
    assert.deepEqual(notified, [1, 2]);
    assert.equal(f.$('.oyiso-agent-files-confirm'), null);
    assert.match(f.$('[data-files-body]').textContent, /暂无/);
    assert.ok(f.$('[data-files-body] .oyiso-empty-state .oyiso-empty-state-art'), 'empty files table should render centered illustration');
});

test('failed deletion keeps the confirmation dialog and selection for retry', async t => {
    const f = fixture(t, (_, options) => options.method === 'DELETE' ? { ok: false, status: 409, body: { message: '对话正在执行' } } : page());
    await settle();
    f.click('[aria-label="删除附件：reference.md"]');
    f.click('[data-files-delete-confirm]');
    await settle();
    assert.ok(f.$('.oyiso-agent-files-confirm'));
    assert.equal(f.$('[data-files-delete-error]').hidden, false);
    assert.equal(f.$('[data-files-delete-error]').textContent, '对话正在执行');
    assert.equal(f.$('[data-files-delete-confirm]').disabled, false);
    assert.equal(f.$('[data-files-body]').querySelectorAll('tr').length, 2);
});

test('migration state and failures are visible and retry refreshes the list', async t => {
    let migrated = false;
    const f = fixture(t, route => route === 'files/migrate' ? (migrated = true, { migrated: 1, remaining: 0, failed: 0 }) : page([file(1)], { migration: { remaining: migrated ? 0 : 1, failed: migrated ? 0 : 1 } }));
    await settle();
    assert.equal(f.$('[data-files-migration]').hidden, false);
    assert.match(f.$('[data-files-migrate]').textContent, /重试迁移/);
    f.click('[data-files-migrate]'); await settle();
    assert.equal(f.$('[data-files-migration]').hidden, true);
    assert.equal(f.$('[data-files-migrate]').disabled, false);
});

test('stale search responses cannot overwrite a newer file selection', async t => {
    let first;
    const f = fixture(t, route => new URLSearchParams(route.split('?')[1]).get('search') === 'new' ? page([file(3, 'new.md')]) : new Promise(resolve => { first = resolve; }));
    await settle();
    f.typeSearch('new');
    f.click('[data-files-search]'); await settle();
    assert.match(f.$('[data-files-body]').textContent, /new.md/);
    first(page([file(1, 'old.md')])); await settle();
    assert.doesNotMatch(f.$('[data-files-body]').textContent, /old.md/);
});

test('image preview uses authenticated bytes and safely renders filenames then releases its URL on close', async t => {
    const photo = { ...file(5, '<img onerror=alert(1)>.webp'), mime: 'image/webp' };
    const f = fixture(t, route => route === 'files/5' ? { name: photo.name, mime: photo.mime, data: Buffer.from('private bytes').toString('base64') } : page([photo]));
    await settle();
    const trigger = f.$('[aria-label^="在线预览："]');
    f.click(trigger); await settle();
    assert.ok(f.$('.oyiso-agent-file-preview-popup'));
    assert.equal(f.$('.oyiso-agent-file-preview-actions a').textContent, '下载');
    assert.equal(f.$('.oyiso-agent-file-preview-popup h2').textContent, photo.name);
    assert.equal(f.$('.oyiso-agent-file-preview-popup img').src, 'blob:https://vape.local/preview-1');
    assert.equal(f.$('.oyiso-agent-file-preview-popup img').alt, photo.name);
    assert.equal(f.$('.oyiso-agent-file-preview-popup h2 img'), null);
    assert.equal(f.objects[0].type, 'image/webp'); assert.equal(f.objects[0].size, 13);
    const request = f.calls.find(call => call.route === 'files/5');
    assert.equal(request.options.credentials, 'same-origin'); assert.equal(request.options.headers['X-WP-Nonce'], 'fixture-nonce');
    f.click('[aria-label="关闭预览"]'); await settle();
    assert.equal(f.$('.oyiso-agent-file-preview-popup'), null);
    assert.deepEqual(f.revoked, ['blob:https://vape.local/preview-1']);
});

test('video preview provides native controls and stops playback when deleted or closed', async t => {
    const video = { ...file(6, 'clip.mp4'), mime: 'video/mp4' };
    const f = fixture(t, route => route === 'files/6' ? { name: video.name, mime: video.mime, data: Buffer.from('video bytes').toString('base64') } : page([video]));
    await settle();
    f.click('[aria-label^="在线预览："]'); await settle();
    const player = f.$('.oyiso-agent-file-preview-popup video');
    assert.equal(player.controls, true); assert.equal(player.playsInline, true); assert.equal(player.autoplay, false);
    assert.equal(player.preload, 'metadata'); assert.match(f.$('[data-files-body]').textContent, /视频/);
    f.flush(() => f.window.document.dispatchEvent(new f.window.CustomEvent('oyiso-agent-files-deleted', { detail: [6] })));
    await settle();
    assert.equal(f.$('.oyiso-agent-file-preview-popup'), null);
    assert.equal(player.dataset.paused, 'true'); assert.equal(player.dataset.released, 'true');
    assert.equal(f.revoked.length, 1);
});

test('preview rejects active file content and offers retry after access or network failure', async t => {
    const photo = { ...file(5, 'photo.png'), mime: 'image/png' }; let attempt = 0;
    const f = fixture(t, route => route !== 'files/5' ? page([photo]) : ++attempt === 1 ? { ok: false, status: 401, body: { message: '请重新登录' } } : { name: 'bad.html', mime: 'text/html', data: btoa('<script>alert(1)</script>') });
    await settle();
    f.click('[aria-label^="在线预览："]'); await settle();
    assert.match(f.$('.oyiso-agent-file-preview-status').textContent, /重新登录/);
    f.click('.oyiso-agent-file-preview-retry'); await settle();
    assert.match(f.$('.oyiso-agent-file-preview-status').textContent, /暂不支持/);
    assert.equal(f.$('.oyiso-agent-file-preview-content').childElementCount, 0);
    assert.equal(f.objects.length, 0);
});

test('closing a pending preview aborts it and stale responses cannot reopen or replace a newer image', async t => {
    const photoA = { ...file(5, 'old.png'), mime: 'image/png' };
    const photoB = { ...file(6, 'new.png'), mime: 'image/png' };
    let finish;
    const f = fixture(t, route => route === 'files/5' ? new Promise(resolve => { finish = resolve; }) : route === 'files/6' ? { name: 'new.png', mime: 'image/png', data: btoa('new bytes') } : page([photoA, photoB]));
    await settle();
    f.click('[aria-label="在线预览：old.png"]'); await settle();
    const first = f.calls.find(call => call.route === 'files/5');
    f.click('[aria-label="关闭预览"]'); await settle();
    assert.equal(first.options.signal.aborted, true);
    f.click('[aria-label="在线预览：new.png"]'); await settle();
    finish({ name: 'old.png', mime: 'image/png', data: btoa('old bytes') }); await settle();
    assert.equal(f.$('.oyiso-agent-file-preview-popup h2').textContent, 'new.png');
    assert.equal(f.objects.length, 1);
    f.click('[aria-label="关闭预览"]'); await settle();
    assert.equal(f.$('.oyiso-agent-file-preview-popup'), null);
    assert.equal(f.revoked.length, 1);
});

test('visible thumbnails load through the private attachment API and are released when the list refreshes', async t => {
    const photo = { ...file(5, 'photo.webp'), mime: 'image/webp' };
    const f = fixture(t, route => route === 'files/5' ? { name: photo.name, mime: photo.mime, data: btoa('private thumbnail') } : page([photo]));
    await settle(); assert.equal(f.calls.some(call => call.route === 'files/5'), false);
    f.showThumbnails(); await settle();
    const image = f.$('.oyiso-agent-files-thumb img');
    assert.equal(image.src, 'blob:https://vape.local/preview-1'); assert.equal(image.width, 40); assert.equal(image.height, 40);
    f.flush(() => image.dispatchEvent(new f.window.Event('load')));
    assert.equal(image.hidden, false); assert.equal(f.$('.oyiso-agent-files-thumb-icon').hidden, true);
    const request = f.calls.find(call => call.route === 'files/5');
    assert.equal(request.options.credentials, 'same-origin'); assert.equal(request.options.headers['X-WP-Nonce'], 'fixture-nonce');
    f.click('[aria-label="预览缩略图：photo.webp"]'); await settle();
    assert.ok(f.$('.oyiso-agent-file-preview-popup'));
    f.click('[aria-label="关闭预览"]'); await settle();
    f.click('[data-files-refresh]'); await settle();
    assert.ok(f.revoked.includes('blob:https://vape.local/preview-1'));
    f.showThumbnails(); await settle();
    f.flush(() => f.$('.oyiso-agent-files-thumb img').dispatchEvent(new f.window.Event('error')));
    assert.equal(f.$('.oyiso-agent-files-thumb img'), null);
    assert.equal(f.$('.oyiso-agent-files-thumb-icon').hidden, false);
    assert.equal(f.$('[data-files-notice]').textContent, '');
});

test('a changed search aborts pending thumbnails and late private bytes never enter the new rows', async t => {
    const photo = { ...file(5, 'old.webp'), mime: 'image/webp' }; let finish;
    const f = fixture(t, route => route === 'files/5' ? new Promise(resolve => { finish = resolve; }) : page(new URLSearchParams(route.split('?')[1]).get('search') === 'new' ? [file(6, 'new.md')] : [photo]));
    await settle(); f.showThumbnails(); await settle();
    const request = f.calls.find(call => call.route === 'files/5');
    f.typeSearch('new'); f.click('[data-files-search]'); await settle();
    assert.equal(request.options.signal.aborted, true);
    finish({ name: photo.name, mime: photo.mime, data: btoa('old image') }); await settle();
    assert.match(f.$('[data-files-body]').textContent, /new.md/);
    assert.equal(f.$('[data-files-body] img'), null);
    assert.equal(f.objects.length, 0);
});

test('delete confirm and file preview preserve content during exit animation and clean up on completion', async t => {
    const photo = { ...file(7, 'banner.webp'), mime: 'image/webp' };
    const f = fixture(t, route => route === 'files/7'
        ? { name: photo.name, mime: photo.mime, data: Buffer.from('private bytes').toString('base64') }
        : page([photo, file(8, 'note.md')]));
    await settle();

    const holdExitAnimation = popup => {
        let finish;
        const finished = new Promise(resolve => { finish = resolve; });
        const anim = {
            finished,
            effect: { getTiming: () => ({ duration: 200, iterations: 1 }) },
        };
        popup.getAnimations = () => (popup.hasAttribute('data-ending-style') ? [anim] : []);
        return () => finish();
    };

    // 1. Delete AlertDialog preserves selected count during close animation (never flashes to "0 个")
    f.click('[data-files-all]');
    f.click('[data-files-delete-selected]');
    const deletePopup = f.$('.oyiso-agent-files-confirm');
    assert.ok(deletePopup);
    assert.match(deletePopup.querySelector('[data-files-delete-description]').textContent, /所选 2 个/);
    const finishDeleteExit = holdExitAnimation(deletePopup);
    f.click('[data-files-delete-cancel]');
    await settle();
    assert.ok(f.$('.oyiso-agent-files-confirm'), 'delete dialog stays mounted during exit transition');
    assert.match(deletePopup.querySelector('[data-files-delete-description]').textContent, /所选 2 个/);
    finishDeleteExit();
    await settle();
    assert.equal(f.$('.oyiso-agent-files-confirm'), null);

    // 2. Preview Dialog preserves image & title during close animation and revokes blob URL once exit completes
    f.click('[aria-label="在线预览：banner.webp"]');
    await settle();
    const previewPopup = f.$('.oyiso-agent-file-preview-popup');
    assert.ok(previewPopup);
    assert.equal(previewPopup.querySelector('img')?.src, 'blob:https://vape.local/preview-1');
    const finishPreviewExit = holdExitAnimation(previewPopup);
    f.click('[aria-label="关闭预览"]');
    await settle();
    assert.ok(f.$('.oyiso-agent-file-preview-popup'), 'preview dialog stays mounted during exit transition');
    assert.equal(previewPopup.querySelector('h2')?.textContent, 'banner.webp');
    assert.equal(previewPopup.querySelector('img')?.src, 'blob:https://vape.local/preview-1');
    assert.deepEqual(f.revoked, [], 'blob URL is not revoked before exit animation finishes');
    finishPreviewExit();
    await settle();
    assert.equal(f.$('.oyiso-agent-file-preview-popup'), null);
    assert.deepEqual(f.revoked, ['blob:https://vape.local/preview-1']);
});
