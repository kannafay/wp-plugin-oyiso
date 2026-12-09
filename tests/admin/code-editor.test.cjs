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
    return new Promise(resolve => setTimeout(resolve, 20));
}

function createFakeCodeEditor(window) {
    const instances = [];
    return {
        instances,
        api: {
            initialize(textarea, settings) {
                let value = textarea.value;
                let cursor = { line: 0, ch: 0 };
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
                    refreshes: 0,
                    getValue: () => value,
                    setValue(next) {
                        value = String(next);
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
                };

                const record = { textarea, settings, codemirror: cm };
                instances.push(record);
                return { codemirror: cm, settings };
            },
        },
    };
}

function mountEditors(t, { withCodeMirror = true, clipboard } = {}) {
    const schema = {
        menu: [{ id: 'custom-code', title: '自定义代码', pages: [{ id: 'custom-code', title: '自定义代码' }] }],
        fields: [
            {
                key: 'oyiso-code-head',
                id: 'oyiso_custom_code_head',
                name: 'oyiso[oyiso_custom_code_head]',
                type: 'code_editor',
                title: '头部代码（Head）',
                value: '<style>\nbody { color: red; }\n</style>',
                settings: {
                    mode: 'htmlmixed',
                    filename: 'head.html',
                    placeholder: '<!-- head -->',
                },
            },
            {
                key: 'oyiso-code-footer',
                id: 'oyiso_custom_code_footer',
                name: 'oyiso[oyiso_custom_code_footer]',
                type: 'code_editor',
                title: '底部代码（Footer）',
                value: '',
                settings: {
                    mode: 'htmlmixed',
                    filename: 'footer.html',
                    placeholder: '<!-- footer -->',
                },
            },
        ],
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
                    <section class="oyiso-settings-section" data-section-id="custom-code">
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
        window.wp = { codeEditor: fake.api };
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

    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    return { window, document, fake };
}

test('CodeEditor renders VS Code Dark+ workbench, IDE options, theme sync, lint jumping and fullscreen', async t => {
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

    assert.equal(headOpts.foldGutter, true);
    assert.equal(headOpts.matchBrackets, true);
    assert.equal(headOpts.matchTags?.bothTags, true);
    assert.equal(headOpts.autoCloseBrackets, true);
    assert.equal(headOpts.autoCloseTags, true);
    assert.equal(headOpts.indentUnit, 2);
    assert.equal(headOpts.indentWithTabs, false);
    assert.ok(headOpts.gutters.includes('CodeMirror-foldgutter'));
    assert.ok(headOpts.gutters.includes('CodeMirror-lint-markers'));
    assert.equal(headInstance.settings.htmlhint['space-tab-mixed-disabled'], false);

    const editors = document.querySelectorAll('.oyiso-code-editor');
    assert.equal(editors.length, 2);
    assert.equal(editors[0].getAttribute('data-theme'), 'dark');
    assert.equal(editors[0].querySelector('.oyiso-code-editor-filename').textContent, 'head.html');
    assert.equal(editors[0].querySelector('.oyiso-code-editor-lang').textContent, 'HTML');
    assert.equal(editors[1].querySelector('.oyiso-code-editor-filename').textContent, 'footer.html');
    assert.match(editors[0].querySelector('.oyiso-code-editor-status').textContent, /共 3 行/);

    // Toggle theme on first editor syncs second editor and persists to localStorage
    editors[0].querySelector('button[aria-label="切换浅色主题"]').click();
    await flush();
    assert.equal(editors[0].getAttribute('data-theme'), 'light');
    assert.equal(editors[1].getAttribute('data-theme'), 'light');
    assert.equal(window.localStorage.getItem('oyiso_code_editor_theme'), 'light');

    // Search, format, wrap toggle, copy, fullscreen + Escape
    editors[0].querySelector('button[aria-label="查找 (Ctrl+F)"]').click();
    assert.deepEqual(headInstance.codemirror.executedCommands, ['findPersistent']);

    editors[0].querySelector('button[aria-label="自动缩进 (Shift+Alt+F)"]').click();
    assert.deepEqual(headInstance.codemirror.indentedLines, [0, 1, 2]);

    editors[0].querySelector('button[aria-label="关闭自动换行"]').click();
    await flush();
    assert.equal(headInstance.codemirror.options.lineWrapping, false);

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

    // Fullscreen toggle & Esc exit
    editors[0].querySelector('button[aria-label="全屏编辑 (F11)"]').click();
    await flush();
    assert.ok(editors[0].classList.contains('is-fullscreen'));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    assert.ok(!editors[0].classList.contains('is-fullscreen'));

    // Clear notifies form change and empties textarea
    let changeFired = 0;
    headInstance.textarea.addEventListener('change', () => { changeFired += 1; });
    editors[0].querySelector('button[aria-label="清空代码"]').click();
    await flush();
    assert.equal(headInstance.textarea.value, '');
    assert.equal(changeFired, 1);
});

test('CodeEditor falls back cleanly when wp.codeEditor is unavailable', async t => {
    const { document } = mountEditors(t, { withCodeMirror: false });
    await flush();

    const editor = document.querySelector('.oyiso-code-editor');
    const textarea = editor.querySelector('textarea.oyiso-code-textarea');
    assert.ok(textarea);
    assert.equal(editor.getAttribute('data-theme'), 'dark');
    assert.equal(editor.querySelector('button[aria-label="查找 (Ctrl+F)"]'), null);

    let changed = false;
    textarea.addEventListener('change', () => { changed = true; });
    editor.querySelector('button[aria-label="清空代码"]').click();
    await flush();
    assert.equal(textarea.value, '');
    assert.equal(changed, true);
});
