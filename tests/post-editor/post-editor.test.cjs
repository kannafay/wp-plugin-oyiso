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

    // Insert 3x3 table via toolbar button and verify contextual table bar, real table commands & textarea sync
    document.querySelector('button[aria-label="插入表格 (3×3)"]').click();
    await new Promise(r => setTimeout(r, 50));
    const textarea = document.getElementById('content');
    assert.match(textarea.value, /<table[\s\S]*<th[\s\S]*<td/, 'inserted table syncs HTML into #content');
    const tableBar = document.querySelector('[data-oyiso-pe-table-bar]');
    assert.ok(tableBar, 'table context bar appears when cursor is inside table');
    assert.equal(document.querySelector('button[aria-label="当前位于表格内"]')?.disabled, true, 'cannot nest another table while cursor is inside a table');

    const getTableCounts = () => {
        const tbl = document.querySelector('.oyiso-pe-canvas .ProseMirror table');
        if (!tbl) return { rows: 0, cols: 0, ths: 0 };
        const rows = tbl.querySelectorAll('tr');
        return {
            rows: rows.length,
            cols: rows[0] ? rows[0].querySelectorAll('th, td').length : 0,
            ths: tbl.querySelectorAll('th').length,
        };
    };
    const clickTableChip = text => {
        const btn = Array.from(document.querySelectorAll('[data-oyiso-pe-table-bar] button')).find(b => b.textContent.includes(text));
        assert.ok(btn, `table chip "${text}" exists`);
        btn.click();
    };

    assert.deepEqual(getTableCounts(), { rows: 3, cols: 3, ths: 3 }, 'initial table is 3x3 with 3 header cells');
    clickTableChip('表头行');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().ths, 0, '表头行 toggles header row off');
    clickTableChip('表头行');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().ths, 3, '表头行 toggles header row back on');
    clickTableChip('后插行');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().rows, 4, '后插行 adds a row');
    clickTableChip('删行');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().rows, 3, '删行 deletes a row');
    clickTableChip('右插列');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().cols, 4, '右插列 adds a column');
    clickTableChip('删列');
    await new Promise(r => setTimeout(r, 30));
    assert.equal(getTableCounts().cols, 3, '删列 deletes a column');
    clickTableChip('删表');
    await new Promise(r => setTimeout(r, 40));
    assert.equal(getTableCounts().rows, 0, '删表 removes the table completely');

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

    // Collapsed cursor link insertion with schemeless URL works cleanly via sanitizeSafeUrl
    const linkTrigger = document.querySelector('button[aria-label="插入或编辑链接"]');
    pointerClick(linkTrigger);
    await new Promise(r => setTimeout(r, 40));
    const linkInput = document.querySelector('.oyiso-rich-editor-link-input');
    assert.ok(linkInput, 'link popover opens');
    assert.equal(linkInput.type, 'text', 'link input avoids native type="url" blocking schemeless/relative URLs');
    const inputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    inputSetter.call(linkInput, 'example.com');
    linkInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 20));
    linkInput.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 40));
    assert.match(textarea.value, /<a[^>]+href="https:\/\/example\.com"[^>]*>https:\/\/example\.com<\/a>/, 'collapsed cursor link inserts clickable sanitized link');

    // CSS enforces unified Oyiso blue ring, sticky header stack, clean table borders/cell spacing, mark color inherit, shared segmented slider, OverlayScrollbars theme, neutralizes WP a:focus rings, and hides legacy #wp-content-wrap cleanly
    assert.match(editorCss, /--oyiso-ring:\s*rgba\(56,\s*88,\s*233,\s*0\.22\)/);
    assert.match(editorCss, /\.oyiso-pe-sticky-head\s*\{/);
    assert.match(editorCss, /th > p:last-child,\s*\.oyiso-pe-canvas \.ProseMirror td > p:last-child/);
    assert.match(editorCss, /\.oyiso-pe-canvas \.ProseMirror mark\s*\{[\s\S]*color:\s*inherit/);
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

test('Oyiso post editor renders product card shortcode as live visual preview block and preserves clean shortcode round-trip', async t => {
    const initialShortcodeHtml = '<p>开篇导语段落。</p><p>[oyiso_product_cards id="21912" variation="21917" badge="Top Pick"]</p><pre><code>[oyiso_product_cards id="999"]</code></pre><p>结尾总结段落。</p>';
    const dom = bootPostEditorDom(t, initialShortcodeHtml, {
        productCards: {
            enabled: true,
            previewAction: 'oyiso_post_product_cards_preview',
            previewNonce: 'ppc-preview-nonce',
        },
    });
    const { window } = dom;
    const { document } = window;
    const previewRequests = [];

    window.fetch = async (_url, init) => {
        const sc = init?.body?.get?.('shortcode') || '';
        previewRequests.push(sc);
        return {
            ok: true,
            async json() {
                return {
                    success: true,
                    data: {
                        count: 1,
                        template: 'editorial',
                        theme: 'light',
                        html: `<aside class="oyiso-pc-group" data-template="editorial"><article class="oyiso-pc-card"><a class="oyiso-pc-title" href="#p">Preview ${sc}</a></article></aside>`,
                    },
                };
            },
        };
    };

    // Re-trigger mount? Already booted; wait for React NodeView & preview fetch
    await new Promise(r => setTimeout(r, 120));

    // Only the standalone shortcode converts into a visual node; code block sample stays untouched
    const nodes = document.querySelectorAll('[data-oyiso-pe-ppc-node]');
    assert.equal(nodes.length, 1, 'renders standalone shortcode as 1 visual preview node while ignoring <pre><code> sample');
    assert.equal(
        nodes[0].getAttribute('data-shortcode'),
        '[oyiso_product_cards id="21912" variation="21917" badge="Top Pick"]'
    );

    // Insert a second card via window.oyisoPostEditorApi.insertProductCardShortcode
    const inserted = window.oyisoPostEditorApi.insertProductCardShortcode('[oyiso_product_cards id="30001"]', [
        { product_id: 30001, variation_id: 0, title: 'Classic Charger', priceText: '19,00 zł' },
    ]);
    assert.equal(inserted, true, 'public API inserts product card shortcode cleanly');
    await new Promise(r => setTimeout(r, 100));

    const updatedNodes = document.querySelectorAll('[data-oyiso-pe-ppc-node]');
    assert.equal(updatedNodes.length, 2, 'renders second inserted visual card block');
    assert.equal(previewRequests.filter(sc => sc.includes('id="21912"')).length, 1, 'fetches initial shortcode preview exactly once (no render loop)');
    assert.equal(previewRequests.filter(sc => sc.includes('id="30001"')).length, 1, 'fetches inserted shortcode preview exactly once (no render loop)');
    assert.match(updatedNodes[0].textContent, /Preview \[oyiso_product_cards id="30001"\]/, 'inserts new card right after current cursor paragraph with live preview HTML');
    assert.match(updatedNodes[1].textContent, /Preview \[oyiso_product_cards id="21912"/, 'keeps existing card preview intact below');

    // Underlying #content textarea & HTML source mode ALWAYS keep clean shortcodes (never polluted with rendered card HTML)
    const textarea = document.getElementById('content');
    assert.match(textarea.value, /<p>\[oyiso_product_cards id="21912" variation="21917" badge="Top Pick"\]<\/p>/);
    assert.match(textarea.value, /<p>\[oyiso_product_cards id="30001"\]<\/p>/);
    assert.doesNotMatch(textarea.value, /data-oyiso-product-card-shortcode|oyiso-pc-group/);

    // Switch to HTML source mode and back to Visual mode -> lossless round-trip
    document.querySelector('[data-editor-mode="html"]').click();
    await new Promise(r => setTimeout(r, 30));
    const sourceBox = document.querySelector('.oyiso-pe-html-source');
    assert.match(sourceBox.value, /\[oyiso_product_cards id="30001"\]/);
    assert.doesNotMatch(sourceBox.value, /data-oyiso-product-card-shortcode/);

    document.querySelector('[data-editor-mode="visual"]').click();
    await new Promise(r => setTimeout(r, 80));
    assert.equal(document.querySelectorAll('[data-oyiso-pe-ppc-node]').length, 2, 'round-trip HTML -> Visual restores both visual card blocks');

    // Delete first card (id="30001") via node toolbar button -> removes from canvas and #content
    document.querySelector('button[aria-label="移除产品卡片"]').click();
    await new Promise(r => setTimeout(r, 50));
    assert.equal(document.querySelectorAll('[data-oyiso-pe-ppc-node]').length, 1, 'delete button removes visual card node');
    assert.doesNotMatch(textarea.value, /id="30001"/, 'deleted card shortcode is removed from #content');
    assert.match(textarea.value, /id="21912"/, 'remaining card shortcode stays intact');

    // Per-card style overrides: theme toggle (dark -> light -> default) & accent swatch & template dropdown
    document.querySelector('button[aria-label="深色主题"]').click();
    await new Promise(r => setTimeout(r, 50));
    assert.match(textarea.value, /theme="dark"/, 'clicking dark theme writes theme="dark" into shortcode');

    document.querySelector('button[aria-label="深浅色跟随全局"]').click();
    await new Promise(r => setTimeout(r, 50));
    assert.doesNotMatch(textarea.value, /theme="/, 'resetting theme to default strips theme attribute cleanly');

    const pointerClick = el => {
        el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
        el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
    };

    // Template select dropdown -> pick 质感层卡 (glass)
    const tplSelect = document.querySelector('button[aria-label="选择卡片样式"]');
    assert.ok(tplSelect, 'per-card template dropdown renders in card bar');
    pointerClick(tplSelect);
    await new Promise(r => setTimeout(r, 40));
    const glassOpt = Array.from(document.querySelectorAll('.oyiso-combobox-option')).find(el => el.textContent.includes('质感层卡'));
    assert.ok(glassOpt, 'template dropdown lists 质感层卡 option');
    pointerClick(glassOpt);
    await new Promise(r => setTimeout(r, 60));
    assert.match(textarea.value, /template="glass"/, 'selecting template writes template="glass" into shortcode');

    // Accent color popover -> uses custom Oyiso HSV board + hue slider + HEX input (no native <input type="color">)
    const accentBtn = document.querySelector('button[aria-label="选择卡片强调色"]');
    assert.ok(accentBtn, 'per-card accent color trigger renders in card bar');
    pointerClick(accentBtn);
    await new Promise(r => setTimeout(r, 40));
    assert.ok(document.querySelector('.oyiso-color-board'), 'renders custom HSV saturation/value board');
    assert.ok(document.querySelector('.oyiso-color-hue-track'), 'renders custom hue slider');
    assert.equal(document.querySelector('.oyiso-color-popover input[type="color"]'), null, 'does not fall back to native color input');
    const hexInput = document.querySelector('input[aria-label="色值 HEX 输入"]');
    assert.ok(hexInput, 'renders HEX input inside custom color popover');
    const greenSwatch = document.querySelector('button[aria-label="翠绿"]');
    assert.ok(greenSwatch, 'accent popover renders preset swatches');
    greenSwatch.click();
    await new Promise(r => setTimeout(r, 60));
    assert.match(textarea.value, /accent="#059669"/, 'selecting accent writes accent="#059669" into shortcode');

    // Re-open accent popover -> reset button restores global default
    pointerClick(accentBtn);
    await new Promise(r => setTimeout(r, 40));
    const resetAccentBtn = document.querySelector('button[aria-label="强调色恢复全局默认"]');
    assert.ok(resetAccentBtn, 'custom accent shows reset-to-global button');
    resetAccentBtn.click();
    await new Promise(r => setTimeout(r, 60));
    assert.doesNotMatch(textarea.value, /accent="/, 'resetting accent removes accent attribute from shortcode');

    // Pointer drag reorder on drag handle moves card cleanly between top-level blocks without HTML5 drag ghost
    const pmChildren = Array.from(document.querySelector('.oyiso-pe-canvas .ProseMirror').children);
    // Mock deterministic bounding rects for top-level blocks: P0 (0..40), Card (50..150), Pre (160..200), P1 (210..250)
    pmChildren.forEach((child, idx) => {
        const top = idx * 100;
        child.getBoundingClientRect = () => ({ top, bottom: top + 60, left: 20, right: 620, width: 600, height: 60 });
    });
    const dragHandle = document.querySelector('button[data-oyiso-ppc-drag-handle="1"]');
    assert.ok(dragHandle, 'pointer drag handle button renders');
    dragHandle.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 40, clientY: 120 }));
    window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, cancelable: true, button: 0, clientX: 40, clientY: 380 }));
    assert.ok(document.querySelector('.oyiso-pe-ppc-drag-ghost'), 'shows clean lightweight drag pill');
    assert.ok(document.querySelector('.oyiso-pe-ppc-drop-line'), 'shows cobalt drop line indicator between top-level blocks');
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0, clientX: 40, clientY: 380 }));
    await new Promise(r => setTimeout(r, 60));
    assert.equal(document.querySelector('.oyiso-pe-ppc-drag-ghost'), null, 'cleans up drag pill after drop');
    assert.equal(document.querySelector('.oyiso-pe-ppc-drop-line'), null, 'cleans up drop line after drop');
    assert.ok(
        textarea.value.indexOf('结尾总结段落。') < textarea.value.indexOf('[oyiso_product_cards id="21912"'),
        'dropping card after last paragraph moves shortcode cleanly to end of post without splitting text'
    );

    // Collapse & expand preview without mutating underlying shortcode or #content
    const contentBeforeCollapse = textarea.value;
    const cardNode = document.querySelector('[data-oyiso-pe-ppc-node]');
    const collapseBtn = cardNode.querySelector('button[data-oyiso-ppc-toggle="1"]');
    assert.ok(collapseBtn, 'product card bar renders collapse toggle button');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(cardNode.classList.contains('is-collapsed'), false);

    collapseBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(cardNode.classList.contains('is-collapsed'), true, 'clicking toggle collapses product card preview');
    assert.equal(cardNode.getAttribute('data-collapsed'), '1');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(textarea.value, contentBeforeCollapse, 'collapsing preview never mutates saved shortcode content');

    // Dragging directly on the collapsed bar left area (title/badge/shortcode) uses clean pointer drag and preserves collapsed state
    const pmChildrenAfter = Array.from(document.querySelector('.oyiso-pe-canvas .ProseMirror').children);
    pmChildrenAfter.forEach((child, idx) => {
        const top = idx * 100;
        child.getBoundingClientRect = () => ({ top, bottom: top + 60, left: 20, right: 620, width: 600, height: 60 });
    });
    const barLeft = cardNode.querySelector('.oyiso-pe-ppc-bar-left');
    const nativeDragEv = new window.Event('dragstart', { bubbles: true, cancelable: true });
    barLeft.dispatchEvent(nativeDragEv);
    assert.equal(nativeDragEv.defaultPrevented, true, 'native HTML5 dragstart on product card bar is strictly prevented');

    barLeft.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 140, clientY: 320 }));
    window.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, cancelable: true, button: 0, clientX: 140, clientY: 10 }));
    assert.ok(document.querySelector('.oyiso-pe-ppc-drag-ghost'), 'dragging on bar text shows clean drag pill instead of browser screenshot ghost');
    window.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0, clientX: 140, clientY: 10 }));
    await new Promise(r => setTimeout(r, 60));

    const movedCardNode = document.querySelector('[data-oyiso-pe-ppc-node]');
    assert.equal(movedCardNode.getAttribute('data-collapsed'), '1', 'dragging a collapsed card preserves its collapsed state after drop');
    assert.ok(
        textarea.value.indexOf('[oyiso_product_cards id="21912"') < textarea.value.indexOf('开篇导语段落。'),
        'dragging collapsed bar to top moves shortcode before first paragraph cleanly'
    );

    movedCardNode.querySelector('button[data-oyiso-ppc-toggle="1"]').click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(movedCardNode.classList.contains('is-collapsed'), false, 'clicking toggle again expands preview');
    assert.equal(movedCardNode.querySelector('button[data-oyiso-ppc-toggle="1"]').getAttribute('aria-expanded'), 'true');
});

