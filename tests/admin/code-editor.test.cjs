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
    return new Promise(resolve => setTimeout(resolve, 25));
}

function createFakeCodeEditor(window) {
    const instances = [];
    const innerModeMap = new WeakMap();

    const definedModes = {};

    return {
        instances,
        CodeMirror: {
            Pass: Symbol('Pass'),
            Pos(line, ch) {
                return { line, ch };
            },
            fold: {
                auto(_cm, start) {
                    return { from: { line: start.line, ch: 7 }, to: { line: start.line + 3, ch: 8 } };
                },
            },
            modes: definedModes,
            defineMode(name, factory) {
                definedModes[name] = factory;
            },
            getMode(config, spec) {
                if (typeof spec === 'object' && spec && definedModes[spec.name]) {
                    return definedModes[spec.name](config, spec);
                }
                if (typeof spec === 'string' && definedModes[spec]) {
                    return definedModes[spec](config, {});
                }
                return { name: typeof spec === 'string' ? spec : (spec?.name || 'htmlmixed') };
            },
            overlayMode(base, overlay) {
                return { base, overlay };
            },
            innerMode(_mode, state) {
                return { mode: { name: state?.innerMode || 'xml' } };
            },
            htmlSchema: {
                script: { attrs: { crossorigin: null } },
            },
            hint: {
                css: () => ({ list: ['display', 'color'] }),
                javascript: () => ({ list: [] }),
            },
        },
        api: {
            initialize(textarea, settings) {
                let value = textarea.value;
                let cursor = { line: 0, ch: 0 };
                let mockMode = 'xml';
                let mockTokenType = null;
                const listeners = new Map();
                const options = { ...(settings.codemirror || {}) };
                const wrapper = window.document.createElement('div');
                wrapper.className = 'CodeMirror cm-s-default';
                textarea.style.display = 'none';
                textarea.after(wrapper);

                const emit = (name, ...args) => {
                    for (const fn of (listeners.get(name) || [])) fn(...args);
                };

                const cm = {
                    state: { completionActive: false },
                    options,
                    indentedLines: [],
                    executedCommands: [],
                    hintCalls: [],
                    overlays: [],
                    refreshes: 0,
                    addOverlay(overlay) {
                        if (overlay?.startState) {
                            throw new Error('Overlays may not be stateful.');
                        }
                        cm.overlays.push(overlay);
                    },
                    removeOverlay(overlay) {
                        const index = cm.overlays.indexOf(overlay);
                        if (index >= 0) cm.overlays.splice(index, 1);
                    },
                    setMockContext(modeName, tokenType = null) {
                        mockMode = modeName;
                        mockTokenType = tokenType;
                    },
                    getMode: () => ({ name: 'htmlmixed' }),
                    getTokenAt: () => ({ type: mockTokenType, state: { innerMode: mockMode } }),
                    getLine: line => (value.split(/\r?\n/)[line] ?? ''),
                    getValue: () => value,
                    setValue(next) {
                        value = String(next);
                        emit('change', cm);
                    },
                    replaceRange(replacement, from, to) {
                        const lines = value.split(/\r?\n/);
                        const before = (lines[from.line] || '').slice(0, from.ch);
                        const after = (lines[to.line] || '').slice(to.ch);
                        const inserted = (before + replacement + after).split('\n');
                        lines.splice(from.line, to.line - from.line + 1, ...inserted);
                        value = lines.join('\n');
                        emit('change', cm);
                    },
                    save() {
                        textarea.value = value;
                    },
                    lineCount: () => (value ? value.split(/\r?\n/).length : 1),
                    getCursor: () => cursor,
                    setCursor(pos) {
                        cursor = { line: pos.line || 0, ch: pos.ch || 0 };
                        emit('cursorActivity', cm);
                    },
                    getSelection: () => '',
                    somethingSelected: () => false,
                    scrollIntoView: () => {},
                    focus() {
                        emit('focus', cm);
                    },
                    operation(fn) {
                        fn();
                    },
                    indentLine(line) {
                        cm.indentedLines.push(line);
                    },
                    execCommand(cmd) {
                        cm.executedCommands.push(cmd);
                    },
                    showHint(opts) {
                        const result = opts?.hint ? opts.hint(cm, opts) : null;
                        cm.hintCalls.push(result);
                        return result;
                    },
                    simulateType(char) {
                        const lines = value.split(/\r?\n/);
                        const lineText = lines[cursor.line] || '';
                        lines[cursor.line] = lineText.slice(0, cursor.ch) + char + lineText.slice(cursor.ch);
                        value = lines.join('\n');
                        cursor = { line: cursor.line, ch: cursor.ch + char.length };
                        emit('change', cm);
                        emit('inputRead', cm, { origin: '+input', text: [char] });
                    },
                    getOption(key) {
                        return options[key];
                    },
                    setOption(key, val) {
                        options[key] = val;
                    },
                    refresh() {
                        cm.refreshes += 1;
                    },
                    getWrapperElement: () => wrapper,
                    toTextArea() {
                        wrapper.remove();
                        textarea.style.display = '';
                    },
                    on(name, fn) {
                        if (!listeners.has(name)) listeners.set(name, new Set());
                        listeners.get(name).add(fn);
                    },
                    off(name, fn) {
                        listeners.get(name)?.delete(fn);
                    },
                    triggerLint(annotations) {
                        options.lint?.onUpdateLinting?.(annotations);
                    },
                    triggerRenderLine(lineNo, el) {
                        const lineText = value.split(/\r?\n/)[lineNo] ?? '';
                        const handle = { text: lineText, lineNo };
                        if (!cm._handles) cm._handles = new Map();
                        cm._handles.set(handle, lineNo);
                        cm.getLineNumber = h => (cm._handles.has(h) ? cm._handles.get(h) : -1);
                        if (!el.isConnected) wrapper.appendChild(el);
                        emit('renderLine', cm, handle, el);
                    },
                    blur() {
                        emit('blur', cm);
                    },
                    emitEvent(name, ...args) {
                        emit(name, cm, ...args);
                    },
                };

                innerModeMap.set(cm, true);
                const record = { textarea, settings, codemirror: cm };
                instances.push(record);
                return { codemirror: cm, settings };
            },
        },
    };
}

