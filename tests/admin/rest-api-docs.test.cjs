const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(root, '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const markdown = read('src/admin/rest-api-docs.md').split('## 设置 REST API')[1].split(/^##[ \t]/m)[0].trim();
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

test('the README provides the endpoint, field groups and JSON example', async t => {
    const document = openDocs(t);
    const methods = Array.from(document.querySelectorAll('[data-method]'), code => code.textContent);
    assert.deepEqual(methods, ['GET', 'PATCH']);
    const groups = Array.from(document.querySelectorAll('.oyiso-rest-api-fields [data-rest-api-group]'));
    assert.deepEqual(
        groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').textContent),
        ['店铺后台工具', '前台展示', '结账与配送', '编辑器、扩展与浏览量', '安全与自动更新', 'AI 助手与插件常规设置']
    );
    assert.deepEqual(
        groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').getAttribute('aria-expanded')),
        ['false', 'false', 'false', 'false', 'false', 'false']
    );
    document.querySelector('[data-rest-api-toggle-all]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(
        groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').getAttribute('aria-expanded')),
        ['true', 'true', 'true', 'true', 'true', 'true']
    );
    document.querySelector('[data-rest-api-toggle-all]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.deepEqual(
        groups.map(group => group.querySelector('.oyiso-rest-api-group-trigger').getAttribute('aria-expanded')),
        ['false', 'false', 'false', 'false', 'false', 'false']
    );
    const vscodeBlock = document.querySelector('.oyiso-vscode-block');
    assert.ok(vscodeBlock, 'REST API example should render inside VS Code code block');
    assert.ok(vscodeBlock.querySelector('.oyiso-vscode-gutter'), 'VS Code block should render line number gutter');
    const exampleCode = document.querySelector('pre code.language-json');
    const example = JSON.parse(exampleCode.textContent);
    assert.equal(example.oyiso_wc_product_table_enabled, true);
    assert.ok(exampleCode.querySelector('.oyiso-hl-key'), 'REST API JSON example should highlight property keys');
    assert.ok(exampleCode.querySelector('.oyiso-hl-keyword'), 'REST API JSON example should highlight booleans');
    assert.ok(exampleCode.querySelector('.oyiso-hl-number'), 'REST API JSON example should highlight numbers');
    assert.ok(exampleCode.querySelector('.oyiso-hl-brace-0'), 'REST API JSON example should highlight bracket pairs');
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

test('MCP server docs widget renders tools, resources, switches client snippets and copies config', async t => {
    let copied = '';
    const mcpEndpoint = 'http://vape.local/wp-json/oyiso/v1/mcp';
    const schema = {
        menu: [{ id: 'plugin', title: '插件管理', pages: [{ id: 'mcp-server', title: 'MCP 服务' }] }],
        fields: [{
            key: 'oyiso-setting-mcp',
            type: 'widget',
            widget: 'mcp-server-docs',
            widget_data: {
                endpoint: mcpEndpoint,
                protocol: '2025-03-26',
                mcpAdapterActive: true,
                mcpAdapterEndpoint: 'http://vape.local/wp-json/mcp/mcp-adapter-default-server',
                profileUrl: 'http://vape.local/wp-admin/profile.php#application-passwords-section',
                tools: [
                    { name: 'oyiso-get-overview', abilityName: 'oyiso/get-overview', title: '获取插件运行概览', description: '返回运行状态', readonly: true, params: [] },
                    { name: 'oyiso-update-settings', abilityName: 'oyiso/update-settings', title: '更新插件设置', description: '局部更新设置', readonly: false, params: ['settings'] },
                ],
                resources: [
                    { uri: 'oyiso://settings', name: 'settings', title: '当前插件设置', description: '当前生效设置', mimeType: 'application/json' },
                ],
            },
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
                    <section class="oyiso-settings-section" data-section-id="mcp-server">
                        <div data-setting-control="oyiso-setting-mcp"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=mcp-server', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document, navigator } = window;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    assert.equal(document.querySelector('[data-mcp-endpoint]').textContent, mcpEndpoint);
    assert.equal(document.querySelectorAll('[data-mcp-tool]').length, 2);
    assert.equal(
        document.querySelector('[data-mcp-section="tools"] .oyiso-rest-api-group-trigger').getAttribute('aria-expanded'),
        'false',
        'MCP tools section should be collapsed by default'
    );
    assert.equal(document.querySelector('[data-mcp-adapter-status]').getAttribute('data-mcp-adapter-status'), 'active');
    assert.ok(document.body.textContent.includes('WP 适配器已启用'));

    // Copy endpoint button
    document.querySelector('[data-copy-mcp-endpoint]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(copied, mcpEndpoint);

    // Switch snippet tab to mcp-remote and copy config
    const remoteTab = Array.from(document.querySelectorAll('[role="tab"]')).find(tab => tab.textContent.trim() === 'mcp-remote');
    assert.ok(remoteTab);
    remoteTab.click();
    await new Promise(resolve => setTimeout(resolve, 25));

    document.querySelector('[data-copy-mcp-config]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    const parsed = JSON.parse(copied);
    assert.equal(parsed.mcpServers.oyiso.command, 'npx');
    assert.ok(parsed.mcpServers.oyiso.args.includes(mcpEndpoint));
    assert.ok(document.querySelector('pre code.language-json .oyiso-hl-key'), 'MCP JSON snippet should highlight keys');
    assert.ok(document.querySelector('pre code.language-json .oyiso-hl-string'), 'MCP JSON snippet should highlight strings');

    // Switch snippet tab to cURL 测试 and verify bash highlighting
    const curlTab = Array.from(document.querySelectorAll('[role="tab"]')).find(tab => tab.textContent.trim() === 'cURL 测试');
    assert.ok(curlTab);
    curlTab.click();
    await new Promise(resolve => setTimeout(resolve, 25));
    const curlCode = document.querySelector('pre code.language-bash');
    assert.ok(curlCode, 'cURL snippet should render as language-bash');
    assert.ok(curlCode.querySelector('.oyiso-hl-command'), 'bash snippet should highlight curl command');
    assert.ok(curlCode.querySelector('.oyiso-hl-method'), 'bash snippet should highlight HTTP method');
    assert.ok(curlCode.querySelector('.oyiso-hl-flag'), 'bash snippet should highlight CLI flags');
    assert.ok(curlCode.querySelector('.oyiso-hl-string'), 'bash snippet should highlight quoted args');
});

test('MCP adapter button shows install/activate states and updates status in place via AJAX', async t => {
    const mcpEndpoint = 'http://vape.local/wp-json/oyiso/v1/mcp';
    const requests = [];
    const schema = {
        menu: [{ id: 'mcp-server', title: 'MCP 服务', pages: [{ id: 'mcp-server', title: 'MCP 服务' }] }],
        fields: [{
            key: 'oyiso-setting-mcp',
            type: 'widget',
            widget: 'mcp-server-docs',
            widget_data: {
                endpoint: mcpEndpoint,
                protocol: '2025-03-26',
                mcpAdapterActive: false,
                mcpAdapter: {
                    status: 'not_installed',
                    active: false,
                    installed: false,
                    version: '',
                    canInstall: true,
                    canActivate: true,
                    pluginsUrl: 'http://vape.local/wp-admin/plugins.php?s=mcp-adapter',
                    downloadUrl: 'https://wordpress.org/plugins/mcp-adapter/',
                    ajaxAction: 'oyiso_manage_mcp_adapter',
                    nonce: 'adapter-nonce-1',
                },
                mcpAdapterEndpoint: 'http://vape.local/wp-json/mcp/mcp-adapter-default-server',
                tools: [],
                resources: [],
            },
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
                    <section class="oyiso-settings-section" data-section-id="mcp-server">
                        <div data-setting-control="oyiso-setting-mcp"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=mcp-server', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    window.fetch = async (url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push({ url, action: params.get('action'), nonce: params.get('nonce'), intent: params.get('intent') });
        if (params.get('intent') === 'install') {
            // Simulate installed-not-active first, then activate next
            return {
                ok: true,
                async json() {
                    return {
                        success: true,
                        data: {
                            message: 'WP 适配器已安装',
                            adapter: {
                                status: 'installed',
                                active: false,
                                installed: true,
                                version: '0.7.2',
                                canInstall: true,
                                canActivate: true,
                                pluginsUrl: 'http://vape.local/wp-admin/plugins.php?s=mcp-adapter',
                                ajaxAction: 'oyiso_manage_mcp_adapter',
                                nonce: 'adapter-nonce-1',
                            },
                        },
                    };
                },
            };
        }
        return {
            ok: true,
            async json() {
                return {
                    success: true,
                    data: {
                        message: 'WP 适配器已启用',
                        adapter: {
                            status: 'active',
                            active: true,
                            installed: true,
                            version: '0.7.2',
                            canInstall: true,
                            canActivate: true,
                            pluginsUrl: 'http://vape.local/wp-admin/plugins.php?s=mcp-adapter',
                            ajaxAction: 'oyiso_manage_mcp_adapter',
                            nonce: 'adapter-nonce-1',
                        },
                    },
                };
            },
        };
    };

    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    // 1. Initial not_installed state
    assert.equal(document.querySelector('[data-mcp-adapter-status]').getAttribute('data-mcp-adapter-status'), 'not_installed');
    const installBtn = document.querySelector('[data-mcp-adapter-action="install"]');
    assert.ok(installBtn);
    assert.match(installBtn.textContent, /安装 WP 适配器/);

    // 2. Click install -> transitions to installed (inactive)
    installBtn.click();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(requests[0].action, 'oyiso_manage_mcp_adapter');
    assert.equal(requests[0].nonce, 'adapter-nonce-1');
    assert.equal(requests[0].intent, 'install');
    assert.equal(document.querySelector('[data-mcp-adapter-status]').getAttribute('data-mcp-adapter-status'), 'installed');
    assert.match(document.querySelector('[data-mcp-adapter-status]').textContent, /未启用.*v0\.7\.2/);

    // 3. Click activate -> transitions to active
    const activateBtn = document.querySelector('[data-mcp-adapter-action="activate"]');
    assert.ok(activateBtn);
    assert.match(activateBtn.textContent, /启用 WP 适配器/);
    activateBtn.click();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(requests[1].intent, 'activate');
    assert.equal(document.querySelector('[data-mcp-adapter-status]').getAttribute('data-mcp-adapter-status'), 'active');
    assert.match(document.querySelector('[data-mcp-adapter-status]').textContent, /已启用.*v0\.7\.2/);
    assert.ok(document.querySelector('[data-mcp-adapter-action="manage"]'));
});

test('bundled MCP adapter shows provider badge and hides standalone manage button', t => {
    const schema = {
        menu: [{ id: 'mcp-server', title: 'MCP 服务', pages: [{ id: 'mcp-server', title: 'MCP 服务' }] }],
        fields: [{
            key: 'oyiso-setting-mcp',
            type: 'widget',
            widget: 'mcp-server-docs',
            widget_data: {
                endpoint: 'http://vape.local/wp-json/oyiso/v1/mcp',
                protocol: '2025-03-26',
                mcpAdapterActive: true,
                mcpAdapter: {
                    status: 'active',
                    active: true,
                    installed: true,
                    source: 'bundled',
                    provider: 'Elementor',
                    version: '0.7.1',
                    pluginsUrl: 'http://vape.local/wp-admin/plugins.php?s=mcp-adapter',
                },
                mcpAdapterEndpoint: 'http://vape.local/wp-json/mcp/mcp-adapter-default-server',
                tools: [],
                resources: [],
            },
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
                    <section class="oyiso-settings-section" data-section-id="mcp-server">
                        <div data-setting-control="oyiso-setting-mcp"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=mcp-server', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    const badge = document.querySelector('[data-mcp-adapter-status]');
    assert.equal(badge.getAttribute('data-mcp-adapter-status'), 'active');
    assert.equal(badge.textContent.trim(), 'WP 适配器由 Elementor 提供 · v0.7.1');
    assert.equal(document.querySelector('[data-mcp-adapter-action="manage"]'), null);
});

test('VsCodeBlock upgrades to read-only CodeMirror workbench when wp.codeEditor is available', async t => {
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

    let copied = '';
    let formChanged = false;
    document.getElementById('oyiso-settings-form').addEventListener('change', () => { formChanged = true; });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });

    const instances = [];
    const definedModes = {};
    window.wp = {
        CodeMirror: {
            Pass: Symbol('Pass'),
            modes: definedModes,
            defineMode(name, factory) { definedModes[name] = factory; },
            getMode(cfg, spec) { return { name: typeof spec === 'string' ? spec : (spec?.name || 'application/json') }; },
            overlayMode(base, overlay) { return { base, overlay }; },
        },
        codeEditor: {
            initialize(textarea, settings) {
                const options = { ...(settings.codemirror || {}) };
                const wrapper = document.createElement('div');
                wrapper.className = 'CodeMirror';
                textarea.after(wrapper);
                let val = textarea.value;
                const cm = {
                    options,
                    getValue: () => val,
                    setValue(next) { val = String(next); },
                    getCursor: () => ({ line: 0, ch: 0 }),
                    setCursor() {},
                    scrollTo() {},
                    getSelection: () => '',
                    somethingSelected: () => false,
                    lineCount: () => val.split(/\r?\n/).length,
                    getOption: k => options[k],
                    setOption(k, v) { options[k] = v; },
                    refresh() {},
                    on() {},
                    off() {},
                    focus() {},
                    execCommand() {},
                    replaceSelection() { throw new Error('must not mutate readOnly editor'); },
                    getWrapperElement: () => wrapper,
                    toTextArea() { wrapper.remove(); },
                };
                instances.push(cm);
                return { codemirror: cm, settings };
            },
        },
    };
    window.oyisoSettings = {
        endpoint: 'http://vape.local/wp-admin/admin-ajax.php',
        action: 'oyiso_save_settings',
        nonce: 'fixture-nonce',
        codeEditor: { codemirror: { mode: 'htmlmixed', lint: true, gutters: ['CodeMirror-lint-markers'] } },
    };

    for (const source of reactScripts) window.eval(source);
    window.eval(renderer);
    window.eval(settingsScript);
    await new Promise(resolve => setTimeout(resolve, 30));

    assert.equal(instances.length, 1);
    const cm = instances[0];
    assert.equal(cm.getOption('readOnly'), true);
    assert.equal(cm.getOption('lint'), false);
    assert.equal(cm.getOption('mode').name, 'oyiso-vscode-2026');
    assert.equal(cm.getOption('mode').baseMode, 'application/json');
    assert.equal(cm.options.extraKeys.Tab(cm), window.wp.CodeMirror.Pass);
    assert.equal(cm.options.extraKeys.Enter(cm), window.wp.CodeMirror.Pass);
    assert.equal(formChanged, false, 'read-only snippet must never dirty settings form');

    const shell = document.querySelector('.oyiso-code-editor.is-readonly');
    assert.ok(shell);
    assert.equal(shell.querySelector('.oyiso-code-editor-filename').textContent, 'patch-settings.json');
    assert.match(shell.querySelector('.oyiso-code-editor-readonly').textContent, /只读/);
    assert.ok(shell.querySelector('button[aria-label="查找 (Ctrl+F)"]'));
    assert.ok(shell.querySelector('button[aria-label="全屏查看 (F11)"]'));
    assert.equal(shell.querySelector('button[aria-label="清空代码"]'), null);
    assert.equal(shell.querySelector('button[aria-label="自动缩进 (Shift+Alt+F)"]'), null);

    shell.querySelector('button[aria-label="复制代码"]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(JSON.parse(copied).oyiso_wc_product_table_enabled, true);
});

test('oyiso-settings depends on oyiso-agent-markdown-it and RestApiDocsWidget upgrades if markdownit loads on window load', async t => {
    const settingsPhp = read('src/admin/settings.php');
    const regIdx = settingsPhp.indexOf("wp_register_script('oyiso-agent-markdown-it'");
    const depIdx = settingsPhp.indexOf("$dependencies[] = 'oyiso-agent-markdown-it'");
    const enqueueIdx = settingsPhp.indexOf("wp_enqueue_script('oyiso-settings'");
    assert.ok(regIdx > 0 && depIdx > regIdx && enqueueIdx > depIdx, 'oyiso-settings must register and depend on oyiso-agent-markdown-it before enqueue');

    // Also verify runtime recovery if markdown-it executes after settings-view.js and fires window load
    const document = openDocs(t, { render: false });
    assert.ok(document.querySelector('.oyiso-rest-api-source'), 'starts in raw fallback before markdownit exists');
    const win = document.defaultView;
    win.eval(renderer);
    win.dispatchEvent(new win.Event('load'));
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(document.querySelector('.oyiso-rest-api-source'), null, 'fallback raw pre clears once markdownit loads');
    assert.equal(document.querySelectorAll('.oyiso-rest-api-fields [data-rest-api-group]').length, 6);
});