test('Oyiso post editor splits a grouped multi-product card into independent single-product cards preserving style overrides', async t => {
    const dom = bootPostEditorDom(t, '<p>导语</p><p>[oyiso_product_cards template="glass" theme="dark"]</p><p>结尾</p>', {
        productCards: {
            enabled: true,
            previewAction: 'oyiso_post_product_cards_preview',
            previewNonce: 'ppc-split-nonce',
        },
    });
    const { window } = dom;
    const { document } = window;

    window.fetch = async (_url, init) => {
        const sc = init?.body?.get?.('shortcode') || '';
        const isGroup = !sc.includes('id=');
        return {
            ok: true,
            async json() {
                return {
                    success: true,
                    data: isGroup ? {
                        count: 2,
                        template: 'glass',
                        theme: 'dark',
                        html: '<aside class="oyiso-pc-group"><article class="oyiso-pc-card">A</article><article class="oyiso-pc-card">B</article></aside>',
                        items: [
                            { product_id: 21912, variation_id: 21917, title: 'Hifancy', badge: '热卖' },
                            { product_id: 22018, variation_id: 0, title: 'Airmez', badge: '' },
                        ],
                    } : {
                        count: 1,
                        template: 'glass',
                        theme: 'dark',
                        html: `<aside class="oyiso-pc-group"><article class="oyiso-pc-card">${sc}</article></aside>`,
                        items: [{ product_id: 21912, variation_id: 0, title: 'Single', badge: '' }],
                    },
                };
            },
        };
    };

    await new Promise(r => setTimeout(r, 120));
    const splitBtn = document.querySelector('button[aria-label="拆分为独立卡片"]');
    assert.ok(splitBtn, 'multi-product card block renders 拆分为独立卡片 button');
    splitBtn.click();
    await new Promise(r => setTimeout(r, 80));

    const cards = Array.from(document.querySelectorAll('[data-oyiso-pe-ppc-node]'));
    assert.equal(cards.length, 2, 'splits grouped block into 2 independent card blocks');
    assert.equal(
        cards[0].getAttribute('data-shortcode'),
        '[oyiso_product_cards id="21912" variation="21917" badge="热卖" template="glass" theme="dark"]'
    );
    assert.equal(
        cards[1].getAttribute('data-shortcode'),
        '[oyiso_product_cards id="22018" template="glass" theme="dark"]'
    );
    const textarea = document.getElementById('content');
    assert.match(textarea.value, /id="21912" variation="21917" badge="热卖" template="glass" theme="dark"/);
    assert.match(textarea.value, /id="22018" template="glass" theme="dark"/);
});

