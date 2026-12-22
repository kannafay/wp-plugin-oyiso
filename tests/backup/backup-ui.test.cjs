const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { JSDOM } = require('jsdom');
const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const phpPath = path.join(repo, 'src/update-backup/backup/index.php').replaceAll('\\', '/').replaceAll("'", "\\'");
const widgetData = JSON.parse(execFileSync('php', ['-r', `define('ABSPATH', '/'); function add_action(...$args){} function admin_url($path){return 'https://vape.local/wp-admin/'.$path;} function wp_create_nonce($action){return 'fixture-'.$action;} function add_query_arg($args,$url){return $url.(str_contains($url,'?')?'&':'?').http_build_query($args);} function is_multisite(){return false;} function get_current_blog_id(){return 1;} require '${phpPath}'; echo json_encode(Oyiso_Plugin_Backup::widgetData());`], { encoding: 'utf8' }));
const settingsScript = fs.readFileSync(path.join(repo, 'src/admin/assets/settings-view.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });
const payload = { plugin: 'oyiso', option_name: 'oyiso', blog_id: 1, data: { html: `<p>中文 O'Reilly \\ "quoted"</p>` } };

function fixture(t, router = () => ({ success: true, data: { message: '恢复成功' } })) {
    const schema = {
        menu: [{ id: 'oyiso-update-backup', title: '站点维护', pages: [{ id: 'oyiso-backup', title: '备份与恢复' }] }],
        fields: [{ key: 'oyiso-setting-1', type: 'widget', widget: 'plugin-backup', widget_data: widgetData }],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };
    const html = `<div class="oyiso-settings" data-unique="oyiso">
        <form id="oyiso-settings-form">
            <nav id="oyiso-settings-nav"></nav>
            <div id="oyiso-settings-app"></div>
            <main class="oyiso-settings-content">
                <section class="oyiso-settings-section" data-section-id="oyiso-backup">
                    <div data-setting-control="oyiso-setting-1"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;
    const dom = new JSDOM(html, { url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=oyiso-backup', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    const $ = selector => window.document.querySelector(selector);
    const errors = []; const calls = []; const confirmations = []; const reloads = [];
    window.addEventListener('error', event => errors.push(event.error));
    window.matchMedia = query => ({ matches: true, media: query });
    window.confirm = message => { confirmations.push(message); return true; };
    const nativeTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, delay, ...args) => delay === 800 ? reloads.push(fn) : nativeTimeout(fn, delay, ...args);
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    window.oyisoPluginBackup = { ajaxUrl: 'https://vape.local/wp-admin/admin-ajax.php', nonce: 'fixture-import-nonce', maxBytes: 2097152 };
    window.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => router(url, options) }; };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    // Delegate React Base UI confirm host to window.confirm for unit assertions.
    window.oyisoSettingsConfirm = options => Promise.resolve(window.confirm(options.description));
    const flush = window.wp.element.flushSync;
    let files = [];
    const input = $('#oyiso-plugin-backup-file');
    Object.defineProperty(input, 'files', { get: () => files });
    Object.defineProperty(input, 'value', { get: () => files.length ? 'C:\\fakepath\\backup.json' : '', set: value => { if (!value) files = []; } });
    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    return {
        window, $, calls, confirmations, reloads, flush,
        select: (text = JSON.stringify(payload), name = 'backup.json') => {
            files = [new window.File([text], name, { type: 'application/json' })];
            flush(() => input.dispatchEvent(new window.Event('change', { bubbles: true })));
        },
    };
}

async function until(check) {
    for (let count = 0; count < 50; count++) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.ok(check(), 'Expected the asynchronous backup operation to finish.');
}

test('export uses the authenticated download link, toggles secret inclusion cleanly, and choosing a file does not dirty the settings form', t => {
    const f = fixture(t);
    const url = new URL(f.$('#oyiso-plugin-backup-export').href);
    assert.equal(url.pathname, '/wp-admin/admin-post.php');
    assert.equal(url.searchParams.get('action'), 'oyiso_plugin_backup_export');
    assert.equal(url.searchParams.get('include_secrets'), '1');
    assert.equal(url.searchParams.get('_wpnonce'), 'fixture-oyiso_plugin_backup_export_secrets');

    let changed = 0; f.$('form').addEventListener('change', () => changed++);
    const toggle = f.$('#oyiso-plugin-backup-include-secrets');
    assert.ok(toggle, 'include-secrets checkbox renders in download card');
    f.flush(() => toggle.click());
    const redactedUrl = new URL(f.$('#oyiso-plugin-backup-export').href);
    assert.equal(redactedUrl.searchParams.get('include_secrets'), null);
    assert.equal(redactedUrl.searchParams.get('_wpnonce'), 'fixture-oyiso_plugin_backup_export');
    assert.equal(changed, 0, 'toggling include-secrets must not dirty the settings form');

    assert.equal(f.$('#oyiso-plugin-backup-import').disabled, true);
    let picked = 0; f.$('#oyiso-plugin-backup-file').click = () => picked++;
    f.$('#oyiso-plugin-backup-choose').click(); assert.equal(picked, 1);
    f.select(undefined, '<img src=x onerror=alert(1)>.json');
    assert.equal(changed, 0); assert.equal(f.calls.length, 0);
    assert.equal(f.$('#oyiso-plugin-backup-import').disabled, false);
    assert.equal(f.$('#oyiso-plugin-backup-file-meta').hidden, false);
    assert.equal(f.$('#oyiso-plugin-backup-file-name').querySelector('img'), null);
    f.flush(() => f.$('#oyiso-plugin-backup-file-remove').click());
    assert.equal(f.$('#oyiso-plugin-backup-import').disabled, true);
    assert.equal(f.$('#oyiso-plugin-backup-file-meta').hidden, true);
});

test('the browser reads the selected JSON and posts only its text with a nonce, never multipart data', async t => {
    const f = fixture(t); const text = JSON.stringify(payload);
    f.select(text);
    f.flush(() => f.$('#oyiso-plugin-backup-import').click());
    f.$('#oyiso-plugin-backup-import').click();
    await until(() => f.reloads.length === 1 && f.$('#oyiso-plugin-backup-status').className === 'is-success');
    assert.equal(f.calls.length, 1); assert.equal(f.confirmations.length, 1);
    const { options } = f.calls[0];
    assert.equal(options.method, 'POST'); assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store');
    assert.ok(options.body instanceof f.window.URLSearchParams);
    assert.deepEqual([...options.body.keys()], ['action', 'nonce', 'backup']);
    assert.equal(options.body.get('action'), 'oyiso_plugin_backup_import');
    assert.equal(options.body.get('nonce'), 'fixture-import-nonce');
    assert.equal(options.body.get('backup'), text);
    assert.equal(options.body.has('file'), false);
    assert.equal(f.$('#oyiso-plugin-backup-status').textContent, '恢复成功');
    assert.equal(f.$('#oyiso-plugin-backup-choose').disabled, true);
});

test('invalid JSON and a cancelled confirmation leave configuration untouched and controls usable', async t => {
    const f = fixture(t);
    for (const text of ['{', '[]', 'null']) {
        f.select(text);
        f.flush(() => f.$('#oyiso-plugin-backup-import').click());
        await until(() => !f.$('#oyiso-plugin-backup-import').disabled);
        assert.match(f.$('#oyiso-plugin-backup-status').textContent, /有效的 JSON/);
    }
    assert.equal(f.calls.length, 0); assert.equal(f.confirmations.length, 0);
    f.window.confirm = () => false;
    f.select();
    f.flush(() => f.$('#oyiso-plugin-backup-import').click());
    await until(() => !f.$('#oyiso-plugin-backup-import').disabled);
    assert.equal(f.calls.length, 0); assert.equal(f.$('#oyiso-plugin-backup-status').textContent, '');
});

test('oversized files and read failures are rejected without sending any request', async t => {
    const f = fixture(t);
    f.select('a'.repeat(2097153));
    assert.equal(f.$('#oyiso-plugin-backup-import').disabled, true);
    assert.match(f.$('#oyiso-plugin-backup-status').textContent, /2 MB/);
    f.window.FileReader = class { readAsText() { this.onerror(); } };
    f.select();
    f.flush(() => f.$('#oyiso-plugin-backup-import').click());
    await until(() => !f.$('#oyiso-plugin-backup-import').disabled);
    assert.match(f.$('#oyiso-plugin-backup-status').textContent, /无法读取/);
    assert.equal(f.calls.length, 0);
});

test('UTF-8 BOM is accepted and PHP validation errors are shown safely without a reload', async t => {
    const message = '<img src=x onerror=alert(1)> invalid configuration';
    const f = fixture(t, () => ({ success: false, data: { message } }));
    f.select('\uFEFF' + JSON.stringify(payload));
    f.flush(() => f.$('#oyiso-plugin-backup-import').click());
    await until(() => !f.$('#oyiso-plugin-backup-import').disabled);
    assert.equal(f.calls[0].options.body.get('backup'), JSON.stringify(payload));
    assert.equal(f.$('#oyiso-plugin-backup-status').textContent, message);
    assert.equal(f.$('#oyiso-plugin-backup-status').querySelector('img'), null);
    assert.equal(f.reloads.length, 0);
});

test('network and non-JSON server failures restore controls for a retry', async t => {
    const f = fixture(t);
    for (const failure of [async () => { throw new Error('offline'); }, async () => ({ ok: false, json: async () => { throw new Error('HTML response'); } }), async () => ({ ok: true, json: async () => null })]) {
        f.window.fetch = failure;
        f.select();
        f.flush(() => f.$('#oyiso-plugin-backup-import').click());
        await until(() => !f.$('#oyiso-plugin-backup-import').disabled);
        assert.equal(f.$('#oyiso-plugin-backup-status').className, 'is-error');
        assert.equal(f.$('#oyiso-plugin-backup-choose').disabled, false);
    }
    assert.equal(f.reloads.length, 0);
});