function mountEditors(t, { withCodeMirror = true, clipboard, readyState, multiFile = false, headFiles = undefined, tabbed = false } = {}) {
    const schema = {
        menu: [{ id: 'custom-code', title: '自定义代码', pages: [{ id: 'custom-code', title: '自定义代码' }] }],
        fields: [
            {
                key: 'oyiso-code-head',
                id: 'oyiso_custom_code_head',
                name: 'oyiso[oyiso_custom_code_head]',
                ...(multiFile ? { files_name: 'oyiso[oyiso_custom_code_head_files]', files_value: headFiles || [] } : {}),
                type: 'code_editor',
                title: '头部代码（Head）',
                value: '<style>\nbody { color: red; }\n</style>',
                settings: {
                    mode: 'htmlmixed',
                    filename: 'head.html',
                    ...(tabbed ? { height: 680 } : {}),
                    ...(multiFile ? { multiFile: true, filesOption: 'oyiso_custom_code_head_files' } : {}),
                    placeholder: '<!-- head -->',
                },
            },
            {
                key: 'oyiso-code-footer',
                id: 'oyiso_custom_code_footer',
                name: 'oyiso[oyiso_custom_code_footer]',
                ...(multiFile ? { files_name: 'oyiso[oyiso_custom_code_footer_files]', files_value: [] } : {}),
                type: 'code_editor',
                title: '底部代码（Footer）',
                value: '',
                settings: {
                    mode: 'htmlmixed',
                    filename: 'footer.html',
                    ...(tabbed ? { height: 680 } : {}),
                    ...(multiFile ? { multiFile: true, filesOption: 'oyiso_custom_code_footer_files' } : {}),
                    placeholder: '<!-- footer -->',
                },
            },
        ],
        tabs: tabbed ? [
            {
                key: 'oyiso-setting-code-tabs',
                titles: ['头部代码（Head）', '底部代码（Footer）'],
                icons: ['fas fa-window-maximize', 'fas fa-window-minimize'],
            },
        ] : [],
        version: '2.0.0',
        overview: {},
    };

    const sectionHtml = tabbed ? `
                        <div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="">
                            <div class="oyiso-setting-body">
                                <div id="oyiso-setting-code-tabs" class="oyiso-settings-tabbar"></div>
                                <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-code-tabs">
                                    <div class="oyiso-settings-tab-content" id="oyiso-setting-code-tabs-panel-0" role="tabpanel" data-settings-tab="oyiso-setting-code-tabs" data-tab-index="0">
                                        <div class="oyiso-setting oyiso-setting-code_editor" data-setting-id="oyiso_custom_code_head">
                                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">头部代码（Head）</span></div>
                                            <div class="oyiso-setting-body">
                                                <div data-setting-control="oyiso-code-head"></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="oyiso-settings-tab-content" id="oyiso-setting-code-tabs-panel-1" role="tabpanel" data-settings-tab="oyiso-setting-code-tabs" data-tab-index="1" hidden>
                                        <div class="oyiso-setting oyiso-setting-code_editor" data-setting-id="oyiso_custom_code_footer">
                                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">底部代码（Footer）</span></div>
                                            <div class="oyiso-setting-body">
                                                <div data-setting-control="oyiso-code-footer"></div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
    ` : `
                        <div class="oyiso-setting" data-setting-id="oyiso_custom_code_head">
                            <div class="oyiso-setting-body">
                                <div data-setting-control="oyiso-code-head"></div>
                            </div>
                        </div>
                        <div class="oyiso-setting" data-setting-id="oyiso_custom_code_footer">
                            <div class="oyiso-setting-body">
                                <div data-setting-control="oyiso-code-footer"></div>
                            </div>
                        </div>
    `;

    const dom = new JSDOM(`
        <div class="oyiso-settings" data-unique="oyiso">
            <form id="oyiso-settings-form">
                <nav id="oyiso-settings-nav"></nav>
                <div id="oyiso-settings-app"></div>
                <main class="oyiso-settings-content">
                    <section class="oyiso-settings-section" data-section-id="custom-code">
                        ${sectionHtml}
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=custom-code', pretendToBeVisual: true });

    t.after(() => dom.window.close());
    const { window } = dom;
    const { document, navigator } = window;
    window.matchMedia = query => ({ matches: true, media: query });
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };

    let fake = null;
    if (withCodeMirror) {
        fake = createFakeCodeEditor(window);
        window.wp = { codeEditor: fake.api, CodeMirror: fake.CodeMirror };
    }

    window.oyisoSettings = {
        endpoint: 'http://vape.local/wp-admin/admin-ajax.php',
        action: 'oyiso_save_settings',
        nonce: 'fixture-nonce',
        codeEditor: withCodeMirror ? {
            codemirror: { mode: 'htmlmixed', lint: true, gutters: [] },
            htmlhint: { 'tag-pair': true },
        } : false,
    };

    if (clipboard) {
        Object.defineProperty(navigator, 'clipboard', { value: clipboard });
    }

    if (readyState) {
        Object.defineProperty(document, 'readyState', {
            configurable: true,
            get: () => readyState,
        });
    }

    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    return { window, document, fake };
}

test('CodeEditor renders VS Code workbench, body-portal fullscreen without remounting, and form sync', async t => {
    let copiedText = '';
    const { window, document, fake } = mountEditors(t, {
        withCodeMirror: true,
        clipboard: {
            async writeText(val) {
                copiedText = val;
            },
        },
    });
    await flush();

    assert.equal(fake.instances.length, 2);
    const headInstance = fake.instances[0];
    const headOpts = headInstance.settings.codemirror;

    assert.equal(typeof headOpts.foldGutter?.rangeFinder, 'function');
    assert.equal(headOpts.foldGutter?.minFoldSize, 1);
    assert.equal(headOpts.matchBrackets, true);
    assert.equal(headOpts.matchTags?.bothTags, true);
    assert.equal(headOpts.autoCloseBrackets, true);
    assert.equal(headOpts.autoCloseTags, true);
    assert.equal(headOpts.indentUnit, 2);
    assert.equal(headOpts.indentWithTabs, false);
    assert.ok(headOpts.gutters.includes('CodeMirror-foldgutter'));
    assert.ok(headOpts.gutters.includes('CodeMirror-lint-markers'));
    assert.equal(headInstance.settings.htmlhint['space-tab-mixed-disabled'], false);

    const form = document.getElementById('oyiso-settings-form');
    const editors = document.querySelectorAll('.oyiso-code-editor');
    assert.equal(editors.length, 2);
    assert.equal(editors[0].getAttribute('data-theme'), 'dark');
    assert.equal(editors[0].getAttribute('data-wrap'), 'false');
    assert.equal(editors[0].style.getPropertyValue('--oyiso-code-editor-height'), '320px');
    assert.equal(editors[0].querySelector('.oyiso-code-editor-filename').textContent, 'head.html');
    assert.equal(editors[1].querySelector('.oyiso-code-editor-filename').textContent, 'footer.html');
    assert.match(editors[0].querySelector('.oyiso-code-editor-status').textContent, /共 3 行/);

    // Toggle theme on first editor syncs second editor and persists to localStorage
    editors[0].querySelector('button[aria-label="切换浅色主题"]').click();
    await flush();
    assert.equal(editors[0].getAttribute('data-theme'), 'light');
    assert.equal(editors[1].getAttribute('data-theme'), 'light');
    assert.equal(window.localStorage.getItem('oyiso_code_editor_theme'), 'light');

    // Search, format, wrap toggle, copy
    editors[0].querySelector('button[aria-label="查找 (Ctrl+F)"]').click();
    assert.deepEqual(headInstance.codemirror.executedCommands, ['findPersistent']);

    editors[0].querySelector('button[aria-label="自动缩进 (Shift+Alt+F)"]').click();
    assert.deepEqual(headInstance.codemirror.indentedLines, [0, 1, 2]);

    editors[0].querySelector('button[aria-label="开启自动换行"]').click();
    await flush();
    assert.equal(headInstance.codemirror.options.lineWrapping, true);
    assert.equal(editors[0].getAttribute('data-wrap'), 'true');

    editors[0].querySelector('button[aria-label="复制代码"]').click();
    await flush();
    assert.equal(copiedText, '<style>\nbody { color: red; }\n</style>');

    // Live lint update & jump-to-error click
    headInstance.codemirror.triggerLint([
        { severity: 'error', from: { line: 1, ch: 4 }, message: 'Unclosed tag' },
        { severity: 'warning', from: { line: 2, ch: 0 }, message: 'Warning' },
    ]);
    await flush();
    const lintBtn = editors[0].querySelector('.oyiso-code-editor-lint-btn');
    assert.ok(lintBtn);
    assert.equal(lintBtn.querySelector('.is-error').textContent, '1');
    assert.equal(lintBtn.querySelector('.is-warning').textContent, '1');
    lintBtn.click();
    await flush();
    assert.deepEqual(headInstance.codemirror.getCursor(), { line: 1, ch: 4 });
    assert.match(editors[0].querySelector('.oyiso-code-editor-status').textContent, /行 2, 列 5/);

    // Fullscreen mounts portal directly inside document.body (outside .oyiso-settings container)
    // and moves the SAME live CodeMirror wrapper without re-initializing.
    const cmWrapper = headInstance.codemirror.getWrapperElement();
    editors[0].querySelector('button[aria-label="全屏编辑 (F11)"]').click();
    await flush();

    const portal = document.body.querySelector(':scope > .oyiso-code-editor-portal');
    assert.ok(portal, 'fullscreen portal must mount directly on document.body');
    assert.equal(fake.instances.length, 2, 'fullscreen must reuse live CodeMirror instance');
    assert.ok(portal.contains(cmWrapper), 'live CodeMirror DOM must be inside fullscreen portal');
    assert.equal(portal.closest('.oyiso-settings'), null, 'portal must escape .oyiso-settings container');

    // Editing while fullscreen still updates the hidden input inside #oyiso-settings-form
    let formChangeCount = 0;
    form.addEventListener('change', () => { formChangeCount += 1; });
    headInstance.codemirror.setValue('<meta name="test" content="1">');
    await flush();
    assert.equal(new window.FormData(form).get('oyiso[oyiso_custom_code_head]'), '<meta name="test" content="1">');
    assert.ok(formChangeCount >= 1);

    // Pressing Escape while Ctrl+F find dialog is open must NOT close fullscreen
    const fakeDialog = document.createElement('div');
    fakeDialog.className = 'CodeMirror-dialog';
    cmWrapper.appendChild(fakeDialog);
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    assert.ok(document.body.querySelector(':scope > .oyiso-code-editor-portal'), 'Escape should defer to open find dialog');
    fakeDialog.remove();

    // Clicking exit fullscreen inside portal (React synthetic event!) restores editor inline
    portal.querySelector('button[aria-label="退出全屏 (Esc)"]').click();
    await flush();
    assert.equal(document.body.querySelector(':scope > .oyiso-code-editor-portal'), null);
    assert.ok(document.querySelector('[data-setting-control="oyiso-code-head"]').contains(cmWrapper));

    // Clear empties hidden input & notifies form change
    const inlineEditor = document.querySelector('[data-setting-control="oyiso-code-head"] .oyiso-code-editor');
    inlineEditor.querySelector('button[aria-label="清空代码"]').click();
    await flush();
    assert.equal(new window.FormData(form).get('oyiso[oyiso_custom_code_head]'), '');
});

test('CodeEditor IntelliSense provides HTML tags/snippets/attrs, CSS properties, and JS member completions', async t => {
    const { document, fake } = mountEditors(t, { withCodeMirror: true });
    await flush();

    const footerCm = fake.instances[1].codemirror;

    // 1. Bare HTML typing without '<' (e.g. typing 's', 'c') triggers script snippets
    footerCm.setMockContext('xml');
    footerCm.simulateType('s');
    footerCm.simulateType('c');
    assert.ok(footerCm.hintCalls.length >= 2);
    const htmlResult = footerCm.hintCalls[footerCm.hintCalls.length - 1];
    assert.ok(htmlResult && htmlResult.list.length > 0);
    const scriptItem = htmlResult.list.find(item => item.label === 'script');
    assert.ok(scriptItem, 'bare "sc" must suggest script snippet');

    // Verify custom VS Code Codicon SVG item renderer output
    const li = document.createElement('li');
    scriptItem.render(li, htmlResult, scriptItem);
    assert.equal(li.querySelector('.oyiso-cm-hint-icon').getAttribute('data-kind'), 'snippet');
    assert.ok(li.querySelector('.oyiso-cm-hint-icon svg'));
    assert.equal(li.querySelector('.oyiso-cm-hint-match').textContent, 'sc');

    // Unmatched plain word like "hello" must return null (never leave boosted snippets stuck open)
    footerCm.setValue('hell');
    footerCm.setCursor({ line: 0, ch: 4 });
    footerCm.simulateType('o');
    assert.equal(footerCm.hintCalls[footerCm.hintCalls.length - 1], null);

    // Apply snippet and verify cursor lands at $0 inside <script>
    footerCm.setValue('sc');
    footerCm.setCursor({ line: 0, ch: 2 });
    scriptItem.hint(footerCm, htmlResult, scriptItem);
    assert.equal(footerCm.getValue(), '<script>\n  \n</script>');
    assert.deepEqual(footerCm.getCursor(), { line: 1, ch: 2 });

    // 2. HTML attribute completion inside <script |
    footerCm.setValue('<script ');
    footerCm.setCursor({ line: 0, ch: 8 });
    footerCm.simulateType('d');
    const attrResult = footerCm.hintCalls[footerCm.hintCalls.length - 1];
    assert.ok(attrResult?.list.some(item => item.label === 'defer'), '<script d must suggest defer attribute');

    // 3. CSS property fuzzy boundary completion inside <style> (bgc -> background-color)
    footerCm.setMockContext('css');
    footerCm.setValue('body { bg');
    footerCm.setCursor({ line: 0, ch: 9 });
    footerCm.simulateType('c');
    const cssResult = footerCm.hintCalls[footerCm.hintCalls.length - 1];
    assert.ok(cssResult?.list.some(item => item.label === 'background-color'), 'CSS "bgc" must fuzzy-match background-color');

    // 4. JS member fuzzy completion after document.qs -> querySelector
    footerCm.setMockContext('javascript');
    footerCm.setValue('document.q');
    footerCm.setCursor({ line: 0, ch: 10 });
    footerCm.simulateType('s');
    const jsResult = footerCm.hintCalls[footerCm.hintCalls.length - 1];
    assert.ok(jsResult?.list.some(item => item.label === 'querySelector'), 'document.qs must fuzzy-match querySelector');

    // 5. Smart Enter between matching HTML tags and brackets indents middle line & pushes closing tag down
    const enterHandler = footerCm.options.extraKeys.Enter;
    footerCm.setValue('  <div></div>');
    footerCm.setCursor({ line: 0, ch: 7 });
    enterHandler(footerCm);
    assert.equal(footerCm.getValue(), '  <div>\n    \n  </div>');
    assert.deepEqual(footerCm.getCursor(), { line: 1, ch: 4 });

    footerCm.setValue('body {}');
    footerCm.setCursor({ line: 0, ch: 6 });
    enterHandler(footerCm);
    assert.equal(footerCm.getValue(), 'body {\n  \n}');
    assert.deepEqual(footerCm.getCursor(), { line: 1, ch: 2 });

    // Non-matching cursor position passes through to CodeMirror default Enter
    footerCm.setValue('const x = 1;');
    footerCm.setCursor({ line: 0, ch: 12 });
    assert.equal(enterHandler(footerCm), fake.CodeMirror.Pass);
});

test('CodeEditor falls back cleanly when wp.codeEditor is unavailable', async t => {
    const { window, document } = mountEditors(t, { withCodeMirror: false });
    await flush();

    const form = document.getElementById('oyiso-settings-form');
    const editor = document.querySelector('.oyiso-code-editor');
    const textarea = editor.querySelector('textarea.oyiso-code-textarea');
    assert.ok(textarea);
    assert.equal(editor.getAttribute('data-theme'), 'dark');
    assert.equal(editor.querySelector('button[aria-label="查找 (Ctrl+F)"]'), null);

    let changed = false;
    form.addEventListener('change', () => { changed = true; });
    editor.querySelector('button[aria-label="清空代码"]').click();
    await flush();
    assert.equal(textarea.value, '');
    assert.equal(new window.FormData(form).get('oyiso[oyiso_custom_code_head]'), '');
    assert.equal(changed, true);
});

test('CodeEditor registers stateful VS Code 2026 overlayMode covering HTML, CSS, JS and brackets', async t => {
    const { fake } = mountEditors(t);
    await flush();

    const headCm = fake.instances[0].codemirror;
    assert.equal(headCm.overlays.length, 0, 'must not call addOverlay with a stateful overlay');
    const modeOption = headCm.getOption('mode');
    assert.equal(modeOption.name, 'oyiso-vscode-2026');
    assert.equal(modeOption.baseMode, 'htmlmixed');
    assert.equal(typeof fake.CodeMirror.modes['oyiso-vscode-2026'], 'function');

    // Run the registered mode factory through WordPress's real CodeMirror 5 htmlmixed mode.
    const vm = require('node:vm');
    const cmSource = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/codemirror/codemirror.min.js'), 'utf8');
    const sandbox = {
        wp: {},
        document: {
            documentElement: { style: {} },
            createElement: () => ({ style: {}, getContext: () => null, setAttribute() {}, appendChild() {}, getElementsByTagName: () => [] }),
            addEventListener() {},
            body: { appendChild() {}, removeChild() {} },
        },
        navigator: { userAgent: 'Mozilla/5.0', platform: 'Win32' },
        setTimeout,
        clearTimeout,
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    vm.runInNewContext(cmSource, sandbox);
    const CM = sandbox.wp.CodeMirror;

    // Extract the overlay object from the registered factory and register the exact same factory on real CM
    const modePair = fake.CodeMirror.modes['oyiso-vscode-2026']({ indentUnit: 2 }, { name: 'oyiso-vscode-2026', baseMode: 'htmlmixed' });
    const overlay = modePair.overlay;
    assert.equal(overlay.name, 'oyiso-vscode-2026');

    CM.defineMode('oyiso-vscode-2026', (config, parserConfig) => {
        const baseMode = CM.getMode(config, parserConfig?.baseMode || 'htmlmixed');
        const combined = CM.overlayMode(baseMode, overlay, true);
        combined.name = baseMode.name || 'oyiso-vscode-2026';
        return combined;
    });

    const combined = CM.getMode({ indentUnit: 2 }, { name: 'oyiso-vscode-2026', baseMode: 'htmlmixed' });
    const state = CM.startState(combined);

    const lines = [
        '<!doctype html>',
        '<html lang="zh-CN">',
        '<style>',
        '  body { display: grid; background: #e0f2fe; padding: 2rem; }',
        '</style>',
        '<script>',
        '  document.querySelector("button").addEventListener("click", () => {',
        '    const hue = Math.floor(Math.random() * 360);',
        '    document.querySelector("#card").style.backgroundColor = `hsl(${hue}, 80%, 88%)`;',
        '  });',
        '</script>',
    ];

    const byLine = lines.map(line => {
        const stream = new CM.StringStream(line, 2);
        const tokens = [];
        while (!stream.eol()) {
            const style = combined.token(stream, state) || '';
            if (stream.current().trim()) tokens.push([stream.current(), style]);
            stream.start = stream.pos;
        }
        return tokens;
    });

    const findStyle = (lineIdx, text) => byLine[lineIdx].find(([tok]) => tok === text)?.[1] || '';

    // Line 1: <!doctype html> split into punct + tag + attr + punct
    assert.match(findStyle(0, '<!'), /oyiso-punct/);
    assert.match(findStyle(0, 'doctype'), /oyiso-html-tag/);
    assert.match(findStyle(0, 'html'), /oyiso-html-attr/);
    assert.match(findStyle(0, '>'), /oyiso-punct/);

    // Line 4: CSS selector tagged oyiso-css (distinct from HTML tags), atom tagged oyiso-css, braces depth 0
    assert.match(findStyle(3, 'body'), /\btag\b.*\boyiso-css\b/);
    assert.match(findStyle(3, 'grid'), /\batom\b.*\boyiso-css\b/);
    assert.match(findStyle(3, '#e0f2fe'), /\batom\b.*\boyiso-css\b/);
    assert.match(findStyle(3, '{'), /oyiso-brace-0/);
    assert.match(findStyle(3, '}'), /oyiso-brace-0/);

    // Line 5: </style> exits CSS cleanly back to HTML
    assert.doesNotMatch(findStyle(4, 'style'), /oyiso-css/);

    // Line 7-9: JS method calls, arrow =>, nested brackets, template literal ${hue}
    assert.match(findStyle(6, 'querySelector'), /\bproperty\b.*\boyiso-fn\b/);
    assert.match(findStyle(6, 'addEventListener'), /\bproperty\b.*\boyiso-fn\b/);
    assert.match(findStyle(6, '=>'), /oyiso-js-arrow/);
    assert.match(findStyle(6, '{'), /oyiso-brace-1/);
    assert.match(findStyle(7, 'floor'), /oyiso-fn/);
    assert.match(findStyle(7, 'random'), /oyiso-fn/);
    assert.match(findStyle(8, '${'), /oyiso-tpl-expr/);
    assert.match(findStyle(8, '}'), /oyiso-tpl-expr/);
    assert.doesNotMatch(findStyle(8, 'backgroundColor'), /oyiso-fn/);
});

test('CodeEditor vertical drag resize updates CSS height smoothly via rAF without per-pixel CodeMirror refresh', async t => {
    const { window, document, fake } = mountEditors(t);
    await flush();

    const shell = document.querySelector('.oyiso-code-editor');
    const grip = shell.querySelector('.oyiso-code-editor-resize');
    const headCm = fake.instances[0].codemirror;

    const refreshesBefore = headCm.refreshes;
    grip.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientY: 100 }));
    assert.equal(shell.classList.contains('is-resizing'), true);

    for (let step = 1; step <= 20; step += 1) {
        window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, clientY: 100 + step * 5 }));
    }
    await flush();

    assert.equal(shell.style.getPropertyValue('--oyiso-code-editor-height'), '420px');
    assert.equal(headCm.refreshes - refreshesBefore, 0, 'dragging +100px must not spam cm.refresh() per move');

    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true }));
    await flush();

    assert.equal(shell.classList.contains('is-resizing'), false);
    assert.equal(shell.style.getPropertyValue('--oyiso-code-editor-height'), '420px');
    assert.equal(headCm.refreshes - refreshesBefore, 1, 'must refresh CodeMirror once on pointerup');
});

test('CodeEditor renders VS Code indent guide markers on indented and enclosed blank lines', async t => {
    const { document, fake } = mountEditors(t);
    await flush();

    const headCm = fake.instances[0].codemirror;
    headCm.setValue('<script>\n  document.querySelector("button").addEventListener("click", () => {\n    const hue = 1;\n\n    return hue;\n  });\n</script>');

    const pres = Array.from({ length: 7 }, () => document.createElement('pre'));
    pres.forEach((pre, idx) => headCm.triggerRenderLine(idx, pre));

    assert.equal(pres[0].hasAttribute('data-indent-guides'), false);
    assert.equal(pres[1].getAttribute('data-indent-guides'), '1');
    assert.equal(pres[1].style.getPropertyValue('--oyiso-indent-guides'), '1');
    assert.equal(pres[2].getAttribute('data-indent-guides'), '2');
    assert.equal(pres[3].getAttribute('data-indent-guides'), '2', 'blank line between 2-indent lines inherits guide depth');

    // Focusing line 1 (opening block header) highlights child block col=1 on lines 2..4
    headCm.focus();
    headCm.setCursor({ line: 1, ch: 10 });
    assert.equal(pres[1].hasAttribute('data-active-guide'), false);
    assert.equal(pres[2].getAttribute('data-active-guide'), '1');
    assert.equal(pres[3].getAttribute('data-active-guide'), '1');
    assert.equal(pres[4].getAttribute('data-active-guide'), '1');
    assert.equal(pres[5].hasAttribute('data-active-guide'), false);

    // Moving cursor to closing </script> (line 6) highlights outer block col=0 on lines 1..5
    headCm.setCursor({ line: 6, ch: 2 });
    assert.equal(pres[1].getAttribute('data-active-guide'), '0');
    assert.equal(pres[2].getAttribute('data-active-guide'), '0');
    assert.equal(pres[5].getAttribute('data-active-guide'), '0');

    // Blurring editor clears active indent guide highlight
    headCm.blur();
    assert.equal(pres[1].hasAttribute('data-active-guide'), false);
    assert.equal(pres[2].hasAttribute('data-active-guide'), false);
});

test('CodeEditor animates chevron rotation, fold pill and code rows on fold and unfold', async t => {
    const { window, document, fake } = mountEditors(t);
    await flush();

    window.matchMedia = () => ({ matches: false });
    const headCm = fake.instances[0].codemirror;
    const wrapper = headCm.getWrapperElement();
    const code = document.createElement('div');
    code.className = 'CodeMirror-code';
    wrapper.appendChild(code);

    const animCalls = [];
    function makeRow(lineNo, { hasPill = false } = {}) {
        const row = document.createElement('div');
        const gutterWrap = document.createElement('div');
        gutterWrap.className = 'CodeMirror-gutter-wrapper';
        const num = document.createElement('div');
        num.className = 'CodeMirror-linenumber';
        num.textContent = String(lineNo + 1);
        gutterWrap.appendChild(num);
        gutterWrap.animate = (frames, opts) => { animCalls.push({ kind: 'gutter', lineNo, frames, opts }); };
        row.appendChild(gutterWrap);

        const pre = document.createElement('pre');
        pre.className = 'CodeMirror-line';
        if (hasPill) {
            const pill = document.createElement('span');
            pill.className = 'CodeMirror-foldmarker';
            pill.animate = (frames, opts) => { animCalls.push({ kind: 'pill', lineNo, frames, opts }); };
            pre.appendChild(pill);
        }
        pre.animate = (frames, opts) => { animCalls.push({ kind: 'pre', lineNo, frames, opts }); };
        row.appendChild(pre);

        row.animate = () => { throw new Error('must not animate parent row (traps gutter z-index)'); };
        code.appendChild(row);
        return row;
    }

    const marker = document.createElement('div');
    marker.className = 'CodeMirror-foldgutter-folded';
    headCm.lineInfo = line => (line === 1 ? { gutterMarkers: { 'CodeMirror-foldgutter': marker } } : null);
    headCm.defaultTextHeight = () => 21;

    // Simulate fold of lines 1..3 (leaving rows 1 and 4 visible)
    makeRow(1, { hasPill: true });
    makeRow(4);
    headCm.emitEvent('fold', { line: 1, ch: 7 }, { line: 3, ch: 8 });
    await flush();

    assert.equal(marker.classList.contains('is-anim-folding'), true);
    assert.ok(animCalls.some(c => c.kind === 'pill' && c.lineNo === 1), 'fold marker pill should animate in');
    assert.ok(animCalls.some(c => c.kind === 'pre' && c.lineNo === 4 && c.frames[0].transform === 'translateY(42px)'), 'code line below fold should glide up');
    assert.ok(animCalls.some(c => c.kind === 'gutter' && c.lineNo === 4 && c.frames[0].transform === 'translateY(42px)'), 'gutter below fold should glide up without stacking-context flicker');

    // Simulate unfold of lines 1..3 (revealing rows 2 & 3, pushing row 4 down)
    animCalls.length = 0;
    code.innerHTML = '';
    marker.className = 'CodeMirror-foldgutter-open';
    makeRow(1);
    makeRow(2);
    makeRow(3);
    makeRow(4);
    headCm.emitEvent('unfold', { line: 1, ch: 7 }, { line: 3, ch: 8 });
    await flush();

    assert.equal(marker.classList.contains('is-anim-unfolding'), true);
    assert.ok(animCalls.some(c => c.kind === 'pre' && c.lineNo === 2 && c.frames[0].opacity === 0), 'revealed code line should fade & slide in');
    assert.ok(animCalls.some(c => c.kind === 'gutter' && c.lineNo === 2 && c.frames[0].opacity === 0), 'revealed gutter line should fade & slide in');
    assert.ok(animCalls.some(c => c.kind === 'pre' && c.lineNo === 4 && c.frames[0].transform === 'translateY(-42px)'), 'code line below unfold should glide down');

    // Verify indent-aware rangeFinder only folds lines that open a deeper indent guide
    const rf = headCm.options.foldGutter.rangeFinder;
    headCm.setValue('<html lang="zh-CN">\n<title>Test</title>\n<style>\n  body { margin: 0; }\n</style>');
    assert.equal(rf(headCm, { line: 0, ch: 0 }), undefined, 'unindented <html> followed by col-0 <title> must not fold');
    assert.equal(rf(headCm, { line: 1, ch: 0 }), undefined, 'single-line <title> must not fold');
    assert.ok(rf(headCm, { line: 2, ch: 0 }), '<style> with indented children must fold');

    // Clicking fold chevron toggles fold/unfold directly while blocking selection
    let foldedCalls = 0;
    let clearedCalls = 0;
    let activeMark = null;
    headCm.findMarks = () => (activeMark ? [activeMark] : []);
    headCm.foldCode = pos => {
        foldedCalls += 1;
        activeMark = {
            __isFold: true,
            find: () => ({ line: pos.line, ch: 0 }),
            clear() {
                clearedCalls += 1;
                activeMark = null;
            },
        };
    };

    const foldRow = makeRow(2);
    const foldChevron = document.createElement('div');
    foldChevron.className = 'CodeMirror-foldgutter-open';
    foldRow.querySelector('.CodeMirror-gutter-wrapper').appendChild(foldChevron);

    const md1 = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    foldChevron.dispatchEvent(md1);
    assert.equal(md1.defaultPrevented, true);
    assert.equal(foldedCalls, 1);

    const md2 = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 2 });
    foldChevron.dispatchEvent(md2);
    assert.equal(md2.defaultPrevented, true);
    assert.equal(clearedCalls, 1);

    const dbl = new window.MouseEvent('dblclick', { bubbles: true, cancelable: true });
    foldChevron.dispatchEvent(dbl);
    assert.equal(dbl.defaultPrevented, true);
});

test('CodeEditor shows VS Code dirty dot on unsaved edits and clears it on undo or save', async t => {
    const { window, document, fake } = mountEditors(t);
    await flush();

    const shell = document.querySelector('.oyiso-code-editor');
    const headCm = fake.instances[0].codemirror;
    const initial = headCm.getValue();

    // Clean initially (slot remains mounted for smooth exit transition)
    assert.equal(shell.classList.contains('is-dirty'), false);
    const slot = shell.querySelector('.oyiso-code-editor-dirty-slot');
    assert.ok(slot);
    assert.equal(slot.classList.contains('is-visible'), false);
    assert.equal(slot.getAttribute('aria-hidden'), 'true');

    // Editing shows dirty dot
    headCm.setValue(initial + '\n<!-- edited -->');
    await flush();
    assert.equal(shell.classList.contains('is-dirty'), true);
    assert.equal(slot.classList.contains('is-visible'), true);
    assert.equal(slot.hasAttribute('aria-hidden'), false);

    // Reverting content back to baseline transitions dirty dot out
    headCm.setValue(initial);
    await flush();
    assert.equal(shell.classList.contains('is-dirty'), false);
    assert.equal(slot.classList.contains('is-visible'), false);

    // Editing again and saving settings transitions dirty dot out with new baseline
    headCm.setValue(initial + '\n<!-- saved -->');
    await flush();
    assert.equal(slot.classList.contains('is-visible'), true);

    document.dispatchEvent(new window.CustomEvent('oyiso-settings-saved', { detail: { operation: 'save' } }));
    await flush();
    assert.equal(shell.classList.contains('is-dirty'), false);
    assert.equal(slot.classList.contains('is-visible'), false);
});

test('CodeEditor highlights matching JS/CSS symbol occurrences on caret without highlighting plain text, and blocks mouseup/click on fold gutter', async t => {
    const { window, document, fake } = mountEditors(t);
    await flush();

    const headCm = fake.instances[0].codemirror;
    const marked = [];
    const linesTokens = [
        [{ start: 0, end: 8, string: 'document', type: 'variable' }, { start: 9, end: 22, string: 'querySelector', type: 'property oyiso-fn' }],
        [{ start: 0, end: 13, string: 'querySelector', type: 'property oyiso-fn' }],
        [{ start: 0, end: 5, string: 'hello', type: null }],
    ];
    headCm.setValue('document.querySelector("a")\nquerySelector("b")\nhello');
    headCm.getLineTokens = lineNo => linesTokens[lineNo] || [];
    headCm.getTokenAt = pos => {
        const list = linesTokens[pos.line] || [];
        return list.find(tok => pos.ch >= tok.start && pos.ch <= tok.end) || { start: pos.ch, end: pos.ch, string: '', type: null };
    };
    headCm.markText = (from, to, opts) => {
        const entry = { from, to, opts, cleared: false, clear() { entry.cleared = true; } };
        marked.push(entry);
        return entry;
    };

    headCm.focus();
    headCm.setCursor({ line: 0, ch: 14 });
    const activeMarks = marked.filter(m => !m.cleared && m.opts.className === 'oyiso-cm-symbol-occ');
    assert.equal(activeMarks.length, 2, 'caret on querySelector highlights both JS symbol occurrences');
    assert.deepEqual(activeMarks.map(m => m.from.line), [0, 1]);

    // Moving caret onto plain text clears marks and adds none
    headCm.setCursor({ line: 2, ch: 2 });
    assert.equal(marked.filter(m => !m.cleared).length, 0, 'plain text must not trigger symbol occurrence highlight');

    // mouseup / click on fold gutter chevron does not bubble out to document (prevents selection popup extensions)
    let docMouseUpFired = false;
    document.addEventListener('mouseup', () => { docMouseUpFired = true; });
    const chevron = document.createElement('div');
    chevron.className = 'CodeMirror-foldgutter-open';
    headCm.getWrapperElement().appendChild(chevron);
    chevron.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    assert.equal(docMouseUpFired, false);
});

test('CodeEditor defers wp.codeEditor.initialize until DOMContentLoaded when document.readyState is loading', async t => {
    const { window, document, fake } = mountEditors(t, { readyState: 'loading' });

    // Settings mount uses flushSync, so useLayoutEffect has already executed here.
    assert.equal(fake.instances.length, 0, 'must not call wp.codeEditor.initialize while document.readyState is loading');

    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'interactive' });
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await flush();

    assert.equal(fake.instances.length, 2, 'initializes both editors once DOMContentLoaded fires');
});

test('CodeEditor multi-file virtual tabs support dropdown creation, locked-extension rename, reorder, delete, and ordered single combined output', async t => {
    const { window, document, fake } = mountEditors(t, { multiFile: true });
    await flush();
    const form = document.getElementById('oyiso-settings-form');
    const headShell = document.querySelectorAll('.oyiso-code-editor')[0];
    const headCm = fake.instances[0].codemirror;

    assert.ok(headShell.classList.contains('is-multifile'));
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 1);

    const addBtn = headShell.querySelector('[data-code-tab-add]');
    assert.ok(addBtn, 'renders + dropdown trigger button');
    assert.equal(addBtn.getAttribute('aria-label'), '新建文件');

    const pickAddType = async ext => {
        addBtn.click();
        await flush();
        const menuItem = document.querySelector(`[data-code-tab-add-menu] [data-code-tab-add-type="${ext}"]`);
        assert.ok(menuItem, `dropdown exposes .${ext} file type option`);
        menuItem.click();
        await flush();
    };
    const setInputValue = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new window.Event('input', { bubbles: true }));
    };

    // 1. Add CSS file via dropdown -> extension .css is locked during rename
    await pickAddType('css');
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 2);
    const renameInput = headShell.querySelector('[data-code-tab-rename]');
    assert.ok(renameInput, 'enters inline stem rename mode immediately after choosing file type');
    assert.equal(renameInput.value, 'style-1');
    assert.equal(headShell.querySelector('[data-code-tab-rename-ext]')?.textContent, '.css', 'displays locked .css extension');
    // Typing duplicate .css or a fake suffix cannot change the locked .css extension
    setInputValue(renameInput, 'theme.css');
    renameInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();

    assert.equal(headShell.querySelector('[data-code-tab-rename]'), null);
    const tabsAfterCss = [...headShell.querySelectorAll('[data-code-tab-id]')];
    assert.deepEqual(tabsAfterCss.map(el => el.querySelector('.oyiso-code-editor-filename').textContent), ['head.html', 'theme.css']);
    assert.match(headShell.querySelector('.oyiso-code-editor-status').textContent, /CSS/);
    assert.equal(tabsAfterCss[1].querySelector('.oyiso-code-lang-icon').dataset.lang, 'css');

    // Double-clicking theme.css and trying to inject .php still keeps .css locked
    tabsAfterCss[1].dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await flush();
    const renameAgain = headShell.querySelector('[data-code-tab-rename]');
    setInputValue(renameAgain, 'theme.php');
    renameAgain.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]')[1].querySelector('.oyiso-code-editor-filename').textContent, 'themephp.css');

    // Rename cleanly back to theme.css
    headShell.querySelectorAll('[data-code-tab-id]')[1].dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await flush();
    setInputValue(headShell.querySelector('[data-code-tab-rename]'), 'theme');
    headShell.querySelector('[data-code-tab-rename]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();

    // Edit pure CSS inside theme.css -> automatically wrapped in <style> in combined frontend output
    headCm.setValue('.hero { color: blue; }');
    await flush();
    assert.equal(
        new window.FormData(form).get('oyiso[oyiso_custom_code_head]'),
        '<style>\nbody { color: red; }\n</style>\n<style>\n.hero { color: blue; }\n</style>'
    );

    // 2. Add JS file via dropdown -> stem-only rename to ga -> ga.js -> write pure JS
    await pickAddType('js');
    const renameJs = headShell.querySelector('[data-code-tab-rename]');
    assert.equal(headShell.querySelector('[data-code-tab-rename-ext]')?.textContent, '.js');
    setInputValue(renameJs, 'ga');
    renameJs.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    headCm.setValue('console.log("ga");');
    await flush();

    // 3. Reordering in Explorer changes directory & output order WITHOUT moving right editor tabs!
    const getTabByName = name => [...headShell.querySelectorAll('[data-code-tab-id]')]
        .find(el => el.querySelector('.oyiso-code-editor-filename')?.textContent === name);
    const getTreeByName = name => [...headShell.querySelectorAll('[data-code-explorer-id]')]
        .find(el => el.querySelector('.oyiso-code-editor-tree-name')?.textContent === name);
    getTreeByName('ga.js').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    await flush();
    getTreeByName('ga.js').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
    await flush();

    const explorerOrder = [...headShell.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent);
    const tabOrderAfterExplorerSort = [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent);
    assert.deepEqual(explorerOrder, ['ga.js', 'head.html', 'theme.css']);
    assert.deepEqual(tabOrderAfterExplorerSort, ['head.html', 'theme.css', 'ga.js'], 'sorting explorer does not move right-side editor tabs');
    assert.equal(
        new window.FormData(form).get('oyiso[oyiso_custom_code_head]'),
        '<script>\nconsole.log("ga");\n</script>\n<style>\nbody { color: red; }\n</style>\n<style>\n.hero { color: blue; }\n</style>'
    );
    const serializedFiles = JSON.parse(new window.FormData(form).get('oyiso[oyiso_custom_code_head_files]'));
    assert.deepEqual(serializedFiles.map(f => f.name), ['ga.js', 'head.html', 'theme.css']);

    // Reordering a right-side tab only affects open tabs, NOT explorer or output order
    getTabByName('ga.js').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true }));
    await flush();
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent),
        ['head.html', 'ga.js', 'theme.css']
    );
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['ga.js', 'head.html', 'theme.css'],
        'sorting right-side tabs does not alter explorer order'
    );

    // 4. Switching back to theme.css restores its content independently
    getTabByName('theme.css').click();
    await flush();
    assert.equal(headCm.getValue(), '.hero { color: blue; }');

    // 5. Closing a tab only closes the editor tab (file stays in Explorer); deleting happens in Explorer
    await pickAddType('html');
    headShell.querySelector('[data-code-tab-rename]')?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 4);
    assert.equal(headShell.querySelectorAll('[data-code-explorer-id]').length, 4);

    // Close snippet-1.html tab -> stays in Explorer, can be reopened by clicking Explorer
    getTabByName('snippet-1.html').querySelector('[data-code-tab-close]').click();
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 3, 'closing tab removes only from editor tab bar');
    assert.equal(headShell.querySelectorAll('[data-code-explorer-id]').length, 4, 'file remains in explorer directory');
    getTreeByName('snippet-1.html').click();
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 4, 'clicking closed file in explorer reopens tab');

    // Delete empty file via Explorer Delete key -> removes immediately; non-empty requires confirmation dialog
    getTreeByName('snippet-1.html').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-explorer-id]').length, 3, 'empty file deletes immediately');
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 3);

    getTreeByName('ga.js').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    await flush();
    const confirmDeleteBtn = document.querySelector('[data-code-tab-delete-confirm]');
    assert.ok(confirmDeleteBtn, 'non-empty file shows delete confirmation dialog');
    confirmDeleteBtn.click();
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-explorer-id]').length, 2);
    assert.equal(headShell.querySelectorAll('[data-code-tab-id]').length, 2);
    assert.equal(
        new window.FormData(form).get('oyiso[oyiso_custom_code_head]'),
        '<style>\nbody { color: red; }\n</style>\n<style>\n.hero { color: blue; }\n</style>'
    );

    // 6. Reverting and clicking Undo in toast restores multi-file tabs (files_value) intact
    const unsavedTrigger = document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'unsaved trigger appears for multi-file edit');
    unsavedTrigger.click();
    await flush();
    const revertBtn = document.querySelector('.oyiso-unsaved-item-revert');
    assert.ok(revertBtn, 'single-item revert button exists');
    revertBtn.click();
    await flush();
    assert.equal(headShell.querySelectorAll('[data-code-explorer-id]').length, 1, 'revert collapses back to baseline single file');
    const undoBtn = document.querySelector('.oyiso-settings-toast-action');
    assert.ok(undoBtn, 'revert toast provides undo button');
    undoBtn.click();
    await flush();
    const restoredNames = [...headShell.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent);
    assert.deepEqual(restoredNames, ['head.html', 'theme.css'], 'undo restores multi-file files from files_value');
    assert.equal(
        new window.FormData(form).get('oyiso[oyiso_custom_code_head]'),
        '<style>\nbody { color: red; }\n</style>\n<style>\n.hero { color: blue; }\n</style>'
    );
});

test('CodeEditor explorer sidebar supports toggle, right-click context menu, mobile long-press menu & drag-reorder, independent tabs, and VS Code Modern CSS', async t => {
    const { window, document, fake } = mountEditors(t, {
        multiFile: true,
        headFiles: [
            { id: 'file-1', name: 'head.html', content: '<meta name="a">' },
            { id: 'file-2', name: 'theme.css', content: '.btn { color: red; }' },
        ],
    });
    await flush();

    const headShell = document.querySelectorAll('.oyiso-code-editor')[0];
    const form = document.getElementById('oyiso-settings-form');
    const headCm = fake.instances[0].codemirror;
    const explorer = headShell.querySelector('[data-code-explorer]');
    const toggleBtn = headShell.querySelector('[data-code-explorer-toggle]');
    const tabsWrap = headShell.querySelector('.oyiso-code-editor-tabs-wrap');
    const tabsList = headShell.querySelector('.oyiso-code-editor-tabs');
    assert.ok(explorer, 'multi-file editor mounts left explorer sidebar');
    assert.ok(tabsWrap?.contains(toggleBtn), 'explorer toggle lives on the left side inside tabs-wrap');
    assert.ok(
        toggleBtn && tabsList && (toggleBtn.compareDocumentPosition(tabsList) & 4) !== 0,
        'explorer toggle appears before editor tabs rather than on the far-right toolbar'
    );
    assert.equal(explorer.getAttribute('data-open'), 'true', 'explorer starts open on desktop');
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'theme.css']
    );

    // Toggle explorer closed and open
    toggleBtn.click();
    await flush();
    assert.equal(explorer.getAttribute('data-open'), 'false');
    toggleBtn.click();
    await flush();
    assert.equal(explorer.getAttribute('data-open'), 'true');

    // Desktop right-click on theme.css -> duplicate -> inserts theme-copy.css right after theme.css
    const cssTreeItem = () => [...explorer.querySelectorAll('[data-code-explorer-id]')]
        .find(el => el.querySelector('.oyiso-code-editor-tree-name')?.textContent === 'theme.css');
    cssTreeItem().dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 140 }));
    await flush();
    const ctxMenu = document.querySelector('[data-code-context-menu]');
    assert.ok(ctxMenu, 'right-click opens custom context menu');
    assert.equal(ctxMenu.getAttribute('data-context-kind'), 'file');
    ctxMenu.querySelector('[data-code-context-action="duplicate"]').click();
    await flush();
    assert.equal(document.querySelector('[data-code-context-menu]'), null, 'menu closes after action');
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'theme.css', 'theme-copy.css']
    );
    assert.equal(headCm.getValue(), '.btn { color: red; }', 'duplicated file preserves source code');

    // Right-click theme-copy.css -> move up -> changes explorer order ONLY, right tabs remain ['head.html', 'theme.css', 'theme-copy.css']
    const copyTreeItem = () => [...explorer.querySelectorAll('[data-code-explorer-id]')]
        .find(el => el.querySelector('.oyiso-code-editor-tree-name')?.textContent === 'theme-copy.css');
    copyTreeItem().dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 160 }));
    await flush();
    document.querySelector('[data-code-context-action="move-up"]').click();
    await flush();
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'theme-copy.css', 'theme.css']
    );
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent),
        ['head.html', 'theme.css', 'theme-copy.css'],
        'explorer move-up keeps right editor tab positions unchanged'
    );

    // Right-click a tab -> offers tab-specific menu (close-tab, close-others, reveal)
    const firstTab = headShell.querySelector('[data-code-tab-id="file-1"]');
    firstTab.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 280, clientY: 40 }));
    await flush();
    assert.ok(document.querySelector('[data-code-context-action="close-tab"]'));
    assert.ok(document.querySelector('[data-code-context-action="close-others"]'));
    assert.ok(document.querySelector('[data-code-context-action="reveal"]'));
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();

    // Right-click blank area -> add-js creates script-1.js and opens inline rename inside explorer
    const explorerList = explorer.querySelector('[data-code-explorer-list]');
    explorerList.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 260 }));
    await flush();
    const blankMenu = document.querySelector('[data-code-context-menu]');
    assert.equal(blankMenu?.getAttribute('data-context-kind'), 'blank');
    blankMenu.querySelector('[data-code-context-action="add-js"]').click();
    await flush();
    const explorerRename = explorer.querySelector('[data-code-tab-rename]');
    assert.ok(explorerRename, 'adding from explorer opens locked-extension inline rename inside explorer');
    assert.equal(explorer.querySelector('[data-code-tab-rename-ext]')?.textContent, '.js');
    explorerRename.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();

    // Mobile touch: quick swipe cancels long-press; holding >= 460ms opens context menu
    const headTreeItem = explorer.querySelector('[data-code-explorer-id="file-1"]');
    const touchMoveStart = new window.Event('pointerdown', { bubbles: true, cancelable: true });
    Object.assign(touchMoveStart, { pointerType: 'touch', clientX: 40, clientY: 90 });
    headTreeItem.dispatchEvent(touchMoveStart);
    const touchMoveFar = new window.Event('pointermove', { bubbles: true });
    Object.assign(touchMoveFar, { pointerType: 'touch', clientX: 60, clientY: 90 });
    window.dispatchEvent(touchMoveFar);
    await new Promise(resolve => setTimeout(resolve, 520));
    await flush();
    assert.equal(document.querySelector('[data-code-context-menu]'), null, 'touch movement cancels long-press menu');

    const touchHold = new window.Event('pointerdown', { bubbles: true, cancelable: true });
    Object.assign(touchHold, { pointerType: 'touch', clientX: 40, clientY: 90 });
    headTreeItem.dispatchEvent(touchHold);
    await new Promise(resolve => setTimeout(resolve, 520));
    await flush();
    const touchMenu = document.querySelector('[data-code-context-menu]');
    assert.ok(touchMenu, 'holding touch pointer for >= 460ms opens context menu');
    assert.equal(touchMenu.getAttribute('data-context-kind'), 'file');
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();
    assert.equal(document.querySelector('[data-code-context-menu]'), null);

    // Mobile touch long-press (~260ms armed) + vertical drag reorders Explorer without opening context menu or moving tabs!
    const treeRows = [...explorer.querySelectorAll('[data-code-explorer-id]')];
    treeRows.forEach((row, idx) => {
        row.getBoundingClientRect = () => ({ top: idx * 34, height: 34, bottom: (idx + 1) * 34, left: 0, right: 200, width: 200 });
    });
    const touchDragStart = new window.Event('pointerdown', { bubbles: true, cancelable: true });
    Object.assign(touchDragStart, { pointerType: 'touch', clientX: 40, clientY: 17 });
    treeRows[0].dispatchEvent(touchDragStart);
    await new Promise(resolve => setTimeout(resolve, 280));
    await flush();
    assert.equal(treeRows[0].classList.contains('is-lifted'), true, 'touch long-press enters lifted state at ~240ms');
    // Simulate dragged element moving below second row midpoint
    treeRows[0].getBoundingClientRect = () => ({ top: 44, height: 34, bottom: 78, left: 0, right: 200, width: 200 });
    const touchDragMove = new window.Event('pointermove', { bubbles: true, cancelable: true });
    Object.assign(touchDragMove, { pointerType: 'touch', clientX: 40, clientY: 60 });
    window.dispatchEvent(touchDragMove);
    await flush();
    window.dispatchEvent(new window.Event('pointerup', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    await flush();
    assert.equal(document.querySelector('[data-code-context-menu]'), null, 'touch drag cancels context menu');
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['theme-copy.css', 'head.html', 'theme.css', 'script-1.js'],
        'touch long-press + vertical drag reorders explorer files'
    );
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent),
        ['head.html', 'theme.css', 'theme-copy.css', 'script-1.js'],
        'touch drag reorder in explorer does not move right editor tabs'
    );

    // Desktop Explorer drag: strictly clamped inside list bounds (never clips under header or floats into void),
    // rapid multi-move shifts siblings cleanly without double-swap, blur cancels cleanly, and right tabs stay untouched
    explorerList.getBoundingClientRect = () => ({ top: 100, bottom: 380, height: 280, left: 0, right: 204, width: 204 });
    const mockExplorerGeometry = () => {
        const rows = [...explorer.querySelectorAll('[data-code-explorer-id]')];
        rows.forEach((row, idx) => {
            const top = 102 + idx * 29;
            row.getBoundingClientRect = () => ({ top, bottom: top + 28, height: 28, left: 6, right: 198, width: 192 });
        });
        return rows;
    };
    let desktopRows = mockExplorerGeometry();
    const dragDown = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 60, clientY: 116 });
    Object.assign(dragDown, { pointerType: 'mouse', pointerId: 11 });
    desktopRows[0].dispatchEvent(dragDown);
    const dragUpOvershoot = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 60, clientY: 70 });
    Object.assign(dragUpOvershoot, { pointerType: 'mouse', pointerId: 11 });
    window.dispatchEvent(dragUpOvershoot);
    await flush();
    assert.equal(desktopRows[0].classList.contains('is-dragging'), true, 'mouse drag marks row as dragging');
    assert.equal(desktopRows[0].style.transform, 'translateY(0px)', 'pulling first row upward is clamped at 0px so it never clips under Explorer header');

    // Rapid downward overshoot past all 4 rows -> clamped to exact bottom of last row (3 * 29 = 87px) and siblings shift up by -29px
    for (const y of [136, 150, 175, 210, 320]) {
        const moveEv = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 60, clientY: y });
        Object.assign(moveEv, { pointerType: 'mouse', pointerId: 11 });
        window.dispatchEvent(moveEv);
    }
    assert.equal(desktopRows[0].style.transform, 'translateY(87px)', 'pulling downward past list end clamps flush at last row bottom');
    assert.equal(desktopRows[1].style.transform, 'translateY(-29px)', 'displaced sibling glides up smoothly by exact row pitch');
    assert.equal(desktopRows[2].style.transform, 'translateY(-29px)');
    assert.equal(desktopRows[3].style.transform, 'translateY(-29px)');

    // Window blur cancels active drag cleanly without leaving stuck transforms or reordering
    window.dispatchEvent(new window.Event('blur'));
    await flush();
    assert.equal(desktopRows[0].classList.contains('is-dragging'), false, 'window blur clears dragging state');
    for (const row of desktopRows) {
        assert.equal(row.style.transform, '', 'window blur clears inline transform on all explorer rows');
    }
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['theme-copy.css', 'head.html', 'theme.css', 'script-1.js'],
        'cancelled drag preserves explorer order'
    );

    // Drag first row down 1 slot and commit on pointerup
    desktopRows = mockExplorerGeometry();
    const dragCommitStart = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 60, clientY: 116 });
    Object.assign(dragCommitStart, { pointerType: 'mouse', pointerId: 12 });
    desktopRows[0].dispatchEvent(dragCommitStart);
    const dragCommitMove = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 60, clientY: 142 });
    Object.assign(dragCommitMove, { pointerType: 'mouse', pointerId: 12 });
    window.dispatchEvent(dragCommitMove);
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 60, clientY: 142 }));
    await flush();
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'theme-copy.css', 'theme.css', 'script-1.js'],
        'committed explorer drag moves item cleanly by 1 slot'
    );
    for (const row of explorer.querySelectorAll('[data-code-explorer-id]')) {
        assert.equal(row.style.transform, '', 'all explorer row transforms reset cleanly after drop');
    }
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent),
        ['head.html', 'theme.css', 'theme-copy.css', 'script-1.js'],
        'desktop explorer drag does not shuffle right editor tabs'
    );

    // Desktop Horizontal Tab drag: strictly clamped inside tabs strip, reorders tabs ONLY without touching Explorer order
    const tabsEl = headShell.querySelector('.oyiso-code-editor-tabs');
    tabsEl.getBoundingClientRect = () => ({ left: 210, right: 700, width: 490, top: 0, bottom: 36, height: 36 });
    const tabEls = [...headShell.querySelectorAll('[data-code-tab-id]')];
    const tabWidths = [110, 100, 140, 110];
    let curLeft = 210;
    tabEls.forEach((tab, idx) => {
        const w = tabWidths[idx];
        const l = curLeft;
        tab.getBoundingClientRect = () => ({ left: l, right: l + w, width: w, top: 0, bottom: 36, height: 36 });
        curLeft += w;
    });
    const tabDragStart = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 265, clientY: 18 });
    Object.assign(tabDragStart, { pointerType: 'mouse', pointerId: 13 });
    tabEls[0].dispatchEvent(tabDragStart);
    const tabLeftOvershoot = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 150, clientY: 18 });
    Object.assign(tabLeftOvershoot, { pointerType: 'mouse', pointerId: 13 });
    window.dispatchEvent(tabLeftOvershoot);
    await flush();
    assert.equal(tabEls[0].style.transform, 'translateX(0px)', 'pulling first tab left is clamped at 0px');
    const tabRightMove = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 350, clientY: 18 });
    Object.assign(tabRightMove, { pointerType: 'mouse', pointerId: 13 });
    window.dispatchEvent(tabRightMove);
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 350, clientY: 18 }));
    await flush();
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-tab-id]')].map(el => el.querySelector('.oyiso-code-editor-filename').textContent),
        ['theme.css', 'head.html', 'theme-copy.css', 'script-1.js'],
        'horizontal tab drag reorders open editor tabs'
    );
    assert.deepEqual(
        [...explorer.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'theme-copy.css', 'theme.css', 'script-1.js'],
        'horizontal tab drag leaves Explorer file/output order untouched'
    );

    // Verify form output contains all files in exact Explorer order
    const serialized = JSON.parse(new window.FormData(form).get('oyiso[oyiso_custom_code_head_files]'));
    assert.deepEqual(serialized.map(item => item.name), ['head.html', 'theme-copy.css', 'theme.css', 'script-1.js']);

    // Verify VS Code 2026 Modern UI CSS contracts (Island cards, neutral selection, curved active tab without 2020 top blue bar, tabbed Head/Footer)
    const settingsCss = read('src/admin/assets/settings.css');
    assert.match(settingsCss, /\.oyiso-settings-section\[data-section-id="code-analytics\/custom-code"\] \.oyiso-setting\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    assert.match(settingsCss, /\.oyiso-settings \.oyiso-settings-section\[data-section-id="code-analytics\/custom-code"\] \.oyiso-setting\.oyiso-setting-tabbed > \.oyiso-setting-body > \.oyiso-settings-tab-panels > \.oyiso-settings-tab-content > \.oyiso-setting\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    assert.match(settingsCss, /@container oyiso-code-editor \(max-width:\s*640px\)[\s\S]*?\.oyiso-code-editor:not\(\.is-readonly\) \.oyiso-code-editor-bar\s*\{\s*flex-direction:\s*column;/);
    assert.doesNotMatch(settingsCss, /\.oyiso-code-editor-tree-item\.is-active::before/, 'no AI-style vertical accent bar on explorer rows');
    assert.match(settingsCss, /\.oyiso-code-editor\.is-multifile \.oyiso-code-editor-main[\s\S]*?border-radius:\s*8px;/, 'uses VS Code 2026 floating Island card layout');
    assert.match(settingsCss, /\.oyiso-code-editor\.is-multifile \.oyiso-code-editor-tab\s*\{[\s\S]*?border-radius:\s*6px;/, 'uses self-contained 6px Island pill tabs without protruding concave flares');
    assert.match(settingsCss, /\.oyiso-code-editor\.is-multifile \.oyiso-code-editor-tab::before,\s*\.oyiso-code-editor\.is-multifile \.oyiso-code-editor-tab::after\s*\{\s*display:\s*none;/, 'disables protruding concave flares on multifile tabs so hover/drag never clips neighbors');
});

test('CodeEditor Head/Footer tabbed layout switches panels cleanly and preserves unsaved edits across tabs', async t => {
    const { window, document, fake } = mountEditors(t, { multiFile: true, tabbed: true });
    await flush();

    const headPanel = document.getElementById('oyiso-setting-code-tabs-panel-0');
    const footerPanel = document.getElementById('oyiso-setting-code-tabs-panel-1');
    const tabButtons = [...document.querySelectorAll('#oyiso-setting-code-tabs [role="tab"]')];
    assert.equal(tabButtons.length, 2, 'renders Head and Footer segmented tabs');
    assert.equal(tabButtons[0].querySelectorAll('svg').length, 1, 'Head tab renders PanelTop icon');
    assert.equal(tabButtons[1].querySelectorAll('svg').length, 1, 'Footer tab renders PanelBottom icon');
    assert.equal(headPanel.hidden, false);
    assert.equal(footerPanel.hidden, true);
    assert.equal(headPanel.querySelector('.oyiso-code-editor').style.getPropertyValue('--oyiso-code-editor-height'), '680px');

    const headCm = fake.instances[0].codemirror;
    const footerCm = fake.instances[1].codemirror;
    headCm.setValue('<meta name="edited-head">');
    await flush();
    tabButtons[1].click();
    await flush();
    assert.equal(headPanel.hidden, true, 'Head panel hides on switching to Footer tab');
    assert.equal(footerPanel.hidden, false, 'Footer panel reveals on switching to Footer tab');
    footerCm.setValue('<script>window.editedFooter=1;</script>');
    await flush();

    const form = document.getElementById('oyiso-settings-form');
    assert.equal(new window.FormData(form).get('oyiso[oyiso_custom_code_head]'), '<meta name="edited-head">', 'switching tabs preserves Head unsaved edits');
    assert.equal(new window.FormData(form).get('oyiso[oyiso_custom_code_footer]'), '<script>window.editedFooter=1;</script>', 'Footer edits sync to form cleanly');

    // Explorer sash resize: drag updates --oyiso-code-explorer-width smoothly, clamps min/max, syncs across tabs, double-click resets to 204px
    tabButtons[0].click();
    await flush();
    const headShell = headPanel.querySelector('.oyiso-code-editor');
    const footerShell = footerPanel.querySelector('.oyiso-code-editor');
    headShell.getBoundingClientRect = () => ({ left: 0, right: 960, width: 960, top: 0, bottom: 630, height: 630 });
    const sash = headShell.querySelector('[data-code-explorer-sash]');
    assert.ok(sash, 'renders vertical explorer resize sash');
    assert.equal(headShell.style.getPropertyValue('--oyiso-code-explorer-width'), '204px');

    const refreshesBefore = headCm.refreshes;
    const sashDown = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 204, clientY: 200 });
    Object.assign(sashDown, { pointerType: 'mouse', pointerId: 31 });
    sash.dispatchEvent(sashDown);
    for (const x of [240, 290, 324]) {
        const moveEv = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: x, clientY: 200 });
        Object.assign(moveEv, { pointerType: 'mouse', pointerId: 31 });
        window.dispatchEvent(moveEv);
    }
    assert.equal(headCm.refreshes - refreshesBefore, 0, 'horizontal sash drag must not spam cm.refresh() per move');
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 324, clientY: 200 }));
    await flush();
    assert.equal(headShell.style.getPropertyValue('--oyiso-code-explorer-width'), '324px', 'sash drag commits updated width');
    assert.equal(footerShell.style.getPropertyValue('--oyiso-code-explorer-width'), '324px', 'explorer width syncs across Head and Footer editors');

    // Overshoot past min (148) and max (420) clamps cleanly
    const clampDown = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 324, clientY: 200 });
    Object.assign(clampDown, { pointerType: 'mouse', pointerId: 32 });
    sash.dispatchEvent(clampDown);
    const clampHigh = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 700, clientY: 200 });
    Object.assign(clampHigh, { pointerType: 'mouse', pointerId: 32 });
    window.dispatchEvent(clampHigh);
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 700, clientY: 200 }));
    await flush();
    assert.equal(headShell.style.getPropertyValue('--oyiso-code-explorer-width'), '420px', 'clamps explorer width at MAX_EXPLORER_WIDTH');

    const clampLowDown = new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 420, clientY: 200 });
    Object.assign(clampLowDown, { pointerType: 'mouse', pointerId: 33 });
    sash.dispatchEvent(clampLowDown);
    const clampLow = new window.MouseEvent('pointermove', { bubbles: true, buttons: 1, clientX: 50, clientY: 200 });
    Object.assign(clampLow, { pointerType: 'mouse', pointerId: 33 });
    window.dispatchEvent(clampLow);
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 50, clientY: 200 }));
    await flush();
    assert.equal(headShell.style.getPropertyValue('--oyiso-code-explorer-width'), '148px', 'clamps explorer width at MIN_EXPLORER_WIDTH');

    // Double-click resets smoothly back to default 204px across both tabs
    sash.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(headShell.style.getPropertyValue('--oyiso-code-explorer-width'), '204px', 'double-clicking sash resets width to default 204px');
    assert.equal(footerShell.style.getPropertyValue('--oyiso-code-explorer-width'), '204px', 'double-click reset syncs to sibling Footer editor');

    // Audit regressions: duplicate rename auto-deduplicates, closing all tabs disables editor actions & shows open-explorer CTA,
    // and Escape in fullscreen does not exit while add-file menu is open
    headShell.querySelector('[data-code-explorer-add]').click();
    await flush();
    document.querySelector('[data-code-explorer-add-type="html"]').click();
    await flush();
    const dupRenameInput = headShell.querySelector('[data-code-tab-rename]');
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    nativeSetter.call(dupRenameInput, 'head');
    dupRenameInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await flush();
    dupRenameInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    assert.deepEqual(
        [...headShell.querySelectorAll('[data-code-explorer-id]')].map(el => el.querySelector('.oyiso-code-editor-tree-name').textContent),
        ['head.html', 'head-2.html'],
        'renaming to an existing filename deduplicates cleanly to head-2.html'
    );

    // Close all open tabs -> empty pane disables Clear/Search/Copy/Format and shows 未打开文件; collapsing explorer shows 打开目录 CTA
    while (headShell.querySelector('[data-code-tab-close]')) {
        headShell.querySelector('[data-code-tab-close]').click();
        await flush();
    }
    assert.ok(headShell.querySelector('[data-code-empty-pane]'), 'closing all tabs reveals empty pane');
    assert.equal(headShell.querySelector('[aria-label="查找 (Ctrl+F)"]').disabled, true, 'Search disabled when no tab open');
    assert.equal(headShell.querySelector('[aria-label="复制代码"]').disabled, true, 'Copy disabled when no tab open');
    assert.equal(headShell.querySelector('[aria-label="清空当前文件"]').disabled, true, 'Clear disabled when no tab open');
    assert.match(headShell.querySelector('.oyiso-code-editor-status-left').textContent, /未打开文件/);

    headShell.querySelector('[data-code-explorer-toggle]').click();
    await flush();
    const openExplorerBtn = headShell.querySelector('[data-code-empty-open-explorer]');
    assert.ok(openExplorerBtn, 'empty pane offers 打开目录 button when Explorer is hidden');
    openExplorerBtn.click();
    await flush();
    assert.equal(headShell.querySelector('[data-code-explorer]').getAttribute('data-open'), 'true', 'clicking 打开目录 reopens Explorer');

    // Fullscreen Escape guard: opening + menu in fullscreen and pressing Escape keeps fullscreen active
    headShell.querySelector('[aria-label="全屏编辑 (F11)"]').click();
    await flush();
    const portalShell = document.querySelector('.oyiso-code-editor-portal .oyiso-code-editor.is-fullscreen');
    assert.ok(portalShell, 'enters fullscreen portal');
    portalShell.querySelector('[data-code-tab-add]').click();
    await flush();
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await flush();
    assert.ok(document.querySelector('.oyiso-code-editor-portal .oyiso-code-editor.is-fullscreen'), 'Escape while add menu is open must not exit fullscreen');
    portalShell.querySelector('[aria-label="退出全屏 (Esc)"]').click();
    await flush();
});