test('switching Visual <-> HTML without editing preserves raw HTML verbatim without dirtying textarea', async t => {
    const rawHtml = '<div class="custom-wrap" data-keep="yes"><p>Hello</p></div>';
    const dom = bootPostEditorDom(t, rawHtml);
    const { document } = dom.window;
    await new Promise(r => setTimeout(r, 80));

    const textarea = document.getElementById('content');
    let inputEvents = 0;
    textarea.addEventListener('input', () => { inputEvents++; });

    document.querySelector('[data-editor-mode="html"]').click();
    await new Promise(r => setTimeout(r, 30));
    const sourceBox = document.querySelector('.oyiso-pe-html-source');
    assert.equal(sourceBox.value, rawHtml, 'HTML view shows untouched original raw HTML');

    document.querySelector('[data-editor-mode="visual"]').click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(textarea.value, rawHtml, 'returning to Visual without editing preserves original textarea HTML');
    assert.equal(inputEvents, 0, 'untouched round-trip does not mark textarea dirty');
});

test('sanitizeSafeUrl blocks data:text/html and data:image/svg+xml while allowing raster base64 and https URLs', async () => {
    const extPath = path.resolve(__dirname, '../../src/wp-optimize/gutenberg-editor/ui/extensions.js');
    const mod = await import('file://' + extPath.replace(/\\/g, '/'));
    assert.equal(mod.sanitizeSafeUrl('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(mod.sanitizeSafeUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
    assert.equal(mod.sanitizeSafeUrl('javascript:alert(1)'), '');
    assert.equal(mod.sanitizeSafeUrl('https://example.com/a.png'), 'https://example.com/a.png');
    assert.equal(mod.sanitizeSafeUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
});

test('Classic Editor blank-line paragraphs stay separate paragraphs and preserve pre/code blocks', async t => {
    const classicContent = 'First paragraph.\n\nSecond paragraph.\n\n<pre><code>&lt;div class="box"&gt;Hello&lt;/div&gt;</code></pre>\n\nThird paragraph.';
    const dom = bootPostEditorDom(t, classicContent);
    const { document } = dom.window;
    await new Promise(r => setTimeout(r, 80));

    const prose = document.querySelector('.oyiso-pe-canvas .ProseMirror');
    const paragraphs = Array.from(prose.querySelectorAll('p')).map(p => p.textContent.trim());
    assert.deepEqual(paragraphs, ['First paragraph.', 'Second paragraph.', 'Third paragraph.'], 'blank-line Classic Editor paragraphs must not collapse into a single paragraph');
    const code = prose.querySelector('pre code');
    assert.ok(code && code.textContent.includes('<div class="box">Hello</div>'), 'code block content stays intact inside pre/code');
});
