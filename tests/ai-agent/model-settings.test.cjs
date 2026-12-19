const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const quote = value => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const baseWidgetData = JSON.parse(execFileSync('php', ['-r', `define('ABSPATH', '/'); function wp_json_encode($v){return json_encode($v);} function esc_attr($v){return htmlspecialchars($v, ENT_QUOTES);} function esc_html($v){return esc_attr($v);} function esc_url($v){return esc_attr($v);} function admin_url($v){return 'https://vape.local/wp-admin/'.$v;} function get_option($name,$default=[]){return $name==='oyiso_agent_connections'?[]:($name==='oyiso'?['agent_selection'=>'']:$default);} require ${quote(path.join(repo, 'src/ai-agent/config.php'))}; require ${quote(path.join(repo, 'src/ai-agent/connections.php'))}; require ${quote(path.join(repo, 'src/ai-agent/managed-connections.php'))}; require ${quote(path.join(repo, 'src/ai-agent/model-settings.php'))}; echo json_encode(Oyiso_Agent_Model_Settings::widgetData());`], { encoding: 'utf8' }));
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
const row = (id = 'first', extra = {}) => ({ id, name: 'DeepSeek 主账号', preset: 'deepseek', protocol: 'openai_chat', url: 'https://api.example.com/v1', models: ['model-a', 'model-b'], configured: true, ...extra });

const PRESET_LABELS = { openai: 'OpenAI', deepseek: 'DeepSeek', gemini: 'Gemini', agnes: 'Agnes AI', custom: '自定义' };
const PROTOCOL_LABELS = Object.fromEntries(Object.entries(baseWidgetData.protocols).map(([id, item]) => [id, item.name]));

