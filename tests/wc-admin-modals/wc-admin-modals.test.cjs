const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const modalsBundle = fs.readFileSync(path.join(repo, 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.js'), 'utf8');
const splitBridge = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-split/assets/split.js'), 'utf8');
const imageMatchBridge = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-inline/assets/image-match.js'), 'utf8');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const jquery = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/jquery/jquery.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

async function flush() {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 15));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
}

function setReactInput(window, element, value) {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function createEnv(t, html, extraSetup) {
    const dom = new JSDOM(html, { url: 'https://vape.local/wp-admin/edit.php?post_type=product', runScripts: 'outside-only' });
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
                request.reply = (body, status = 200) => complete(
                    status,
                    status === 200 ? 'OK' : 'Error',
                    { text: JSON.stringify(body) },
                    'Content-Type: application/json\r\n'
                );
            },
            abort() { request.aborted = true; },
        };
    });

    window.eval(modalsBundle);
    extraSetup?.(window, $);

    t.after(() => {
        window.oyisoWcModals?.closeAll?.();
        channels.forEach(ch => { ch.port1.close(); ch.port2.close(); });
        window.close();
        assert.deepEqual(errors, []);
    });

    return { window, $, requests };
}

test('all modal backdrops across plugin stylesheets use neutral non-blurred rgba(0, 0, 0, 0.36)', () => {
    const cssFiles = [
        'src/admin/assets/admin-theme.css',
        'src/admin/assets/modals.css',
        'src/admin/assets/settings.css',
        'src/ai-agent/assets/agent.css',
        'src/ai-agent/assets/model-settings.css',
        'src/notifications/order-email-html/assets/archive-manager.css',
        'src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css',
        'src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css',
        'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css',
    ];

    const backdropBlocks = [
        ['src/admin/assets/modals.css', /\.oyiso-confirm-backdrop\s*\{[^}]+\}/],
        ['src/admin/assets/modals.css', /\.oyiso-confirm-dialog::backdrop\s*\{[^}]+\}/],
        ['src/admin/assets/settings.css', /\.oyiso-settings-dialog-backdrop\s*\{[^}]+\}/],
        ['src/admin/assets/settings.css', /\.oyiso-code-editor-backdrop\s*\{[^}]+\}/],
        ['src/notifications/order-email-html/assets/archive-manager.css', /\.oyiso-archive-backdrop\s*\{[^}]+\}/],
        ['src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css', /\.oyiso-checkout-maintenance-backdrop\s*\{[^}]+\}/],
        ['src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css', /dialog\.oyiso-checkout-maintenance-dialog::backdrop\s*\{[^}]+\}/],
        ['src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css', /\.oyiso-swatch-modal__backdrop\s*\{[^}]+\}/],
        ['src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css', /\.oyiso-wc-modal-backdrop\s*\{[^}]+\}/],
    ];

    const themeCss = fs.readFileSync(path.join(repo, cssFiles[0]), 'utf8');
    assert.match(themeCss, /--oyiso-modal-backdrop:\s*rgba\(0,\s*0,\s*0,\s*0\.36\)/);

    for (const [file, pattern] of backdropBlocks) {
        const css = fs.readFileSync(path.join(repo, file), 'utf8');
        const match = css.match(pattern);
        assert.ok(match, `expected backdrop rule in ${file}`);
        assert.doesNotMatch(match[0], /backdrop-filter\s*:/i, `backdrop rule in ${file} must not blur`);
        assert.match(match[0], /rgba\(0,\s*0,\s*0,\s*0\.36\)/, `backdrop rule in ${file} must use neutral 0.36 scrim`);
    }
});

