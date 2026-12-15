const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const editorBundle = fs.readFileSync(path.join(repo, 'src/wp-optimize/gutenberg-editor/assets/post-editor.js'), 'utf8');
const editorCss = fs.readFileSync(path.join(repo, 'src/wp-optimize/gutenberg-editor/assets/post-editor.css'), 'utf8');
const switcherScript = fs.readFileSync(path.join(repo, 'src/wp-optimize/gutenberg-editor/assets/editor-switcher.js'), 'utf8');
const switcherCss = fs.readFileSync(path.join(repo, 'src/wp-optimize/gutenberg-editor/assets/editor-switcher.css'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

function bootPostEditorDom(t, initialHtml = '<p>Initial content</p>', config = {}) {
    const dom = new JSDOM(`<!doctype html><html><body class="oyiso-post-editor-active">
        <form id="post">
            <div id="oyiso-post-editor-root" class="oyiso-post-editor-host"></div>
            <div id="postdivrich">
                <div id="wp-content-wrap">
                    <textarea id="content" name="content"></textarea>
                </div>
            </div>
        </form>
    </body></html>`, {
        url: 'http://vape.local/wp-admin/post.php?post=12&action=edit',
        pretendToBeVisual: true,
        runScripts: 'outside-only',
    });
    t.after(() => dom.window.close());

    const { window } = dom;
    const { document } = window;
    document.getElementById('content').value = initialHtml;

    // ProseMirror/JSDOM layout polyfills
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    if (!window.Range.prototype.getClientRects) {
        window.Range.prototype.getClientRects = () => [];
    }
    if (!window.Range.prototype.getBoundingClientRect) {
        window.Range.prototype.getBoundingClientRect = () => ({
            top: 80, bottom: 100, left: 40, right: 120, width: 80, height: 20,
        });
    }
    if (!window.HTMLElement.prototype.scrollIntoView) {
        window.HTMLElement.prototype.scrollIntoView = () => {};
    }

    window.oyisoPostEditor = {
        postId: 12,
        postType: 'post',
        effectiveMode: 'oyiso',
        defaultMode: 'oyiso',
        isOverride: false,
        hasComplexBlocks: false,
        canUpload: true,
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        uploadAction: 'oyiso_post_editor_upload_image',
        uploadNonce: 'upload-nonce-1',
        switchUrls: {
            block: 'http://vape.local/wp-admin/post.php?post=12&action=edit&oyiso_editor=block',
            classic: 'http://vape.local/wp-admin/post.php?post=12&action=edit&oyiso_editor=classic',
            oyiso: 'http://vape.local/wp-admin/post.php?post=12&action=edit&oyiso_editor=oyiso',
        },
        settingsUrl: 'http://vape.local/wp-admin/plugins.php?page=oyiso#tab=wp-optimize/gutenberg-editor',
        ...config,
    };

    for (const src of reactScripts) window.eval(src);
    window.eval(editorBundle);
    return dom;
}

test('Oyiso post editor mounts Tiptap canvas, syncs visual/HTML modes, inserts tables & wp.media images, and syncs AI Assistant updates', async t => {
    const dom = bootPostEditorDom(t, '<h2>Hello Oyiso</h2><p>测试内容段落</p>', {
        hasComplexBlocks: true,
    });
    const { window } = dom;
    const { document, Event } = window;
    await new Promise(r => setTimeout(r, 80));

    const shell = document.querySelector('[data-oyiso-post-editor="ready"]');
    assert.ok(shell, 'post editor shell mounts cleanly');
    assert.ok(document.querySelector('.oyiso-pe-canvas .ProseMirror'), 'ProseMirror canvas mounted');
    assert.match(document.querySelector('.oyiso-pe-canvas .ProseMirror').innerHTML, /Hello Oyiso/);
    assert.ok(document.querySelector('.oyiso-pe-notice'), 'complex Gutenberg block notice displays');
    assert.match(document.querySelector('.oyiso-pe-status').textContent, /\d+\s*字/);

    // Dismiss complex notice
    document.querySelector('.oyiso-pe-notice-close').click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(document.querySelector('.oyiso-pe-notice'), null, 'complex notice dismisses');

    // Insert 3x3 table via toolbar button and verify contextual table bar + textarea sync
    document.querySelector('button[aria-label="插入表格 (3×3)"]').click();
    await new Promise(r => setTimeout(r, 50));
    const textarea = document.getElementById('content');
    assert.match(textarea.value, /<table[\s\S]*<th[\s\S]*<td/, 'inserted table syncs HTML into #content');
    assert.ok(document.querySelector('[data-oyiso-pe-table-bar]'), 'table context bar appears when cursor is inside table');

    // Mock wp.media picker and insert image
    window.wp = {
        media() {
            const handlers = {};
            return {
                on(name, cb) { handlers[name] = cb; },
                open() {
                    handlers.select?.();
                },
                state() {
                    return {
                        get() {
                            return {
                                first() {
                                    return {
                                        toJSON() {
                                            return {
                                                url: 'http://vape.local/wp-content/uploads/demo.webp',
                                                alt: 'Demo cover',
                                                width: 800,
                                                height: 600,
                                            };
                                        },
                                    };
                                },
                            };
                        },
                    };
                },
            };
        },
    };
    document.querySelector('button[aria-label="插入图片（媒体库）"]').click();
    await new Promise(r => setTimeout(r, 50));
    assert.match(textarea.value, /<img[^>]+demo\.webp/, 'selected wp.media image inserts cleanly into #content');

    // Switch to HTML source mode via Oyiso SettingsSegmentedControl, edit source, and switch back
    assert.ok(document.querySelector('.oyiso-rich-editor-mode .oyiso-segmented'), 'uses shared Oyiso segmented control');
    const htmlTab = document.querySelector('[data-editor-mode="html"]');
    const visualTab = document.querySelector('[data-editor-mode="visual"]');
    htmlTab.click();
    await new Promise(r => setTimeout(r, 30));
    const sourceBox = document.querySelector('.oyiso-pe-html-source');
    assert.ok(sourceBox, 'HTML source textarea renders in HTML mode');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(sourceBox, '<h3>源码标题</h3><p>来自源码编辑</p>');
    sourceBox.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 30));
    assert.equal(textarea.value, '<h3>源码标题</h3><p>来自源码编辑</p>');

    visualTab.click();
    await new Promise(r => setTimeout(r, 50));
    assert.match(document.querySelector('.oyiso-pe-canvas .ProseMirror').innerHTML, /源码标题/);

    // External AI Assistant fill via #content input event syncs into ProseMirror live
    textarea.value = '<h2>AI 生成草稿</h2><p>双向同步成功</p>';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    assert.match(document.querySelector('.oyiso-pe-canvas .ProseMirror').innerHTML, /AI 生成草稿/);

    // Fullscreen toggle and Escape exit
    document.querySelector('button[aria-label="全屏专注"]').click();
    await new Promise(r => setTimeout(r, 20));
    assert.ok(shell.classList.contains('is-fullscreen'));
    assert.ok(document.body.classList.contains('oyiso-post-editor-fullscreen-open'));
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(shell.classList.contains('is-fullscreen'), false);

    // Switcher menu & popovers do not auto-focus / highlight the first item on pointer click
    const pointerClick = el => {
        el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
    };

    const switchBtn = document.querySelector('button[aria-label="切换编辑器"]');
    pointerClick(switchBtn);
    await new Promise(r => setTimeout(r, 40));
    const switchMenu = document.querySelector('.oyiso-pe-switch-menu');
    assert.ok(switchMenu, 'switcher menu renders on click');
    const switchItems = Array.from(switchMenu.querySelectorAll('.oyiso-pe-menu-item'));
    assert.equal(switchItems.length, 3, 'switcher menu renders block, classic, and settings items');
    assert.equal(switchItems.some(el => el.hasAttribute('data-highlighted')), false, 'no menu item is highlighted by default on pointer open');
    assert.equal(switchItems.includes(document.activeElement), false, 'first menu link is not focused on pointer open');
    pointerClick(switchBtn);
    await new Promise(r => setTimeout(r, 30));

    const colorBtn = document.querySelector('button[aria-label="文字颜色与高亮"]');
    pointerClick(colorBtn);
    await new Promise(r => setTimeout(r, 40));
    const colorPopup = document.querySelector('.oyiso-pe-color-popover');
    assert.ok(colorPopup, 'color popover opens on click');
    assert.equal(colorPopup.contains(document.activeElement), false, 'color swatch is not auto-focused on pointer open');
    pointerClick(colorBtn);
    await new Promise(r => setTimeout(r, 30));

    // CSS enforces unified Oyiso blue ring, shared segmented slider, OverlayScrollbars theme, neutralizes WP a:focus rings, and hides legacy #wp-content-wrap cleanly
    assert.match(editorCss, /--oyiso-ring:\s*rgba\(56,\s*88,\s*233,\s*0\.22\)/);
    assert.match(editorCss, /\.oyiso-pe-shell \.oyiso-segmented-slider\s*\{/);
    assert.match(editorCss, /\.os-theme-oyiso\s*\{/);
    assert.match(editorCss, /\.oyiso-pe-slash-scroll\s*\{/);
    assert.match(editorCss, /\.oyiso-settings-popup a:focus/);
    assert.match(editorCss, /body\.oyiso-post-editor-active #postdivrich #wp-content-wrap/);
});

test('Editor switcher injects return bar & Gutenberg plugin in Block mode and enhances Classic mode without focus rings', async t => {
    // 1. Block Editor (temporarily overridden from default oyiso)
    const blockDom = new JSDOM(`<!doctype html><html><body>
        <div class="editor-header">
            <div class="editor-header__settings">
                <button class="components-button">保存草稿</button>
            </div>
        </div>
    </body></html>`, {
        url: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=block',
        pretendToBeVisual: true,
        runScripts: 'outside-only',
    });
    t.after(() => blockDom.window.close());

    let registeredPlugin = null;
    blockDom.window.wp = {
        plugins: {
            registerPlugin(name, def) { registeredPlugin = { name, def }; },
        },
        element: {
            createElement(type, props, ...children) { return { type, props, children }; },
            Fragment: 'Fragment',
        },
        editor: {
            PluginMoreMenuItem: 'PluginMoreMenuItem',
            PluginDocumentSettingPanel: 'PluginDocumentSettingPanel',
        },
        data: {
            select(store) {
                if (store !== 'core/editor') return null;
                return {
                    getCurrentPostId: () => 88,
                    getCurrentPostAttribute: attr => (attr === 'status' ? 'draft' : ''),
                };
            },
        },
    };
    blockDom.window.oyisoEditorSwitcher = {
        postId: 0,
        postType: 'post',
        effectiveMode: 'block',
        defaultMode: 'oyiso',
        isOverride: true,
        adminPostUrl: 'http://vape.local/wp-admin/post.php',
        adminNewUrl: 'http://vape.local/wp-admin/post-new.php',
        switchUrls: {
            oyiso: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=oyiso',
            block: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=block',
            classic: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=classic',
        },
        settingsUrl: 'http://vape.local/wp-admin/plugins.php?page=oyiso#tab=wp-optimize/gutenberg-editor',
    };

    blockDom.window.eval(switcherScript);
    await new Promise(r => setTimeout(r, 20));
    const bar = blockDom.window.document.getElementById('oyiso-editor-switcher-bar');
    assert.ok(bar, 'switcher bar mounts inside Gutenberg .editor-header__settings');
    const returnLink = bar.querySelector('.oyiso-es-btn--return');
    assert.ok(returnLink, 'one-click return pill renders when temporarily overridden');
    assert.match(returnLink.textContent, /切回橘子猫头/);
    assert.equal(returnLink.href, 'http://vape.local/wp-admin/post.php?post=88&action=edit', 'resolves saved draft ID and strips oyiso_editor when returning to default');
    assert.equal(registeredPlugin?.name, 'oyiso-editor-switcher', 'registers native Gutenberg plugin');

    // Open caret menu -> shows classic + settings
    bar.querySelector('.oyiso-es-caret').click();
    const pop = blockDom.window.document.querySelector('.oyiso-es-popover');
    assert.ok(pop, 'caret opens floating switcher menu');
    const menuLinks = Array.from(pop.querySelectorAll('.oyiso-es-popover-item'));
    assert.equal(menuLinks.length, 2, 'caret menu lists classic editor and settings');
    assert.match(menuLinks[0].href, /post=88&action=edit&oyiso_editor=classic/);

    // 2. Classic Editor mode binds media-button switcher
    const classicDom = new JSDOM(`<!doctype html><html><body>
        <div class="oyiso-es-wrap oyiso-es-wrap--classic" data-oyiso-editor-switcher="classic">
            <div class="oyiso-es-split">
                <a href="http://vape.local/wp-admin/post-new.php" class="oyiso-es-btn oyiso-es-btn--return" data-oyiso-switch-mode="oyiso">切回橘子猫头</a>
                <button type="button" class="oyiso-es-caret" data-oyiso-es-menu-trigger="1" data-include-default="0"></button>
            </div>
        </div>
    </body></html>`, {
        url: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=classic',
        pretendToBeVisual: true,
        runScripts: 'outside-only',
    });
    t.after(() => classicDom.window.close());
    classicDom.window.oyisoEditorSwitcher = {
        postId: 0,
        postType: 'post',
        effectiveMode: 'classic',
        defaultMode: 'oyiso',
        isOverride: true,
        adminPostUrl: 'http://vape.local/wp-admin/post.php',
        adminNewUrl: 'http://vape.local/wp-admin/post-new.php',
        switchUrls: {
            oyiso: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=oyiso',
            block: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=block',
            classic: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=classic',
        },
        settingsUrl: 'http://vape.local/wp-admin/plugins.php?page=oyiso#tab=wp-optimize/gutenberg-editor',
    };
    classicDom.window.eval(switcherScript);
    await new Promise(r => setTimeout(r, 20));
    classicDom.window.document.querySelector('[data-oyiso-es-menu-trigger]').click();
    const classicPop = classicDom.window.document.querySelector('.oyiso-es-popover');
    assert.ok(classicPop, 'classic switcher caret opens floating menu');
    assert.match(classicPop.textContent, /区块编辑器/);
    assert.match(switcherCss, /\.oyiso-es-popover a:focus/);
});