function setControlValue(window, element, value) {
    const proto = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function fixture(t, rows = [], router = () => ({ connections: rows })) {
    const schema = {
        menu: [{ id: 'ai-agent', title: 'AI Agent', pages: [{ id: 'ai-agent/agent-model', title: '模型配置' }] }],
        fields: [{
            key: 'oyiso-setting-1',
            type: 'widget',
            widget: 'agent-providers',
            widget_data: { ...baseWidgetData, connections: rows },
        }],
        tabs: [],
        version: '2.0.0',
        overview: {},
    };
    const html = `<div class="oyiso-settings" data-unique="oyiso">
        <form id="oyiso-settings-form">
            <nav id="oyiso-settings-nav"></nav>
            <div id="oyiso-settings-app"></div>
            <main class="oyiso-settings-content">
                <section class="oyiso-settings-section" data-section-id="ai-agent/agent-model">
                    <div data-setting-control="oyiso-setting-1"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;
    const dom = new JSDOM(html, { url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=ai-agent/agent-model', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    const document = window.document;
    const errors = []; const calls = []; const modelUpdates = []; const contextUpdates = [];
    document.addEventListener('oyiso-agent-models-updated', event => modelUpdates.push(event.detail));
    document.addEventListener('oyiso-agent-context-models-updated', event => contextUpdates.push(event.detail));
    window.addEventListener('error', event => errors.push(event.error));
    window.confirm = () => true;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-settings-nonce' };
    window.oyisoModelSettings = { url: 'https://vape.local/wp-json/oyiso-agent/v1/', nonce: 'fixture-nonce' };
    window.fetch = async (url, options) => {
        const route = url.replace(window.oyisoModelSettings.url, '');
        calls.push({ route, options });
        const result = await router(route, options);
        return { ok: result.ok !== false, status: result.status || 200, json: async () => result.body || result };
    };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    const flush = window.wp.element.flushSync;
    const $ = selector => document.querySelector(selector);
    const $$ = selector => Array.from(document.querySelectorAll(selector));
    const click = target => flush(() => { (typeof target === 'string' ? $(target) : target).click(); });
    const field = name => $(`[data-provider-field="${name}"]`);
    const type = (target, value) => flush(() => setControlValue(window, typeof target === 'string' ? field(target) : target, value));
    const chooseSelect = (trigger, label) => {
        click(trigger);
        const option = $$('[role="option"]').find(item => item.textContent.trim() === label);
        assert.ok(option, `missing option ${label}`);
        click(option);
    };
    const choosePreset = id => chooseSelect(field('preset'), PRESET_LABELS[id]);
    const chooseProtocol = id => chooseSelect(field('protocol'), PROTOCOL_LABELS[id]);
    const selectedModels = () => $$('[data-model-selected] .oyiso-agent-selected-model > span').map(el => el.textContent);
    const modelCheckbox = id => {
        const checkbox = $$('[data-model-catalog] [data-model-option]').find(el => el.getAttribute('data-model-option') === id);
        assert.ok(checkbox, `missing model ${id}`);
        return checkbox;
    };
    const setModelChecked = (id, checked) => {
        const checkbox = modelCheckbox(id);
        const current = checkbox.getAttribute('aria-checked') === 'true';
        if (current !== checked) click(checkbox);
        return modelCheckbox(id);
    };

    t.after(() => { window.close(); assert.deepEqual(errors, []); });
    return {
        window, $, $$, flush, click, field, type, chooseSelect, choosePreset, chooseProtocol,
        selectedModels, modelCheckbox, setModelChecked, calls, modelUpdates, contextUpdates,
    };
}

test('provider modal opens, closes cleanly, clears entered key, and resets state on reopen', async t => {
    const f = fixture(t);
    f.click('[data-provider-add]');
    assert.ok(f.$('[data-provider-dialog]'));
    f.type('key', 'fixture-animation-key');
    f.click('[data-provider-key-toggle]');
    assert.equal(f.field('key').type, 'text');
    f.click('[data-provider-close]');
    await settle();
    assert.equal(f.$('[data-provider-dialog]'), null);
    assert.equal(f.calls.length, 0);
    f.click('[data-provider-add]');
    assert.equal(f.field('key').value, '');
    assert.equal(f.field('key').type, 'password');
});

test('pending save disables cancellation and clears key after completion', async t => {
    let finish;
    const f = fixture(t, [row()], () => new Promise(resolve => { finish = resolve; }));
    f.click('[data-provider-rows] [data-provider-edit]');
    f.type('key', 'fixture-save-key');
    f.click('[data-provider-key-toggle]');
    f.click('[data-provider-save]');
    assert.equal(f.$('[data-provider-key-toggle]').disabled, true);
    assert.equal(f.$('[data-provider-close]').disabled, true);
    assert.equal(f.field('key').value, 'fixture-save-key');
    finish({ connections: [row()] }); await settle();
    assert.equal(f.$('[data-provider-dialog]'), null);
});

test('provider presets prefill independent forms and cancel clears credentials without dirtying global settings', async t => {
    const f = fixture(t); const document = f.window.document;
    let changed = 0; document.querySelector('form').addEventListener('change', () => changed++);
    assert.match(f.$('[data-provider-rows]').textContent, /还没有模型提供商/);
    assert.ok(f.$('[data-provider-rows] .oyiso-empty-state .oyiso-empty-state-art'), 'empty providers table should render centered illustration');
    f.click('[data-provider-add]');
    assert.ok(f.$('[data-provider-dialog]'));
    assert.equal(f.field('preset').textContent.trim(), 'OpenAI');
    assert.equal(f.field('name').value, 'OpenAI');
    assert.equal(f.field('url').value, 'https://api.openai.com/v1');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    assert.deepEqual(f.selectedModels(), []);
    f.choosePreset('deepseek');
    assert.equal(f.field('name').value, 'DeepSeek');
    assert.equal(f.field('url').value, 'https://api.deepseek.com');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    f.choosePreset('gemini');
    assert.equal(f.field('name').value, 'Gemini');
    assert.match(f.field('url').value, /generativelanguage/);
    assert.equal(changed, 0);
    const toggle = f.$('[data-provider-key-toggle]');
    assert.equal(f.field('key').type, 'password'); assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    f.type('key', 'fixture-key'); f.click(toggle);
    assert.equal(f.field('key').type, 'text'); assert.equal(f.field('key').value, 'fixture-key');
    assert.equal(toggle.getAttribute('aria-pressed'), 'true'); assert.equal(toggle.getAttribute('aria-label'), '隐藏 API Key');
    f.click(toggle); assert.equal(f.field('key').type, 'password'); assert.equal(f.field('key').value, 'fixture-key');
    assert.equal(toggle.getAttribute('aria-label'), '显示 API Key');
    assert.equal(changed, 0); assert.equal(f.calls.length, 0);
    f.click(toggle); f.click('[data-provider-close]'); await settle();
    assert.equal(f.$('[data-provider-dialog]'), null);
    f.click('[data-provider-add]'); f.choosePreset('custom');
    assert.equal(f.field('key').type, 'password'); assert.equal(f.$('[data-provider-key-toggle]').getAttribute('aria-pressed'), 'false');
    assert.equal(f.field('url').value, '');
    assert.deepEqual(f.selectedModels(), []);
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    assert.equal(new f.window.FormData(document.querySelector('form')).has('key'), false);
});

test('API protocol changes preserve official, custom and empty URLs while presets fill their own defaults', t => {
    const f = fixture(t);
    f.click('[data-provider-add]');
    f.choosePreset('gemini');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.gemini);
    assert.equal(f.field('url').value, 'https://generativelanguage.googleapis.com/v1beta');
    f.type('key', 'fixture-kept-key');
    f.chooseProtocol('anthropic_messages');
    assert.equal(f.field('url').value, 'https://generativelanguage.googleapis.com/v1beta');
    assert.equal(f.field('key').value, 'fixture-kept-key');
    f.chooseProtocol('openai_chat');
    assert.equal(f.field('url').value, 'https://generativelanguage.googleapis.com/v1beta');
    f.chooseProtocol('openai_responses');
    assert.equal(f.field('url').value, 'https://generativelanguage.googleapis.com/v1beta');
    assert.equal(f.field('url').placeholder, 'https://api.openai.com/v1');
    f.type('url', 'https://gateway.example.com/custom/v2');
    f.chooseProtocol('gemini');
    assert.equal(f.field('url').value, 'https://gateway.example.com/custom/v2');
    assert.equal(f.field('url').placeholder, 'https://generativelanguage.googleapis.com/v1beta');
    assert.equal(f.field('key').value, 'fixture-kept-key');
    f.type('url', '');
    f.chooseProtocol('openai_responses');
    assert.equal(f.field('url').value, '');
    f.choosePreset('deepseek');
    assert.equal(f.field('url').value, 'https://api.deepseek.com');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    f.choosePreset('agnes');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    f.choosePreset('custom');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    f.choosePreset('openai');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    assert.equal(f.field('url').value, 'https://api.openai.com/v1');
});

test('legacy Gemini edits keep their compatible API and native protocol saves persist and render correctly', async t => {
    const legacy = row('legacy', { preset: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' });
    const native = row('native', { preset: 'gemini', protocol: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta' });
    const f = fixture(t, [legacy, native], (route, options) => ({ connections: [legacy, row('native', JSON.parse(options.body))] }));
    assert.equal(f.$('[data-provider-id="legacy"] td:nth-child(3)').textContent, 'OpenAI Compatible');
    assert.equal(f.$('[data-provider-id="native"] td:nth-child(3)').textContent, 'Google Generative AI');
    f.click('[data-provider-id="legacy"] [data-provider-edit]');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.openai_chat);
    assert.equal(f.field('url').value, legacy.url);
    f.click('[data-provider-close]'); await settle();
    f.click('[data-provider-id="native"] [data-provider-edit]');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.gemini);
    f.chooseProtocol('anthropic_messages');
    f.click('[data-provider-save]'); await settle();
    const payload = JSON.parse(f.calls[0].options.body);
    assert.equal(payload.protocol, 'anthropic_messages');
    assert.equal(payload.url, native.url);
    assert.equal(payload.key, '');
    assert.equal(f.calls[0].route, 'providers/native');
    assert.equal(f.$('[data-provider-id="native"] td:nth-child(3)').textContent, 'Anthropic');
    f.click('[data-provider-id="native"] [data-provider-edit]');
    assert.equal(f.field('protocol').textContent.trim(), PROTOCOL_LABELS.anthropic_messages);
});

test('a key-only connection saves without models and becomes usable after editing its model list', async t => {
    let saved;
    const f = fixture(t, [], (route, options) => {
        assert.ok(route === 'providers' || route === 'providers/draft');
        const input = JSON.parse(options.body);
        saved = row('draft', { ...input, configured: !!input.key || !!saved?.configured });
        return { connections: [saved] };
    });
    f.click('[data-provider-add]');
    f.choosePreset('deepseek');
    f.type('key', 'fixture-draft-key');
    f.click('[data-provider-save]'); await settle();
    assert.equal(f.calls.length, 1); assert.deepEqual(JSON.parse(f.calls[0].options.body).models, []);
    assert.equal(f.$('[data-provider-dialog]'), null);
    assert.match(f.$('[data-provider-id="draft"] td:nth-child(4)').textContent, /未添加模型，暂不可用/);
    f.click('[data-provider-id="draft"] [data-provider-more]'); await settle();
    assert.equal(f.$('[data-provider-test]').getAttribute('aria-disabled'), 'true');
    f.click('[data-provider-id="draft"] [data-provider-more]'); await settle();
    assert.deepEqual(Object.keys(f.modelUpdates.at(-1)), []);
    assert.match(f.$('[data-provider-notice]').textContent, /已保存.*稍后编辑/);
    const edit = () => f.click('[data-provider-id="draft"] [data-provider-edit]');
    edit(); assert.deepEqual(f.selectedModels(), []); assert.match(f.field('key').placeholder, /已配置/);
    f.click('[data-provider-save]'); await settle();
    assert.equal(f.calls[1].options.method, 'PUT'); assert.equal(JSON.parse(f.calls[1].options.body).key, '');
    edit(); f.click('[data-model-add]'); f.type(f.$('[data-model-manual]'), 'completed-model'); f.click('[data-model-apply]');
    f.click('[data-provider-save]'); await settle();
    assert.deepEqual(JSON.parse(f.calls[2].options.body).models, ['completed-model']);
    f.click('[data-provider-id="draft"] [data-provider-more]'); await settle();
    assert.notEqual(f.$('[data-provider-test]').getAttribute('aria-disabled'), 'true');
    assert.ok(f.modelUpdates.at(-1)['draft|completed-model']);
});

test('missing provider fields report only the field that needs completing', t => {
    const f = fixture(t); f.click('[data-provider-add]');
    f.type('key', 'fixture-draft-key'); f.type('name', '');
    f.click('[data-provider-save]');
    assert.equal(f.$('[data-provider-dialog-notice]').textContent, '请填写连接名称。');
    f.type('name', 'Custom'); f.type('url', ''); f.click('[data-provider-save]');
    assert.equal(f.$('[data-provider-dialog-notice]').textContent, '请填写 Base URL。');
    assert.equal(f.calls.length, 0);
});

test('adding a duplicate preset saves through nonce protected REST once and updates model choices', async t => {
    let finish;
    const rows = [row()];
    const f = fixture(t, rows, () => new Promise(resolve => { finish = resolve; }));
    f.click('[data-provider-add]'); f.choosePreset('deepseek'); f.type('name', 'DeepSeek 备用'); f.type('key', 'fixture-second-key');
    f.click('[data-model-add]'); f.type(f.$('[data-model-manual]'), 'second-model\nreasoner'); f.click('[data-model-apply]');
    f.click('[data-provider-save]'); f.click('[data-provider-save]');
    assert.equal(f.calls.length, 1);
    const call = f.calls[0]; assert.equal(call.route, 'providers'); assert.equal(call.options.method, 'POST');
    assert.equal(call.options.credentials, 'same-origin'); assert.equal(call.options.headers['X-WP-Nonce'], 'fixture-nonce');
    assert.equal(JSON.parse(call.options.body).protocol, 'openai_chat');
    assert.deepEqual(JSON.parse(call.options.body).models, ['second-model', 'reasoner']);
    finish({ connections: [...rows, row('second', { name: 'DeepSeek 备用', protocol: 'openai_chat', models: ['second-model', 'reasoner'] })] }); await settle();
    assert.equal(f.$('[data-provider-dialog]'), null);
    assert.equal(f.$('[data-provider-rows]').children.length, 2);
    assert.equal(f.modelUpdates.at(-1)['second|reasoner'], 'DeepSeek 备用 / reasoner');
    assert.doesNotMatch(f.$('[data-agent-settings]').textContent, /fixture-second-key/);
});

test('edit keeps blank key, publishes model choices and safely renders names and API errors', async t => {
    const rows = [row('first', { name: '<img src=x onerror=alert(1)>' })];
    const f = fixture(t, rows, () => ({ connections: [row('first', { name: '新名称' })] }));
    assert.equal(f.$('[data-provider-rows] img'), null);
    f.click('[data-provider-rows] [data-provider-edit]');
    assert.equal(f.field('key').value, ''); assert.match(f.field('key').placeholder, /已配置/);
    f.type('name', '新名称'); f.click('[data-provider-save]'); await settle();
    assert.equal(f.calls[0].options.method, 'PUT'); assert.equal(f.calls[0].route, 'providers/first');
    assert.equal(JSON.parse(f.calls[0].options.body).key, '');
    assert.equal(f.modelUpdates.at(-1)['first|model-b'], '新名称 / model-b');
});

test('failed saves retain entered credentials for retry and reopening resets clear-key state', async t => {
    const f = fixture(t, [row()], () => ({ ok: false, status: 400, body: { message: '<script>invalid</script>' } }));
    f.click('[data-provider-rows] [data-provider-edit]');
    const toggle = f.$('[data-provider-key-toggle]');
    f.type('key', 'fixture-retry-key'); f.click(toggle); f.click('[data-provider-save]'); await settle();
    assert.ok(f.$('[data-provider-dialog]')); assert.equal(f.field('key').value, 'fixture-retry-key');
    assert.equal(f.$('[data-provider-dialog-notice] script'), null);
    assert.equal(f.$('[data-provider-save]').disabled, false);
    assert.equal(toggle.disabled, false); assert.equal(f.field('key').type, 'text');
    f.click(f.field('clear_key'));
    assert.equal(f.field('key').disabled, true);
    assert.equal(f.field('key').value, ''); assert.equal(f.field('key').type, 'password'); assert.equal(toggle.disabled, true);
    f.click(f.field('clear_key'));
    assert.equal(toggle.disabled, false); assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    f.click(f.field('clear_key'));
    f.click('[data-provider-close]'); await settle();
    f.click('[data-provider-add]');
    assert.equal(f.field('key').disabled, false); assert.equal(f.field('clear_key').getAttribute('aria-checked'), 'false');
    assert.equal(f.field('key').type, 'password'); assert.equal(f.$('[data-provider-key-toggle]').disabled, false);
});

test('test model selector, duplicate protection and stale results remain correct after connection edits', async t => {
    let finish;
    const f = fixture(t, [row()], (route) => route.endsWith('/test') ? new Promise(resolve => { finish = resolve; }) : { connections: [row('first', { name: '已更新' })] });
    f.chooseSelect(f.$('[data-provider-rows] .oyiso-settings-select'), 'model-b');
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    f.click('[data-provider-test]'); await settle();
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    assert.equal(f.$('[data-provider-test]').getAttribute('aria-disabled'), 'true');
    f.click('[data-provider-test]'); await settle();
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    assert.equal(f.calls.length, 1); assert.equal(JSON.parse(f.calls[0].options.body).model, 'model-b');
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-provider-save]'); await settle();
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    assert.equal(f.$('[data-provider-test]').getAttribute('aria-disabled'), 'true');
    finish({ provider: '旧名称', model: 'model-b', message: '成功' }); await settle();
    assert.match(f.$('[data-provider-notice]').textContent, /重新测试/);
    assert.notEqual(f.$('[data-provider-test]')?.getAttribute('aria-disabled'), 'true');
});

test('delete errors preserve rows and successful deletion publishes the remaining model choices', async t => {
    let fail = true;
    const f = fixture(t, [row()], () => fail ? { ok: false, status: 409, body: { message: '配置正在保存' } } : { connections: [] });
    await settle();
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    f.click('.oyiso-agent-provider-delete');
    await settle();
    f.click('.oyiso-settings-dialog-confirm');
    await settle();
    assert.match(f.$('[data-provider-notice]').textContent, /正在保存/);
    assert.equal(f.$('[data-provider-rows]').children.length, 1);
    fail = false;
    f.click('[data-provider-rows] [data-provider-more]'); await settle();
    f.click('.oyiso-agent-provider-delete');
    await settle();
    f.click('.oyiso-settings-dialog-confirm');
    await settle();
    assert.match(f.$('[data-provider-rows]').textContent, /还没有/);
    assert.deepEqual(Object.keys(f.modelUpdates.at(-1)), []);
    assert.equal(f.calls[1].options.method, 'DELETE');
});

test('manual model dialog batches and deduplicates IDs and saves only with its provider', async t => {
    const f = fixture(t, [], (route, options) => ({ connections: [row('new', JSON.parse(options.body))] }));
    let changed = 0; f.window.document.querySelector('form').addEventListener('input', () => changed++);
    f.click('[data-provider-add]'); f.type('key', 'fixture-parent-key');
    assert.equal(f.$('[data-provider-dialog] textarea'), null);
    f.click('[data-model-add]');
    assert.ok(f.$('[data-model-dialog]'));
    f.type(f.$('[data-model-manual]'), 'model-a，model-a\nmodel-b, model-b');
    assert.match(f.$('[data-model-preview]').textContent, /新增 2/); assert.equal(changed, 0);
    f.click('[data-model-apply]'); await settle();
    assert.equal(f.$('[data-model-dialog]'), null);
    assert.ok(f.$('[data-provider-dialog]'));
    assert.equal(f.field('key').value, 'fixture-parent-key'); assert.equal(f.calls.length, 0);
    assert.deepEqual(f.selectedModels(), ['model-a', 'model-b']); assert.equal(f.$('[data-model-count]').textContent, '2 / 30');
    f.click('[data-provider-save]'); await settle();
    assert.deepEqual(JSON.parse(f.calls[0].options.body).models, ['model-a', 'model-b']);
    assert.equal(f.$('[data-provider-dialog]'), null);
});

test('manual validation and limits keep previous models and Gemini aliases keep their saved ID', async t => {
    const ids = Array.from({ length: 30 }, (_, i) => `model-${i}`);
    const f = fixture(t, [row('first', { models: ids })]);
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-model-add]');
    for (const value of ['bad model', 'bad|model', 'x'.repeat(201), '模'.repeat(100)]) {
        f.type(f.$('[data-model-manual]'), value); f.click('[data-model-apply]');
        assert.match(f.$('[data-model-notice]').textContent, /模型 ID/);
        assert.ok(f.$('[data-model-dialog]'));
    }
    f.type(f.$('[data-model-manual]'), 'one-more'); f.click('[data-model-apply]');
    assert.match(f.$('[data-model-notice]').textContent, /30/);
    assert.deepEqual(f.selectedModels(), ids);
    f.click('[data-model-close]'); await settle();
    f.click('[data-model-selected] button'); assert.match(f.$('[data-model-count]').textContent, /29/);
    f.click('[data-model-add]'); f.type(f.$('[data-model-manual]'), 'one-more'); f.click('[data-model-apply]');
    assert.match(f.$('[data-model-count]').textContent, /30/);
    const g = fixture(t, [row('gemini', { preset: 'gemini', protocol: 'gemini', models: ['models/gemini-fixture'] })]);
    g.click('[data-provider-rows] [data-provider-edit]'); g.click('[data-model-add]');
    g.type(g.$('[data-model-manual]'), 'gemini-fixture\nmodels/gemini-fixture'); g.click('[data-model-apply]');
    assert.deepEqual(g.selectedModels(), ['models/gemini-fixture']);
});

test('fetched models support search and draft checkbox selection while retaining unlisted manual models', async t => {
    let finish;
    const saved = row('first', { models: ['manual-model', 'server-a'] });
    const f = fixture(t, [saved], route => route === 'providers/models' ? new Promise(resolve => { finish = resolve; }) : { connections: [saved] });
    let changed = 0; f.window.document.querySelector('form').addEventListener('change', () => changed++);
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-model-fetch]');
    assert.equal(f.$('[data-model-apply]').disabled, true); assert.equal(f.$('[data-model-retry]').disabled, true);
    assert.match(f.$('[data-model-status]').textContent, /正在获取/);
    const call = f.calls[0]; const payload = JSON.parse(call.options.body);
    assert.equal(call.route, 'providers/models'); assert.equal(call.options.headers['X-WP-Nonce'], 'fixture-nonce');
    assert.deepEqual(payload, { id: 'first', url: saved.url, protocol: saved.protocol, key: '', clear_key: false });
    finish({ models: [{ id: 'server-a', name: 'Server A' }, { id: 'server-b', name: '<img src=x onerror=alert(1)>' }], truncated: false }); await settle();
    assert.match(f.$('[data-model-status]').textContent, /获取 2/); assert.equal(f.$('[data-model-catalog] img'), null);
    assert.equal(f.modelCheckbox('manual-model').getAttribute('aria-checked'), 'true');
    f.setModelChecked('server-a', false); f.setModelChecked('server-b', true);
    assert.equal(changed, 0); assert.deepEqual(f.selectedModels(), ['manual-model', 'server-a']);
    f.type(f.$('[data-model-search]'), 'server-b');
    assert.equal(f.$$('[data-model-catalog] [data-model-option]').length, 1);
    f.click('[data-model-apply]'); await settle();
    assert.equal(f.$('[data-model-dialog]'), null);
    assert.deepEqual(f.selectedModels(), ['manual-model', 'server-b']); assert.equal(f.calls.length, 1);
});

test('model list errors offer manual entry without clearing provider fields or saving a partial connection', async t => {
    const f = fixture(t, [], () => ({ ok: false, status: 502, body: { message: '<img src=x> 此接口未提供模型列表' } }));
    f.click('[data-provider-add]'); f.type('key', 'fixture-unsaved-key'); f.type('name', '未保存的连接');
    f.click('[data-model-fetch]'); await settle();
    assert.match(f.$('[data-model-notice]').textContent, /未提供模型列表/); assert.equal(f.$('[data-model-notice] img'), null);
    assert.equal(f.$('[data-model-retry]').disabled, false); f.click('[data-model-close]'); await settle();
    f.click('[data-model-add]');
    assert.ok(f.$('[data-model-manual-view]')); assert.equal(f.$('[data-model-catalog-view]'), null);
    f.type(f.$('[data-model-manual]'), 'manual-model'); f.click('[data-model-apply]'); await settle();
    assert.equal(f.field('name').value, '未保存的连接'); assert.equal(f.field('key').value, 'fixture-unsaved-key'); assert.deepEqual(f.selectedModels(), ['manual-model']);
    assert.equal(f.calls.length, 1); assert.ok(f.$('[data-provider-dialog]'));
});

test('adding models manually after catalog selection keeps both parts of the unsaved provider', async t => {
    const f = fixture(t, [row('first', { models: ['manual-old', 'server-a'] })], () => ({ models: [{ id: 'server-a', name: 'A' }, { id: 'server-b', name: 'B' }] }));
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-model-fetch]'); await settle();
    f.setModelChecked('server-a', false); f.setModelChecked('server-b', true);
    f.click('[data-model-apply]'); await settle();
    f.click('[data-model-add]'); f.type(f.$('[data-model-manual]'), 'manual-new,server-b');
    assert.match(f.$('[data-model-preview]').textContent, /新增 1 个模型，1 个已添加/);
    assert.deepEqual(f.selectedModels(), ['manual-old', 'server-b']);
    f.click('[data-model-apply]'); await settle();
    assert.deepEqual(f.selectedModels(), ['manual-old', 'server-b', 'manual-new']);
    assert.equal(f.calls.length, 1);
});

test('closing, reopening or switching to manual entry aborts and ignores earlier model-list responses', async t => {
    const finishes = [];
    const f = fixture(t, [], () => new Promise(resolve => finishes.push(resolve)));
    f.click('[data-provider-add]'); f.click('[data-model-fetch]');
    f.click('[data-model-close]'); await settle();
    assert.equal(f.calls[0].options.signal.aborted, true);
    f.click('[data-model-fetch]');
    finishes[0]({ models: [{ id: 'stale-model', name: 'Stale' }] }); await settle();
    assert.equal(f.$('[data-model-catalog]').textContent, ''); assert.equal(f.$('[data-model-retry]').disabled, true);
    f.click('[data-model-close]'); await settle();
    f.click('[data-model-add]'); assert.equal(f.calls[1].options.signal.aborted, true);
    finishes[1]({ models: [{ id: 'another-stale-model', name: 'Stale' }] }); await settle();
    assert.ok(f.$('[data-model-manual-view]')); assert.deepEqual(f.selectedModels(), []);
    f.type(f.$('[data-model-manual]'), 'manual-kept'); f.click('[data-model-apply]'); await settle();
    assert.deepEqual(f.selectedModels(), ['manual-kept']); assert.equal(f.$('[data-model-dialog]'), null);
});

test('checkbox limit feedback enforces 30-model cap while allowing swapping to a different model', async t => {
    const ids = Array.from({ length: 31 }, (_, i) => `model-${i}`);
    const f = fixture(t, [row('first', { models: ids.slice(0, 30) })], () => ({ models: ids.map(id => ({ id, name: id })) }));
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-model-fetch]'); await settle();
    assert.equal(f.setModelChecked('model-30', true).getAttribute('aria-checked'), 'false');
    assert.match(f.$('[data-model-notice]').textContent, /30/);
    f.setModelChecked('model-0', false);
    f.setModelChecked('model-30', true);
    f.click('[data-model-apply]'); await settle();
    assert.equal(f.selectedModels().length, 30);
    assert.equal(f.selectedModels().includes('model-0'), false);
    assert.equal(f.selectedModels().includes('model-30'), true);
});

test('model-list context capacities are saved for selected models and discarded after endpoint changes', async t => {
    for (const changeEndpoint of [false, true]) await t.test(changeEndpoint ? 'changed endpoint' : 'same endpoint', async t => {
        let payload;
        const f = fixture(t, [row('first', { models: [] })], (route, options) => {
            if (route === 'providers/models') return { models: [{ id: 'known-model', name: 'Known', context_window: 32768 }, { id: 'invalid-model', name: 'Invalid', context_window: -1 }] };
            payload = JSON.parse(options.body);
            return { connections: [row('first', { models: payload.models, context_windows: payload.context_windows, context_limits: payload.context_windows ? { 'known-model': { limit: 32768, source: 'catalog' } } : {} })] };
        });
        f.click('[data-provider-rows] [data-provider-edit]');
        f.click('[data-model-fetch]'); await settle();
        f.setModelChecked('known-model', true); f.setModelChecked('invalid-model', true); f.click('[data-model-apply]'); await settle();
        if (changeEndpoint) f.type('url', 'https://another.example.com/v1');
        f.click('[data-provider-save]'); await settle();
        assert.deepEqual(payload.context_windows, changeEndpoint ? undefined : { 'known-model': 32768 });
        assert.deepEqual(JSON.parse(JSON.stringify(f.contextUpdates.at(-1))), changeEndpoint ? {} : { 'first|known-model': { limit: 32768, source: 'catalog' } });
    });
});

test('Gemini context capacities preserve an existing models prefix', async t => {
    let payload;
    const f = fixture(t, [row('first', { preset: 'gemini', protocol: 'gemini', models: ['models/gemini-fixture'] })], (route, options) => {
        if (route === 'providers/models') return { models: [{ id: 'gemini-fixture', name: 'Gemini', context_window: 1048576 }] };
        payload = JSON.parse(options.body); return { connections: [row('first', payload)] };
    });
    f.click('[data-provider-rows] [data-provider-edit]'); f.click('[data-model-fetch]'); await settle();
    assert.equal(f.$('[data-model-catalog] [data-model-option]').getAttribute('data-model-option'), 'models/gemini-fixture');
    f.click('[data-model-apply]'); await settle();
    f.click('[data-provider-save]'); await settle();
    assert.deepEqual(payload.context_windows, { 'models/gemini-fixture': 1048576 });
    assert.deepEqual(payload.models, ['models/gemini-fixture']);
});

test('retry, empty and partial lists remain usable and closing model dialog keeps provider state', async t => {
    let count = 0;
    const f = fixture(t, [row('first', { models: ['kept-model'] })], () => ++count === 1 ? { ok: false, status: 502, body: { message: '暂时不可用' } } : count === 2 ? { models: [], truncated: false } : { models: [{ id: 'new-model', name: 'New' }], truncated: true });
    f.click('[data-provider-rows] [data-provider-edit]'); f.type('key', 'fixture-kept-key');
    f.click('[data-model-fetch]'); await settle(); f.click('[data-model-retry]'); await settle();
    assert.match(f.$('[data-model-status]').textContent, /未返回可选模型/);
    f.click('[data-model-retry]'); await settle(); assert.match(f.$('[data-model-status]').textContent, /未完整返回/);
    f.setModelChecked('new-model', true);
    f.click('[data-model-close]'); await settle();
    assert.equal(f.$('[data-model-dialog]'), null);
    assert.ok(f.$('[data-provider-dialog]'));
    assert.equal(f.field('key').value, 'fixture-kept-key');
    assert.deepEqual(f.selectedModels(), ['kept-model']);
});

test('provider table row checkboxes and header select-all support batch deletion', async t => {
    let remaining = [row('p1', { name: '连接一' }), row('p2', { name: '连接二' })];
    const f = fixture(t, remaining, (route, options) => {
        if (options?.method === 'DELETE') {
            const id = route.replace('providers/', '');
            remaining = remaining.filter(item => item.id !== id);
            return { connections: remaining };
        }
        return { connections: remaining };
    });
    assert.equal(f.$('[data-provider-batch-delete]'), null);
    f.click('[data-provider-select="p1"]');
    assert.ok(f.$('[data-provider-batch-delete]'));
    assert.match(f.$('[data-provider-batch-delete]').textContent, /删除所选（1）/);
    f.click('[data-provider-select-all]');
    assert.match(f.$('[data-provider-batch-delete]').textContent, /删除所选（2）/);
    f.click('[data-provider-batch-delete]');
    await settle();
    f.click('.oyiso-settings-dialog-confirm');
    await settle();
    assert.equal(f.calls.filter(c => c.options?.method === 'DELETE').length, 2);
    assert.match(f.$('[data-provider-rows]').textContent, /还没有模型提供商/);
    assert.equal(f.$('[data-provider-batch-delete]'), null);
});

test('closing the nested catalog model dialog keeps catalog UI mounted during exit animation', async t => {
    const f = fixture(t, [row('first', { models: ['kept-model'] })], () => ({
        models: [{ id: 'gpt-5', name: 'GPT-5' }],
        truncated: false,
    }));
    f.click('[data-provider-rows] [data-provider-edit]');
    f.click('[data-model-fetch]');
    await settle();
    const modelPopup = f.$('[data-model-dialog]');
    assert.ok(modelPopup);
    assert.equal(modelPopup.querySelector('#oyiso-model-dialog-title').textContent.trim(), '获取模型列表');
    assert.ok(modelPopup.querySelector('[data-model-catalog-view]'));

    let finishExit;
    const finished = new Promise(resolve => { finishExit = resolve; });
    const anim = {
        finished,
        effect: { getTiming: () => ({ duration: 200, iterations: 1 }) },
    };
    modelPopup.getAnimations = () => (modelPopup.hasAttribute('data-ending-style') ? [anim] : []);

    f.click('[data-model-close]');
    await settle();
    assert.ok(f.$('[data-model-dialog]'), 'model dialog stays mounted during exit transition');
    assert.equal(modelPopup.querySelector('#oyiso-model-dialog-title').textContent.trim(), '获取模型列表');
    assert.ok(modelPopup.querySelector('[data-model-catalog-view]'), 'must not swap to manual entry view mid-close');
    assert.equal(modelPopup.querySelector('[data-model-manual-view]'), null);

    finishExit();
    await settle();
    assert.equal(f.$('[data-model-dialog]'), null);
});