test('AI assistant launcher and panel (docked, floating, sheet) stack above WC/settings modals while keeping own menus & confirm dialogs on top', () => {
    const readZ = (file, selectorRe) => {
        const css = fs.readFileSync(path.join(repo, file), 'utf8');
        const re = new RegExp(selectorRe.source, 'g');
        const values = [];
        for (const match of css.matchAll(re)) {
            const z = match[0].match(/z-index:\s*(\d+)/);
            if (z) values.push(Number(z[1]));
        }
        assert.ok(values.length > 0, `expected z-index inside ${selectorRe} in ${file}`);
        return values.at(-1);
    };

    const wcPopupZ = readZ('src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css', /\.oyiso-wc-modal-popup\s*\{[^}]+\}/);
    const wcAlertZ = readZ('src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css', /\.oyiso-wc-modal-alert\s*\{[^}]+\}/);
    const settingsDialogZ = readZ('src/admin/assets/settings.css', /\.oyiso-settings-dialog-backdrop,\s*\.oyiso-settings-dialog\s*\{[^}]+\}/);
    const maxModalZ = Math.max(wcPopupZ, wcAlertZ, settingsDialogZ, 160000); // WP Media Modal = 160000

    const sheetBackdropZ = readZ('src/ai-agent/assets/agent.css', /\.oyiso-agent-sheet-backdrop\s*\{[^}]+\}/);
    const panelDockedZ = readZ('src/ai-agent/assets/agent.css', /#oyiso-agent-panel\s*\{[^}]+\}/);
    const panelWindowZ = readZ('src/ai-agent/assets/agent.css', /#oyiso-agent-panel\[data-agent-window\]\s*\{[^}]+\}/);
    const panelSheetZ = readZ('src/ai-agent/assets/agent.css', /#oyiso-agent-panel\[data-agent-sheet\]\s*\{[^}]+\}/);
    const launcherZ = readZ('src/ai-agent/assets/agent.css', /#oyiso-agent-launcher-wrap\s*\{[^}]+\}/);
    const menuZ = readZ('src/ai-agent/assets/agent.css', /\.oyiso-agent-menu-positioner\s*\{[^}]+\}/);
    const confirmBackdropZ = readZ('src/admin/assets/modals.css', /\.oyiso-confirm-backdrop\s*\{[^}]+\}/);
    const confirmPopupZ = readZ('src/admin/assets/modals.css', /\.oyiso-confirm-popup\s*\{[^}]+\}/);

    assert.ok(sheetBackdropZ > maxModalZ, 'mobile sheet backdrop sits above modals');
    assert.ok(panelDockedZ > maxModalZ, 'docked AI panel sits above modals');
    assert.ok(panelWindowZ > maxModalZ, 'floating AI window sits above modals');
    assert.ok(panelSheetZ > sheetBackdropZ, 'mobile AI sheet sits above its backdrop');
    assert.ok(launcherZ > panelDockedZ && launcherZ > panelWindowZ, 'AI launcher sits above panel & modals');
    assert.ok(menuZ > launcherZ, 'AI dropdown/context menus sit above launcher and panel');
    assert.ok(confirmBackdropZ > menuZ, 'AI confirm/preview backdrop sits above AI menus');
    assert.ok(confirmPopupZ > confirmBackdropZ, 'AI confirm/preview dialog sits above its backdrop');
});

