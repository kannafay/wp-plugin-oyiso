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

const productWrites = ['oyiso/apply-product-update', 'oyiso/revert-product-update', 'oyiso/apply-product-trash', 'oyiso/revert-product-trash'];
const wooWrites = [...productWrites, 'oyiso/prepare-order-update', 'woocommerce/product-update', 'woocommerce/product-delete'];
const wordpressWrites = ['oyiso/apply-post-update', 'oyiso/revert-post-update', 'oyiso/create-post-draft', 'oyiso/activate-plugin', 'oyiso/deactivate-plugin'];

function fixture(t, grants = [], productGrants = [productWrites[0]], enabled = ['oyiso-woocommerce', 'fixture-b'], extraWidgetData = {}) {
    const selected = [...productGrants, ...grants];
    const names = ['fixture-a/create', 'fixture-a/delete', 'fixture-b/update'];
    const buildPlugin = (namespace, writes) => {
        const members = namespace === 'woocommerce' ? ['oyiso-woocommerce', 'woocommerce'] : namespace === 'wordpress' ? ['oyiso-wordpress'] : [namespace];
        return {
            namespace,
            label: namespace,
            typeLabel: namespace === 'wordpress' ? '系统' : '插件',
            description: '',
            tools: (writes.length ? writes : [`${namespace}/read`]).map(name => ({ name, label: name, kind: writes.includes(name) ? '写入' : '只读' })),
            members,
            enabledMembers: members.filter(member => enabled.includes(member)),
            writes,
            grantedWrites: writes.filter(name => selected.includes(name)),
        };
    };

    const schema = {
        menu: [{ id: 'ai-agent', title: 'AI Agent', pages: [{ id: 'ai-agent/agent-tools', title: '工具权限' }] }],
        fields: [{
            key: 'oyiso-setting-1',
            id: 'agent_mcp_namespaces',
            type: 'widget',
            widget: 'agent-permissions',
            widget_data: {
                supported: true,
                settingsVersionName: 'agent_plugin_tools_version',
                writeOptionName: 'agent_write_tools',
                hasWoodmart: false,
                plugins: [
                    buildPlugin('wordpress', wordpressWrites),
                    buildPlugin('woocommerce', wooWrites),
                    buildPlugin('fixture-a', names.slice(0, 2)),
                    buildPlugin('fixture-b', names.slice(2)),
                    buildPlugin('fixture-readonly', []),
                ],
                ...extraWidgetData,
            },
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
                <section class="oyiso-settings-section" data-section-id="ai-agent/agent-tools">
                    <div data-setting-control="oyiso-setting-1"></div>
                </section>
            </main>
        </form>
        <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
    </div>`;

    const dom = new JSDOM(html, { url: 'https://vape.local/wp-admin/plugins.php?page=oyiso#tab=ai-agent/agent-tools', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    const errors = [];
    window.addEventListener('error', event => errors.push(event.error));
    window.matchMedia = query => ({ matches: true, media: query });
    window.oyisoSettings = { endpoint: 'https://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'fixture-nonce' };
    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);
    const flush = window.wp.element.flushSync;
    t.after(() => { window.close(); assert.deepEqual(errors, []); });

    const nonEmpty = values => values.filter(Boolean);
    const click = element => flush(() => { element.click(); });
    const isChecked = element => element.getAttribute('aria-checked') === 'true';
    const isMixed = element => element.getAttribute('aria-checked') === 'mixed';
    const isDisabled = element => element.getAttribute('aria-disabled') === 'true' || element.hasAttribute('data-disabled');

    return {
        window,
        click,
        isChecked,
        isMixed,
        isDisabled,
        toggle: plugin => window.document.querySelector(`[data-agent-write-group="${plugin}"] [data-agent-write-toggle]`),
        enabled: plugin => window.document.querySelector(`[data-agent-write-group="${plugin}"] [data-agent-plugin-toggle]`),
        plugins: () => nonEmpty(Array.from(new window.FormData(window.document.querySelector('form')).getAll('oyiso[agent_mcp_namespaces][]'))),
        submitted: () => nonEmpty(Array.from(new window.FormData(window.document.querySelector('form')).getAll('oyiso[agent_write_tools][]'))),
    };
}

test('one plugin switch selects its write tools while other plugins and built-in grants remain unchanged', t => {
    const f = fixture(t);
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update']);
    f.click(f.toggle('fixture-a'));
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update', 'fixture-a/create', 'fixture-a/delete']);
    assert.equal(f.isChecked(f.toggle('fixture-b')), false);
    assert.equal(f.window.document.querySelector('[data-agent-tools-dialog]'), null);
    f.click(f.window.document.querySelector('[data-agent-write-group="fixture-a"] [data-agent-permission-trigger]'));
    const dialog = f.window.document.querySelector('[data-agent-tools-dialog]');
    assert.ok(dialog);
    assert.match(dialog.textContent, /fixture-a\/create/);
    f.click(dialog.querySelector('button[aria-label="关闭"]'));
    assert.equal(f.window.document.querySelector('[data-agent-tools-dialog]'), null);
});

test('turning a plugin off removes all of its submitted grants while preserving other plugins', t => {
    const f = fixture(t, ['fixture-a/create', 'fixture-a/delete', 'fixture-b/update']);
    assert.equal(f.isChecked(f.toggle('fixture-a')), true);
    f.click(f.toggle('fixture-a'));
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update', 'fixture-b/update']);
    assert.equal(f.isChecked(f.toggle('fixture-b')), true);
});

test('partial grants show a mixed switch and count picker, survive unrelated saves, and select/clear cleanly', t => {
    const f = fixture(t, ['fixture-a/create']);
    const toggle = f.toggle('fixture-a');
    const picker = f.window.document.querySelector('[data-agent-write-picker="fixture-a"]');
    assert.equal(f.isMixed(toggle), true);
    assert.equal(picker.textContent.trim(), '1 / 2');
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update', 'fixture-a/create']);
    f.click(toggle);
    assert.equal(f.isMixed(toggle), false);
    assert.equal(f.isChecked(toggle), true);
    assert.equal(picker.textContent.trim(), '2 / 2');
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update', 'fixture-a/create', 'fixture-a/delete']);
    f.click(toggle);
    assert.equal(f.isChecked(toggle), false);
    assert.equal(picker.textContent.trim(), '0 / 2');
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update']);
});

test('a plugin with only read tools cannot add write grants', t => {
    const f = fixture(t);
    const toggle = f.toggle('fixture-readonly');
    assert.equal(f.isDisabled(toggle), true);
    assert.equal(f.window.document.querySelector('[data-agent-write-picker="fixture-readonly"]'), null);
    f.click(toggle);
    assert.deepEqual(f.submitted(), ['oyiso/apply-product-update']);
});

test('one WooCommerce write switch controls built-in and native writes together while preserving other plugins', t => {
    const f = fixture(t, ['fixture-b/update']);
    const toggle = f.toggle('woocommerce');
    assert.equal(f.isMixed(toggle), true);
    assert.deepEqual(f.submitted(), [productWrites[0], 'fixture-b/update']);
    f.click(toggle);
    assert.equal(f.isMixed(toggle), false);
    assert.equal(f.isChecked(toggle), true);
    assert.deepEqual(f.submitted(), [...wooWrites, 'fixture-b/update']);
    f.click(toggle);
    assert.equal(f.isChecked(toggle), false);
    assert.deepEqual(f.submitted(), ['fixture-b/update']);
    assert.equal(f.isChecked(f.toggle('fixture-b')), true);
});

test('the WooCommerce enable switch preserves legacy partial state until changed and then controls both sources', t => {
    const f = fixture(t);
    const toggle = f.enabled('woocommerce');
    assert.equal(f.isMixed(toggle), true);
    assert.deepEqual(f.plugins(), ['oyiso-woocommerce', 'fixture-b']);
    f.click(toggle);
    assert.equal(f.isMixed(toggle), false);
    assert.deepEqual(f.plugins(), ['oyiso-woocommerce', 'woocommerce', 'fixture-b']);
    assert.deepEqual(f.submitted(), [productWrites[0]], 'enabling tools does not grant write permissions');
    f.click(toggle);
    assert.deepEqual(f.plugins(), ['fixture-b']);
    assert.equal(f.isChecked(f.enabled('fixture-b')), true);
    assert.deepEqual(f.submitted(), [productWrites[0]], 'disabling a plugin keeps its configured grants inactive for later reuse');
});

test('one WordPress switch controls content and plugin management while preserving existing partial grants', t => {
    const f = fixture(t, [wordpressWrites[0]]);
    assert.equal(f.isMixed(f.toggle('wordpress')), true);
    assert.deepEqual(f.submitted(), [wordpressWrites[0], productWrites[0]]);
    f.click(f.enabled('wordpress'));
    assert.deepEqual(f.plugins(), ['oyiso-wordpress', 'oyiso-woocommerce', 'fixture-b']);
    assert.deepEqual(f.submitted(), [wordpressWrites[0], productWrites[0]], 'enabling WordPress does not grant new writes');
    f.click(f.toggle('wordpress'));
    assert.deepEqual(f.submitted(), [...wordpressWrites, productWrites[0]]);
    f.click(f.toggle('wordpress'));
    assert.deepEqual(f.submitted(), [productWrites[0]]);
});

test('an individual order write grant is visible in mixed state and picker dialog and can be cleared', t => {
    const f = fixture(t, ['oyiso/prepare-order-update', 'fixture-b/update'], []);
    const toggle = f.toggle('woocommerce');
    const picker = f.window.document.querySelector('[data-agent-write-picker="woocommerce"]');
    assert.equal(f.isMixed(toggle), true);
    assert.deepEqual(f.submitted(), ['oyiso/prepare-order-update', 'fixture-b/update']);
    assert.equal(picker.textContent.trim(), '1 / 7');
    f.click(picker);
    const dialog = f.window.document.querySelector('[data-agent-write-dialog]');
    assert.ok(dialog);
    f.click(dialog.querySelector('[data-agent-write-dialog-clear]'));
    assert.equal(f.isChecked(toggle), false);
    assert.equal(f.isMixed(toggle), false);
    assert.deepEqual(f.submitted(), ['fixture-b/update']);
    f.click(f.enabled('woocommerce'));
    assert.deepEqual(f.submitted(), ['fixture-b/update'], 'enabling sources cannot restore a revoked order grant');
});

test('refresh button fetches latest tool sources while preserving unsaved local toggles', async t => {
    const f = fixture(t);
    const fetchCalls = [];
    f.window.fetch = async (url, opts) => {
        const body = opts?.body instanceof f.window.URLSearchParams
            ? Object.fromEntries(opts.body.entries())
            : {};
        fetchCalls.push({ url: String(url), body });
        return {
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    widget_data: {
                        supported: true,
                        settingsVersionName: 'agent_plugin_tools_version',
                        writeOptionName: 'agent_write_tools',
                        hasWoodmart: false,
                        plugins: [
                            {
                                namespace: 'fixture-a',
                                label: 'Fixture A',
                                typeLabel: '插件',
                                description: '',
                                tools: [
                                    { name: 'fixture-a/create', label: 'fixture-a/create', kind: '写入' },
                                    { name: 'fixture-a/delete', label: 'fixture-a/delete', kind: '写入' },
                                ],
                                members: ['fixture-a'],
                                enabledMembers: [],
                                writes: ['fixture-a/create', 'fixture-a/delete'],
                                grantedWrites: [],
                            },
                            {
                                namespace: 'new-plugin',
                                label: 'New Plugin',
                                typeLabel: '插件',
                                description: '',
                                tools: [{ name: 'new-plugin/list', label: 'new-plugin/list', kind: '只读' }],
                                members: ['new-plugin'],
                                enabledMembers: [],
                                writes: [],
                                grantedWrites: [],
                            },
                        ],
                    },
                },
            }),
        };
    };

    // Unsaved local edit on fixture-a write permission before clicking Refresh
    f.click(f.toggle('fixture-a'));
    assert.equal(f.isChecked(f.toggle('fixture-a')), true);

    const refreshBtn = f.window.document.querySelector('[data-agent-permissions-refresh]');
    assert.ok(refreshBtn, 'tool permissions refresh button should render');
    refreshBtn.click();
    for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].body.action, 'oyiso_refresh_field_options');
    assert.equal(fetchCalls[0].body.field_id, 'agent_mcp_namespaces');
    assert.ok(f.window.document.querySelector('[data-agent-mcp-plugin="new-plugin"]'), 'newly discovered plugin should appear after refresh');
    assert.equal(f.isChecked(f.toggle('fixture-a')), true, 'unsaved local toggle on existing plugin must survive refresh');
    assert.deepEqual(f.submitted(), ['fixture-a/create', 'fixture-a/delete']);
    assert.ok(
        f.window.document.querySelector('.oyiso-settings-toast')?.textContent.includes('已刷新工具列表（2 个来源，共 3 个工具）'),
        'refreshing tool permissions should show a summary toast'
    );
});

test('tools dialog renders All/Built-in/Official segmented tabs in header with animated panels for mixed sources and stays flat for single-source plugins', async t => {
    const f = fixture(t);

    // Mixed source (woocommerce has both oyiso/* and woocommerce/*)
    f.click(f.window.document.querySelector('[data-agent-write-group="woocommerce"] [data-agent-permission-trigger]'));
    const wooDialog = f.window.document.querySelector('[data-agent-tools-dialog]');
    assert.ok(wooDialog);
    const header = wooDialog.querySelector('.oyiso-agent-tools-dialog-header');
    assert.ok(header.querySelector('[data-agent-tools-tabs]'), 'tabs should live inside the dialog header');
    const tabs = Array.from(header.querySelectorAll('[data-agent-tool-tab]'));
    assert.deepEqual(tabs.map(el => el.getAttribute('data-agent-tool-tab')), ['all', 'builtin', 'external']);
    assert.deepEqual(
        tabs.map(el => el.querySelector('.oyiso-agent-tools-tab-count')?.textContent),
        ['(7)', '(5)', '(2)']
    );
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
    const activePanel = () => wooDialog.querySelector('[role="tabpanel"]:not([hidden])');
    assert.deepEqual(
        Array.from(activePanel().querySelectorAll('[data-agent-tool-group]')).map(el => el.getAttribute('data-agent-tool-group')),
        ['all']
    );
    assert.equal(activePanel().querySelector('.oyiso-agent-permission-group-head'), null);
    assert.equal(activePanel().querySelectorAll('.oyiso-agent-permission-tools li').length, 7);

    // Switch to Built-in tab -> active panel shows only oyiso/* tools without redundant group header
    f.click(tabs[1]);
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
    assert.deepEqual(
        Array.from(activePanel().querySelectorAll('[data-agent-tool-group]')).map(el => el.getAttribute('data-agent-tool-group')),
        ['builtin']
    );
    assert.equal(activePanel().querySelector('.oyiso-agent-permission-group-head'), null);
    assert.equal(activePanel().querySelectorAll('.oyiso-agent-permission-tools li').length, 5);

    // Switch to Official tab -> active panel shows only woocommerce/* tools
    f.click(tabs[2]);
    assert.equal(tabs[2].getAttribute('aria-selected'), 'true');
    assert.deepEqual(
        Array.from(activePanel().querySelectorAll('[data-agent-tool-group]')).map(el => el.getAttribute('data-agent-tool-group')),
        ['external']
    );
    assert.equal(activePanel().querySelectorAll('.oyiso-agent-permission-tools li').length, 2);

    f.click(wooDialog.querySelector('button[aria-label="关闭"]'));
    await new Promise(resolve => setTimeout(resolve, 25));

    // Single source (fixture-a has only fixture-a/*) -> no tab bar
    f.click(f.window.document.querySelector('[data-agent-write-group="fixture-a"] [data-agent-permission-trigger]'));
    const singleDialog = f.window.document.querySelector('[data-agent-tools-dialog]');
    assert.ok(singleDialog);
    assert.equal(singleDialog.querySelector('[data-agent-tools-tabs]'), null);
    assert.deepEqual(
        Array.from(singleDialog.querySelectorAll('[data-agent-tool-group]')).map(el => el.getAttribute('data-agent-tool-group')),
        ['all']
    );
    assert.equal(singleDialog.querySelector('.oyiso-agent-permission-group-head'), null);
});

test('tools dialog renders mobile sheet handle and supports swipe-down-to-close on mobile viewports', async t => {
    const f = fixture(t);
    f.window.matchMedia = query => ({
        matches: query.includes('782px'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
    });

    f.click(f.window.document.querySelector('[data-agent-write-group="woocommerce"] [data-agent-permission-trigger]'));
    const dialog = f.window.document.querySelector('[data-agent-tools-dialog]');
    assert.ok(dialog);
    const handle = dialog.querySelector('[data-mobile-sheet-handle]');
    assert.ok(handle, 'mobile sheet grab handle should render inside the dialog');

    const PointerEventCtor = f.window.PointerEvent || f.window.MouseEvent;

    // Small drag below dismiss threshold should snap back without closing
    handle.dispatchEvent(new PointerEventCtor('pointerdown', { bubbles: true, cancelable: true, clientX: 180, clientY: 100, pointerId: 1 }));
    handle.dispatchEvent(new PointerEventCtor('pointermove', { bubbles: true, cancelable: true, clientX: 180, clientY: 120, pointerId: 1 }));
    assert.equal(dialog.classList.contains('is-sheet-dragging'), true);
    assert.equal(dialog.style.transform, 'translate3d(0, 20px, 0)');
    handle.dispatchEvent(new PointerEventCtor('pointerup', { bubbles: true, cancelable: true, clientX: 180, clientY: 120, pointerId: 1 }));
    assert.equal(dialog.classList.contains('is-sheet-dragging'), false);
    assert.equal(dialog.style.transform, '');
    assert.ok(f.window.document.querySelector('[data-agent-tools-dialog]'), 'dialog should remain open after small drag');

    // Drag past dismiss threshold should close the dialog
    handle.dispatchEvent(new PointerEventCtor('pointerdown', { bubbles: true, cancelable: true, clientX: 180, clientY: 100, pointerId: 2 }));
    handle.dispatchEvent(new PointerEventCtor('pointermove', { bubbles: true, cancelable: true, clientX: 180, clientY: 260, pointerId: 2 }));
    handle.dispatchEvent(new PointerEventCtor('pointerup', { bubbles: true, cancelable: true, clientX: 180, clientY: 260, pointerId: 2 }));
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(f.window.document.querySelector('[data-agent-tools-dialog]'), null, 'dialog should close after dragging down past threshold');
});

test('pending plugins render at the end of the main table, preview tools in dialog, and place settings beside enable', async t => {
    const f = fixture(t, [], [productWrites[0]], ['oyiso-woocommerce', 'fixture-b'], {
        enableUrl: 'https://vape.local/wp-json/oyiso-agent/v1/mcp/enable',
        restNonce: 'rest-nonce-123',
        pendingPlugins: [
            {
                id: 'elementor',
                label: 'Elementor',
                typeLabel: '插件',
                status: 'MCP 功能未开启',
                toolCount: 2,
                tools: [
                    { name: 'elementor/get-structure', label: 'Get Structure', kind: '只读' },
                    { name: 'elementor/create-page', label: 'Create Page', kind: '写入' },
                ],
                canEnable: true,
                settingsUrl: 'https://vape.local/wp-admin/admin.php?page=elementor-mcp',
            },
            {
                id: 'custom-hidden',
                label: 'custom-hidden',
                typeLabel: '插件',
                status: '需手动开启',
                toolCount: 1,
                tools: [{ name: 'custom-hidden/read', label: 'Hidden Read', kind: '只读' }],
                canEnable: false,
                settingsUrl: '',
            },
        ],
    });

    const tbody = f.window.document.querySelector('.oyiso-agent-permissions-table tbody');
    const allRows = Array.from(tbody.querySelectorAll('tr'));
    assert.equal(allRows.length, 7, '5 active rows + 2 pending rows inside the same table');
    assert.equal(allRows[5].getAttribute('data-agent-pending-plugin'), 'elementor', 'pending rows must appear after active rows');
    assert.equal(allRows[6].getAttribute('data-agent-pending-plugin'), 'custom-hidden');
    assert.equal(allRows[5].querySelector('td')?.textContent, '插件');
    assert.match(allRows[5].textContent, /共 2 个工具/);

    const actions = Array.from(allRows[5].querySelector('.oyiso-agent-pending-actions').children);
    assert.equal(actions.length, 2, 'enable and settings should sit side by side');
    assert.equal(actions[0].getAttribute('data-agent-pending-enable'), 'elementor', 'enable button should come first');
    assert.equal(actions[1].getAttribute('data-agent-pending-settings'), 'elementor', 'settings link should sit to the right of enable');
    assert.equal(allRows[6].querySelector('[data-agent-pending-enable="custom-hidden"]'), null, 'unknown hidden plugin should not render enable button');
    assert.match(allRows[6].textContent, /需手动开启/);

    // Preview tools in the shared dialog even before enabling
    f.click(allRows[5].querySelector('[data-agent-pending-preview="elementor"]'));
    const previewDialog = f.window.document.querySelector('[data-agent-tools-dialog]');
    assert.ok(previewDialog, 'pending plugin should open the tools preview dialog');
    assert.match(previewDialog.textContent, /Get Structure/);
    assert.match(previewDialog.textContent, /Create Page/);
    f.click(previewDialog.querySelector('button[aria-label="关闭"]'));
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(f.window.document.querySelector('[data-agent-tools-dialog]'), null);

    // Make an unsaved local toggle before clicking enable
    f.click(f.toggle('fixture-a'));
    assert.equal(f.isChecked(f.toggle('fixture-a')), true);

    const calls = [];
    f.window.fetch = async (url, opts) => {
        const target = String(url);
        calls.push({ url: target, headers: opts?.headers || {}, body: opts?.body });
        if (target.includes('/mcp/enable')) {
            assert.equal(opts.headers['X-WP-Nonce'], 'rest-nonce-123');
            assert.deepEqual(JSON.parse(opts.body), { plugin: 'elementor' });
            return {
                ok: true,
                json: async () => ({ plugin: 'elementor', label: 'Elementor', enabled: true }),
            };
        }
        return {
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    widget_data: {
                        supported: true,
                        settingsVersionName: 'agent_plugin_tools_version',
                        writeOptionName: 'agent_write_tools',
                        hasWoodmart: false,
                        enableUrl: 'https://vape.local/wp-json/oyiso-agent/v1/mcp/enable',
                        restNonce: 'rest-nonce-456',
                        plugins: [
                            {
                                namespace: 'fixture-a',
                                label: 'fixture-a',
                                typeLabel: '插件',
                                description: '',
                                tools: [
                                    { name: 'fixture-a/create', label: 'fixture-a/create', kind: '写入' },
                                    { name: 'fixture-a/delete', label: 'fixture-a/delete', kind: '写入' },
                                ],
                                members: ['fixture-a'],
                                enabledMembers: [],
                                writes: ['fixture-a/create', 'fixture-a/delete'],
                                grantedWrites: [],
                            },
                            {
                                namespace: 'elementor',
                                label: 'Elementor',
                                typeLabel: '插件',
                                description: '',
                                tools: [
                                    { name: 'elementor/get-structure', label: 'Get Structure', kind: '只读' },
                                    { name: 'elementor/create-page', label: 'Create Page', kind: '写入' },
                                ],
                                members: ['elementor'],
                                enabledMembers: [],
                                writes: ['elementor/create-page'],
                                grantedWrites: [],
                            },
                        ],
                        pendingPlugins: [
                            {
                                id: 'custom-hidden',
                                label: 'custom-hidden',
                                typeLabel: '插件',
                                status: '已检测到 3 个工具，未开启公开',
                                toolCount: 3,
                                canEnable: false,
                                settingsUrl: '',
                            },
                        ],
                    },
                },
            }),
        };
    };

    allRows[5].querySelector('[data-agent-pending-enable="elementor"]').click();
    for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(calls.length, 2, 'enable should POST REST enable then fetch fresh widget_data');
    assert.ok(calls[0].url.includes('/mcp/enable'));
    assert.ok(calls[1].url.includes('admin-ajax.php'));
    assert.ok(f.window.document.querySelector('[data-agent-mcp-plugin="elementor"]'), 'Elementor should move into the main tools table');
    assert.equal(f.window.document.querySelector('[data-agent-pending-plugin="elementor"]'), null, 'Elementor should disappear from pending rows');
    assert.ok(f.window.document.querySelector('[data-agent-pending-plugin="custom-hidden"]'), 'other pending plugins should remain at bottom of table');
    assert.equal(f.isChecked(f.toggle('fixture-a')), true, 'unsaved local toggles must survive enable + refresh');
    assert.ok(
        f.window.document.querySelector('.oyiso-settings-toast')?.textContent.includes('已开启 Elementor（共 2 个工具）'),
        'toast should report newly enabled tool count'
    );
});

test('write permissions picker dialog shows exact granted tools, supports per-tool toggles, one-click select all, tabs, and survives refresh', async t => {
    const f = fixture(t, [wordpressWrites[2]], [productWrites[0]]);

    // Open WordPress write picker (single-source: 1 / 5 initially granted)
    const wpPicker = f.window.document.querySelector('[data-agent-write-picker="wordpress"]');
    assert.equal(wpPicker.textContent.trim(), '1 / 5');
    f.click(wpPicker);
    const wpDialog = f.window.document.querySelector('[data-agent-write-dialog]');
    assert.ok(wpDialog);
    assert.equal(wpDialog.querySelector('[data-agent-write-tabs]'), null, 'single-source write dialog should not render tabs');
    assert.equal(wpDialog.querySelector('[data-agent-write-dialog-count]').textContent.trim(), '已选 1 / 5');

    // Exact granted tool is checked, others unchecked
    const draftOption = wpDialog.querySelector(`[data-agent-write-option="${wordpressWrites[2]}"] [role="checkbox"]`);
    const pluginOption = wpDialog.querySelector(`[data-agent-write-option="${wordpressWrites[3]}"] [role="checkbox"]`);
    assert.equal(f.isChecked(draftOption), true);
    assert.equal(f.isChecked(pluginOption), false);

    // Toggle a second individual write tool -> 2 / 5
    f.click(pluginOption);
    assert.equal(f.isChecked(pluginOption), true);
    assert.equal(wpPicker.textContent.trim(), '2 / 5');
    assert.equal(f.isMixed(f.toggle('wordpress')), true);
    assert.deepEqual(f.submitted(), [wordpressWrites[2], wordpressWrites[3], productWrites[0]]);

    // One-click Select All in dialog -> 5 / 5
    const selectAll = wpDialog.querySelector('[data-agent-write-dialog-select-all]');
    assert.equal(f.isMixed(selectAll), true);
    f.click(selectAll);
    assert.equal(f.isChecked(selectAll), true);
    assert.equal(f.isChecked(f.toggle('wordpress')), true);
    assert.equal(wpPicker.textContent.trim(), '5 / 5');
    assert.deepEqual(f.submitted(), [...wordpressWrites, productWrites[0]]);

    // One-click Clear in dialog -> 0 / 5
    f.click(wpDialog.querySelector('[data-agent-write-dialog-clear]'));
    assert.equal(f.isChecked(f.toggle('wordpress')), false);
    assert.equal(wpPicker.textContent.trim(), '0 / 5');
    assert.deepEqual(f.submitted(), [productWrites[0]]);

    // Re-check just one tool and close
    f.click(draftOption);
    assert.equal(wpPicker.textContent.trim(), '1 / 5');
    f.click(wpDialog.querySelector('button[aria-label="关闭"]'));
    await new Promise(resolve => setTimeout(resolve, 25));

    // Open WooCommerce write picker (mixed built-in + official writes -> segmented tabs)
    const wooPicker = f.window.document.querySelector('[data-agent-write-picker="woocommerce"]');
    assert.equal(wooPicker.textContent.trim(), '1 / 7');
    f.click(wooPicker);
    const wooDialog = f.window.document.querySelector('[data-agent-write-dialog]');
    assert.ok(wooDialog);
    const wooTabs = Array.from(wooDialog.querySelectorAll('[data-agent-write-tab]'));
    assert.deepEqual(wooTabs.map(el => el.getAttribute('data-agent-write-tab')), ['all', 'builtin', 'external']);

    // Switch to Official tab and select all official writes only -> 1 built-in + 2 official = 3 / 7
    f.click(wooTabs[2]);
    f.click(wooDialog.querySelector('[data-agent-write-dialog-select-all]'));
    assert.equal(wooPicker.textContent.trim(), '3 / 7');
    assert.deepEqual(f.submitted(), [wordpressWrites[2], productWrites[0], 'woocommerce/product-update', 'woocommerce/product-delete']);
});