test('VariationSplitModal handles empty selection and runs sequential split with progress and completion', async t => {
    const env = createEnv(
        t,
        `<div class="wrap">` +
        `<select id="bulk-action-selector-top"><option value="oyiso_split_variations" selected>拆分</option></select>` +
        `<input type="submit" id="doaction" value="应用">` +
        `<table><tbody id="the-list">` +
        `<tr><th class="check-column"><input type="checkbox" value="101"></th></tr>` +
        `<tr><th class="check-column"><input type="checkbox" value="102"></th></tr>` +
        `</tbody></table></div>`,
        window => {
            window.oyisoSplitConfig = {
                nonce: 'split-nonce',
                action: 'oyiso_wc_variation_split',
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                bulkActionKey: 'oyiso_split_variations',
            };
            window.eval(splitBridge);
        }
    );

    // 1. Clicking bulk action with nothing checked shows clean empty modal (not alert)
    env.$('#doaction').trigger('click');
    await flush();
    assert.ok(env.window.document.querySelector('#oyiso-split-modal'));
    assert.match(env.$('#oyiso-split-modal').text(), /请先勾选/);
    env.window.document.querySelector('#oyiso-split-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.window.document.querySelector('#oyiso-split-modal'), null);

    // 2. Check two products and execute sequential split (reversed order: 102 then 101)
    env.$('input[value="101"], input[value="102"]').prop('checked', true);
    env.$('#doaction').trigger('click');
    await flush();
    assert.match(env.$('#oyiso-split-modal').text(), /即将拆分 2 个产品/);

    env.window.document.querySelector('#oyiso-split-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 1);
    assert.equal(new URLSearchParams(env.requests[0].options.data).get('product_id'), '102');
    env.requests[0].reply({ success: true, data: { message: '产品「A」拆分完成：成功 2 个，跳过 0 个，失败 0 个', errors: [] } });
    await flush();

    assert.equal(env.requests.length, 2);
    assert.equal(new URLSearchParams(env.requests[1].options.data).get('product_id'), '101');
    env.requests[1].reply({ success: true, data: { message: '产品「B」拆分完成：成功 1 个，跳过 0 个，失败 0 个', errors: [] } });
    await flush();

    const text = env.$('#oyiso-split-modal').text();
    assert.match(text, /2 \/ 2 \(100%\)/);
    assert.match(text, /全部完成/);
    assert.match(text, /刷新页面/);
});

test('SkuConfirmModal renders live single preview and supports nested AlertDialog deletion', async t => {
    const env = createEnv(t, `<input id="_sku" value="VAPE" />`);
    let locked = 0;
    let unlocked = 0;
    let appliedResults = null;

    env.window.oyisoWcModals.openSkuConfirm({
        title: '生成变体 SKU（#55）',
        message: '确认为当前变体生成 SKU？',
        mode: 'all',
        variationId: 55,
        hasSku: true,
        attrValues: ['Blue Razz Ice'],
        config: {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'sku-nonce',
            generate_sku_action: 'gen_sku',
            clear_covers_action: 'clear_covers',
        },
        bridge: {
            getProductId: () => 99,
            getParentSku: () => 'VAPE',
            lockEditor: () => { locked += 1; },
            unlockEditor: () => { unlocked += 1; },
            resetBulkDropdown: () => {},
            onSkuResults: results => { appliedResults = results; },
        },
    });
    await flush();

    assert.equal(env.$('.oyiso-wc-sku-preview-single').text(), 'VAPE-BLUE-RAZZ-ICE');

    // Changing prefix & enabling abbreviation updates preview live
    setReactInput(env.window, env.window.document.querySelector('#oyiso-vi-sku-prefix'), 'PRO');
    await flush();
    assert.equal(env.$('.oyiso-wc-sku-preview-single').text(), 'PRO-BLUE-RAZZ-ICE');

    env.window.document.querySelector('#oyiso-vi-sku-use-abbr').click();
    await flush();
    assert.equal(env.$('.oyiso-wc-sku-preview-single').text(), 'PRO-BRI');

    // Clicking "删除 SKU" opens nested AlertDialog and executes mode=clear
    env.window.document.querySelector('.oyiso-wc-btn--danger-ghost').click();
    await flush();
    const alertDialog = env.window.document.querySelector('.oyiso-wc-modal-alert');
    assert.ok(alertDialog, 'nested delete alert dialog should open');
    assert.match(alertDialog.textContent, /删除变体 SKU（#55）/);

    alertDialog.querySelector('.oyiso-wc-btn--danger').click();
    await flush();
    assert.equal(locked, 1);
    assert.equal(env.requests.length, 1);
    assert.equal(new URLSearchParams(env.requests[0].options.data).get('mode'), 'clear');

    env.requests[0].reply({ success: true, data: { message: '已删除该变体 SKU', results: [{ variation_id: 55, sku: '' }] } });
    await flush();
    assert.equal(unlocked, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(appliedResults)), [{ variation_id: 55, sku: '' }]);
    assert.match(env.$('#oyiso-vi-sku-modal').text(), /已删除该变体 SKU/);
});

test('ImageMatchModal mounts native trigger button, scans matches, and applies selected covers', async t => {
    const env = createEnv(
        t,
        `<input id="post_ID" value="88" />` +
        `<div id="product_images_container"><ul class="product_images"><li class="image" data-attachment_id="701"></li></ul></div>` +
        `<div id="variable_product_options">` +
        `<div class="toolbar-top"><button type="button" class="button add_variation_manually">添加</button></div>` +
        `<div class="woocommerce_variation"><input class="variable_post_id" value="201" /><input class="upload_image_id" value="0" />` +
        `<a class="upload_image_button"><img src="" /></a><span class="oyiso-vi-thumb"><img src="" /></span></div></div>`,
        window => {
            window.oyisoVariationImageMatch = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                nonce: 'vim-nonce',
                preview_action: 'vim_preview',
                apply_action: 'vim_apply',
            };
            window.eval(imageMatchBridge);
        }
    );

    await flush();
    const launchBtn = env.window.document.querySelector('.oyiso-vim-launch');
    assert.ok(launchBtn, 'native trigger button should remain mounted');
    assert.equal(launchBtn.classList.contains('button'), true);

    env.$(launchBtn).trigger('click');
    await flush();
    assert.ok(env.window.document.querySelector('#oyiso-vim-modal'));
    assert.equal(env.requests.length, 1);

    env.requests[0].reply({
        success: true,
        data: {
            attribute: 'pa_flavour',
            attributes: [{ id: 'pa_flavour', label: 'Flavour' }],
            gallery: [{ id: 701, filename: 'mango.jpg', url: 'https://example.com/mango.jpg' }],
            rows: [{
                id: 201,
                label: 'Mango',
                value: 'Mango',
                separator_invalid: false,
                current_image_id: 0,
                current_image_url: '',
                current_gallery_ids: [],
                candidates: [{ id: 701, filename: 'mango.jpg', url: 'https://example.com/mango.jpg', ambiguous: false }],
                suggested_image_id: 701,
            }],
        },
    });
    await flush();

    const modalText = env.$('#oyiso-vim-modal').text();
    assert.match(modalText, /Mango/);
    assert.match(modalText, /已选择 1 \/ 1 个变体/);

    // Apply cover
    env.window.document.querySelector('#oyiso-vim-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 2);
    assert.equal(new URLSearchParams(env.requests[1].options.data).get('action'), 'vim_apply');

    env.requests[1].reply({
        success: true,
        data: {
            results: [{ variation_id: 201, success: true, message: '封面已保存', image_id: 701, url: 'https://example.com/mango.jpg', gallery_ids: [701], gallery_html: '' }],
        },
    });
    await flush();
    assert.equal(env.$('.upload_image_id').val(), '701');
    assert.match(env.$('#oyiso-vim-modal').text(), /已保存 1 个封面/);
});

test('QuickAttributesModal animates tab cross-slide + width/height transitions and syncs footer button state & count', async t => {
    const env = createEnv(t, `<select multiple class="attribute_values" data-taxonomy="pa_flavour"></select>`);
    const animations = [];
    let rectSize = { width: 580, height: 240 };

    env.window.oyisoWcModals.openQuickAttributes({
        taxonomy: 'pa_flavour',
        label: 'Flavors',
        idx: 0,
        config: {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'qa-nonce',
            action: 'add',
            previewAction: 'preview',
            getTermsAction: 'terms',
        },
        applyTerms: () => {},
    });
    await flush();

    const titleEl = env.window.document.querySelector('#oyiso-qa-modal .oyiso-wc-modal-title');
    assert.equal(titleEl.textContent.trim(), '快速添加属性值 - Flavors');

    const initialPanels = Array.from(env.window.document.querySelectorAll('[data-settings-tab="oyiso-wc-qa"]'));
    assert.equal(initialPanels.length, 2, 'both tab panels remain mounted for animated switching');
    assert.equal(initialPanels[0].hidden, false, 'active tab panel is visible on first portal open');
    assert.equal(initialPanels[1].hidden, true, 'inactive tab panel is hidden immediately on first portal open');

    const doBtn = env.window.document.querySelector('.oyiso-qa-modal-do');
    assert.equal(doBtn.disabled, true, 'primary button is disabled when textarea is empty');
    assert.equal(doBtn.textContent.trim(), '确定添加');

    const previewBox = env.window.document.querySelector('#oyiso-qa-modal-preview');
    let previewHeight = 46;
    const previewAnims = [];
    previewBox.getBoundingClientRect = () => ({ width: 578, height: previewHeight });
    previewBox.getClientRects = () => [{ width: 578, height: previewHeight }];
    previewBox.animate = (keyframes, opts) => {
        const listeners = new Map();
        const anim = {
            keyframes,
            opts,
            cancel() {},
            addEventListener(name, fn) { listeners.set(name, fn); },
            finish() { listeners.get('finish')?.(); },
        };
        previewAnims.push(anim);
        return anim;
    };

    // Type value -> button enables immediately; preview reply animates height smoothly & updates ASCII count label
    const area = env.window.document.querySelector('#oyiso-qa-modal-textarea');
    Object.getOwnPropertyDescriptor(env.window.HTMLTextAreaElement.prototype, 'value').set.call(area, 'Mango, Peach');
    area.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    await flush();
    assert.equal(doBtn.disabled, false, 'primary button enables as soon as text is entered');

    await new Promise(resolve => setTimeout(resolve, 230));
    await flush();
    assert.equal(env.requests.length, 1);
    previewHeight = 112;
    env.requests[0].reply({
        success: true,
        data: { total: 2, new_vals: ['Mango'], existing: [{ id: 10, name: 'Peach' }] },
    });
    await flush();
    assert.equal(doBtn.textContent.trim(), '确定添加 (2)');
    assert.equal(previewBox.querySelector('.oyiso-wc-qa-preview-stat.is-new')?.textContent.trim(), '新建 1 个');
    assert.equal(previewBox.querySelector('.oyiso-wc-qa-preview-stat.is-reuse')?.textContent.trim(), '复用 1 个');
    assert.equal(previewBox.querySelector('.oyiso-wc-qa-preview-total')?.textContent.trim(), '共 2 个');
    assert.deepEqual(
        Array.from(previewBox.querySelectorAll('.oyiso-wc-qa-chip.is-new .oyiso-wc-qa-chip-label'), el => el.textContent),
        ['Mango']
    );
    assert.deepEqual(
        Array.from(previewBox.querySelectorAll('.oyiso-wc-qa-chip.is-reuse .oyiso-wc-qa-chip-label'), el => el.textContent),
        ['Peach']
    );
    assert.ok(previewAnims.length >= 1, 'preview box smoothly animates height when content grows');
    assert.deepEqual(JSON.parse(JSON.stringify(previewAnims.at(-1).keyframes)), [
        { height: '46px' },
        { height: '112px' },
    ]);

    // Instrument WAAPI animate() & dynamic bounding rects on tab panels
    const panelsWrap = env.window.document.querySelector('[data-settings-tab-panels="oyiso-wc-qa"]');
    const panels = Array.from(panelsWrap.querySelectorAll('[data-settings-tab="oyiso-wc-qa"]'));
    assert.equal(panels.length, 2, 'both tab panels remain mounted for animated switching');

    const attachAnim = (el, role) => {
        el.animate = (keyframes, opts) => {
            const listeners = new Map();
            const anim = {
                role,
                keyframes,
                opts,
                cancelled: false,
                cancel() { this.cancelled = true; },
                addEventListener(name, fn) { listeners.set(name, fn); },
                finish() { listeners.get('finish')?.(); },
            };
            animations.push(anim);
            return anim;
        };
    };
    attachAnim(panelsWrap, 'wrap');
    attachAnim(panels[0], 'panel-0');
    attachAnim(panels[1], 'panel-1');

    let measureCall = 0;
    let overflowAtToMeasure = '';
    panelsWrap.getBoundingClientRect = () => {
        measureCall += 1;
        if (measureCall === 2) {
            overflowAtToMeasure = panelsWrap.style.overflow;
        }
        return measureCall === 1
            ? { width: rectSize.width, height: rectSize.height }
            : { width: 600, height: 360 };
    };

    // Switch to existing tab -> animates wrap width/height + panel exit/enter, and disables footer CTA until checked
    env.window.document.querySelector('.oyiso-qa-tab[data-tab="existing"]').click();
    await flush();

    assert.equal(overflowAtToMeasure, 'hidden', 'clips panelsWrap before measuring toBox so exiting panel cannot spawn a modal scrollbar');
    const wrapAnim = animations.find(a => a.role === 'wrap');
    assert.ok(wrapAnim, 'outer panel wrapper runs WAAPI size animation');
    assert.deepEqual(JSON.parse(JSON.stringify(wrapAnim.keyframes)), [
        { height: '240px', width: '580px' },
        { height: '360px', width: '600px' },
    ]);
    assert.ok(animations.some(a => a.role === 'panel-0' && a.keyframes[1].transform === 'translate3d(-16px, 0, 0)'));
    assert.ok(animations.some(a => a.role === 'panel-1' && a.keyframes[0].transform === 'translate3d(16px, 0, 0)'));

    assert.equal(doBtn.disabled, true, 'footer CTA syncs to disabled on existing tab with 0 selected');
    assert.equal(doBtn.textContent.trim(), '确定添加');

    env.requests[1].reply({ success: true, data: { terms: [{ id: 1, name: 'Mango' }] } });
    await flush();
    env.window.document.querySelector('.oyiso-qa-term-check').click();
    await flush();
    assert.equal(doBtn.disabled, false);
    assert.equal(doBtn.textContent.trim(), '确定添加 (1)');

    // Refresh bypasses term cache, re-fetches latest terms, and preserves still-valid selections
    const refreshBtn = env.window.document.querySelector('.oyiso-qa-refresh');
    assert.ok(refreshBtn, 'renders refresh button on existing terms toolbar');
    refreshBtn.click();
    await flush();
    assert.equal(env.requests.length, 3, 'refresh dispatches a fresh getTerms request');
    assert.equal(refreshBtn.disabled, true, 'refresh button disables while loading');
    env.requests[2].reply({ success: true, data: { terms: [{ id: 1, name: 'Mango' }, { id: 2, name: 'Peach' }] } });
    await flush();
    assert.equal(refreshBtn.disabled, false);
    assert.equal(env.window.document.querySelectorAll('.oyiso-qa-term-item').length, 2);
    assert.equal(doBtn.textContent.trim(), '确定添加 (1)', 'preserves still-existing checked selection across refresh');

    // Finish active animations, then switch back under a simulated scale(0.98) ancestor -> uses unscaled offsetWidth and keeps width steady
    animations.forEach(a => a.finish());
    animations.length = 0;
    Object.defineProperty(panelsWrap, 'offsetWidth', { configurable: true, get: () => 588 });
    Object.defineProperty(panelsWrap, 'offsetHeight', { configurable: true, get: () => (measureCall === 3 ? 377 : 239) });
    Object.defineProperty(panels[1], 'offsetWidth', { configurable: true, get: () => 578 });
    panelsWrap.getBoundingClientRect = () => {
        measureCall += 1;
        return measureCall === 3
            ? { width: 576.24, height: 369.46 }
            : { width: 576.24, height: 234.22 };
    };
    panels[1].getBoundingClientRect = () => ({ width: 566.44, height: 360 });
    env.window.document.querySelector('.oyiso-qa-tab[data-tab="new"]').click();
    await flush();
    const backWrapAnim = animations.find(a => a.role === 'wrap');
    assert.ok(backWrapAnim, 'animates height back when returning to new tab');
    assert.deepEqual(JSON.parse(JSON.stringify(backWrapAnim.keyframes)), [
        { height: '377px' },
        { height: '239px' },
    ]);
    assert.equal(panels[1].style.width, '578px', 'pins exiting panel at unscaled layout width');
    // After an explicit refresh on tab 1, returning to tab 0 refreshes preview once
    assert.equal(env.requests.length, 4, 're-previews once after explicit terms refresh');
    env.requests[3].reply({
        success: true,
        data: { total: 2, new_vals: [], existing: [{ id: 1, name: 'Mango' }, { id: 2, name: 'Peach' }] },
    });
    await flush();
    assert.equal(previewBox.classList.contains('oyiso-qa-preview-active'), true);

    // Switching away and returning WITHOUT refresh or edits must reuse completed preview without refetching
    animations.forEach(a => a.finish());
    env.window.document.querySelector('.oyiso-qa-tab[data-tab="existing"]').click();
    await flush();
    animations.forEach(a => a.finish());
    env.window.document.querySelector('.oyiso-qa-tab[data-tab="new"]').click();
    await flush();
    assert.equal(env.requests.length, 4, 'does not refetch preview when returning to tab 0 with unchanged active result');
    assert.equal(previewBox.classList.contains('oyiso-qa-preview-active'), true);
    assert.equal(previewBox.classList.contains('oyiso-qa-preview-loading'), false);

    // Switch back to existing tab and close -> must not jump back to tab 0 during close fade-out
    animations.forEach(a => a.finish());
    env.window.document.querySelector('.oyiso-qa-tab[data-tab="existing"]').click();
    await flush();
    animations.forEach(a => a.finish());
    animations.length = 0;

    env.window.document.querySelector('.oyiso-qa-modal-cancel').click();
    await flush();
    assert.equal(animations.length, 0, 'closing while on existing tab does not trigger reverse tab animation');

    // Reopening starts fresh on tab 0 with tab 1 hidden
    env.window.oyisoWcModals.openQuickAttributes({
        taxonomy: 'pa_flavour',
        label: 'Flavors',
        idx: 0,
        config: {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'qa-nonce',
            action: 'add',
            previewAction: 'preview',
            getTermsAction: 'terms',
        },
        applyTerms: () => {},
    });
    await flush();
    const reopenedPanels = Array.from(env.window.document.querySelectorAll('[data-settings-tab="oyiso-wc-qa"]'));
    assert.equal(reopenedPanels[0].hidden, false, 'reopened modal resets cleanly to tab 0');
    assert.equal(reopenedPanels[1].hidden, true, 'reopened modal keeps tab 1 hidden');
});

test('WcModalDialog supports mobile bottom-sheet drag-to-dismiss and unifies scrollbar styles & gutters', async t => {
    const themeCss = fs.readFileSync(path.join(repo, 'src/admin/assets/admin-theme.css'), 'utf8');
    const modalCss = fs.readFileSync(path.join(repo, 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css'), 'utf8');
    const settingsCss = fs.readFileSync(path.join(repo, 'src/admin/assets/settings.css'), 'utf8');
    assert.match(themeCss, /--oyiso-scrollbar-thumb:\s*rgba\(100,\s*116,\s*139,\s*0\.34\)/);
    assert.match(themeCss, /\.os-theme-oyiso\s*\{[\s\S]*--os-size:\s*12px;[\s\S]*--os-padding-perpendicular:\s*3px;/);
    assert.match(themeCss, /@media\s*\(min-width:\s*783px\)\s*and\s*\(pointer:\s*fine\)/);
    assert.match(modalCss, /\.oyiso-qa-btn\s*\{\s*margin-top:\s*6px !important;/);
    assert.match(modalCss, /\.oyiso-wc-modal-popup \.oyiso-settings-tab-panels\s*\{[\s\S]*margin:\s*-5px;\s*padding:\s*5px;/);
    assert.match(modalCss, /\.oyiso-wc-qa-list-box:has\(>\s*\.os-scrollbar-vertical\.os-scrollbar-visible\)\s*\.oyiso-wc-qa-list-content\s*\{\s*padding-inline-end:\s*12px;/);
    assert.match(modalCss, /@media\s*\(max-width:\s*782px\)/);
    assert.match(settingsCss, /\.oyiso-setting-group-list\s*\{[\s\S]*inline-size:\s*min\(100%,\s*var\(--oyiso-field-width\)\)/);

    const env = createEnv(t, `<div></div>`);
    env.window.matchMedia = query => ({
        matches: /max-width:\s*782px|pointer:\s*coarse/.test(query),
        addEventListener() {},
        removeEventListener() {},
    });

    // On mobile/touch viewports, OverlayScrollBox uses native OS scrolling with zero custom scrollbar gutter
    env.window.oyisoWcModals.openQuickAttributes({
        taxonomy: 'pa_flavour',
        label: 'Flavors',
        idx: 0,
        config: { ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php', nonce: 'n', action: 'a', previewAction: 'p', getTermsAction: 'g' },
        applyTerms: () => {},
    });
    await flush();
    const listBox = env.window.document.querySelector('.oyiso-wc-qa-list-box');
    const listViewport = env.window.document.querySelector('.oyiso-wc-qa-list-viewport');
    assert.equal(listBox.hasAttribute('data-oyiso-native-scroll'), true, 'marks OverlayScrollBox for native mobile scrolling');
    assert.equal(listBox.hasAttribute('data-overlayscrollbars-initialize'), false, 'omits OverlayScrollbars init attribute on mobile');
    assert.equal(listBox.querySelector('.os-scrollbar-vertical'), null, 'does not mount custom scrollbar track on mobile');
    assert.equal(listViewport.style.overflowY, 'auto', 'enables native vertical overflow scrolling on mobile viewport');
    env.window.document.querySelector('#oyiso-qa-modal .oyiso-wc-modal-close').click();
    await flush();

    env.window.oyisoWcModals.openVariationSplit({
        productIds: [],
        config: { ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php', nonce: 'n', action: 'a' },
    });
    await flush();

    const popup = env.window.document.querySelector('#oyiso-split-modal');
    const handle = popup.querySelector('.oyiso-wc-modal-sheet-handle');
    assert.ok(handle, 'renders mobile bottom-sheet drag handle');
    popup.getBoundingClientRect = () => ({ width: 390, height: 320, top: 400, left: 0, right: 390, bottom: 720 });

    const firePointer = (target, type, clientY) => {
        const event = new env.window.MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        target.dispatchEvent(event);
    };

    // Drag down past dismiss threshold closes sheet cleanly
    firePointer(handle, 'pointerdown', 410);
    firePointer(handle, 'pointermove', 560);
    assert.equal(popup.classList.contains('is-sheet-dragging'), true);
    firePointer(handle, 'pointerup', 560);
    await flush();
    assert.equal(env.window.document.querySelector('#oyiso-split-modal'), null, 'sheet dismisses on downward drag');
});

test('QuickAttributesModal keeps in-flight terms and preview fetches alive when switching tabs back and forth', async t => {
    const env = createEnv(t, `<div></div>`);
    env.window.oyisoWcModals.openQuickAttributes({
        taxonomy: 'pa_flavour',
        label: 'Flavors',
        idx: 0,
        config: {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'qa-nonce',
            action: 'add',
            previewAction: 'preview',
            getTermsAction: 'terms',
        },
        applyTerms: () => {},
    });
    await flush();

    const newTab = env.window.document.querySelector('.oyiso-qa-tab[data-tab="new"]');
    const existingTab = env.window.document.querySelector('.oyiso-qa-tab[data-tab="existing"]');

    // First switch to existing tab triggers terms fetch
    existingTab.click();
    await flush();
    assert.equal(env.requests.length, 1);
    const termsReq = env.requests[0];

    // Switch back to new tab and return to existing tab while fetch is still pending
    newTab.click();
    await flush();
    assert.equal(termsReq.aborted, false, 'switching back to new tab must not abort in-flight terms request');

    existingTab.click();
    await flush();
    assert.equal(termsReq.aborted, false, 'returning to existing tab must not abort in-flight terms request');
    assert.equal(env.requests.length, 1, 'returning to existing tab reuses in-flight request without duplicating');

    // Resolve terms while user is temporarily on new tab -> cached and ready when returning
    newTab.click();
    await flush();
    termsReq.reply({ success: true, data: { terms: [{ id: 1, name: 'Mango' }, { id: 2, name: 'Mint' }] } });
    await flush();

    existingTab.click();
    await flush();
    assert.equal(env.requests.length, 1, 'resolved background terms request populates cache without refetching');
    assert.equal(env.window.document.querySelectorAll('.oyiso-qa-term-item').length, 2);

    // Same for preview: switching tabs while preview is in flight must not abort or duplicate it
    newTab.click();
    await flush();
    const textarea = env.window.document.querySelector('#oyiso-qa-modal-textarea');
    textarea.focus();
    Object.getOwnPropertyDescriptor(env.window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, 'Mango, Grape');
    textarea.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    textarea.blur();
    await flush();
    assert.equal(env.requests.length, 2);
    const previewReq = env.requests[1];

    existingTab.click();
    await flush();
    assert.equal(previewReq.aborted, false, 'switching to existing tab must not abort in-flight preview request');

    newTab.click();
    await flush();
    assert.equal(previewReq.aborted, false, 'returning to new tab must not abort in-flight preview request');
    assert.equal(env.requests.length, 2, 'returning to new tab reuses in-flight preview request');

    previewReq.reply({
        success: true,
        data: { total: 2, new_vals: ['Grape'], existing: [{ id: 1, name: 'Mango' }] },
    });
    await flush();
    assert.equal(env.window.document.querySelector('#oyiso-qa-modal-preview').classList.contains('oyiso-qa-preview-active'), true);
});
